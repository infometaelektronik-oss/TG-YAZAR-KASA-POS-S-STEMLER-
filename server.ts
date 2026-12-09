import 'dotenv/config';
import crypto from 'node:crypto';
import express, { Request, Response, NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { getActiveTenantId, getDb, runInTransaction, runWithTenantContext } from './src/server/db/connection.ts';
import { initializeDatabaseSchema } from './src/server/db/schema.ts';
import {
  DEFAULT_AUTOMATION_SETTINGS,
  normalizeTurkishText,
  seedInitialDatabase,
} from './src/server/db/seed.ts';
import {
  createDatabaseBackup,
  createEncryptedDatabaseBackup,
  listDatabaseBackups,
  restoreDatabaseBackup,
  verifyDatabaseBackup,
} from './src/server/db/backup.ts';
import {
  attachAuthUser,
  AuthenticatedRequest,
  hasAnyAdminUser,
  hashPassword,
  loadAuthUserById,
  requireAuth,
  requirePermission,
  revokeSessionToken,
  signSessionToken,
  verifyAuditHashChain,
  verifyPassword,
  writeAuditLog,
} from './src/server/auth/authMiddleware.ts';
import {
  buildOtpAuthUri,
  decryptForTenant,
  encryptForTenant,
  findRawCardDataViolation,
  generateTotpSecret,
  redactSensitiveData,
  verifyTotpToken,
  verifyWebhookHmac,
} from './src/server/security/cryptoEngine.ts';
import {
  getTenantKeySalt,
  isValidIsolatedTenantId,
  listRegisteredTenants,
  provisionIsolatedTenant,
  resolveTenantInfo,
} from './src/server/security/tenantManager.ts';
import {
  isBlockedHardwareAddress,
  pollScaleOverTcp,
  probeLanHardwarePorts,
  scanHostSerialAndUsbPorts,
  sendEscPosOverTcp,
  testOkcGmp3TcpHandshake,
} from './src/server/hardwareBridge.ts';
import {
  HARDWARE_PROTOCOLS,
  MARKET_HARDWARE_CATALOG,
  USB_VENDOR_MAP,
  buildDriverConfigForModel,
  matchHardwareByDescriptors,
  normalizeHexId,
} from './src/shared/hardwareCatalog.ts';
import { validateAndNormalizeBarcode } from './src/server/scraper/barcodeEngine.ts';
import { evaluateProductRecognition } from './src/server/scraper/aiRecognition.ts';
import { validateScraperSourceUrl } from './src/server/scraper/security.ts';
import { scraperJobQueue } from './src/server/scraper/jobQueue.ts';
import { resolveCategoryForProduct } from './src/server/scraper/categoryEngine.ts';
import {
  selectPrimaryProductImage,
  uploadManualProductImage,
} from './src/server/scraper/imageEngine.ts';
import {
  completeSaleTransaction,
  listSalesFromDb,
  listZReportsFromDb,
  saveZReportToDb,
} from './src/server/pos/salesService.ts';
import {
  getBusinessIntelligenceMetrics,
  getBusinessProfile,
  updateBusinessProfile,
} from './src/server/pos/businessService.ts';
import { askBusinessAssistant } from './src/server/ai/businessAssistant.ts';
import {
  askPosAssistantChat,
  synthesizeAssistantVoice,
} from './src/server/ai/voiceAssistant.ts';
import { planAiHardwareSetup } from './src/server/hardwareAiPlanner.ts';
import { SECTOR_DEFINITIONS } from './src/shared/sectorRegistry.ts';

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';

// Initialize SQLite V6 relational database & seed initial POS/Scraper catalog
initializeDatabaseSchema();
seedInitialDatabase();
scraperJobQueue.startScheduler(60 * 60 * 1000);

export const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));

// Security headers middleware (preserves AI Studio iframe embedding while locking browser surfaces)
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');
  next();
});

// Rate limiter on /api with bounded bucket cleanup
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const authRateBuckets = new Map<string, { count: number; resetAt: number }>();
const aiRateBuckets = new Map<string, { count: number; resetAt: number }>();
const paymentRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkSlidingBucket(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  limit: number,
  windowMs: number,
  now: number
): boolean {
  if (map.size > 1500) {
    for (const [k, v] of map.entries()) {
      if (now > v.resetAt) map.delete(k);
    }
  }
  const bucket = map.get(key);
  if (!bucket || now > bucket.resetAt) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count++;
  return bucket.count <= limit;
}

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const ip = req.ip || 'local';
  const now = Date.now();
  if (!checkSlidingBucket(rateBuckets, ip, 600, 60_000, now)) {
    return res.status(429).json({ error: 'Çok fazla istek gönderildi. Lütfen kısa süre sonra tekrar deneyin.' });
  }

  if (
    req.path.startsWith('/auth/login') ||
    req.path.startsWith('/auth/setup-admin') ||
    req.path.startsWith('/auth/mfa') ||
    req.path.startsWith('/tenants/register')
  ) {
    if (!checkSlidingBucket(authRateBuckets, ip, 35, 60_000, now)) {
      return res.status(429).json({ error: 'Güvenlik nedeniyle giriş/kayıt/doğrulama hızı sınırlandı. Lütfen 1 dakika bekleyin.' });
    }
  }

  if (
    req.path.startsWith('/assistant/') ||
    req.path.startsWith('/ai/')
  ) {
    if (!checkSlidingBucket(aiRateBuckets, ip, 35, 60_000, now)) {
      return res.status(429).json({ error: 'Asistan istek hızı sınırlandı. Lütfen kısa süre sonra tekrar deneyin.' });
    }
  }

  if (req.path.startsWith('/payments/')) {
    if (!checkSlidingBucket(paymentRateBuckets, ip, 60, 60_000, now)) {
      return res.status(429).json({ error: 'Ödeme servisi istek hızı sınırlandı. Lütfen tekrar deneyin.' });
    }
  }
  return next();
});

app.use('/api', attachAuthUser);

// Zero-Card-Storage PCI-DSS Guard across payment/sales/customer endpoints
function rejectRawCardPayload(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const violation = findRawCardDataViolation(req.body);
  if (violation) {
    writeAuditLog({
      businessId: req.authUser?.businessId || getActiveTenantId(),
      userId: req.authUser?.id || null,
      username: req.authUser?.username || 'anonymous',
      action: 'PCI_RAW_CARD_BLOCKED',
      entityType: 'security',
      severity: 'critical',
      details: { path: req.path, reason: violation },
      ipAddress: req.ip,
    });
    return res.status(400).json({ error: violation });
  }
  return next();
}

function isBlockedInternalHardwareHost(rawHost: string): boolean {
  return isBlockedHardwareAddress(rawHost);
}

// ============================================================================
// 0. HEALTH, AUTH, MFA, MULTI-TENANT & RBAC USER MANAGEMENT
// ============================================================================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'TG-POS-UltraSmart-Platform',
    sectorsSupported: SECTOR_DEFINITIONS.length,
    securityEngine: 'v6-isolated-hkdf',
    timestamp: Date.now(),
  });
});

app.get('/api/auth/status', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const businessId = req.authUser?.businessId || 'biz-default';
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_active = 1').get() as any).c;
  const prof = getBusinessProfile(businessId);
  res.json({
    requiresSetup: !hasAnyAdminUser(),
    isBusinessSetupComplete: prof.isSetupComplete,
    authenticated: Boolean(req.authUser),
    user: req.authUser || null,
    tenantId: businessId,
    isolatedTenant: isValidIsolatedTenantId(businessId),
    mfaEnabled: Boolean(req.authUser?.mfaEnabled),
    usersCount,
  });
});

app.post('/api/auth/setup-admin', (req, res) => {
  if (hasAnyAdminUser()) {
    return res.status(409).json({ error: 'Yönetici hesabı zaten oluşturulmuş. Giriş yapın.' });
  }
  const schema = z.object({
    username: z.string().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
    fullName: z.string().min(2).max(80),
    password: z.string().min(4).max(120),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz yönetici bilgileri (kullanıcı adı ve en az 4 karakter şifre/PIN girin).' });
  }

  const db = getDb();
  const { hash, salt } = hashPassword(parsed.data.password);
  const now = Date.now();
  const userId = `usr-admin-${now}`;

  db.prepare(
    `INSERT INTO users (
      id, business_id, branch_id, username, full_name, role,
      password_hash, password_salt, is_active, session_version, created_at, updated_at
    ) VALUES (?, 'biz-default', 'br-main', ?, ?, 'admin', ?, ?, 1, 1, ?, ?)`
  ).run(userId, parsed.data.username.toLowerCase(), parsed.data.fullName.trim(), hash, salt, now, now);

  const authUser = loadAuthUserById(userId)!;
  const token = signSessionToken({
    userId: authUser.id,
    businessId: authUser.businessId,
    tenantId: authUser.businessId,
    role: authUser.role,
    sessionVersion: authUser.sessionVersion,
    exp: now + 1000 * 60 * 60 * 24 * 7,
  });

  writeAuditLog({
    businessId: authUser.businessId,
    userId: authUser.id,
    username: authUser.username,
    action: 'INITIAL_ADMIN_CREATED',
    entityType: 'user',
    entityId: authUser.id,
    ipAddress: req.ip,
  });

  res.status(201).json({ token, user: authUser });
});

app.post('/api/tenants/register', (req, res) => {
  const schema = z.object({
    businessName: z.string().min(2).max(120),
    primarySector: z.string().min(1).max(60).default('market'),
    secondarySectors: z.array(z.string().max(60)).max(21).default([]),
    hybridMode: z.boolean().default(false),
    theme: z.enum(['dark', 'light', 'navy']).default('dark'),
    taxNumber: z.string().max(40).optional(),
    phone: z.string().max(40).optional(),
    address: z.string().max(240).optional(),
    setupAnswers: z
      .record(z.string().max(80), z.unknown())
      .refine((v) => JSON.stringify(v).length <= 32_000, 'Kurulum yanıtları çok büyük')
      .default({}),
    seedStarterCatalog: z.boolean().default(true),
    adminUsername: z.string().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
    adminFullName: z.string().min(2).max(80),
    password: z.string().min(4).max(120),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz izole işletme/müşteri kayıt verisi.' });
  }

  const { hash, salt } = hashPassword(parsed.data.password);
  const provisioned = provisionIsolatedTenant({
    businessName: parsed.data.businessName.trim(),
    sectorKey: parsed.data.primarySector,
    secondarySectors: parsed.data.secondarySectors,
    hybridMode: parsed.data.hybridMode,
    theme: parsed.data.theme,
    taxNumber: parsed.data.taxNumber,
    phone: parsed.data.phone,
    address: parsed.data.address,
    setupAnswers: parsed.data.setupAnswers,
    seedStarterCatalog: parsed.data.seedStarterCatalog,
    adminUsername: parsed.data.adminUsername,
    adminFullName: parsed.data.adminFullName,
    passwordHash: hash,
    passwordSalt: salt,
  });

  const result = runWithTenantContext({ tenantId: provisioned.tenantId, dbPath: provisioned.dbPath }, () => {
    const authUser = loadAuthUserById(provisioned.userId)!;
    const now = Date.now();
    const token = signSessionToken({
      userId: authUser.id,
      businessId: provisioned.tenantId,
      tenantId: provisioned.tenantId,
      role: authUser.role,
      sessionVersion: authUser.sessionVersion,
      exp: now + 1000 * 60 * 60 * 24 * 7,
    });
    writeAuditLog({
      businessId: provisioned.tenantId,
      userId: authUser.id,
      username: authUser.username,
      action: 'ISOLATED_TENANT_PROVISIONED',
      entityType: 'tenant',
      entityId: provisioned.tenantId,
      details: { sector: parsed.data.primarySector },
      ipAddress: req.ip,
    });
    return {
      tenantId: provisioned.tenantId,
      licenseKey: provisioned.licenseKey,
      token,
      user: authUser,
      profile: getBusinessProfile(provisioned.tenantId),
    };
  });

  res.status(201).json(result);
});

app.post('/api/auth/login', (req, res) => {
  const schema = z.object({
    username: z.string().min(1).max(60),
    password: z.string().min(1).max(120),
    tenantId: z.string().max(60).optional(),
    totpCode: z.string().max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Kullanıcı adı ve şifre/PIN zorunludur.' });
  }

  const targetTenantId = parsed.data.tenantId?.trim() || 'biz-default';
  const tenantInfo = resolveTenantInfo(targetTenantId);
  if (!tenantInfo) {
    return res.status(401).json({ error: 'Belirtilen kiracı/işletme kodu bulunamadı veya aktif değil.' });
  }

  return runWithTenantContext({ tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath }, () => {
    const db = getDb();
    const uname = parsed.data.username.trim().toLowerCase();
    const now = Date.now();
    const row = db
      .prepare('SELECT * FROM users WHERE username = ? AND is_active = 1')
      .get(uname) as any;

    if (row?.locked_until && Number(row.locked_until) > now) {
      const remainMin = Math.max(1, Math.ceil((Number(row.locked_until) - now) / 60_000));
      return res.status(423).json({
        error: `Çok fazla hatalı deneme nedeniyle hesap geçici olarak kilitlendi (${remainMin} dakika kaldı).`,
        lockedUntil: row.locked_until,
      });
    }

    if (!row || !verifyPassword(parsed.data.password, row.password_hash, row.password_salt)) {
      if (row) {
        const nextFails = Number(row.failed_attempts || 0) + 1;
        const lockUntil = nextFails >= 5 ? now + 15 * 60_000 : null;
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
          nextFails,
          lockUntil,
          row.id
        );
        if (lockUntil) {
          writeAuditLog({
            businessId: tenantInfo.tenantId,
            userId: row.id,
            username: uname,
            action: 'ACCOUNT_LOCKED_BRUTE_FORCE',
            entityType: 'auth',
            severity: 'critical',
            details: { failedAttempts: nextFails },
            ipAddress: req.ip,
          });
          return res.status(423).json({
            error: '5 kez hatalı şifre girildi. Güvenlik amacıyla hesap 15 dakika kilitlendi.',
            lockedUntil: lockUntil,
          });
        }
      }
      writeAuditLog({
        businessId: tenantInfo.tenantId,
        username: uname,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        severity: 'warning',
        ipAddress: req.ip,
      });
      return res.status(401).json({ error: 'Kullanıcı adı veya şifre/PIN hatalı.' });
    }

    // 2FA TOTP verification if enabled
    if (Number(row.mfa_enabled || 0) === 1 && row.totp_secret_enc) {
      const providedCode = (parsed.data.totpCode || '').trim();
      if (!providedCode) {
        return res.status(200).json({
          mfaRequired: true,
          tenantId: tenantInfo.tenantId,
          message: '2 adımlı doğrulama (6 haneli TOTP) kodu gereklidir.',
        });
      }
      const decryptedSecret = decryptForTenant(
        row.totp_secret_enc,
        row.business_id,
        getTenantKeySalt(row.business_id)
      );
      if (!verifyTotpToken(decryptedSecret, providedCode)) {
        const nextFails = Number(row.failed_attempts || 0) + 1;
        const lockUntil = nextFails >= 5 ? now + 15 * 60_000 : null;
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
          nextFails,
          lockUntil,
          row.id
        );
        writeAuditLog({
          businessId: tenantInfo.tenantId,
          userId: row.id,
          username: uname,
          action: 'LOGIN_MFA_FAILED',
          entityType: 'auth',
          severity: 'warning',
          ipAddress: req.ip,
        });
        return res.status(401).json({ error: '6 haneli doğrulama (2FA) kodu geçersiz veya süresi dolmuş.' });
      }
    }

    db.prepare('UPDATE users SET last_login_at = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(
      now,
      row.id
    );
    const authUser = loadAuthUserById(row.id)!;
    const token = signSessionToken({
      userId: authUser.id,
      businessId: authUser.businessId,
      tenantId: authUser.businessId,
      role: authUser.role,
      sessionVersion: authUser.sessionVersion,
      exp: now + 1000 * 60 * 60 * 24 * 7,
    });

    writeAuditLog({
      businessId: authUser.businessId,
      userId: authUser.id,
      username: authUser.username,
      action: 'LOGIN_SUCCESS',
      entityType: 'auth',
      ipAddress: req.ip,
    });

    return res.json({ token, user: authUser, tenantId: authUser.businessId });
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const payload = req.authTokenPayload;
  if (payload?.jti) {
    revokeSessionToken(payload.jti, req.authUser!.id, payload.exp);
  }
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'LOGOUT_SINGLE_SESSION',
    entityType: 'auth',
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

app.post('/api/auth/logout-all', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare('UPDATE users SET session_version = COALESCE(session_version, 1) + 1, updated_at = ? WHERE id = ?').run(
    Date.now(),
    req.authUser!.id
  );
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'LOGOUT_ALL_DEVICES',
    entityType: 'auth',
    severity: 'warning',
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

app.post('/api/auth/mfa/setup', requireAuth, (req: AuthenticatedRequest, res) => {
  const secret = generateTotpSecret();
  const salt = getTenantKeySalt(req.authUser!.businessId);
  const enc = encryptForTenant(secret, req.authUser!.businessId, salt);
  getDb()
    .prepare('UPDATE users SET totp_secret_enc = ?, mfa_enabled = 0, updated_at = ? WHERE id = ?')
    .run(enc, Date.now(), req.authUser!.id);

  const otpAuthUri = buildOtpAuthUri({
    issuer: 'TG-YazarKasa-POS',
    accountName: `${req.authUser!.username}@${req.authUser!.businessId}`,
    secret,
  });
  res.json({ secret, otpAuthUri });
});

app.post('/api/auth/mfa/enable', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ code: z.string().regex(/^\d{6}$/) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '6 haneli doğrulama kodu giriniz.' });

  const db = getDb();
  const row = db
    .prepare('SELECT totp_secret_enc FROM users WHERE id = ? AND business_id = ?')
    .get(req.authUser!.id, req.authUser!.businessId) as { totp_secret_enc?: string } | undefined;
  if (!row?.totp_secret_enc) {
    return res.status(400).json({ error: 'Önce 2FA kurulumunu başlatın.' });
  }

  const secret = decryptForTenant(row.totp_secret_enc, req.authUser!.businessId, getTenantKeySalt(req.authUser!.businessId));
  if (!verifyTotpToken(secret, parsed.data.code)) {
    return res.status(400).json({ error: 'Girilen 6 haneli TOTP kodu hatalı.' });
  }

  db.prepare('UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?').run(Date.now(), req.authUser!.id);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'MFA_TOTP_ENABLED',
    entityType: 'auth',
    ipAddress: req.ip,
  });
  res.json({ ok: true, mfaEnabled: true });
});

app.post('/api/auth/mfa/disable', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ password: z.string().min(1), code: z.string().regex(/^\d{6}$/) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Mevcut şifre ve 6 haneli TOTP kodu gereklidir.' });

  const db = getDb();
  const row = db
    .prepare('SELECT password_hash, password_salt, totp_secret_enc FROM users WHERE id = ? AND business_id = ?')
    .get(req.authUser!.id, req.authUser!.businessId) as any;
  if (!row || !verifyPassword(parsed.data.password, row.password_hash, row.password_salt)) {
    return res.status(401).json({ error: 'Mevcut şifre hatalı.' });
  }
  if (row.totp_secret_enc) {
    const secret = decryptForTenant(row.totp_secret_enc, req.authUser!.businessId, getTenantKeySalt(req.authUser!.businessId));
    if (!verifyTotpToken(secret, parsed.data.code)) {
      return res.status(401).json({ error: 'TOTP doğrulama kodu geçersiz.' });
    }
  }

  db.prepare('UPDATE users SET mfa_enabled = 0, totp_secret_enc = NULL, updated_at = ? WHERE id = ?').run(
    Date.now(),
    req.authUser!.id
  );
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'MFA_TOTP_DISABLED',
    entityType: 'auth',
    severity: 'warning',
    ipAddress: req.ip,
  });
  res.json({ ok: true, mfaEnabled: false });
});

