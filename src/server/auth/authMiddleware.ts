import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { getActiveTenantId, getDb, runWithTenantContext } from '../db/connection.ts';
import { redactSensitiveData } from '../security/cryptoEngine.ts';
import { resolveTenantInfo } from '../security/tenantManager.ts';
import { getActiveLicenseForUserOrBusiness, type LicenseRecord } from '../licensing/licenseService.ts';
import type { AuthUser, UserRole } from '../../types/pos';

// Ephemeral strong fallback in memory if SESSION_SECRET env var isn't set (never a hardcoded string literal)
const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSec = process.env.SESSION_SECRET;
  if (envSec && envSec.length >= 16) return envSec;
  return EPHEMERAL_SECRET;
}

export function hashPassword(password: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export interface SessionTokenPayload {
  userId: string;
  businessId: string;
  tenantId?: string;
  licenseId?: string;
  role: UserRole;
  jti?: string;
  sessionVersion?: number;
  exp: number;
}

export function signSessionToken(payload: SessionTokenPayload): string {
  const normalized: SessionTokenPayload = {
    userId: payload.userId,
    businessId: payload.businessId,
    tenantId: payload.tenantId || payload.businessId || 'biz-default',
    licenseId: payload.licenseId,
    role: payload.role,
    jti: payload.jti || crypto.randomBytes(12).toString('hex'),
    sessionVersion: payload.sessionVersion ?? 1,
    exp: payload.exp,
  };
  const body = Buffer.from(JSON.stringify(normalized), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  try {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!decoded?.userId || !decoded?.businessId || typeof decoded.exp !== 'number') return null;
    if (Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function hasAnyAdminUser(): boolean {
  const row = getDb()
    .prepare("SELECT COUNT(*) as c FROM users WHERE role = 'admin' AND is_active = 1")
    .get() as { c: number } | undefined;
  return (row?.c || 0) > 0;
}

export function isTokenRevoked(jti?: string): boolean {
  if (!jti) return false;
  try {
    const row = getDb().prepare('SELECT jti FROM revoked_tokens WHERE jti = ?').get(jti);
    return Boolean(row);
  } catch {
    return false;
  }
}

export function revokeSessionToken(jti: string, userId: string, expiresAt: number): void {
  try {
    getDb()
      .prepare('INSERT OR IGNORE INTO revoked_tokens (jti, user_id, expires_at, revoked_at) VALUES (?, ?, ?, ?)')
      .run(jti, userId, expiresAt, Date.now());
  } catch {
    // non-fatal
  }
}

export function loadAuthUserById(userId: string): (AuthUser & { sessionVersion: number; mfaEnabled: boolean }) | null {
  const db = getDb();
  const u = db
    .prepare(
      `SELECT u.id, u.business_id, u.branch_id, u.username, u.full_name, u.role, u.license_id,
              u.permissions_override_json,
              COALESCE(u.session_version, 1) as session_version,
              COALESCE(u.mfa_enabled, 0) as mfa_enabled,
              rp.permissions_json as role_permissions_json
       FROM users u
       LEFT JOIN roles_permissions rp ON rp.role_key = u.role
       WHERE u.id = ? AND u.is_active = 1`
    )
    .get(userId) as any;
  if (!u) return null;
  let basePerms: any = {};
  try {
    basePerms = JSON.parse(u.role_permissions_json || '{}');
  } catch {
    basePerms = {};
  }
  if (u.permissions_override_json) {
    try {
      basePerms = { ...basePerms, ...JSON.parse(u.permissions_override_json) };
    } catch {
      // ignore
    }
  }
  return {
    id: u.id,
    businessId: u.business_id,
    branchId: u.branch_id || 'br-main',
    licenseId: u.license_id || null,
    username: u.username,
    fullName: u.full_name,
    role: u.role as UserRole,
    sessionVersion: Number(u.session_version || 1),
    mfaEnabled: Boolean(u.mfa_enabled),
    permissions: {
      canDiscountMax: Number(basePerms.canDiscountMax ?? 0),
      canEditPrice: Boolean(basePerms.canEditPrice),
      canApproveRefundVoid: Boolean(basePerms.canApproveRefundVoid),
      canManageUsers: Boolean(basePerms.canManageUsers),
      canManageBackups: Boolean(basePerms.canManageBackups),
      canRunScraper: Boolean(basePerms.canRunScraper),
      canAccessSettings: Boolean(basePerms.canAccessSettings),
    },
  };
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser & { sessionVersion?: number; mfaEnabled?: boolean };
  authTokenPayload?: SessionTokenPayload;
  activeTenantId?: string;
  activeLicense?: LicenseRecord;
}

export function attachAuthUser(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    next();
    return;
  }

  const rawToken = authHeader.slice(7).trim();
  const parsed = verifySessionToken(rawToken);
  if (!parsed) {
    next();
    return;
  }

  const tokenTenantId = parsed.tenantId || parsed.businessId;
  // Detect client attempting to force another tenant via header or query string
  const claimedHeaderTenant = typeof req.headers['x-tenant-id'] === 'string' ? req.headers['x-tenant-id'].trim() : '';
  const claimedQueryTenant = typeof req.query.tenantId === 'string' ? req.query.tenantId.trim() : '';
  const claimed = claimedHeaderTenant || claimedQueryTenant;

  const tenantInfo = resolveTenantInfo(tokenTenantId);
  if (!tenantInfo) {
    res.status(401).json({ error: 'Kiracı veritabanı aktif değil veya bulunamadı.' });
    return;
  }

  runWithTenantContext({ tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath }, () => {
    if (claimed && claimed !== tokenTenantId) {
      writeAuditLog({
        businessId: tokenTenantId,
        userId: parsed.userId,
        action: 'CROSS_TENANT_TAMPER_ATTEMPT',
        entityType: 'security',
        severity: 'critical',
        details: { claimedTenant: claimed, tokenTenant: tokenTenantId, path: req.path },
        ipAddress: req.ip,
      });
      res.status(403).json({ error: 'Kiracı izolasyon ihlali: başka müşteri veritabanına geçiş reddedildi.' });
      return;
    }

    if (isTokenRevoked(parsed.jti)) {
      res.status(401).json({ error: 'Bu oturum sonlandırılmış. Lütfen yeniden giriş yapın.' });
      return;
    }

    const user = loadAuthUserById(parsed.userId);
    if (!user || user.businessId !== tokenTenantId) {
      res.status(401).json({ error: 'Oturum geçersiz veya kiracı üyeliği doğrulanamadı.' });
      return;
    }

    if (typeof parsed.sessionVersion === 'number' && user.sessionVersion !== parsed.sessionVersion) {
      res.status(401).json({ error: 'Tüm cihazlardan oturum kapatıldığı için yeniden giriş yapmalısınız.' });
      return;
    }

    req.authUser = user;
    req.authTokenPayload = parsed;
    req.activeTenantId = tenantInfo.tenantId;
    next();
  });
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({
      error: 'Oturum doğrulanmadı. Kullanıcı adı, şifre ve lisans anahtarınızla giriş yapın.',
      requiresSetup: !hasAnyAdminUser(),
      licenseRequired: true,
    });
  }
  return next();
}

export function requireActiveLicense(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.authUser) {
    return res.status(401).json({
      error: 'Oturum doğrulanmadı. Lisanslı giriş gereklidir.',
      licenseRequired: true,
    });
  }

  const active = getActiveLicenseForUserOrBusiness({
    userId: req.authUser.id,
    businessId: req.authUser.businessId,
    licenseId: req.authUser.licenseId || req.authTokenPayload?.licenseId || null,
  });

  if (!active || active.status !== 'active') {
    writeAuditLog({
      businessId: req.authUser.businessId,
      userId: req.authUser.id,
      username: req.authUser.username,
      action: 'UNLICENSED_ACCESS_BLOCKED',
      entityType: 'license',
      severity: 'warning',
      details: { path: req.path },
      ipAddress: req.ip,
    });
    return res.status(403).json({
      error: 'Aktif ve doğrulanmış TG POS yazılım lisansı bulunamadı. Sistemi kullanmak için geçerli lisans anahtarı ile kayıt veya giriş yapmalısınız.',
      licenseRequired: true,
    });
  }

  req.activeLicense = active;
  return next();
}

export function requirePermission(
  check: (user: AuthUser) => boolean,
  errorMsg = 'Bu işlem için yetkiniz bulunmuyor.'
) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({
        error: 'Oturum doğrulanmadı.',
        requiresSetup: !hasAnyAdminUser(),
      });
    }
    if (req.authUser.role !== 'admin' && !check(req.authUser)) {
      return res.status(403).json({ error: errorMsg });
    }
    return next();
  };
}