app.get('/api/users', requireAuth, requirePermission((u) => u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const users = db
    .prepare(
      `SELECT id, business_id, branch_id, username, full_name, role, is_active, last_login_at, failed_attempts, created_at
       FROM users WHERE business_id = ? ORDER BY created_at ASC`
    )
    .all(req.authUser!.businessId);
  const roles = db.prepare('SELECT * FROM roles_permissions').all();
  res.json({ users, roles });
});

app.post('/api/users', requireAuth, requirePermission((u) => u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    username: z.string().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
    fullName: z.string().min(2).max(80),
    role: z.enum(['admin', 'branch_manager', 'cashier', 'warehouse', 'accounting']),
    password: z.string().min(4).max(120),
    branchId: z.string().default('br-main'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kullanıcı verisi' });

  const db = getDb();
  const uname = parsed.data.username.toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(uname);
  if (exists) return res.status(409).json({ error: 'Bu kullanıcı adı zaten kayıtlı.' });

  const { hash, salt } = hashPassword(parsed.data.password);
  const now = Date.now();
  const id = `usr-${now}-${Math.random().toString(36).slice(2, 6)}`;
  db.prepare(
    `INSERT INTO users (id, business_id, branch_id, username, full_name, role, password_hash, password_salt, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(id, req.authUser!.businessId, parsed.data.branchId, uname, parsed.data.fullName.trim(), parsed.data.role, hash, salt, now, now);

  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'USER_CREATED',
    entityType: 'user',
    entityId: id,
    details: { username: uname, role: parsed.data.role },
  });

  res.status(201).json({ ok: true, id });
});

app.patch('/api/users/:id/toggle', requireAuth, requirePermission((u) => u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  if (req.params.id === req.authUser!.id) {
    return res.status(400).json({ error: 'Aktif kendi yönetici hesabınızı pasifleştiremezsiniz.' });
  }
  const db = getDb();
  const row = db
    .prepare('SELECT id, is_active FROM users WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId) as any;
  if (!row) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
  const next = row.is_active ? 0 : 1;
  db.prepare('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?').run(next, Date.now(), row.id);
  res.json({ ok: true, isActive: Boolean(next) });
});

// ============================================================================
// 1. BUSINESS PROFILE & 22-SECTOR CONFIGURATION API
// ============================================================================
app.get('/api/business/profile', (req: AuthenticatedRequest, res) => {
  const businessId = req.authUser?.businessId || 'biz-default';
  res.json(getBusinessProfile(businessId));
});

app.put('/api/business/profile', requireAuth, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    businessName: z.string().min(1).max(120).optional(),
    taxNumber: z.string().max(40).optional(),
    phone: z.string().max(40).optional(),
    address: z.string().max(240).optional(),
    primarySector: z.string().min(1).max(60).optional(),
    secondarySectors: z.array(z.string().max(60)).max(21).optional(),
    hybridMode: z.boolean().optional(),
    isSetupComplete: z.boolean().optional(),
    theme: z.enum(['dark', 'light', 'navy']).optional(),
    enabledModules: z.array(z.string().max(64)).max(40).optional(),
    menuOrder: z.array(z.string().max(64)).max(40).optional(),
    hiddenMenus: z.array(z.string().max(64)).max(40).optional(),
    setupAnswers: z
      .record(z.string().max(80), z.unknown())
      .refine((v) => JSON.stringify(v).length <= 32_000, 'Kurulum yanıtları çok büyük')
      .optional(),
    seedSectorStarterCatalog: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz işletme profili verisi' });

  const updated = updateBusinessProfile(
    req.authUser!.businessId,
    parsed.data as any,
    { userId: req.authUser!.id, username: req.authUser!.username }
  );
  res.json(updated);
});

app.get('/api/business/bi', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(getBusinessIntelligenceMetrics(req.authUser!.businessId));
});

// ============================================================================
// 2. POS PRODUCTS, SERIAL/IMEI, BATCHES & MULTI-IMAGE API
// ============================================================================
app.get('/api/products', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const businessId = req.authUser?.businessId || 'biz-default';
  const rows = db
    .prepare(
      `SELECT id, business_id as businessId, sector_key as sectorKey, barcode, plu_code as pluCode,
              manufacturer_code as manufacturerCode, name, brand, model, category_name as category,
              unit, price, cost_price as costPrice, vat_rate as vatRate, stock,
              min_stock_alert as minStockAlert, expiry_date as expiryDate,
              is_weighable as isWeighable, has_serial_imei as hasSerialImei, has_lot_tracking as hasLotTracking,
              attributes_json, unit_conversions_json, favorite, emoji, image, confidence_score as confidenceScore
       FROM products
       WHERE business_id = ? AND status = 'active'
       ORDER BY created_at ASC`
    )
    .all(businessId) as any[];

  res.json(
    rows.map((r) => {
      let attributes = {};
      let unitConversions = {};
      try {
        attributes = JSON.parse(r.attributes_json || '{}');
      } catch {
        attributes = {};
      }
      try {
        unitConversions = JSON.parse(r.unit_conversions_json || '{}');
      } catch {
        unitConversions = {};
      }
      return {
        ...r,
        isWeighable: Boolean(r.isWeighable),
        hasSerialImei: Boolean(r.hasSerialImei),
        hasLotTracking: Boolean(r.hasLotTracking),
        favorite: Boolean(r.favorite),
        attributes,
        unitConversions,
        vatRate: r.vatRate === 1 || r.vatRate === 20 ? r.vatRate : 10,
      };
    })
  );
});

const PosProductSchema = z.object({
  id: z.string().min(1).max(80),
  barcode: z.string().min(1).max(40),
  pluCode: z.string().max(16).optional(),
  manufacturerCode: z.string().max(40).optional(),
  name: z.string().min(1).max(200),
  brand: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  category: z.string().min(1).max(80),
  sectorKey: z.string().max(60).optional(),
  unit: z.string().min(1).max(24),
  price: z.number().nonnegative(),
  costPrice: z.number().nonnegative().default(0),
  vatRate: z.number().int().default(10),
  stock: z.number(),
  minStockAlert: z.number().default(5),
  expiryDate: z.string().optional(),
  isWeighable: z.boolean().default(false),
  hasSerialImei: z.boolean().optional(),
  hasLotTracking: z.boolean().optional(),
  attributes: z.record(z.string(), z.string()).optional(),
  unitConversions: z.record(z.string(), z.unknown()).optional(),
  favorite: z.boolean().default(true),
  emoji: z.string().max(16).optional(),
  image: z.string().max(400000).optional(),
});

app.post('/api/products/upsert', requireAuth, requirePermission((u) => u.role === 'admin' || u.role === 'branch_manager' || u.role === 'warehouse' || u.permissions.canEditPrice), (req: AuthenticatedRequest, res) => {
  const parsed = PosProductSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz ürün verisi', details: parsed.error.flatten() });
  }
  const p = parsed.data;
  const now = Date.now();
  const db = getDb();
  const businessId = req.authUser!.businessId;

  const conflictOwner = db
    .prepare('SELECT business_id FROM products WHERE id = ?')
    .get(p.id) as { business_id: string } | undefined;
  if (conflictOwner && conflictOwner.business_id !== businessId) {
    return res.status(403).json({ error: 'Bu ürün kimliği başka bir işletmeye ait.' });
  }

  // Check if price changed for audit trail
  const existing = db
    .prepare('SELECT price FROM products WHERE id = ? AND business_id = ?')
    .get(p.id, businessId) as { price: number } | undefined;

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO products (
        id, business_id, sector_key, barcode, plu_code, manufacturer_code, name, normalized_name,
        brand, model, category_name, unit, price, cost_price, vat_rate, stock, min_stock_alert, expiry_date,
        is_weighable, has_serial_imei, has_lot_tracking, attributes_json, unit_conversions_json,
        favorite, emoji, image, status, confidence_score, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 100, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        sector_key = excluded.sector_key,
        barcode = excluded.barcode,
        plu_code = excluded.plu_code,
        manufacturer_code = excluded.manufacturer_code,
        name = excluded.name,
        normalized_name = excluded.normalized_name,
        brand = excluded.brand,
        model = excluded.model,
        category_name = excluded.category_name,
        unit = excluded.unit,
        price = excluded.price,
        cost_price = excluded.cost_price,
        vat_rate = excluded.vat_rate,
        stock = excluded.stock,
        min_stock_alert = excluded.min_stock_alert,
        expiry_date = excluded.expiry_date,
        is_weighable = excluded.is_weighable,
        has_serial_imei = excluded.has_serial_imei,
        has_lot_tracking = excluded.has_lot_tracking,
        attributes_json = excluded.attributes_json,
        unit_conversions_json = excluded.unit_conversions_json,
        favorite = excluded.favorite,
        emoji = excluded.emoji,
        image = excluded.image,
        updated_at = excluded.updated_at`
    ).run(
      p.id,
      businessId,
      p.sectorKey || 'market',
      p.barcode,
      p.pluCode || null,
      p.manufacturerCode || null,
      p.name,
      normalizeTurkishText(p.name),
      p.brand || null,
      p.model || null,
      p.category,
      p.unit,
      p.price,
      p.costPrice,
      p.vatRate,
      p.stock,
      p.minStockAlert,
      p.expiryDate || null,
      p.isWeighable ? 1 : 0,
      p.hasSerialImei ? 1 : 0,
      p.hasLotTracking ? 1 : 0,
      JSON.stringify(p.attributes || {}),
      JSON.stringify(p.unitConversions || {}),
      p.favorite ? 1 : 0,
      p.emoji || null,
      p.image || null,
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO product_barcodes (id, product_id, barcode, barcode_type, is_primary, is_verified, created_at)
       VALUES (?, ?, ?, 'EAN13', 1, 1, ?)`
    ).run(`bc-${p.id}`, p.id, p.barcode, now);

    db.prepare(
      `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at)
       VALUES ('wh-main', ?, ?, ?)
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at`
    ).run(p.id, p.stock, now);

    if (existing && existing.price !== p.price) {
      db.prepare(
        `INSERT INTO price_history (id, product_id, price_type, old_price, new_price, recorded_at)
         VALUES (?, ?, 'pos_sale', ?, ?, ?)`
      ).run(`ph-${now}`, p.id, existing.price, p.price, now);
    }

    writeAuditLog({
      businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: existing ? 'PRODUCT_UPDATED' : 'PRODUCT_CREATED',
      entityType: 'product',
      entityId: p.id,
      details: { name: p.name, price: p.price, stock: p.stock },
    });
  });

  res.json({ ok: true, id: p.id });
});

app.delete('/api/products/:id', requireAuth, requirePermission((u) => u.role === 'admin' || u.role === 'branch_manager'), (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  if (!id || id.length > 80) return res.status(400).json({ error: 'Geçersiz ürün kimliği' });
  const db = getDb();
  const result = db
    .prepare("UPDATE products SET status = 'archived', updated_at = ? WHERE id = ? AND business_id = ?")
    .run(Date.now(), id, req.authUser!.businessId);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'PRODUCT_ARCHIVED',
    entityType: 'product',
    entityId: id,
  });
  res.json({ ok: true, archived: result.changes > 0 });
});

app.get('/api/products/:id/serials', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM product_serials_imei WHERE product_id = ? AND business_id = ? ORDER BY created_at DESC')
    .all(req.params.id, req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/products/:id/serials', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    serialOrImei: z.string().min(4).max(60),
    warrantyMonths: z.number().int().min(0).max(120).default(24),
    notes: z.string().max(200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz IMEI / Seri numarası' });

  const ownedProd = getDb()
    .prepare('SELECT id FROM products WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId);
  if (!ownedProd) {
    return res.status(404).json({ error: 'Ürün bu işletmede bulunamadı.' });
  }

  const now = Date.now();
  const id = `sn-${now}-${Math.random().toString(36).slice(2, 6)}`;
  const warrantyEnd = parsed.data.warrantyMonths > 0
    ? now + parsed.data.warrantyMonths * 30 * 24 * 60 * 60 * 1000
    : null;
  try {
    getDb()
      .prepare(
        `INSERT INTO product_serials_imei (id, business_id, product_id, serial_or_imei, warranty_months, warranty_end_at, status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'in_stock', ?, ?)`
      )
      .run(id, req.authUser!.businessId, req.params.id, parsed.data.serialOrImei.trim(), parsed.data.warrantyMonths, warrantyEnd, parsed.data.notes || null, now);
    res.status(201).json({ ok: true, id });
  } catch {
    res.status(409).json({ error: 'Bu IMEI / Seri Numarası zaten sistemde kayıtlı.' });
  }
});

// ============================================================================
// 3. ATOMIC SALES, SHIFTS, Z-REPORTS, CUSTOMERS & OFFLINE SYNC
// ============================================================================
app.get('/api/sales', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(listSalesFromDb(req.authUser!.businessId));
});

const CompleteSaleSchema = z.object({
  receiptNo: z.string().max(40).nullish().transform((v) => v ?? undefined),
  items: z.array(
    z.object({
      id: z.string().min(1).max(80),
      productId: z.string().min(1).max(80),
      barcode: z.string().max(40).nullish().transform((v) => v ?? ''),
      pluCode: z.string().max(16).nullish().transform((v) => v ?? undefined),
      serialOrImei: z.string().max(60).nullish().transform((v) => v ?? undefined),
      variantLabel: z.string().max(80).nullish().transform((v) => v ?? undefined),
      name: z.string().min(1).max(200),
      unit: z.string().min(1).max(24),
      unitPrice: z.number().finite(),
      quantity: z.number().finite().positive().max(100_000),
      vatRate: z.number().finite().min(0).max(100),
      discountPercent: z.number().finite().min(0).max(100).nullish().transform((v) => v ?? 0),
      total: z.number().finite(),
    })
  ).min(1).max(500),
  subtotal: z.number().finite(),
  vatTotal: z.number().finite(),
  vatBreakdown: z.array(z.object({ rate: z.number().finite(), base: z.number().finite(), tax: z.number().finite() })).max(10),
  discountTotal: z.number().finite().nullish().transform((v) => v ?? 0),
  grandTotal: z.number().finite(),
  tendered: z.array(z.object({ method: z.enum(['cash', 'card', 'credit']), amount: z.number().finite(), reference: z.string().max(160).nullish().transform((v) => v ?? undefined) })).min(1).max(12),
  cashTendered: z.number().finite().nullish().transform((v) => v ?? undefined),
  changeDue: z.number().finite().nullish().transform((v) => v ?? undefined),
  customerId: z.string().max(80).nullish().transform((v) => v ?? undefined),
  originalSaleId: z.string().max(80).nullish().transform((v) => v ?? undefined),
  status: z.enum(['completed', 'refunded', 'void']).default('completed'),
  idempotencyKey: z.string().max(100).nullish().transform((v) => v ?? undefined),
});

type ValidatedSalePayload = z.infer<typeof CompleteSaleSchema>;

function validateSaleBusinessRules(
  saleData: ValidatedSalePayload,
  authUser: NonNullable<AuthenticatedRequest['authUser']>
): { ok: true } | { ok: false; status: number; error: string } {
  const db = getDb();
  const businessId = authUser.businessId;
  const isRefund = saleData.status === 'refunded';

  if (isRefund && !authUser.permissions.canApproveRefundVoid && authUser.role !== 'admin') {
    return { ok: false, status: 403, error: 'İade işlemi için yönetici/yetkili onayı gerekir.' };
  }

  if (isRefund && saleData.originalSaleId) {
    const orig = db
      .prepare('SELECT id, grand_total FROM sales WHERE id = ? AND business_id = ?')
      .get(saleData.originalSaleId, businessId) as { id: string; grand_total: number } | undefined;
    if (!orig) {
      return { ok: false, status: 404, error: 'İade referans alınan satış kaydı bu işletmede bulunamadı.' };
    }
    if (Math.abs(saleData.grandTotal) > Math.abs(orig.grand_total) + 0.05) {
      return { ok: false, status: 400, error: 'İade tutarı orijinal satış toplamını aşamaz.' };
    }
  }

  const maxDiscountAllowed = authUser.permissions.canDiscountMax;
  if (saleData.items.some((i) => i.discountPercent > maxDiscountAllowed)) {
    return {
      ok: false,
      status: 403,
      error: `Rolünüz için izin verilen maksimum indirim %${maxDiscountAllowed}.`,
    };
  }

  if (saleData.customerId) {
    const cust = db
      .prepare('SELECT id FROM customers WHERE id = ? AND business_id = ?')
      .get(saleData.customerId, businessId);
    if (!cust) {
      return { ok: false, status: 404, error: 'Seçilen cari müşteri bu işletmeye ait değil.' };
    }
  }

  if (!isRefund) {
    if (saleData.grandTotal < 0) {
      return { ok: false, status: 400, error: 'Satış genel toplamı negatif olamaz.' };
    }
    if (saleData.items.some((i) => i.unitPrice < 0 || i.total < 0)) {
      return { ok: false, status: 400, error: 'Satış satırında negatif birim fiyat veya tutar olamaz.' };
    }
    if (saleData.tendered.some((t) => t.amount <= 0)) {
      return { ok: false, status: 400, error: 'Ödeme kalemi tutarı sıfırdan büyük olmalıdır.' };
    }
    const tenderedSum = saleData.tendered.reduce((acc, t) => acc + t.amount, 0);
    if (tenderedSum + 0.05 < saleData.grandTotal) {
      return { ok: false, status: 400, error: 'Tahsil edilen toplam tutar fiş genel toplamından az olamaz.' };
    }
  } else {
    if (saleData.grandTotal > 0) {
      return { ok: false, status: 400, error: 'İade genel toplamı pozitif olamaz.' };
    }
    if (saleData.items.some((i) => i.unitPrice > 0 || i.total > 0)) {
      return { ok: false, status: 400, error: 'İade satırında pozitif fiyat olamaz.' };
    }
    const absTendered = saleData.tendered.reduce((acc, t) => acc + Math.abs(t.amount), 0);
    if (absTendered + 0.05 < Math.abs(saleData.grandTotal)) {
      return { ok: false, status: 400, error: 'İade ödeme toplamı fiş toplamıyla uyuşmuyor.' };
    }
  }

  let computedSum = 0;
  for (const item of saleData.items) {
    const expectedLineTotal = Number(
      (item.unitPrice * item.quantity * (1 - item.discountPercent / 100)).toFixed(2)
    );
    if (Math.abs(item.total - expectedLineTotal) > 0.25) {
      return { ok: false, status: 400, error: `Satır toplamı tutarsız: ${item.name}` };
    }
    computedSum += item.total;

    const prod = db
      .prepare('SELECT id, price FROM products WHERE id = ? AND business_id = ?')
      .get(item.productId, businessId) as { id: string; price: number } | undefined;
    if (prod && Math.abs(Math.abs(item.unitPrice) - prod.price) > 0.05) {
      if (!authUser.permissions.canEditPrice && authUser.role !== 'admin') {
        return {
          ok: false,
          status: 403,
          error: `Kasiyer yetkisiyle ürün fiyatı değiştirilemez (${item.name}).`,
        };
      }
      writeAuditLog({
        businessId,
        userId: authUser.id,
        username: authUser.username,
        action: 'SALE_PRICE_OVERRIDE',
        entityType: 'product',
        entityId: prod.id,
        severity: 'warning',
        details: { catalogPrice: prod.price, appliedUnitPrice: item.unitPrice, receiptNo: saleData.receiptNo },
      });
    }
  }

  if (Math.abs(saleData.grandTotal - Number(computedSum.toFixed(2))) > 0.25) {
    return { ok: false, status: 400, error: 'Fiş genel toplamı satır toplamlarıyla uyuşmuyor.' };
  }

  return { ok: true };
}

app.post('/api/sales/complete', requireAuth, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const parsed = CompleteSaleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz satış verisi', details: parsed.error.flatten() });

  const validation = validateSaleBusinessRules(parsed.data, req.authUser!);
  if (!validation.ok) {
    return res.status(validation.status).json({ error: validation.error });
  }

  const result = completeSaleTransaction({
    ...(parsed.data as any),
    businessId: req.authUser!.businessId,
    branchId: req.authUser!.branchId,
    cashier: req.authUser!.fullName,
    userId: req.authUser!.id,
  });
  res.status(result.deduplicated ? 200 : 201).json(result);
});

app.post('/api/sync/push', requireAuth, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    queuedSales: z.array(CompleteSaleSchema).min(1).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz senkronizasyon paketi' });

  for (const s of parsed.data.queuedSales) {
    const validation = validateSaleBusinessRules(s, req.authUser!);
    if (!validation.ok) {
      return res.status(validation.status).json({ error: validation.error });
    }
  }

  const db = getDb();
  const syncedIds: string[] = [];
  let deduplicatedCount = 0;

  for (const s of parsed.data.queuedSales) {
    const r = completeSaleTransaction({
      ...(s as any),
      businessId: req.authUser!.businessId,
      branchId: req.authUser!.branchId,
      cashier: req.authUser!.fullName,
      userId: req.authUser!.id,
    });
    if (r.deduplicated) deduplicatedCount++;
    syncedIds.push(r.sale.id);
    if (s.idempotencyKey) {
      db.prepare(
        `INSERT OR IGNORE INTO offline_sync_log (id, business_id, idempotency_key, entity_type, status, detail, synced_at)
         VALUES (?, ?, ?, 'sale', 'synced', ?, ?)`
      ).run(`sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, req.authUser!.businessId, s.idempotencyKey, r.sale.receiptNo, Date.now());
    }
  }
  res.json({ ok: true, syncedCount: syncedIds.length, deduplicatedCount, syncedIds });
});

app.get('/api/sync/logs', requireAuth, (req: AuthenticatedRequest, res) => {
  const logs = getDb()
    .prepare('SELECT * FROM offline_sync_log WHERE business_id = ? ORDER BY synced_at DESC LIMIT 100')
    .all(req.authUser!.businessId);
  res.json(logs);
});

// Tokenized Payment Records & Verified Webhooks (PCI-DSS Safe)
app.get('/api/payments/transactions', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM payment_transactions WHERE business_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/payments/tokenize-record', requireAuth, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    saleId: z.string().max(80).optional(),
    provider: z.enum(['iyzico', 'paytr', 'pos_terminal', 'other']),
    externalTxId: z.string().min(3).max(120),
    paymentToken: z.string().min(6).max(160),
    maskedCard: z.string().regex(/^[0-9*X -]{6,25}$/).optional(),
    amount: z.number().finite().positive(),
    currency: z.string().max(8).default('TRY'),
    status: z.enum(['authorized', 'captured', 'refunded', 'void']).default('captured'),
    idempotencyKey: z.string().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz tokenize ödeme verisi' });

  const db = getDb();
  if (parsed.data.saleId) {
    const ownedSale = db
      .prepare('SELECT id FROM sales WHERE id = ? AND business_id = ?')
      .get(parsed.data.saleId, req.authUser!.businessId);
    if (!ownedSale) {
      return res.status(403).json({ error: 'Belirtilen satış kaydı bu işletmeye ait değil.' });
    }
  }
  if (parsed.data.idempotencyKey) {
    const existing = db
      .prepare('SELECT * FROM payment_transactions WHERE idempotency_key = ? AND business_id = ?')
      .get(parsed.data.idempotencyKey, req.authUser!.businessId);
    if (existing) return res.json({ ok: true, deduplicated: true, transaction: existing });
  }

  const now = Date.now();
  const id = `ptx-${now}-${crypto.randomBytes(3).toString('hex')}`;
  db.prepare(
    `INSERT INTO payment_transactions (
      id, business_id, sale_id, provider, external_tx_id, payment_token,
      masked_card, amount, currency, status, idempotency_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.authUser!.businessId,
    parsed.data.saleId || null,
    parsed.data.provider,
    parsed.data.externalTxId,
    parsed.data.paymentToken,
    parsed.data.maskedCard || null,
    parsed.data.amount,
    parsed.data.currency,
    parsed.data.status,
    parsed.data.idempotencyKey || null,
    now
  );

  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'PAYMENT_TOKEN_RECORDED',
    entityType: 'payment',
    entityId: id,
    details: { provider: parsed.data.provider, amount: parsed.data.amount, maskedCard: parsed.data.maskedCard || null },
  });

  res.status(201).json({ ok: true, id });
});

app.post('/api/payments/webhook/:provider', (req, res) => {
  const secret = process.env.WEBHOOK_SIGNING_SECRET;
  if (!secret || secret.length < 16) {
    return res.status(503).json({ error: 'Ödeme webhook gizli anahtarı (WEBHOOK_SIGNING_SECRET) sunucuda yapılandırılmamış.' });
  }

  const signature = String(req.headers['x-webhook-signature'] || '');
  const tsHeader = Number(req.headers['x-webhook-timestamp'] || 0);
  const rawBody = JSON.stringify(req.body || {});
  const sigCheck = verifyWebhookHmac({
    rawBody,
    signature,
    timestampMs: tsHeader,
    secret,
  });
  if (!sigCheck.ok) {
    return res.status(401).json({ error: sigCheck.reason || 'Webhook imzası doğrulanamadı.' });
  }

  const schema = z.object({
    eventId: z.string().min(4).max(120),
    eventType: z.string().min(2).max(80),
    tenantId: z.string().max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz webhook olay yükü' });

  const targetTenant = parsed.data.tenantId?.trim() || 'biz-default';
  const tenantInfo = resolveTenantInfo(targetTenant);
  if (!tenantInfo) return res.status(404).json({ error: 'Kiracı bulunamadı' });

  return runWithTenantContext({ tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath }, () => {
    const db = getDb();
    const seen = db.prepare('SELECT event_id FROM webhook_events WHERE event_id = ?').get(parsed.data.eventId);
    if (seen) {
      return res.json({ ok: true, deduplicated: true });
    }
    db.prepare(
      'INSERT INTO webhook_events (event_id, business_id, provider, event_type, signature_valid, received_at) VALUES (?, ?, ?, ?, 1, ?)'
    ).run(parsed.data.eventId, tenantInfo.tenantId, req.params.provider, parsed.data.eventType, Date.now());
    writeAuditLog({
      businessId: tenantInfo.tenantId,
      action: 'WEBHOOK_VERIFIED',
      entityType: 'webhook',
      entityId: parsed.data.eventId,
      details: { provider: req.params.provider, eventType: parsed.data.eventType },
    });
    return res.status(201).json({ ok: true, deduplicated: false });
  });
});

app.get('/api/z-reports', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(listZReportsFromDb(req.authUser!.businessId));
});

app.post('/api/z-reports', requireAuth, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const zSchema = z.object({
    id: z.string().min(1).max(80),
    reportNumber: z.number().int().positive(),
    startTime: z.number(),
    endTime: z.number(),
    totalSalesCount: z.number().int().nonnegative(),
    grossSales: z.number(),
    discountTotal: z.number(),
    netSales: z.number(),
    vatBreakdown: z.array(z.object({ rate: z.number(), base: z.number(), tax: z.number() })),
    cashTotal: z.number(),
    cardTotal: z.number(),
    creditTotal: z.number(),
    cancelledCount: z.number().int().nonnegative(),
    cancelledTotal: z.number(),
    cashInDrawerExpected: z.number(),
    cashInDrawerCounted: z.number().optional(),
    discrepancy: z.number().optional(),
    startingFloat: z.number().optional(),
    cashInTotal: z.number().optional(),
    cashOutTotal: z.number().optional(),
    cashier: z.string().min(1).max(100),
    createdAt: z.number(),
  });
  const parsed = zSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz Z raporu verisi' });
  saveZReportToDb(req.authUser!.businessId, parsed.data);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'Z_REPORT_CLOSED',
    entityType: 'z_report',
    entityId: parsed.data.id,
  });
  res.status(201).json({ ok: true });
});

app.get('/api/customers', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM customers WHERE business_id = ? ORDER BY name ASC')
    .all(req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/customers', requireAuth, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    id: z.string().optional(),
    name: z.string().min(2).max(120),
    phone: z.string().max(40).default(''),
    address: z.string().max(200).optional(),
    creditLimit: z.number().nonnegative().default(1500),
    notes: z.string().max(240).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz müşteri bilgisi' });
  const now = Date.now();
  const id = parsed.data.id || `c-${now}-${crypto.randomBytes(2).toString('hex')}`;
  const db = getDb();
  const existingCustomerOwner = db
    .prepare('SELECT business_id FROM customers WHERE id = ?')
    .get(id) as { business_id: string } | undefined;
  if (existingCustomerOwner && existingCustomerOwner.business_id !== req.authUser!.businessId) {
    return res.status(403).json({ error: 'Bu müşteri kimliği başka bir işletmeye ait.' });
  }
  db.prepare(
      `INSERT INTO customers (id, business_id, name, phone, address, balance, credit_limit, loyalty_points, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, phone = excluded.phone, address = excluded.address, credit_limit = excluded.credit_limit, notes = excluded.notes, updated_at = excluded.updated_at`
    )
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.phone, parsed.data.address || '', parsed.data.creditLimit, parsed.data.notes || '', now, now);
  res.status(201).json({ ok: true, id });
});

app.post('/api/customers/:id/payment', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ amount: z.number().finite().positive(), note: z.string().max(160).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçerli tahsilat tutarı girin' });

  const db = getDb();
  const cust = db
    .prepare('SELECT id, balance FROM customers WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId) as { id: string; balance: number } | undefined;
  if (!cust) return res.status(404).json({ error: 'Müşteri bulunamadı' });

  const now = Date.now();
  const nextBalance = Number((cust.balance - parsed.data.amount).toFixed(2));
  runInTransaction(() => {
    db.prepare('UPDATE customers SET balance = ?, updated_at = ? WHERE id = ?').run(nextBalance, now, cust.id);
    db.prepare(
      `INSERT INTO customer_transactions (id, business_id, customer_id, tx_type, amount, balance_after, note, created_at)
       VALUES (?, ?, ?, 'payment', ?, ?, ?, ?)`
    ).run(`ctx-${now}-${crypto.randomBytes(3).toString('hex')}`, req.authUser!.businessId, cust.id, -parsed.data.amount, nextBalance, parsed.data.note || 'Cari Tahsilat', now);
  });
  res.json({ ok: true, nextBalance });
});

app.get('/api/cash-movements', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM cash_movements WHERE business_id = ? ORDER BY created_at DESC LIMIT 200')
    .all(req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/cash-movements', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    type: z.enum(['cash_in', 'cash_out']),
    amount: z.number().finite().positive(),
    reason: z.string().min(1).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kasa hareketi' });

  const now = Date.now();
  const id = `cm-${now}-${crypto.randomBytes(3).toString('hex')}`;
  getDb()
    .prepare(
      `INSERT INTO cash_movements (id, business_id, type, amount, reason, cashier, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, req.authUser!.businessId, parsed.data.type, parsed.data.amount, parsed.data.reason, req.authUser!.fullName, now);
  res.status(201).json({ ok: true, id });
});

app.get('/api/shifts', requireAuth, (req: AuthenticatedRequest, res) => {
  const shifts = getDb()
    .prepare('SELECT * FROM cash_shifts WHERE business_id = ? ORDER BY opened_at DESC LIMIT 30')
    .all(req.authUser!.businessId);
  res.json(shifts);
});

app.post('/api/shifts/open', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ openingFloat: z.number().nonnegative().default(0) });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kasa açılış tutarı' });

  const db = getDb();
  const openShift = db
    .prepare("SELECT id FROM cash_shifts WHERE business_id = ? AND status = 'open'")
    .get(req.authUser!.businessId);
  if (openShift) return res.status(409).json({ error: 'Zaten açık bir vardiya bulunuyor.' });

  const now = Date.now();
  const id = `sh-${now}`;
  db.prepare(
    `INSERT INTO cash_shifts (id, business_id, branch_id, cashier_id, cashier_name, opening_float, status, opened_at)
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`
  ).run(id, req.authUser!.businessId, req.authUser!.branchId || 'br-main', req.authUser!.id, req.authUser!.fullName, parsed.data.openingFloat, now);
  res.status(201).json({ ok: true, id });
});