function computeAuditEntryHash(parts: {
  prevHash: string;
  businessId: string;
  userId: string | null;
  username: string;
  action: string;
  entityType: string;
  entityId: string | null;
  detailsJson: string | null;
  createdAt: number;
}): string {
  const raw = [
    parts.prevHash,
    parts.businessId,
    parts.userId || '',
    parts.username,
    parts.action,
    parts.entityType,
    parts.entityId || '',
    parts.detailsJson || '',
    String(parts.createdAt),
  ].join('|');
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

export function writeAuditLog(options: {
  businessId?: string;
  userId?: string | null;
  username?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  severity?: 'info' | 'warning' | 'critical';
  details?: unknown;
  ipAddress?: string;
}): void {
  try {
    const db = getDb();
    const businessId = options.businessId || getActiveTenantId();
    const prevRow = db
      .prepare('SELECT entry_hash FROM audit_logs WHERE business_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .get(businessId) as { entry_hash: string | null } | undefined;

    const prevHash = prevRow?.entry_hash || 'GENESIS';
    const createdAt = Date.now();
    const cleanDetails = options.details ? redactSensitiveData(options.details) : null;
    const detailsJson = cleanDetails ? JSON.stringify(cleanDetails) : null;
    const username = options.username || 'system';
    const entryHash = computeAuditEntryHash({
      prevHash,
      businessId,
      userId: options.userId || null,
      username,
      action: options.action,
      entityType: options.entityType,
      entityId: options.entityId || null,
      detailsJson,
      createdAt,
    });

    db.prepare(
      `INSERT INTO audit_logs (
        id, business_id, user_id, username, action, entity_type, entity_id,
        details_json, ip_address, severity, prev_hash, entry_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `aud-${createdAt}-${crypto.randomBytes(3).toString('hex')}`,
      businessId,
      options.userId || null,
      username,
      options.action,
      options.entityType,
      options.entityId || null,
      detailsJson,
      options.ipAddress || null,
      options.severity || 'info',
      prevHash,
      entryHash,
      createdAt
    );
  } catch {
    // non-fatal
  }
}

export function verifyAuditHashChain(businessId = getActiveTenantId()): {
  intact: boolean;
  checkedCount: number;
  brokenEntryId?: string;
} {
  const rows = getDb()
    .prepare(
      `SELECT id, business_id, user_id, username, action, entity_type, entity_id,
              details_json, prev_hash, entry_hash, created_at
       FROM audit_logs WHERE business_id = ? ORDER BY created_at ASC, rowid ASC`
    )
    .all(businessId) as any[];

  let expectedPrev = 'GENESIS';
  for (const r of rows) {
    if ((r.prev_hash || 'GENESIS') !== expectedPrev) {
      return { intact: false, checkedCount: rows.length, brokenEntryId: r.id };
    }
    const recomputed = computeAuditEntryHash({
      prevHash: expectedPrev,
      businessId: r.business_id,
      userId: r.user_id || null,
      username: r.username || 'system',
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id || null,
      detailsJson: r.details_json || null,
      createdAt: r.created_at,
    });
    if (r.entry_hash !== recomputed) {
      return { intact: false, checkedCount: rows.length, brokenEntryId: r.id };
    }
    expectedPrev = r.entry_hash;
  }

  return { intact: true, checkedCount: rows.length };
}