app.post('/api/shifts/close', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ closingCounted: z.number().nonnegative() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kasa sayım tutarı' });

  const db = getDb();
  const active = db
    .prepare("SELECT * FROM cash_shifts WHERE business_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
    .get(req.authUser!.businessId) as any;
  if (!active) return res.status(404).json({ error: 'Açık vardiya bulunamadı.' });

  const cashSales = db
    .prepare(
      `SELECT COALESCE(SUM(sp.amount), 0) as total
       FROM sale_payments sp
       JOIN sales s ON s.id = sp.sale_id
       WHERE s.shift_id = ? AND sp.method = 'cash'`
    )
    .get(active.id) as { total: number };
  const expected = Number((active.opening_float + (cashSales?.total || 0)).toFixed(2));
  const discrepancy = Number((parsed.data.closingCounted - expected).toFixed(2));

  db.prepare(
    `UPDATE cash_shifts SET status = 'closed', closing_counted = ?, expected_cash = ?, discrepancy = ?, closed_at = ? WHERE id = ?`
  ).run(parsed.data.closingCounted, expected, discrepancy, Date.now(), active.id);
  res.json({ ok: true, expected, discrepancy });
});

// ============================================================================
// 4. WAREHOUSES, SUPPLIERS, PURCHASE ORDERS, CAMPAIGNS, BRANCHES, E-INVOICE, WEBHOOKS
// ============================================================================
app.get('/api/warehouses', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const warehouses = db
    .prepare('SELECT * FROM warehouses WHERE business_id = ? ORDER BY is_default DESC, name ASC')
    .all(req.authUser!.businessId);
  const stocks = db
    .prepare(
      `SELECT ws.*, w.name as warehouse_name, p.name as product_name, p.barcode
       FROM warehouse_stocks ws
       JOIN warehouses w ON w.id = ws.warehouse_id
       JOIN products p ON p.id = ws.product_id
       WHERE w.business_id = ?`
    )
    .all(req.authUser!.businessId);
  const movements = db
    .prepare(
      `SELECT sm.*, p.name as product_name
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       WHERE sm.business_id = ? ORDER BY sm.created_at DESC LIMIT 80`
    )
    .all(req.authUser!.businessId);
  res.json({ warehouses, stocks, movements });
});

app.post('/api/warehouses', requireAuth, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ name: z.string().min(2).max(80), code: z.string().min(2).max(20) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz depo bilgisi' });
  const id = `wh-${Date.now()}`;
  getDb()
    .prepare('INSERT INTO warehouses (id, business_id, branch_id, name, code, is_default, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
    .run(id, req.authUser!.businessId, req.authUser!.branchId || 'br-main', parsed.data.name, parsed.data.code, Date.now());
  res.status(201).json({ ok: true, id });
});

app.post('/api/warehouses/transfer', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    fromWarehouseId: z.string().min(1),
    toWarehouseId: z.string().min(1),
    productId: z.string().min(1),
    quantity: z.number().positive(),
    note: z.string().max(200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || parsed.data.fromWarehouseId === parsed.data.toWarehouseId) {
    return res.status(400).json({ error: 'Geçersiz depo transfer parametresi' });
  }
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const fromWh = db.prepare('SELECT id FROM warehouses WHERE id = ? AND business_id = ?').get(parsed.data.fromWarehouseId, bizId);
  const toWh = db.prepare('SELECT id FROM warehouses WHERE id = ? AND business_id = ?').get(parsed.data.toWarehouseId, bizId);
  const ownedProd = db.prepare('SELECT id FROM products WHERE id = ? AND business_id = ?').get(parsed.data.productId, bizId);
  if (!fromWh || !toWh || !ownedProd) {
    return res.status(403).json({ error: 'Kaynak depo, hedef depo veya ürün bu işletmeye ait değil.' });
  }
  const now = Date.now();
  runInTransaction(() => {
    const src = db
      .prepare('SELECT quantity FROM warehouse_stocks WHERE warehouse_id = ? AND product_id = ?')
      .get(parsed.data.fromWarehouseId, parsed.data.productId) as { quantity: number } | undefined;
    if (!src || src.quantity < parsed.data.quantity) {
      throw new Error('Kaynak depoda yeterli stok bulunmuyor.');
    }
    db.prepare('UPDATE warehouse_stocks SET quantity = ROUND(quantity - ?, 3), updated_at = ? WHERE warehouse_id = ? AND product_id = ?').run(
      parsed.data.quantity,
      now,
      parsed.data.fromWarehouseId,
      parsed.data.productId
    );
    db.prepare(
      `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = ROUND(quantity + ?, 3), updated_at = excluded.updated_at`
    ).run(parsed.data.toWarehouseId, parsed.data.productId, parsed.data.quantity, now, parsed.data.quantity);
    db.prepare(
      `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, note, user_id, created_at)
       VALUES (?, ?, ?, ?, 'transfer_out', ?, ?, ?, ?)`
    ).run(`mov-${now}-1`, req.authUser!.businessId, parsed.data.fromWarehouseId, parsed.data.productId, -parsed.data.quantity, parsed.data.note || 'Depo Transferi', req.authUser!.id, now);
    db.prepare(
      `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, note, user_id, created_at)
       VALUES (?, ?, ?, ?, 'transfer_in', ?, ?, ?, ?)`
    ).run(`mov-${now}-2`, req.authUser!.businessId, parsed.data.toWarehouseId, parsed.data.productId, parsed.data.quantity, parsed.data.note || 'Depo Transferi', req.authUser!.id, now);
  });
  res.json({ ok: true });
});

app.post('/api/warehouses/adjust', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    productId: z.string().min(1),
    type: z.enum(['count_adjust', 'waste']),
    quantityDelta: z.number(),
    note: z.string().min(2).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz sayım/fire kaydı' });

  const db = getDb();
  const ownedProd = db
    .prepare('SELECT id FROM products WHERE id = ? AND business_id = ?')
    .get(parsed.data.productId, req.authUser!.businessId);
  if (!ownedProd) {
    return res.status(404).json({ error: 'Ürün bu işletmede bulunamadı.' });
  }
  const now = Date.now();
  const delta = parsed.data.type === 'waste' ? -Math.abs(parsed.data.quantityDelta) : parsed.data.quantityDelta;
  runInTransaction(() => {
    db.prepare('UPDATE products SET stock = ROUND(stock + ?, 3), updated_at = ? WHERE id = ? AND business_id = ?').run(
      delta,
      now,
      parsed.data.productId,
      req.authUser!.businessId
    );
    db.prepare(
      `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, note, user_id, created_at)
       VALUES (?, ?, 'wh-main', ?, ?, ?, ?, ?, ?)`
    ).run(`mov-${now}-${crypto.randomBytes(2).toString('hex')}`, req.authUser!.businessId, parsed.data.productId, parsed.data.type, delta, parsed.data.note, req.authUser!.id, now);
  });
  res.json({ ok: true });
});

app.get('/api/suppliers', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const suppliers = db.prepare('SELECT * FROM suppliers WHERE business_id = ? ORDER BY name ASC').all(req.authUser!.businessId);
  const purchaseOrders = db
    .prepare(
      `SELECT po.*, s.name as supplier_name
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.business_id = ? ORDER BY po.created_at DESC LIMIT 50`
    )
    .all(req.authUser!.businessId);
  res.json({ suppliers, purchaseOrders });
});

app.post('/api/suppliers', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    contactName: z.string().max(80).optional(),
    phone: z.string().max(40).optional(),
    taxNumber: z.string().max(30).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz tedarikçi' });
  const id = `sup-${Date.now()}`;
  getDb()
    .prepare('INSERT INTO suppliers (id, business_id, name, contact_name, phone, tax_number, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.contactName || '', parsed.data.phone || '', parsed.data.taxNumber || '', Date.now());
  res.status(201).json({ ok: true, id });
});

app.post('/api/purchase-orders', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    supplierId: z.string().min(1),
    items: z.array(z.object({ productId: z.string(), quantity: z.number().positive(), unitCost: z.number().nonnegative() })).min(1),
    notes: z.string().max(240).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz satın alma siparişi' });
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const supOwned = db.prepare('SELECT id FROM suppliers WHERE id = ? AND business_id = ?').get(parsed.data.supplierId, bizId);
  if (!supOwned) {
    return res.status(403).json({ error: 'Seçilen tedarikçi bu işletmeye ait değil.' });
  }
  for (const item of parsed.data.items) {
    const prodOwned = db.prepare('SELECT id FROM products WHERE id = ? AND business_id = ?').get(item.productId, bizId);
    if (!prodOwned) {
      return res.status(403).json({ error: 'Sipariş kalemlerinden biri bu işletmeye ait değil.' });
    }
  }
  const now = Date.now();
  const id = `po-${now}`;
  const orderNo = `PO-${String(now).slice(-6)}`;
  const totalAmount = Number(parsed.data.items.reduce((acc, i) => acc + i.quantity * i.unitCost, 0).toFixed(2));

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO purchase_orders (id, business_id, supplier_id, order_no, status, total_amount, notes, created_at)
       VALUES (?, ?, ?, ?, 'ordered', ?, ?, ?)`
    ).run(id, req.authUser!.businessId, parsed.data.supplierId, orderNo, totalAmount, parsed.data.notes || '', now);
    const insItem = db.prepare(
      'INSERT INTO purchase_order_items (id, po_id, product_id, quantity, unit_cost, line_total) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const item of parsed.data.items) {
      insItem.run(`poi-${now}-${Math.random().toString(36).slice(2, 6)}`, id, item.productId, item.quantity, item.unitCost, item.quantity * item.unitCost);
    }
  });
  res.status(201).json({ ok: true, id, orderNo });
});

app.post('/api/purchase-orders/:id/receive', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const po = db
    .prepare('SELECT * FROM purchase_orders WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId) as any;
  if (!po) return res.status(404).json({ error: 'Sipariş bulunamadı' });
  if (po.status === 'received') return res.status(409).json({ error: 'Bu sipariş zaten mal kabul yapılmış.' });

  const items = db.prepare('SELECT * FROM purchase_order_items WHERE po_id = ?').all(po.id) as any[];
  const now = Date.now();

  runInTransaction(() => {
    db.prepare("UPDATE purchase_orders SET status = 'received', received_at = ? WHERE id = ?").run(now, po.id);
    for (const it of items) {
      db.prepare('UPDATE products SET stock = ROUND(stock + ?, 3), cost_price = ?, updated_at = ? WHERE id = ? AND business_id = ?').run(
        it.quantity,
        it.unit_cost,
        now,
        it.product_id,
        req.authUser!.businessId
      );
      db.prepare(
        `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at) VALUES ('wh-main', ?, ?, ?)
         ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = ROUND(quantity + ?, 3), updated_at = excluded.updated_at`
      ).run(it.product_id, it.quantity, now, it.quantity);
      db.prepare(
        `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, reference_id, note, user_id, created_at)
         VALUES (?, ?, 'wh-main', ?, 'purchase', ?, ?, ?, ?, ?)`
      ).run(`mov-${now}-${Math.random().toString(36).slice(2, 6)}`, req.authUser!.businessId, it.product_id, it.quantity, po.id, `Mal Kabul ${po.order_no}`, req.authUser!.id, now);
    }
  });
  res.json({ ok: true });
});

app.get('/api/campaigns', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM campaigns WHERE business_id = ? ORDER BY created_at DESC').all(req.authUser!.businessId));
});

app.post('/api/campaigns', requireAuth, requirePermission((u) => u.permissions.canEditPrice || u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    campaignType: z.enum(['percent_discount', 'buy_x_pay_y', 'category_discount', 'fixed_bundle']),
    targetCategory: z.string().max(80).optional(),
    discountPercent: z.number().min(0).max(90).default(10),
    minMarginPercent: z.number().min(0).max(80).default(10),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kampanya bilgisi' });
  const id = `cmp-${Date.now()}`;
  getDb()
    .prepare(
      `INSERT INTO campaigns (id, business_id, name, campaign_type, target_category, discount_percent, min_margin_percent, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.campaignType, parsed.data.targetCategory || 'KARMA', parsed.data.discountPercent, parsed.data.minMarginPercent, Date.now());
  res.status(201).json({ ok: true, id });
});

app.get('/api/branches', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM branches WHERE business_id = ? ORDER BY is_main DESC, name ASC').all(req.authUser!.businessId));
});

app.post('/api/branches', requireAuth, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ name: z.string().min(2).max(100), code: z.string().min(2).max(20), address: z.string().max(200).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz şube bilgisi' });
  const id = `br-${Date.now()}`;
  getDb()
    .prepare('INSERT INTO branches (id, business_id, name, code, address, is_main, is_active, created_at) VALUES (?, ?, ?, ?, ?, 0, 1, ?)')
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.code, parsed.data.address || '', Date.now());
  res.status(201).json({ ok: true, id });
});

app.get('/api/einvoice/queue', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM einvoice_queue WHERE business_id = ? ORDER BY created_at DESC LIMIT 80').all(req.authUser!.businessId));
});

app.post('/api/einvoice/queue', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    saleId: z.string().optional(),
    docType: z.enum(['e_fatura', 'e_arsiv']).default('e_arsiv'),
    recipientTitle: z.string().min(2).max(120),
    recipientVkn: z.string().max(20).optional(),
    grandTotal: z.number().nonnegative(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz belge taslağı' });
  if (parsed.data.saleId) {
    const ownedSale = getDb()
      .prepare('SELECT id FROM sales WHERE id = ? AND business_id = ?')
      .get(parsed.data.saleId, req.authUser!.businessId);
    if (!ownedSale) {
      return res.status(403).json({ error: 'Belirtilen satış kaydı bu işletmeye ait değil.' });
    }
  }
  const id = `einv-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  getDb()
    .prepare(
      `INSERT INTO einvoice_queue (id, business_id, sale_id, doc_type, recipient_title, recipient_vkn, grand_total, status, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft_pending_integrator', 'Entegratör API bağlantısı yapılandırılana kadar taslak kuyruğunda tutulur (GİB onayı simüle edilmez).', ?)`
    )
    .run(id, req.authUser!.businessId, parsed.data.saleId || null, parsed.data.docType, parsed.data.recipientTitle, parsed.data.recipientVkn || null, parsed.data.grandTotal, Date.now());
  res.status(201).json({ ok: true, id });
});

app.get('/api/webhooks', requireAuth, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM webhooks WHERE business_id = ? ORDER BY created_at DESC').all(req.authUser!.businessId));
});

app.post('/api/webhooks', requireAuth, requirePermission((u) => u.permissions.canAccessSettings), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ name: z.string().min(2).max(80), targetUrl: z.string().url(), eventType: z.string().min(2).max(60) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz webhook verisi' });
  const sec = await validateScraperSourceUrl(parsed.data.targetUrl);
  if (!sec.safe || sec.isBuiltinFeed) return res.status(400).json({ error: 'Güvenli HTTPS webhook URL gereklidir.' });
  const id = `whk-${Date.now()}`;
  getDb()
    .prepare('INSERT INTO webhooks (id, business_id, name, target_url, event_type, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.targetUrl, parsed.data.eventType, Date.now());
  res.status(201).json({ ok: true, id });
});

app.get('/api/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM notifications WHERE business_id = ? ORDER BY created_at DESC LIMIT 60').all(req.authUser!.businessId));
});

app.post('/api/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
  getDb().prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND business_id = ?').run(req.params.id, req.authUser!.businessId);
  res.json({ ok: true });
});

app.get('/api/audit-logs', requireAuth, requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canApproveRefundVoid), (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM audit_logs WHERE business_id = ? ORDER BY created_at DESC LIMIT 200').all(req.authUser!.businessId));
});

// ============================================================================
// 5. AI BUSINESS ASSISTANT & IMAGE UPLOAD / SELECTION API
// ============================================================================
app.post('/api/ai/assistant', requireAuth, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ question: z.string().min(2).max(600) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçerli bir soru girin.' });
  const result = await askBusinessAssistant(parsed.data.question, req.authUser!.businessId);
  res.json(result);
});

app.post('/api/assistant/chat', async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    question: z.string().min(1).max(600),
    currentScreen: z.string().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Lütfen sorunuzu yazın.' });
  const result = await askPosAssistantChat({
    question: parsed.data.question,
    businessId: req.authUser?.businessId || 'biz-default',
    currentScreen: parsed.data.currentScreen,
    isAuthenticated: Boolean(req.authUser),
  });
  res.json(result);
});

app.post('/api/assistant/tts', async (req, res) => {
  const schema = z.object({
    text: z.string().min(1).max(320),
    voiceName: z.string().max(32).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Seslendirilecek metin geçersiz.' });
  const audioRes = await synthesizeAssistantVoice(parsed.data.text, parsed.data.voiceName || 'Kore');
  if (!audioRes.ok) {
    const { statusCode, ...payload } = audioRes;
    return res.status(statusCode || 502).json(payload);
  }
  res.json(audioRes);
});

app.get('/api/images/product/:productId', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare(
      `SELECT pi.* FROM product_images pi
       JOIN products p ON p.id = pi.product_id
       WHERE pi.product_id = ? AND p.business_id = ?
       ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.created_at DESC`
    )
    .all(req.params.productId, req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/images/upload', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    productId: z.string().min(1).max(80),
    base64DataUrl: z.string().min(30).max(5_500_000),
    setAsPrimary: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz görsel yükleme isteği' });
  try {
    const out = uploadManualProductImage({
      productId: parsed.data.productId,
      base64DataUrl: parsed.data.base64DataUrl,
      setAsPrimary: parsed.data.setAsPrimary,
      approvedBy: req.authUser!.username,
      businessId: req.authUser!.businessId,
    });
    res.status(201).json({ ok: true, ...out });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Görsel yüklenemedi' });
  }
});

app.post('/api/images/select-primary', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ productId: z.string().min(1), imageId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz görsel seçimi' });
  const r = selectPrimaryProductImage(
    parsed.data.productId,
    parsed.data.imageId,
    req.authUser!.username,
    req.authUser!.businessId
  );
  if (!r.ok) return res.status(404).json({ error: 'Görsel veya ürün bulunamadı' });
  res.json(r);
});

// ============================================================================
// 6. DATABASE BACKUPS, ENCRYPTED ARCHIVES, SECURITY OVERVIEW & KVKK
// ============================================================================
app.get('/api/backups', requireAuth, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  res.json(listDatabaseBackups(req.authUser!.businessId));
});

app.post('/api/backups/create', requireAuth, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  try {
    const backup = createDatabaseBackup('manual', req.authUser!.businessId);
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'DB_BACKUP_CREATED',
      entityType: 'database',
      details: { filename: backup.filename, sizeBytes: backup.sizeBytes },
    });
    res.json({ ok: true, backup });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Yedekleme hatası' });
  }
});

app.post('/api/backups/create-encrypted', requireAuth, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  try {
    const backup = createEncryptedDatabaseBackup('secure', req.authUser!.businessId);
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'DB_ENCRYPTED_BACKUP_CREATED',
      entityType: 'database',
      details: { filename: backup.filename, sizeBytes: backup.sizeBytes, sha256: backup.sha256 },
    });
    res.json({ ok: true, backup });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Şifreli yedekleme hatası' });
  }
});

app.post('/api/backups/verify', requireAuth, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ filename: z.string().min(3).max(120) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz dosya adı' });
  try {
    res.json(verifyDatabaseBackup(parsed.data.filename, req.authUser!.businessId));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Doğrulama başarısız' });
  }
});

app.post('/api/backups/restore', requireAuth, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ filename: z.string().min(3).max(120) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz dosya adı' });
  try {
    const result = restoreDatabaseBackup(parsed.data.filename, req.authUser!.businessId);
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'DB_BACKUP_RESTORED',
      entityType: 'database',
      severity: 'warning',
      details: result,
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Geri yükleme başarısız' });
  }
});

app.get('/api/security/overview', requireAuth, (req: AuthenticatedRequest, res) => {
  const tenantId = req.authUser!.businessId;
  const backups = listDatabaseBackups(tenantId);
  const encryptedCount = backups.filter((b) => b.encrypted).length;
  const auditChain = verifyAuditHashChain(tenantId);
  res.json({
    tenantId,
    isolatedDatabase: isValidIsolatedTenantId(tenantId),
    registeredTenantsCount: listRegisteredTenants().length,
    mfaEnabled: Boolean(req.authUser!.mfaEnabled),
    sessionVersion: req.authUser!.sessionVersion || 1,
    auditChain,
    totalBackupsCount: backups.length,
    encryptedBackupsCount: encryptedCount,
    webhookSecretConfigured: Boolean(process.env.WEBHOOK_SIGNING_SECRET && process.env.WEBHOOK_SIGNING_SECRET.length >= 16),
    encryptionKeyConfigured: Boolean(process.env.MASTER_ENCRYPTION_KEY && process.env.MASTER_ENCRYPTION_KEY.length >= 16),
    pciZeroCardStorage: true,
    operationalNotices: [
      'Üretim ortamında HTTPS/TLS sonlandırma (Reverse Proxy / Sertifika) ve kalıcı MASTER_ENCRYPTION_KEY / SESSION_SECRET ortam değişkenleri zorunludur.',
      'Ödeme entegrasyonlarında yalnızca ödeme sağlayıcı tokenizasyonu ve HMAC webhook doğrulaması desteklenir; ham kart verisi reddedilir.',
    ],
  });
});

app.post('/api/security/audit-verify', requireAuth, requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canApproveRefundVoid), (req: AuthenticatedRequest, res) => {
  const result = verifyAuditHashChain(req.authUser!.businessId);
  res.json(result);
});

app.get('/api/security/kvkk/export/:customerId', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const customer = db
    .prepare('SELECT id, name, phone, address, balance, credit_limit, loyalty_points, notes, created_at FROM customers WHERE id = ? AND business_id = ?')
    .get(req.params.customerId, req.authUser!.businessId) as any;
  if (!customer) return res.status(404).json({ error: 'Müşteri kaydı bulunamadı.' });
  const transactions = db
    .prepare('SELECT id, tx_type, amount, balance_after, note, sale_id, created_at FROM customer_transactions WHERE customer_id = ? AND business_id = ? ORDER BY created_at DESC')
    .all(customer.id, req.authUser!.businessId);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'KVKK_DATA_EXPORTED',
    entityType: 'customer',
    entityId: customer.id,
  });
  res.json({ exportedAt: Date.now(), customer, transactions });
});

app.post('/api/security/kvkk/anonymize/:customerId', requireAuth, requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const customer = db
    .prepare('SELECT id, name FROM customers WHERE id = ? AND business_id = ?')
    .get(req.params.customerId, req.authUser!.businessId) as any;
  if (!customer) return res.status(404).json({ error: 'Müşteri kaydı bulunamadı.' });
  const anonName = `Anonim Müşteri #${customer.id.slice(-4).toUpperCase()}`;
  db.prepare(
    `UPDATE customers SET name = ?, phone = NULL, address = NULL, notes = 'KVKK kapsamında anonimleştirildi', updated_at = ? WHERE id = ? AND business_id = ?`
  ).run(anonName, Date.now(), customer.id, req.authUser!.businessId);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'KVKK_CUSTOMER_ANONYMIZED',
    entityType: 'customer',
    entityId: customer.id,
    severity: 'warning',
  });
  res.json({ ok: true, anonymizedName: anonName });
});

// ============================================================================
// 7. UNIVERSAL HARDWARE BRIDGE, AUTO-SCAN & DRIVER INSTALLER API
// ============================================================================
function hardwareConfigStorageKey(businessId: string, logicalKey: string): string {
  return businessId === 'biz-default' ? logicalKey : `${businessId}:${logicalKey}`;
}

function getHardwareConfigsForBusiness(businessId: string): Record<string, Record<string, unknown>> {
  const rows = getDb()
    .prepare('SELECT key, config_json FROM hardware_configs WHERE business_id = ?')
    .all(businessId) as { key: string; config_json: string }[];
  const result: Record<string, Record<string, unknown>> = {};
  const prefix = `${businessId}:`;
  for (const r of rows) {
    const logicalKey = r.key.startsWith(prefix) ? r.key.slice(prefix.length) : r.key;
    try {
      result[logicalKey] = JSON.parse(r.config_json);
    } catch {
      // ignore
    }
  }
  return result;
}

function listInstalledHardwareDevices(businessId: string) {
  const rows = getDb()
    .prepare(
      `SELECT id, business_id, device_id, category, brand, model, protocol, connection_type,
              port_or_address, tcp_port, baud_rate, usb_vid, usb_pid, driver_package,
              driver_version, detection_source, connection_status, is_default, installed_at, updated_at
       FROM hardware_devices
       WHERE business_id = ?
       ORDER BY updated_at DESC`
    )
    .all(businessId) as any[];

  return rows.map((r) => ({
    id: r.id,
    businessId: r.business_id,
    deviceId: r.device_id,
    category: r.category,
    brand: r.brand,
    model: r.model,
    protocol: r.protocol,
    connectionType: r.connection_type,
    portOrAddress: r.port_or_address,
    tcpPort: r.tcp_port,
    baudRate: r.baud_rate,
    usbVid: r.usb_vid,
    usbPid: r.usb_pid,
    driverPackage: r.driver_package,
    driverVersion: r.driver_version,
    detectionSource: r.detection_source,
    connectionStatus: r.connection_status,
    isDefault: Boolean(r.is_default),
    installedAt: r.installed_at,
    updatedAt: r.updated_at,
  }));
}

app.get('/api/hardware/catalog', (_req, res) => {
  res.json({
    protocols: HARDWARE_PROTOCOLS,
    usbVendors: USB_VENDOR_MAP,
    models: MARKET_HARDWARE_CATALOG,
  });
});

app.get('/api/hardware/devices', (req: AuthenticatedRequest, res) => {
  const businessId = req.authUser?.businessId || getActiveTenantId();
  res.json({
    devices: listInstalledHardwareDevices(businessId),
  });
});

app.delete('/api/hardware/devices/:id', requireAuth, (req: AuthenticatedRequest, res) => {
  const businessId = req.authUser!.businessId;
  const info = getDb()
    .prepare('DELETE FROM hardware_devices WHERE id = ? AND business_id = ?')
    .run(String(req.params.id), businessId);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Donanım kaydı bulunamadı.' });
  }
  writeAuditLog({
    businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'HARDWARE_DEVICE_REMOVED',
    entityType: 'hardware',
    entityId: String(req.params.id),
  });
  res.json({ ok: true });
});

app.get('/api/hardware/config', (req: AuthenticatedRequest, res) => {
  const businessId = req.authUser?.businessId || getActiveTenantId();
  res.json(getHardwareConfigsForBusiness(businessId));
});

app.post('/api/hardware/config', requireAuth, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    key: z.enum(['scale', 'printer', 'okc', 'scanner', 'drawer', 'vfd']),
    config: z.record(z.string(), z.unknown()),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz donanım yapılandırması' });

  const businessId = req.authUser!.businessId;
  const storageKey = hardwareConfigStorageKey(businessId, parsed.data.key);
  getDb()
    .prepare(
      `INSERT INTO hardware_configs (key, business_id, config_json, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET business_id = excluded.business_id, config_json = excluded.config_json, updated_at = excluded.updated_at`
    )
    .run(storageKey, businessId, JSON.stringify(parsed.data.config), Date.now());
  res.json({ ok: true });
});

app.post('/api/hardware/scan', requireAuth, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    browserDevices: z
      .array(
        z.object({
          source: z.enum(['browser_serial', 'browser_usb', 'browser_hid']),
          portPath: z.string().max(120).optional(),
          usbVendorId: z.string().max(16).optional(),
          usbProductId: z.string().max(16).optional(),
          manufacturer: z.string().max(120).optional(),
          productName: z.string().max(120).optional(),
        })
      )
      .max(32)
      .optional(),
    lanTargets: z
      .array(
        z.object({
          ipAddress: z.string().min(1).max(120),
          tcpPort: z.number().int().min(1).max(65535),
        })
      )
      .max(16)
      .optional(),
  });

  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz donanım tarama parametreleri' });
  }

  const hostEntries = scanHostSerialAndUsbPorts();

  const browserEntries = (parsed.data.browserDevices || []).map((dev, idx) => {
    const vid = normalizeHexId(dev.usbVendorId);
    const pid = normalizeHexId(dev.usbProductId);
    const match = matchHardwareByDescriptors({
      usbVendorId: vid,
      usbProductId: pid,
      manufacturer: dev.manufacturer,
      productName: dev.productName,
      portPath: dev.portPath,
    });
    const recommended = match.matchedModels[0];
    return {
      id: `${dev.source}:${vid || '0000'}:${pid || '0000'}:${idx}`,
      detectionSource: (dev.source === 'browser_serial' ? 'browser_serial' : 'browser_usb') as
        | 'browser_serial'
        | 'browser_usb',
      connectionType: dev.source === 'browser_hid' ? 'webusb_hid' : 'usb_serial',
      portOrAddress: dev.portPath || (vid ? `USB ${vid}:${pid || '0000'}` : 'Tarayıcı USB/HID'),
      baudRate:
        match.vendorDescriptor?.suggestedBaudRate || recommended?.defaultBaudRate || 9600,
      usbVendorId: vid,
      usbProductId: pid,
      manufacturer: dev.manufacturer || match.vendorDescriptor?.vendorName,
      productName: dev.productName || match.vendorDescriptor?.chipsetOrBrand,
      chipsetLabel: match.vendorDescriptor?.chipsetOrBrand,
      confidence: Math.max(match.confidence, 50),
      reason: match.reason,
      recommendedModel: recommended,
      candidateModels: match.matchedModels,
      isLiveReachable: true,
    };
  });

  const lanEntries =
    parsed.data.lanTargets && parsed.data.lanTargets.length > 0
      ? await probeLanHardwarePorts(parsed.data.lanTargets)
      : [];

  const merged = [...browserEntries, ...hostEntries, ...lanEntries];

  res.json({
    ok: true,
    scannedAt: Date.now(),
    osPlatform: process.platform,
    hostPortsCount: hostEntries.length,
    browserDevicesCount: browserEntries.length,
    lanTargetsProbed: parsed.data.lanTargets?.length || 0,
    candidates: merged,
  });
});

const HardwareInstallItemSchema = z.object({
  modelId: z.string().max(120).optional(),
  category: z.enum(['okc_pos', 'scale', 'printer', 'scanner', 'drawer', 'vfd', 'kds', 'rfid_msr']),
  brand: z.string().min(1).max(80),
  model: z.string().min(1).max(120),
  protocol: z.string().min(1).max(60),
  connectionType: z.string().min(1).max(60),
  portOrAddress: z.string().min(1).max(120),
  tcpPort: z.number().int().min(1).max(65535).optional(),
  baudRate: z.number().int().min(300).max(921600).optional(),
  usbVid: z.string().max(16).optional(),
  usbPid: z.string().max(16).optional(),
  driverPackage: z.string().max(120).optional(),
  driverVersion: z.string().max(32).optional(),
  detectionSource: z
    .enum(['auto_scan', 'browser_usb', 'browser_serial', 'lan_probe', 'catalog_profile'])
    .optional(),
  connectionStatus: z.enum(['live_verified', 'driver_ready', 'offline']).optional(),
});

function persistHardwareInstallBatch(
  businessId: string,
  items: z.infer<typeof HardwareInstallItemSchema>[],
  auditMeta: { userId: string; username: string; action: string }
) {
  const db = getDb();
  const now = Date.now();

  runInTransaction(() => {
    const existingConfigs = getHardwareConfigsForBusiness(businessId);

    for (const item of items) {
      if (item.connectionType === 'ethernet_tcp' && isBlockedInternalHardwareHost(item.portOrAddress)) {
        throw new Error('Engellenmiş ağ adresi için donanım kurulumu yapılamaz.');
      }

      const catalogModel =
        (item.modelId && MARKET_HARDWARE_CATALOG.find((m) => m.id === item.modelId)) ||
        MARKET_HARDWARE_CATALOG.find(
          (m) =>
            m.category === item.category &&
            m.brand.toLowerCase() === item.brand.toLowerCase()
        );

      const driverPackage =
        item.driverPackage ||
        catalogModel?.driverPackageName ||
        `TG-Driver-${item.brand.replace(/[^a-zA-Z0-9]/g, '')}`;
      const driverVersion = item.driverVersion || catalogModel?.driverVersion || '1.0.0';
      const stableDeviceId =
        item.modelId ||
        `${item.category}-${item.brand}-${item.model}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
      const status =
        item.connectionStatus ||
        (item.detectionSource && item.detectionSource !== 'catalog_profile'
          ? 'live_verified'
          : 'driver_ready');

      const driverConfig = catalogModel
        ? buildDriverConfigForModel(catalogModel, {
            portOrAddress: item.portOrAddress,
            tcpPort: item.tcpPort,
            baudRate: item.baudRate,
            protocol: item.protocol as any,
          })
        : null;

      db.prepare('UPDATE hardware_devices SET is_default = 0 WHERE business_id = ? AND category = ?').run(
        businessId,
        item.category
      );

      const existingRow = db
        .prepare('SELECT id FROM hardware_devices WHERE business_id = ? AND device_id = ? AND port_or_address = ?')
        .get(businessId, stableDeviceId, item.portOrAddress) as { id: string } | undefined;

      const rowId = existingRow?.id || `hw-${crypto.randomUUID().slice(0, 10)}`;

      if (existingRow) {
        db.prepare(
          `UPDATE hardware_devices SET
             brand = ?, model = ?, protocol = ?, connection_type = ?, tcp_port = ?, baud_rate = ?,
             usb_vid = ?, usb_pid = ?, driver_package = ?, driver_version = ?, driver_profile_json = ?,
             detection_source = ?, connection_status = ?, is_default = 1, updated_at = ?
           WHERE id = ?`
        ).run(
          item.brand,
          item.model,
          item.protocol,
          item.connectionType,
          item.tcpPort || null,
          item.baudRate || null,
          normalizeHexId(item.usbVid) || null,
          normalizeHexId(item.usbPid) || null,
          driverPackage,
          driverVersion,
          JSON.stringify(driverConfig?.configPatch || {}),
          item.detectionSource || 'catalog_profile',
          status,
          now,
          rowId
        );
      } else {
        db.prepare(
          `INSERT INTO hardware_devices (
             id, business_id, device_id, category, brand, model, protocol, connection_type,
             port_or_address, tcp_port, baud_rate, usb_vid, usb_pid, driver_package,
             driver_version, driver_profile_json, detection_source, connection_status,
             is_default, installed_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        ).run(
          rowId,
          businessId,
          stableDeviceId,
          item.category,
          item.brand,
          item.model,
          item.protocol,
          item.connectionType,
          item.portOrAddress,
          item.tcpPort || null,
          item.baudRate || null,
          normalizeHexId(item.usbVid) || null,
          normalizeHexId(item.usbPid) || null,
          driverPackage,
          driverVersion,
          JSON.stringify(driverConfig?.configPatch || {}),
          item.detectionSource || 'catalog_profile',
          status,
          now,
          now
        );
      }

      if (driverConfig) {
        const mergedCfg = {
          ...(existingConfigs[driverConfig.configKey] || {}),
          ...driverConfig.configPatch,
        };
        existingConfigs[driverConfig.configKey] = mergedCfg;
        const storageKey = hardwareConfigStorageKey(businessId, driverConfig.configKey);
        db.prepare(
          `INSERT INTO hardware_configs (key, business_id, config_json, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET business_id = excluded.business_id, config_json = excluded.config_json, updated_at = excluded.updated_at`
        ).run(storageKey, businessId, JSON.stringify(mergedCfg), now);
      }
    }
  });

  writeAuditLog({
    businessId,
    userId: auditMeta.userId,
    username: auditMeta.username,
    action: auditMeta.action,
    entityType: 'hardware',
    details: {
      count: items.length,
      models: items.map((d) => `${d.brand} ${d.model} (${d.connectionType})`),
    },
  });

  return {
    installedCount: items.length,
    devices: listInstalledHardwareDevices(businessId),
    configs: getHardwareConfigsForBusiness(businessId),
  };
}

app.post('/api/hardware/auto-install', requireAuth, (req: AuthenticatedRequest, res) => {
  const payloadSchema = z.object({
    devices: z.array(HardwareInstallItemSchema).min(1).max(20),
  });

  const parsed = payloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz sürücü kurulum verisi' });
  }

  const persisted = persistHardwareInstallBatch(req.authUser!.businessId, parsed.data.devices, {
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'HARDWARE_AUTO_INSTALLED',
  });

  res.json({ ok: true, ...persisted });
});

app.post('/api/hardware/ai-auto-setup', requireAuth, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    browserDevices: z
      .array(
        z.object({
          source: z.enum(['browser_serial', 'browser_usb', 'browser_hid']),
          portPath: z.string().max(120).optional(),
          usbVendorId: z.string().max(16).optional(),
          usbProductId: z.string().max(16).optional(),
          manufacturer: z.string().max(120).optional(),
          productName: z.string().max(120).optional(),
        })
      )
      .max(32)
      .optional(),
    lanTargets: z
      .array(
        z.object({
          ipAddress: z.string().min(1).max(120),
          tcpPort: z.number().int().min(1).max(65535),
        })
      )
      .max(16)
      .optional(),
    includeSectorBaselineIfEmpty: z.boolean().default(true),
  });

  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz AI donanım kurulum parametreleri' });
  }

  const businessId = req.authUser!.businessId;
  const profile = getBusinessProfile(businessId);
  const hostEntries = scanHostSerialAndUsbPorts();
  const browserEntries = (parsed.data.browserDevices || []).map((dev, idx) => {
    const vid = normalizeHexId(dev.usbVendorId);
    const pid = normalizeHexId(dev.usbProductId);
    const match = matchHardwareByDescriptors({
      usbVendorId: vid,
      usbProductId: pid,
      manufacturer: dev.manufacturer,
      productName: dev.productName,
      portPath: dev.portPath,
    });
    const recommended = match.matchedModels[0];
    return {
      id: `${dev.source}:${vid || '0000'}:${pid || '0000'}:${idx}`,
      detectionSource: (dev.source === 'browser_serial' ? 'browser_serial' : 'browser_usb') as
        | 'browser_serial'
        | 'browser_usb',
      connectionType: dev.source === 'browser_hid' ? 'webusb_hid' : 'usb_serial',
      portOrAddress: dev.portPath || (vid ? `USB ${vid}:${pid || '0000'}` : 'Tarayıcı USB/HID'),
      baudRate:
        match.vendorDescriptor?.suggestedBaudRate || recommended?.defaultBaudRate || 9600,
      usbVendorId: vid,
      usbProductId: pid,
      manufacturer: dev.manufacturer || match.vendorDescriptor?.vendorName,
      productName: dev.productName || match.vendorDescriptor?.chipsetOrBrand,
      chipsetLabel: match.vendorDescriptor?.chipsetOrBrand,
      confidence: Math.max(match.confidence, 50),
      reason: match.reason,
      recommendedModel: recommended,
      candidateModels: match.matchedModels,
      isLiveReachable: true,
    };
  });

  const lanEntries =
    parsed.data.lanTargets && parsed.data.lanTargets.length > 0
      ? await probeLanHardwarePorts(parsed.data.lanTargets)
      : [];

  const allCandidates = [...browserEntries, ...hostEntries, ...lanEntries];
  const aiPlan = await planAiHardwareSetup({
    scannedCandidates: allCandidates,
    businessSector: profile.primarySector || 'market',
    existingConfigs: getHardwareConfigsForBusiness(businessId),
    includeSectorBaselineIfEmpty: parsed.data.includeSectorBaselineIfEmpty,
  });

  const installItems = aiPlan.plannedInstalls.map((p) => ({
    modelId: p.model.id,
    category: p.model.category,
    brand: p.model.brand,
    model: p.model.model,
    protocol: p.model.defaultProtocol,
    connectionType: p.connectionType,
    portOrAddress: p.portOrAddress,
    tcpPort: p.tcpPort,
    baudRate: p.baudRate,
    usbVid: p.usbVendorId,
    usbPid: p.usbProductId,
    driverPackage: p.model.driverPackageName,
    driverVersion: p.model.driverVersion,
    detectionSource: p.detectionSource,
    connectionStatus: p.connectionStatus,
  }));

  const persisted =
    installItems.length > 0
      ? persistHardwareInstallBatch(businessId, installItems, {
          userId: req.authUser!.id,
          username: req.authUser!.username,
          action: 'HARDWARE_AI_AUTO_SETUP',
        })
      : {
          installedCount: 0,
          devices: listInstalledHardwareDevices(businessId),
          configs: getHardwareConfigsForBusiness(businessId),
        };

  res.json({
    ok: true,
    aiEngineUsed: aiPlan.aiEngineUsed,
    summary: aiPlan.summary,
    osPlatform: process.platform,
    hostPortsCount: hostEntries.length,
    browserDevicesCount: browserEntries.length,
    lanTargetsProbed: parsed.data.lanTargets?.length || 0,
    candidates: allCandidates,
    ...persisted,
  });
});

app.post('/api/hardware/okc/test-tcp', requireAuth, async (req, res) => {
  const schema = z.object({
    ipAddress: z.string().min(1).max(120),
    tcpPort: z.number().int().min(1).max(65535).default(5000),
    brand: z.string().max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || isBlockedInternalHardwareHost(parsed.data.ipAddress)) {
    return res.status(400).json({ success: false, error: 'Geçersiz veya engellenmiş ÖKC ağ adresi' });
  }
  const result = await testOkcGmp3TcpHandshake(parsed.data);
  res.json(result);
});

app.post('/api/hardware/scale/test-tcp', requireAuth, async (req, res) => {
  const schema = z.object({
    ipAddress: z.string().min(1).max(120),
    tcpPort: z.number().int().min(1).max(65535),
    protocol: z.enum(['CAS', 'TEM', 'DIKOMSAN', 'DESIS', 'METTLER_TOLEDO', 'AVERY_BERKEL', 'CUSTOM']).default('CAS'),
    pollCommand: z.string().max(32).optional(),
    customRegex: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || isBlockedInternalHardwareHost(parsed.data.ipAddress)) {
    return res.status(400).json({ success: false, error: 'Geçersiz veya engellenmiş TCP terazi adresi' });
  }
  const result = await pollScaleOverTcp(parsed.data);
  res.json(result);
});

app.post('/api/hardware/printer/send-tcp', requireAuth, async (req, res) => {
  const schema = z.object({
    ipAddress: z.string().min(1).max(120),
    tcpPort: z.number().int().min(1).max(65535).default(9100),
    receiptText: z.string().max(12000).optional(),
    openDrawer: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || isBlockedInternalHardwareHost(parsed.data.ipAddress)) {
    return res.status(400).json({ success: false, error: 'Geçersiz veya engellenmiş yazıcı adresi' });
  }
  const result = await sendEscPosOverTcp(parsed.data);
  res.json(result);
});

// ============================================================================
// 8. TG SMART SCRAPER MANAGEMENT API (Authenticated + Tenant-Scoped)
// ============================================================================
app.get('/api/scraper/overview', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const totalProducts = (db.prepare("SELECT COUNT(*) as c FROM products WHERE status = 'active' AND business_id = ?").get(bizId) as any).c;
  const scrapedProducts = (db.prepare("SELECT COUNT(*) as c FROM products WHERE id LIKE 'p-scr-%' AND business_id = ?").get(bizId) as any).c;
  const totalSources = (db.prepare('SELECT COUNT(*) as c FROM product_sources WHERE business_id = ?').get(bizId) as any).c;
  const activeSources = (db.prepare('SELECT COUNT(*) as c FROM product_sources WHERE is_active = 1 AND business_id = ?').get(bizId) as any).c;
  const quarantinePending = (
    db.prepare(
      `SELECT COUNT(*) as c FROM product_quarantine pq
       LEFT JOIN product_sources ps ON ps.id = pq.source_id
       LEFT JOIN scraper_jobs j ON j.id = pq.job_id
       WHERE pq.status = 'pending' AND (ps.business_id = ? OR j.business_id = ?)`
    ).get(bizId, bizId) as any
  ).c;
  const totalMatches = (
    db.prepare(
      `SELECT COUNT(*) as c FROM product_matches pm
       LEFT JOIN product_sources ps ON ps.id = pm.source_id
       LEFT JOIN scraper_jobs j ON j.id = pm.job_id
       WHERE ps.business_id = ? OR j.business_id = ?`
    ).get(bizId, bizId) as any
  ).c;
  const totalImages = (
    db.prepare(
      `SELECT COUNT(*) as c FROM product_images pi
       JOIN products p ON p.id = pi.product_id
       WHERE p.business_id = ?`
    ).get(bizId) as any
  ).c;
  const totalPrices = (
    db.prepare(
      `SELECT COUNT(*) as c FROM supplier_prices sp
       JOIN products p ON p.id = sp.product_id
       WHERE p.business_id = ?`
    ).get(bizId) as any
  ).c;
  const jobs = db.prepare('SELECT * FROM scraper_jobs WHERE business_id = ? ORDER BY created_at DESC LIMIT 8').all(bizId);
  const logs = db
    .prepare(
      `SELECT l.* FROM scraper_logs l
       LEFT JOIN product_sources ps ON ps.id = l.source_id
       LEFT JOIN scraper_jobs j ON j.id = l.job_id
       WHERE ps.business_id = ? OR j.business_id = ?
       ORDER BY l.created_at DESC LIMIT 15`
    )
    .all(bizId, bizId);

  const recentMatches = db
    .prepare(
      `SELECT pm.*, ps.name as source_name
       FROM product_matches pm
       LEFT JOIN product_sources ps ON ps.id = pm.source_id
       LEFT JOIN scraper_jobs j ON j.id = pm.job_id
       WHERE ps.business_id = ? OR j.business_id = ?
       ORDER BY pm.created_at DESC LIMIT 30`
    )
    .all(bizId, bizId);

  res.json({
    metrics: {
      totalProducts,
      scrapedProducts,
      totalSources,
      activeSources,
      quarantinePending,
      totalMatches,
      totalImages,
      totalPrices,
    },
    jobs,
    logs,
    recentMatches,
    settings: scraperJobQueue.getAutomationSettings(),
  });
});

app.get('/api/scraper/sources', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json(
    getDb()
      .prepare('SELECT * FROM product_sources WHERE business_id = ? ORDER BY created_at ASC')
      .all(req.authUser!.businessId)
  );
});

app.post('/api/scraper/sources', requireAuth, requirePermission((u) => u.permissions.canRunScraper), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    baseUrl: z.string().url().max(400),
    sectorKey: z.string().max(60).default('market'),
    sourceType: z.enum([
      'market_chain',
      'local_market',
      'supermarket_web',
      'ecommerce',
      'wholesaler',
      'manufacturer',
      'feed_service',
    ]),
    adapterKind: z.enum(['rest_json', 'graphql', 'xml', 'csv', 'json_feed', 'schema_html']),
    rateLimitRpm: z.number().int().min(1).max(300).default(30),
    timeoutMs: z.number().int().min(1000).max(30000).default(8000),
    permissionStatus: z.enum(['permitted', 'partner_feed', 'pending_review', 'blocked']).default('permitted'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kaynak bilgisi' });

  const urlSec = await validateScraperSourceUrl(parsed.data.baseUrl);
  if (!urlSec.safe) return res.status(400).json({ error: urlSec.error || 'Güvensiz kaynak URL reddedildi' });

  const id = `src-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const now = Date.now();
  getDb()
    .prepare(
      `INSERT INTO product_sources (
        id, business_id, sector_key, name, base_url, source_type, adapter_kind, rate_limit_rpm, timeout_ms,
        retry_limit, permission_status, is_active, robots_respected, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 2, ?, 1, 1, ?, ?)`
    )
    .run(
      id,
      req.authUser!.businessId,
      parsed.data.sectorKey,
      parsed.data.name,
      parsed.data.baseUrl,
      parsed.data.sourceType,
      parsed.data.adapterKind,
      parsed.data.rateLimitRpm,
      parsed.data.timeoutMs,
      parsed.data.permissionStatus,
      now,
      now
    );

  res.status(201).json({ ok: true, id });
});

app.patch('/api/scraper/sources/:id/toggle', requireAuth, requirePermission((u) => u.permissions.canRunScraper), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const row = db
    .prepare('SELECT id, is_active FROM product_sources WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId) as any;
  if (!row) return res.status(404).json({ error: 'Kaynak bulunamadı' });
  const next = row.is_active ? 0 : 1;
  db.prepare('UPDATE product_sources SET is_active = ?, updated_at = ? WHERE id = ?').run(next, Date.now(), row.id);
  res.json({ ok: true, isActive: Boolean(next) });
});

app.post('/api/scraper/scan', requireAuth, requirePermission((u) => u.permissions.canRunScraper), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    sourceId: z.string().optional(),
    triggerType: z.enum(['manual', 'scheduled', 'price_sync']).default('manual'),
    waitForCompletion: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz tarama isteği' });

  if (parsed.data.sourceId) {
    const ownedSource = getDb()
      .prepare('SELECT id FROM product_sources WHERE id = ? AND business_id = ?')
      .get(parsed.data.sourceId, req.authUser!.businessId);
    if (!ownedSource) {
      return res.status(404).json({ error: 'Tarama kaynağı bu işletmede bulunamadı.' });
    }
  }

  const result = await scraperJobQueue.enqueueSourceScan({
    ...parsed.data,
    businessId: req.authUser!.businessId,
  });
  res.json({ ok: true, jobIds: result.jobIds });
});

app.get('/api/scraper/jobs', requireAuth, (req: AuthenticatedRequest, res) => {
  const jobs = getDb()
    .prepare(
      `SELECT j.*, s.name as source_name, s.adapter_kind
       FROM scraper_jobs j
       LEFT JOIN product_sources s ON s.id = j.source_id
       WHERE j.business_id = ?
       ORDER BY j.created_at DESC LIMIT 50`
    )
    .all(req.authUser!.businessId);
  res.json(jobs);
});

app.post('/api/scraper/jobs/:id/:action', requireAuth, requirePermission((u) => u.permissions.canRunScraper), (req: AuthenticatedRequest, res) => {
  const { id, action } = req.params;
  const ownedJob = getDb()
    .prepare('SELECT id, source_id FROM scraper_jobs WHERE id = ? AND business_id = ?')
    .get(id, req.authUser!.businessId) as { id: string; source_id: string | null } | undefined;
  if (!ownedJob) return res.status(404).json({ error: 'İş bulunamadı' });

  if (action === 'pause') return res.json({ ok: scraperJobQueue.pauseJob(id) });
  if (action === 'resume') return res.json({ ok: scraperJobQueue.resumeJob(id) });
  if (action === 'cancel') return res.json({ ok: scraperJobQueue.cancelJob(id) });
  if (action === 'retry') {
    if (!ownedJob.source_id) return res.status(404).json({ error: 'Kaynak bulunamadı' });
    scraperJobQueue.enqueueSourceScan({
      sourceId: ownedJob.source_id,
      businessId: req.authUser!.businessId,
      triggerType: 'manual',
    }).then((r) => {
      res.json({ ok: true, jobIds: r.jobIds });
    });
    return;
  }
  return res.status(400).json({ error: 'Geçersiz işlem' });
});

app.post('/api/scraper/recognize-test', requireAuth, async (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(200),
    brand: z.string().max(80).optional(),
    barcode: z.string().max(40).optional(),
    weightText: z.string().max(40).optional(),
    categoryHint: z.string().max(80).optional(),
    webPrice: z.number().finite().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz test verisi' });

  const decision = await evaluateProductRecognition(
    {
      sourceProductId: `test-${Date.now()}`,
      sourceUrl: 'https://feeds.local-catalog/test',
      title: parsed.data.title,
      brand: parsed.data.brand,
      barcode: parsed.data.barcode,
      weightText: parsed.data.weightText,
      categoryHint: parsed.data.categoryHint,
      webPrice: parsed.data.webPrice ?? 25,
    },
    scraperJobQueue.getAutomationSettings()
  );
  res.json(decision);
});

app.get('/api/scraper/barcodes', requireAuth, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare(
      `SELECT pb.*, p.name as product_name, p.category_name, p.price
       FROM product_barcodes pb
       JOIN products p ON p.id = pb.product_id
       WHERE p.business_id = ?
       ORDER BY pb.created_at DESC LIMIT 200`
    )
    .all(req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/scraper/barcodes/validate', (req, res) => {
  const schema = z.object({ barcode: z.string().max(40) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Barkod gerekli' });
  res.json(validateAndNormalizeBarcode(parsed.data.barcode));
});

app.get('/api/scraper/categories', requireAuth, (req: AuthenticatedRequest, res) => {
  const bizId = req.authUser!.businessId;
  const rows = getDb()
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_name = c.pos_category_key AND p.business_id = ?) as product_count
       FROM product_categories c
       WHERE c.business_id = ?
       ORDER BY c.name ASC`
    )
    .all(bizId, bizId);
  res.json(rows);
});

app.post('/api/scraper/categories/resolve', (req, res) => {
  const schema = z.object({ title: z.string().min(1).max(200), categoryHint: z.string().max(80).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ürün başlığı gerekli' });
  res.json(resolveCategoryForProduct(parsed.data));
});

app.get('/api/scraper/prices', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const prices = db
    .prepare(
      `SELECT sp.*, p.name as product_name, p.barcode, p.price as current_pos_price,
              p.cost_price as current_pos_cost, ps.name as source_name
       FROM supplier_prices sp
       JOIN products p ON p.id = sp.product_id
       LEFT JOIN product_sources ps ON ps.id = sp.source_id
       WHERE p.business_id = ?
       ORDER BY sp.last_checked_at DESC LIMIT 150`
    )
    .all(bizId);

  const history = db
    .prepare(
      `SELECT ph.*, p.name as product_name
       FROM price_history ph
       JOIN products p ON p.id = ph.product_id
       WHERE p.business_id = ?
       ORDER BY ph.recorded_at DESC LIMIT 80`
    )
    .all(bizId);

  res.json({ prices, history });
});

app.get('/api/scraper/images', requireAuth, (req: AuthenticatedRequest, res) => {
  const images = getDb()
    .prepare(
      `SELECT pi.*, p.name as product_name, p.barcode
       FROM product_images pi
       JOIN products p ON p.id = pi.product_id
       WHERE p.business_id = ?
       ORDER BY pi.is_primary DESC, pi.created_at DESC LIMIT 200`
    )
    .all(req.authUser!.businessId);
  res.json(images);
});

app.get('/api/scraper/imports', requireAuth, (req: AuthenticatedRequest, res) => {
  const bizId = req.authUser!.businessId;
  const rows = getDb()
    .prepare(
      `SELECT pm.*, ps.name as source_name, p.name as pos_product_name, p.price as pos_price, p.category_name
       FROM product_matches pm
       LEFT JOIN product_sources ps ON ps.id = pm.source_id
       LEFT JOIN scraper_jobs j ON j.id = pm.job_id
       LEFT JOIN products p ON p.id = pm.matched_product_id
       WHERE ps.business_id = ? OR j.business_id = ? OR p.business_id = ?
       ORDER BY pm.created_at DESC LIMIT 150`
    )
    .all(bizId, bizId, bizId);
  res.json(rows);
});

app.get('/api/scraper/quarantine', requireAuth, (req: AuthenticatedRequest, res) => {
  const bizId = req.authUser!.businessId;
  const rows = getDb()
    .prepare(
      `SELECT pq.*, ps.name as source_name, sp.name as suggested_product_name
       FROM product_quarantine pq
       LEFT JOIN product_sources ps ON ps.id = pq.source_id
       LEFT JOIN scraper_jobs j ON j.id = pq.job_id
       LEFT JOIN products sp ON sp.id = pq.suggested_product_id
       WHERE ps.business_id = ? OR j.business_id = ? OR sp.business_id = ?
       ORDER BY CASE WHEN pq.status = 'pending' THEN 0 ELSE 1 END, pq.created_at DESC LIMIT 100`
    )
    .all(bizId, bizId, bizId);
  res.json(rows);
});

app.post('/api/scraper/quarantine/:id/:decision', requireAuth, requirePermission((u) => u.permissions.canRunScraper), (req: AuthenticatedRequest, res) => {
  const { id, decision } = req.params;
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const q = db
    .prepare(
      `SELECT pq.* FROM product_quarantine pq
       LEFT JOIN product_sources ps ON ps.id = pq.source_id
       LEFT JOIN scraper_jobs j ON j.id = pq.job_id
       WHERE pq.id = ? AND (ps.business_id = ? OR j.business_id = ?)`
    )
    .get(id, bizId, bizId) as any;
  if (!q) return res.status(404).json({ error: 'Karantina kaydı bulunamadı' });

  const now = Date.now();
  if (decision === 'reject') {
    db.prepare("UPDATE product_quarantine SET status = 'rejected', resolved_at = ? WHERE id = ?").run(now, id);
    return res.json({ ok: true, status: 'rejected' });
  }

  if (decision === 'approve') {
    const raw = JSON.parse(q.raw_payload_json || '{}');
    const newId = `p-scr-man-${now}`;
    const cat = resolveCategoryForProduct({ title: raw.title || q.raw_title, categoryHint: raw.categoryHint });
    const salePrice = Number(raw.recommendedPrice || raw.webPrice || raw.competitorPrice || 10);

    runInTransaction(() => {
      db.prepare(
        `INSERT INTO products (
          id, business_id, barcode, name, normalized_name, brand, category_name, unit,
          price, cost_price, vat_rate, stock, min_stock_alert, is_weighable, favorite,
          emoji, image, status, confidence_score, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'piece', ?, ?, ?, 10, 5, 0, 1, NULL, ?, 'active', ?, ?, ?)`
      ).run(
        newId,
        bizId,
        q.raw_barcode || `MAN-${newId.slice(-6)}`,
        raw.title || q.raw_title,
        normalizeTurkishText(raw.title || q.raw_title),
        raw.brand || null,
        cat.posCategoryName,
        salePrice,
        Number(raw.supplierCostPrice || salePrice * 0.72),
        raw.vatRate || 10,
        raw.imageUrl || null,
        q.confidence_score,
        now,
        now
      );

      db.prepare("UPDATE product_quarantine SET status = 'approved', resolved_at = ? WHERE id = ?").run(now, id);
    });

    return res.json({ ok: true, status: 'approved', productId: newId });
  }

  return res.status(400).json({ error: 'Geçersiz karantina kararı' });
});

app.get('/api/scraper/logs', requireAuth, (req: AuthenticatedRequest, res) => {
  const bizId = req.authUser!.businessId;
  const logs = getDb()
    .prepare(
      `SELECT l.*, ps.name as source_name
       FROM scraper_logs l
       LEFT JOIN product_sources ps ON ps.id = l.source_id
       LEFT JOIN scraper_jobs j ON j.id = l.job_id
       WHERE ps.business_id = ? OR j.business_id = ?
       ORDER BY l.created_at DESC LIMIT 200`
    )
    .all(bizId, bizId);
  res.json(logs);
});

app.get('/api/scraper/performance', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const sourceStats = db
    .prepare(
      `SELECT id, name, sector_key, adapter_kind, is_active, success_count, error_count, last_scan_at
       FROM product_sources WHERE business_id = ?`
    )
    .all(bizId);
  const jobStats = db
    .prepare(
      `SELECT status, COUNT(*) as count, SUM(imported_count) as imported, SUM(updated_count) as updated, SUM(quarantined_count) as quarantined
       FROM scraper_jobs WHERE business_id = ? GROUP BY status`
    )
    .all(bizId);

  res.json({
    sourceStats,
    jobStats,
    backups: listDatabaseBackups(bizId),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    uptimeSec: Math.round(process.uptime()),
  });
});

app.post('/api/scraper/backup', requireAuth, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  try {
    const backup = createDatabaseBackup('scraper', req.authUser!.businessId);
    res.json({ ok: true, backup });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Yedekleme hatası' });
  }
});

app.get('/api/scraper/settings', requireAuth, (_req, res) => {
  res.json(scraperJobQueue.getAutomationSettings());
});

app.put('/api/scraper/settings', requireAuth, requirePermission((u) => u.permissions.canRunScraper), (req, res) => {
  const schema = z.object({
    autoImportMinConfidence: z.number().min(80).max(100),
    extraCheckMinConfidence: z.number().min(60).max(97),
    autoPriceSyncEnabled: z.boolean(),
    scheduledScanIntervalMin: z.number().int().min(5).max(1440),
    autoUpdateExistingStock: z.boolean(),
    autoUpdatePosSalePrice: z.boolean(),
    allowAutoCreateRootCategory: z.boolean(),
    requireBarcodeValidation: z.boolean(),
    enableGeminiAiVerification: z.boolean(),
    maxConcurrentJobs: z.number().int().min(1).max(6),
  });
  const parsed = schema.safeParse({ ...DEFAULT_AUTOMATION_SETTINGS, ...req.body });
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz otomasyon ayarları' });

  getDb()
    .prepare(
      `INSERT INTO automation_settings (key, value_json, updated_at) VALUES ('global', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .run(JSON.stringify(parsed.data), Date.now());

  scraperJobQueue.startScheduler(parsed.data.scheduledScanIntervalMin * 60 * 1000);
  res.json({ ok: true, settings: parsed.data });
});

// ============================================================================
// 9. VITE DEV MIDDLEWARE / PRODUCTION STATIC MOUNT & SANITIZED ERROR HANDLER
// ============================================================================
async function startServer() {
  if (NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[TG-POS ERROR]', redactSensitiveData({ message: err?.message, code: err?.code }));
    if (res.headersSent) return;
    res.status(500).json({ error: 'İşlem sırasında beklenmeyen bir sunucu hatası oluştu.' });
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TG POS Ultra-Smart Platform running on http://0.0.0.0:${PORT} (${NODE_ENV})`);
  });
}

if (process.env.TG_POS_SKIP_LISTEN !== '1') {
  startServer();
}
