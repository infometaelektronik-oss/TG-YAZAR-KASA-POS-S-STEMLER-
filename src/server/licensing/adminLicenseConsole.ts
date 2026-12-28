import crypto from 'node:crypto';
import { getDb, runInTransaction, runWithTenantContext } from '../db/connection.ts';
import { hashPassword, verifyPassword } from '../auth/authMiddleware.ts';
import { buildOtpAuthUri, decryptForTenant, encryptForTenant, generateTotpSecret, verifyTotpToken } from '../security/cryptoEngine.ts';
import { getRegistryDb, isValidIsolatedTenantId, resolveTenantInfo } from '../security/tenantManager.ts';
import {
  getMachineFingerprint,
  hashLicenseKey,
  maskLicenseKey,
  normalizeLicenseKey,
  type LicenseStatus,
} from './licenseService.ts';
import type { LicensePlan } from './licenseCatalog.ts';
import type { DatabaseSync } from '../db/sqliteAdapter.ts';

export type ManagedUserRole = 'admin' | 'branch_manager' | 'cashier' | 'warehouse' | 'accounting';
const VALID_USER_ROLES = new Set<ManagedUserRole>(['admin', 'branch_manager', 'cashier', 'warehouse', 'accounting']);

export interface LicenseAccountInput {
  username?: string;
  fullName?: string;
  password?: string;
  businessName?: string;
  role?: ManagedUserRole;
  isActive?: boolean;
  unlockAccount?: boolean;
}

export function resolveTenantIdByLicenseKey(rawKey: string, mainDb: DatabaseSync = getDb()): string | null {
  try {
    const keyHash = hashLicenseKey(rawKey);
    const lic = mainDb
      .prepare('SELECT bound_business_id FROM licenses WHERE key_hash = ? LIMIT 1')
      .get(keyHash) as { bound_business_id?: string | null } | undefined;
    if (lic?.bound_business_id && isValidIsolatedTenantId(lic.bound_business_id)) {
      const info = resolveTenantInfo(lic.bound_business_id);
      if (info) return info.tenantId;
    }

    const reg = getRegistryDb();
    const row = reg
      .prepare("SELECT tenant_id FROM tenants WHERE license_key_hash = ? AND status = 'active' LIMIT 1")
      .get(keyHash) as { tenant_id?: string } | undefined;
    if (row?.tenant_id && isValidIsolatedTenantId(row.tenant_id)) {
      const info = resolveTenantInfo(row.tenant_id);
      if (info) return info.tenantId;
    }
  } catch {
    // ignore registry lookup failure
  }
  return null;
}

const EPHEMERAL_ADMIN_TOKEN_SECRET = crypto.randomBytes(32).toString('hex');

function normalizeAdminUsername(raw: string, asciiFold = false): string {
  const tr = String(raw || '').trim().toLocaleLowerCase('tr-TR').normalize('NFC');
  if (!asciiFold) return tr;
  return tr
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function getAdminSigningSecret(): string {
  const envSec = process.env.SESSION_SECRET || process.env.ADMIN_PANEL_PASSCODE;
  if (envSec && envSec.length >= 16) return `admin-console:${envSec}`;
  return EPHEMERAL_ADMIN_TOKEN_SECRET;
}

export interface AdminConsoleTokenPayload {
  scope: 'admin_panel';
  adminId: string;
  username: string;
  sessionVersion: number;
  exp: number;
}

export function signAdminConsoleToken(payload: Omit<AdminConsoleTokenPayload, 'scope'>): string {
  const full: AdminConsoleTokenPayload = {
    scope: 'admin_panel',
    ...payload,
  };
  const body = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getAdminSigningSecret()).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyAdminConsoleToken(token: string): AdminConsoleTokenPayload | null {
  try {
    const [body, sig] = String(token || '').split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', getAdminSigningSecret()).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as AdminConsoleTokenPayload;
    if (decoded.scope !== 'admin_panel' || !decoded.adminId || Date.now() > decoded.exp) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function getAdminConsoleStatus(db: DatabaseSync = getDb()): {
  authMode: 'env' | 'db';
  needsSetup: boolean;
  totpEnabled: boolean;
  configuredUsername?: string;
} {
  const row = db
    .prepare('SELECT id, username, totp_enabled FROM admin_panel_credentials ORDER BY created_at ASC LIMIT 1')
    .get() as { id: string; username: string; totp_enabled: number } | undefined;

  if (row) {
    return {
      authMode: 'db',
      needsSetup: false,
      totpEnabled: Boolean(row.totp_enabled),
      configuredUsername: row.username,
    };
  }

  const envPass = process.env.ADMIN_PANEL_PASSCODE?.trim();
  const envUser = (process.env.ADMIN_PANEL_USER || 'admin').trim();
  if (envPass && envPass.length >= 8) {
    return {
      authMode: 'env',
      needsSetup: false,
      totpEnabled: false,
      configuredUsername: envUser,
    };
  }

  return {
    authMode: 'db',
    needsSetup: true,
    totpEnabled: false,
  };
}

export function bootstrapAdminConsole(
  options: { username: string; passcode: string; enableTotp?: boolean },
  db: DatabaseSync = getDb()
): {
  ok: true;
  token: string;
  username: string;
  totpSecret?: string;
  otpAuthUri?: string;
} | { ok: false; status: number; error: string } {
  const existing = db.prepare('SELECT COUNT(*) as c FROM admin_panel_credentials').get() as { c: number };
  if ((existing?.c || 0) > 0) {
    return { ok: false, status: 409, error: 'Yönetici konsolu hesabı zaten kurulmuş.' };
  }

  const envPass = process.env.ADMIN_PANEL_PASSCODE?.trim();
  if (envPass && envPass.length >= 8) {
    return { ok: false, status: 409, error: 'Sunucu ortam değişkeni (ADMIN_PANEL_PASSCODE) zaten tanımlı.' };
  }

  const cleanUser = normalizeAdminUsername(options.username);
  if (cleanUser.length < 3 || options.passcode.length < 8) {
    return { ok: false, status: 400, error: 'Kullanıcı adı en az 3, yönetici parolası en az 8 karakter olmalıdır.' };
  }

  const { hash, salt } = hashPassword(options.passcode);
  const id = `adm-con-${crypto.randomBytes(4).toString('hex')}`;
  const now = Date.now();
  let totpSecret: string | undefined;
  let totpSecretEnc: string | null = null;
  let otpAuthUri: string | undefined;

  if (options.enableTotp) {
    totpSecret = generateTotpSecret();
    totpSecretEnc = encryptForTenant(totpSecret, 'admin-console');
    otpAuthUri = buildOtpAuthUri({ issuer: 'TG POS License Console', accountName: cleanUser, secret: totpSecret });
  }

  db.prepare(
    `INSERT INTO admin_panel_credentials (
      id, username, password_hash, password_salt, totp_secret_enc, totp_enabled, session_version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(id, cleanUser, hash, salt, totpSecretEnc, options.enableTotp ? 1 : 0, now, now);

  const token = signAdminConsoleToken({
    adminId: id,
    username: cleanUser,
    sessionVersion: 1,
    exp: now + 8 * 60 * 60 * 1000,
  });

  return { ok: true, token, username: cleanUser, totpSecret, otpAuthUri };
}

const adminLoginFailures = new Map<string, { count: number; lockedUntil: number }>();

function recordAdminLoginFailure(key: string): { locked: boolean; lockedUntil: number } {
  const now = Date.now();
  if (adminLoginFailures.size > 500) {
    for (const [k, v] of adminLoginFailures.entries()) {
      if (v.lockedUntil > 0 && now > v.lockedUntil) adminLoginFailures.delete(k);
    }
  }
  const prev = adminLoginFailures.get(key);
  const count = (prev && (prev.lockedUntil === 0 || now > prev.lockedUntil) ? prev.count : 0) + 1;
  const lockedUntil = count >= 5 ? now + 15 * 60_000 : 0;
  adminLoginFailures.set(key, { count, lockedUntil });
  return { locked: lockedUntil > now, lockedUntil };
}

export function loginAdminConsole(
  options: { username: string; passcode: string; totpCode?: string },
  db: DatabaseSync = getDb()
): { ok: true; token: string; username: string; totpEnabled: boolean } | { ok: false; status: number; error: string; requiresTotp?: boolean } {
  const cleanUser = normalizeAdminUsername(options.username);
  const asciiInputUser = normalizeAdminUsername(options.username, true);
  const lockKey = asciiInputUser || cleanUser || '__admin__';
  const now = Date.now();
  const activeLock = adminLoginFailures.get(lockKey);
  if (activeLock && activeLock.lockedUntil > now) {
    const remainMin = Math.max(1, Math.ceil((activeLock.lockedUntil - now) / 60_000));
    return {
      ok: false,
      status: 423,
      error: `Çok fazla hatalı giriş denemesi nedeniyle yönetici girişi ${remainMin} dakika kilitlendi.`,
    };
  }

  const dbRows = db.prepare('SELECT * FROM admin_panel_credentials').all() as any[];

  if (dbRows.length > 0) {
    const row = dbRows.find(
      (r) =>
        normalizeAdminUsername(r.username) === cleanUser ||
        normalizeAdminUsername(r.username, true) === asciiInputUser ||
        String(r.username).trim().toLowerCase() === options.username.trim().toLowerCase()
    );

    if (!row || !verifyPassword(options.passcode, row.password_hash, row.password_salt)) {
      const fail = recordAdminLoginFailure(lockKey);
      if (fail.locked) {
        return {
          ok: false,
          status: 423,
          error: '5 kez hatalı yönetici parolası girildi. Giriş güvenliği nedeniyle 15 dakika kilitlendi.',
        };
      }
      return { ok: false, status: 401, error: 'Yönetici kullanıcı adı veya parola hatalı.' };
    }

    if (row.totp_enabled && row.totp_secret_enc) {
      if (!options.totpCode) {
        return { ok: false, status: 401, error: '2FA doğrulama kodu gerekli.', requiresTotp: true };
      }
      const secret = decryptForTenant(row.totp_secret_enc, 'admin-console');
      if (!verifyTotpToken(secret, options.totpCode)) {
        const fail = recordAdminLoginFailure(lockKey);
        if (fail.locked) {
          return {
            ok: false,
            status: 423,
            error: '5 kez hatalı 2FA doğrulama kodu girildi. Giriş 15 dakika kilitlendi.',
          };
        }
        return { ok: false, status: 401, error: '2FA doğrulama kodu geçersiz.', requiresTotp: true };
      }
    }

    adminLoginFailures.delete(lockKey);
    const token = signAdminConsoleToken({
      adminId: row.id,
      username: row.username,
      sessionVersion: Number(row.session_version || 1),
      exp: now + 8 * 60 * 60 * 1000,
    });

    return { ok: true, token, username: row.username, totpEnabled: Boolean(row.totp_enabled) };
  }

  const envPass = process.env.ADMIN_PANEL_PASSCODE?.trim();
  const rawEnvUser = (process.env.ADMIN_PANEL_USER || 'admin').trim();
  const envUser = normalizeAdminUsername(rawEnvUser);

  if (envPass && envPass.length >= 8) {
    const a = Buffer.from(options.passcode, 'utf8');
    const b = Buffer.from(envPass, 'utf8');
    const userOk =
      cleanUser === envUser ||
      asciiInputUser === normalizeAdminUsername(rawEnvUser, true);
    const passOk = a.length === b.length && crypto.timingSafeEqual(a, b);
    if (!userOk || !passOk) {
      const fail = recordAdminLoginFailure(lockKey);
      if (fail.locked) {
        return {
          ok: false,
          status: 423,
          error: '5 kez hatalı yönetici bilgisi girildi. Giriş güvenliği nedeniyle 15 dakika kilitlendi.',
        };
      }
      return { ok: false, status: 401, error: 'Yönetici konsolu kimlik bilgileri hatalı.' };
    }
    adminLoginFailures.delete(lockKey);
    const token = signAdminConsoleToken({
      adminId: 'env-admin',
      username: rawEnvUser,
      sessionVersion: 1,
      exp: now + 8 * 60 * 60 * 1000,
    });
    return { ok: true, token, username: rawEnvUser, totpEnabled: false };
  }

  recordAdminLoginFailure(lockKey);
  return { ok: false, status: 401, error: 'Yönetici kullanıcı adı veya parola hatalı.' };
}

export function changeAdminConsolePassword(
  options: { adminId: string; username: string; currentPasscode: string; newPasscode: string },
  db: DatabaseSync = getDb()
): { ok: true; token: string; username: string } | { ok: false; status: number; error: string } {
  if (!options.newPasscode || options.newPasscode.length < 8) {
    return { ok: false, status: 400, error: 'Yeni yönetici parolası en az 8 karakter olmalıdır.' };
  }

  const now = Date.now();
  const existingRow = db
    .prepare('SELECT * FROM admin_panel_credentials WHERE id = ?')
    .get(options.adminId) as any;

  if (existingRow) {
    if (!verifyPassword(options.currentPasscode, existingRow.password_hash, existingRow.password_salt)) {
      return { ok: false, status: 401, error: 'Mevcut parola hatalı.' };
    }
    const { hash, salt } = hashPassword(options.newPasscode);
    const nextVersion = Number(existingRow.session_version || 1) + 1;
    db.prepare(
      'UPDATE admin_panel_credentials SET password_hash = ?, password_salt = ?, session_version = ?, updated_at = ? WHERE id = ?'
    ).run(hash, salt, nextVersion, now, existingRow.id);

    const token = signAdminConsoleToken({
      adminId: existingRow.id,
      username: existingRow.username,
      sessionVersion: nextVersion,
      exp: now + 8 * 60 * 60 * 1000,
    });
    return { ok: true, token, username: existingRow.username };
  }

  const envPass = process.env.ADMIN_PANEL_PASSCODE?.trim();
  if (!envPass) {
    return { ok: false, status: 404, error: 'Yönetici hesabı bulunamadı.' };
  }
  const a = Buffer.from(options.currentPasscode, 'utf8');
  const b = Buffer.from(envPass, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, status: 401, error: 'Mevcut parola hatalı.' };
  }

  const cleanUser = normalizeAdminUsername(options.username) || 'admin';
  const { hash, salt } = hashPassword(options.newPasscode);
  const newId = `adm-con-${crypto.randomBytes(4).toString('hex')}`;
  db.prepare(
    `INSERT INTO admin_panel_credentials (
      id, username, password_hash, password_salt, totp_secret_enc, totp_enabled, session_version, created_at, updated_at
    ) VALUES (?, ?, ?, ?, NULL, 0, 1, ?, ?)`
  ).run(newId, cleanUser, hash, salt, now, now);

  const token = signAdminConsoleToken({
    adminId: newId,
    username: cleanUser,
    sessionVersion: 1,
    exp: now + 8 * 60 * 60 * 1000,
  });
  return { ok: true, token, username: cleanUser };
}

export function setupAdminConsoleTotp(adminId: string, db: DatabaseSync = getDb()) {
  const row = db.prepare('SELECT id, username FROM admin_panel_credentials WHERE id = ?').get(adminId) as any;
  if (!row) return null;
  const secret = generateTotpSecret();
  const enc = encryptForTenant(secret, 'admin-console');
  db.prepare('UPDATE admin_panel_credentials SET totp_secret_enc = ?, updated_at = ? WHERE id = ?').run(
    enc,
    Date.now(),
    adminId
  );
  return {
    secret,
    otpAuthUri: buildOtpAuthUri({ issuer: 'TG POS License Console', accountName: row.username, secret }),
  };
}

export function enableAdminConsoleTotp(adminId: string, totpCode: string, db: DatabaseSync = getDb()): boolean {
  const row = db.prepare('SELECT id, totp_secret_enc FROM admin_panel_credentials WHERE id = ?').get(adminId) as any;
  if (!row || !row.totp_secret_enc) return false;
  const secret = decryptForTenant(row.totp_secret_enc, 'admin-console');
  if (!verifyTotpToken(secret, totpCode)) return false;
  db.prepare('UPDATE admin_panel_credentials SET totp_enabled = 1, updated_at = ? WHERE id = ?').run(Date.now(), adminId);
  return true;
}

export function listAdminLicenses(
  filters: { search?: string; status?: string; plan?: string } = {},
  db: DatabaseSync = getDb()
) {
  let sql = 'SELECT * FROM licenses WHERE 1=1';
  const params: any[] = [];

  if (filters.status && filters.status !== 'all') {
    sql += ' AND status = ?';
    params.push(filters.status);
  }
  if (filters.plan && filters.plan !== 'all') {
    sql += ' AND plan = ?';
    params.push(filters.plan);
  }
  sql += ' ORDER BY created_at DESC LIMIT 300';

  const rows = db.prepare(sql).all(...params) as any[];
  const getBindings = db.prepare(
    'SELECT id, machine_fingerprint, device_name, os_platform, os_arch, last_seen_at, created_at FROM license_device_bindings WHERE license_id = ? ORDER BY last_seen_at DESC'
  );
  const getMainUserById = db.prepare(
    'SELECT id, username, full_name, role, business_id, is_active, locked_until, failed_attempts, last_login_at FROM users WHERE id = ? LIMIT 1'
  );
  const getMainUserByLicense = db.prepare(
    'SELECT id, username, full_name, role, business_id, is_active, locked_until, failed_attempts, last_login_at FROM users WHERE license_id = ? ORDER BY created_at ASC LIMIT 1'
  );
  const getMainBizName = db.prepare('SELECT name FROM businesses WHERE id = ? LIMIT 1');

  const enriched = rows.map((r) => {
    let userRow: any = null;
    let businessName: string | null = null;
    const isIsolated = Boolean(r.bound_business_id && isValidIsolatedTenantId(r.bound_business_id));

    if (isIsolated) {
      const tenantInfo = resolveTenantInfo(r.bound_business_id);
      if (tenantInfo) {
        try {
          const tenantDetail = runWithTenantContext(
            { tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath },
            () => {
              const tdb = getDb();
              const tu = r.bound_user_id
                ? tdb
                    .prepare(
                      'SELECT id, username, full_name, role, business_id, is_active, locked_until, failed_attempts, last_login_at FROM users WHERE id = ? LIMIT 1'
                    )
                    .get(r.bound_user_id)
                : tdb
                    .prepare(
                      'SELECT id, username, full_name, role, business_id, is_active, locked_until, failed_attempts, last_login_at FROM users WHERE license_id = ? ORDER BY created_at ASC LIMIT 1'
                    )
                    .get(r.id);
              const tb = tdb
                .prepare('SELECT name FROM businesses WHERE id = ? LIMIT 1')
                .get(tenantInfo.tenantId) as { name?: string } | undefined;
              return { tu: tu || null, bizName: tb?.name || null };
            }
          );
          userRow = tenantDetail.tu;
          businessName = tenantDetail.bizName;
        } catch {
          // ignore unreadable tenant DB during directory listing
        }
      }
    } else {
      userRow = r.bound_user_id ? getMainUserById.get(r.bound_user_id) : getMainUserByLicense.get(r.id);
      if (userRow?.business_id) {
        const b = getMainBizName.get(userRow.business_id) as { name?: string } | undefined;
        businessName = b?.name || null;
      }
    }

    return {
      id: r.id,
      keyHint: r.key_hint,
      plan: r.plan as LicensePlan,
      status: r.status as LicenseStatus,
      customerName: r.customer_name || null,
      contactPhone: r.contact_phone || null,
      contactEmail: r.contact_email || null,
      boundUserId: r.bound_user_id || userRow?.id || null,
      boundUsername: r.bound_username || userRow?.username || null,
      boundUserFullName: userRow?.full_name || null,
      boundUserRole: (userRow?.role || null) as ManagedUserRole | null,
      boundUserIsActive: userRow ? Boolean(Number(userRow.is_active ?? 1)) : null,
      boundUserLockedUntil: userRow?.locked_until ? Number(userRow.locked_until) : null,
      boundUserFailedAttempts: userRow ? Number(userRow.failed_attempts ?? 0) : 0,
      boundUserLastLoginAt: userRow?.last_login_at ? Number(userRow.last_login_at) : null,
      boundBusinessId: r.bound_business_id || null,
      boundBusinessName: businessName,
      isIsolatedTenant: isIsolated,
      boundPlatform: r.bound_platform || null,
      machineFingerprint: r.machine_fingerprint || null,
      maxActivations: Number(r.max_activations ?? 1),
      activationCount: Number(r.activation_count ?? 0),
      activatedAt: r.activated_at ? Number(r.activated_at) : null,
      expiresAt: r.expires_at ? Number(r.expires_at) : null,
      lastVerifiedAt: r.last_verified_at ? Number(r.last_verified_at) : null,
      suspendedReason: r.suspended_reason || null,
      notes: r.notes || null,
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
      bindings: getBindings.all(r.id),
    };
  });

  if (filters.search && filters.search.trim()) {
    const q = filters.search.trim().toLocaleLowerCase('tr-TR');
    return enriched.filter((item) => {
      const hay = [
        item.id,
        item.keyHint,
        item.customerName,
        item.contactPhone,
        item.contactEmail,
        item.boundUsername,
        item.boundUserFullName,
        item.boundBusinessName,
        item.boundBusinessId,
        item.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLocaleLowerCase('tr-TR');
      return hay.includes(q);
    });
  }

  return enriched;
}

export function generateOfficialLicenses(
  options: {
    count: number;
    plan: LicensePlan;
    customerName?: string;
    contactPhone?: string;
    contactEmail?: string;
    notes?: string;
    maxActivations?: number;
    expiresInDays?: number | null;
  },
  db: DatabaseSync = getDb()
): Array<{ id: string; rawKey: string; keyHint: string; plan: LicensePlan; expiresAt: number | null }> {
  const count = Math.max(1, Math.min(50, Math.floor(options.count || 1)));
  const maxActivations = Math.max(1, Math.min(100, Math.floor(options.maxActivations || 1)));
  const now = Date.now();
  const expiresAt =
    options.expiresInDays && options.expiresInDays > 0
      ? now + options.expiresInDays * 24 * 60 * 60 * 1000
      : null;

  const created: Array<{ id: string; rawKey: string; keyHint: string; plan: LicensePlan; expiresAt: number | null }> = [];
  const ins = db.prepare(
    `INSERT INTO licenses (
      id, key_hash, key_hint, plan, status, customer_name, contact_phone, contact_email,
      max_activations, activation_count, expires_at, notes, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'available', ?, ?, ?, ?, 0, ?, ?, ?, ?)`
  );

  runInTransaction(() => {
    for (let i = 0; i < count; i++) {
      const seg = () => crypto.randomBytes(2).toString('hex').toUpperCase();
      const body = `${seg()}-${seg()}-${seg()}`;
      const chk = crypto.createHash('sha256').update(`TGPOS-CHK:${body}`).digest('hex').slice(0, 4).toUpperCase();
      const rawKey = `TGPOS-${body}-${chk}`;
      const keyHash = hashLicenseKey(rawKey);
      const keyHint = maskLicenseKey(rawKey);
      const id = `lic-${now}-${crypto.randomBytes(3).toString('hex')}`;

      ins.run(
        id,
        keyHash,
        keyHint,
        options.plan,
        options.customerName || null,
        options.contactPhone || null,
        options.contactEmail || null,
        maxActivations,
        expiresAt,
        options.notes || null,
        now,
        now
      );
      created.push({ id, rawKey, keyHint, plan: options.plan, expiresAt });
    }
  });

  return created;
}

export function updateAdminLicense(
  licenseId: string,
  patch: {
    status?: LicenseStatus;
    plan?: LicensePlan;
    customerName?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    notes?: string | null;
    maxActivations?: number;
    expiresAt?: number | null;
    suspendedReason?: string | null;
  },
  db: DatabaseSync = getDb()
): boolean {
  const res = updateAdminLicenseFull(licenseId, patch, db);
  return res.ok;
}

function syncLicenseStateToIsolatedTenant(
  tenantId: string,
  licenseRow: {
    id: string;
    key_hash: string;
    status: string;
    plan: string;
    max_activations: number;
    expires_at: number | null;
    suspended_reason: string | null;
    customer_name: string | null;
    bound_username: string | null;
    contact_phone: string | null;
    contact_email: string | null;
  },
  businessName?: string | null
): void {
  const tenantInfo = resolveTenantInfo(tenantId);
  if (!tenantInfo) return;
  try {
    runWithTenantContext({ tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath }, () => {
      const tdb = getDb();
      const now = Date.now();
      tdb
        .prepare(
          `UPDATE licenses
           SET status = ?, plan = ?, max_activations = ?, expires_at = ?, suspended_reason = ?,
               customer_name = ?, contact_phone = ?, contact_email = ?, bound_username = ?, updated_at = ?
           WHERE id = ? OR key_hash = ?`
        )
        .run(
          licenseRow.status,
          licenseRow.plan,
          licenseRow.max_activations,
          licenseRow.expires_at,
          licenseRow.suspended_reason,
          licenseRow.customer_name,
          licenseRow.contact_phone,
          licenseRow.contact_email,
          licenseRow.bound_username,
          now,
          licenseRow.id,
          licenseRow.key_hash
        );
      if (businessName && businessName.trim()) {
        tdb.prepare('UPDATE businesses SET name = ?, updated_at = ? WHERE id = ?').run(
          businessName.trim(),
          now,
          tenantInfo.tenantId
        );
      }
    });
  } catch {
    // ignore isolated tenant sync errors so main DB update stays durable
  }
}

export function updateAdminLicenseFull(
  licenseId: string,
  patch: {
    status?: LicenseStatus;
    plan?: LicensePlan;
    customerName?: string | null;
    contactPhone?: string | null;
    contactEmail?: string | null;
    notes?: string | null;
    maxActivations?: number;
    expiresAt?: number | null;
    suspendedReason?: string | null;
    account?: LicenseAccountInput;
  },
  db: DatabaseSync = getDb()
): { ok: true; username?: string | null; userId?: string | null; status: LicenseStatus } | { ok: false; statusCode: number; error: string } {
  const existing = db.prepare('SELECT * FROM licenses WHERE id = ?').get(licenseId) as any;
  if (!existing) {
    return { ok: false, statusCode: 404, error: 'Lisans bulunamadı.' };
  }

  const account = patch.account;
  let cleanUsername: string | undefined;
  let cleanFullName: string | undefined;
  let cleanPassword: string | undefined;
  let cleanRole: ManagedUserRole | undefined;
  let cleanBusinessName: string | undefined;

  if (account) {
    if (account.username !== undefined && account.username.trim() !== '') {
      const candidate = account.username.trim().toLowerCase();
      if (candidate.length < 3 || candidate.length > 40 || !/^[a-zA-Z0-9._-]+$/.test(candidate)) {
        return {
          ok: false,
          statusCode: 400,
          error: 'Kullanıcı adı 3-40 karakter olmalı ve yalnızca harf, rakam, . _ - içerebilir.',
        };
      }
      cleanUsername = candidate;
    }
    if (account.fullName !== undefined && account.fullName.trim() !== '') {
      cleanFullName = account.fullName.trim().slice(0, 80);
    }
    if (account.password !== undefined && account.password !== '') {
      if (account.password.length < 6 || account.password.length > 120) {
        return { ok: false, statusCode: 400, error: 'Müşteri şifresi en az 6 karakter olmalıdır.' };
      }
      cleanPassword = account.password;
    }
    if (account.role !== undefined) {
      if (!VALID_USER_ROLES.has(account.role)) {
        return { ok: false, statusCode: 400, error: 'Geçersiz kullanıcı rolü.' };
      }
      cleanRole = account.role;
    }
    if (account.businessName !== undefined && account.businessName.trim() !== '') {
      cleanBusinessName = account.businessName.trim().slice(0, 120);
    }
  }

  const now = Date.now();
  const isIsolated = Boolean(existing.bound_business_id && isValidIsolatedTenantId(existing.bound_business_id));
  let resultUserId: string | null = existing.bound_user_id || null;
  let resultUsername: string | null = existing.bound_username || null;
  let effectiveStatus: LicenseStatus = (patch.status || existing.status || 'available') as LicenseStatus;

  if (isIsolated && account) {
    const tenantInfo = resolveTenantInfo(existing.bound_business_id);
    if (!tenantInfo) {
      return { ok: false, statusCode: 404, error: 'Bağlı izole işletme veritabanı bulunamadı.' };
    }

    const tenantUpdate = runWithTenantContext(
      { tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath },
      (): { ok: true; userId: string; username: string } | { ok: false; statusCode: number; error: string } => {
        const tdb = getDb();
        let targetUser = existing.bound_user_id
          ? (tdb.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(existing.bound_user_id) as any)
          : (tdb.prepare('SELECT * FROM users WHERE license_id = ? ORDER BY created_at ASC LIMIT 1').get(licenseId) as any);

        if (!targetUser) {
          if (!cleanUsername || !cleanPassword) {
            return {
              ok: false,
              statusCode: 400,
              error: 'Yeni müşteri hesabı oluşturmak için kullanıcı adı ve en az 6 karakterli şifre zorunludur.',
            };
          }
          const dup = tdb.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
          if (dup) {
            return { ok: false, statusCode: 409, error: 'Bu kullanıcı adı bu işletmede zaten kullanılıyor.' };
          }
          const { hash, salt } = hashPassword(cleanPassword);
          const newUserId = `usr-adm-${now}-${crypto.randomBytes(2).toString('hex')}`;
          const finalFull = cleanFullName || patch.customerName || existing.customer_name || cleanUsername;
          const finalRole = cleanRole || 'admin';
          tdb
            .prepare(
              `INSERT INTO users (
                id, business_id, branch_id, username, full_name, role,
                password_hash, password_salt, license_id, is_active, session_version, created_at, updated_at
              ) VALUES (?, ?, 'br-main', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
            )
            .run(
              newUserId,
              tenantInfo.tenantId,
              cleanUsername,
              finalFull,
              finalRole,
              hash,
              salt,
              licenseId,
              account.isActive === false ? 0 : 1,
              now,
              now
            );
          return { ok: true, userId: newUserId, username: cleanUsername };
        }

        const nextUsername = cleanUsername || targetUser.username;
        if (nextUsername !== targetUser.username) {
          const dup = tdb
            .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
            .get(nextUsername, targetUser.id);
          if (dup) {
            return { ok: false, statusCode: 409, error: 'Bu kullanıcı adı zaten başka bir hesaba ait.' };
          }
        }

        const sets: string[] = ['username = ?', 'updated_at = ?'];
        const uParams: any[] = [nextUsername, now];

        if (cleanFullName !== undefined) {
          sets.push('full_name = ?');
          uParams.push(cleanFullName);
        }
        if (cleanRole !== undefined) {
          sets.push('role = ?');
          uParams.push(cleanRole);
        }
        if (account.isActive !== undefined) {
          sets.push('is_active = ?');
          uParams.push(account.isActive ? 1 : 0);
          if (!account.isActive) {
            sets.push('session_version = session_version + 1');
          }
        }
        if (cleanPassword !== undefined) {
          const { hash, salt } = hashPassword(cleanPassword);
          sets.push('password_hash = ?', 'password_salt = ?', 'session_version = session_version + 1', 'failed_attempts = 0', 'locked_until = NULL');
          uParams.push(hash, salt);
        } else if (account.unlockAccount) {
          sets.push('failed_attempts = 0', 'locked_until = NULL');
        }
        sets.push('license_id = ?');
        uParams.push(licenseId);
        uParams.push(targetUser.id);

        tdb.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...uParams);
        return { ok: true, userId: targetUser.id, username: nextUsername };
      }
    );

    if (!tenantUpdate.ok) {
      return tenantUpdate;
    }
    resultUserId = tenantUpdate.userId;
    resultUsername = tenantUpdate.username;
    if (patch.status === undefined && existing.status === 'available') {
      effectiveStatus = 'active';
    }
  } else if (!isIsolated && account) {
    const accountRes = (() => {
      let targetUser = existing.bound_user_id
        ? (db.prepare('SELECT * FROM users WHERE id = ? LIMIT 1').get(existing.bound_user_id) as any)
        : (db.prepare('SELECT * FROM users WHERE license_id = ? ORDER BY created_at ASC LIMIT 1').get(licenseId) as any);

      if (!targetUser && !cleanUsername && !cleanPassword && !cleanFullName && !cleanRole && account.isActive === undefined && !account.unlockAccount) {
        return { ok: true as const, userId: null, username: null, touched: false };
      }

      if (!targetUser) {
        if (!cleanUsername || !cleanPassword) {
          return {
            ok: false as const,
            statusCode: 400,
            error: 'Yeni müşteri hesabı oluşturmak için kullanıcı adı ve en az 6 karakterli şifre zorunludur.',
          };
        }
        const dup = db.prepare('SELECT id FROM users WHERE username = ?').get(cleanUsername);
        if (dup) {
          return { ok: false as const, statusCode: 409, error: 'Bu kullanıcı adı sistemde zaten kayıtlı.' };
        }
        const { hash, salt } = hashPassword(cleanPassword);
        const newUserId = `usr-adm-${now}-${crypto.randomBytes(2).toString('hex')}`;
        const finalFull = cleanFullName || patch.customerName || existing.customer_name || cleanUsername;
        const finalRole = cleanRole || 'admin';
        db.prepare(
          `INSERT INTO users (
            id, business_id, branch_id, username, full_name, role,
            password_hash, password_salt, license_id, is_active, session_version, created_at, updated_at
          ) VALUES (?, 'biz-default', 'br-main', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        ).run(
          newUserId,
          cleanUsername,
          finalFull,
          finalRole,
          hash,
          salt,
          licenseId,
          account.isActive === false ? 0 : 1,
          now,
          now
        );
        return { ok: true as const, userId: newUserId, username: cleanUsername, touched: true };
      }

      const nextUsername = cleanUsername || targetUser.username;
      if (nextUsername !== targetUser.username) {
        const dup = db
          .prepare('SELECT id FROM users WHERE username = ? AND id != ?')
          .get(nextUsername, targetUser.id);
        if (dup) {
          return { ok: false as const, statusCode: 409, error: 'Bu kullanıcı adı zaten başka bir hesaba ait.' };
        }
      }

      const sets: string[] = ['username = ?', 'updated_at = ?'];
      const uParams: any[] = [nextUsername, now];

      if (cleanFullName !== undefined) {
        sets.push('full_name = ?');
        uParams.push(cleanFullName);
      }
      if (cleanRole !== undefined) {
        sets.push('role = ?');
        uParams.push(cleanRole);
      }
      if (account.isActive !== undefined) {
        sets.push('is_active = ?');
        uParams.push(account.isActive ? 1 : 0);
        if (!account.isActive) {
          sets.push('session_version = session_version + 1');
        }
      }
      if (cleanPassword !== undefined) {
        const { hash, salt } = hashPassword(cleanPassword);
        sets.push('password_hash = ?', 'password_salt = ?', 'session_version = session_version + 1', 'failed_attempts = 0', 'locked_until = NULL');
        uParams.push(hash, salt);
      } else if (account.unlockAccount) {
        sets.push('failed_attempts = 0', 'locked_until = NULL');
      }
      sets.push('license_id = ?');
      uParams.push(licenseId);
      uParams.push(targetUser.id);

      db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...uParams);
      return { ok: true as const, userId: targetUser.id, username: nextUsername, touched: true };
    })();

    if (!accountRes.ok) {
      return accountRes;
    }
    if (accountRes.touched) {
      resultUserId = accountRes.userId;
      resultUsername = accountRes.username;
      if (patch.status === undefined && existing.status === 'available') {
        effectiveStatus = 'active';
      }
    }
  }

  const fields: string[] = [];
  const params: any[] = [];

  if (patch.status !== undefined || effectiveStatus !== existing.status) {
    fields.push('status = ?');
    params.push(effectiveStatus);
  }
  if (patch.plan !== undefined) {
    fields.push('plan = ?');
    params.push(patch.plan);
  }
  if (patch.customerName !== undefined) {
    fields.push('customer_name = ?');
    params.push(patch.customerName);
  }
  if (patch.contactPhone !== undefined) {
    fields.push('contact_phone = ?');
    params.push(patch.contactPhone);
  }
  if (patch.contactEmail !== undefined) {
    fields.push('contact_email = ?');
    params.push(patch.contactEmail);
  }
  if (patch.notes !== undefined) {
    fields.push('notes = ?');
    params.push(patch.notes);
  }
  if (patch.maxActivations !== undefined) {
    fields.push('max_activations = ?');
    params.push(Math.max(1, patch.maxActivations));
  }
  if (patch.expiresAt !== undefined) {
    fields.push('expires_at = ?');
    params.push(patch.expiresAt);
  }
  if (patch.suspendedReason !== undefined) {
    fields.push('suspended_reason = ?');
    params.push(patch.suspendedReason);
  }
  if (resultUserId !== existing.bound_user_id) {
    fields.push('bound_user_id = ?');
    params.push(resultUserId);
  }
  if (resultUsername !== existing.bound_username) {
    fields.push('bound_username = ?');
    params.push(resultUsername);
  }
  if (!isIsolated && resultUserId && !existing.bound_business_id) {
    fields.push('bound_business_id = ?');
    params.push('biz-default');
  }
  if (resultUserId && !existing.activated_at && effectiveStatus === 'active') {
    fields.push('activated_at = ?');
    params.push(now);
  }

  if (fields.length > 0) {
    fields.push('updated_at = ?');
    params.push(now, licenseId);
    db.prepare(`UPDATE licenses SET ${fields.join(', ')} WHERE id = ?`).run(...params);
  }

  const updatedRow = db.prepare('SELECT * FROM licenses WHERE id = ?').get(licenseId) as any;
  if (isIsolated && updatedRow) {
    syncLicenseStateToIsolatedTenant(
      existing.bound_business_id,
      updatedRow,
      cleanBusinessName || patch.customerName || undefined
    );
  }

  return {
    ok: true,
    userId: resultUserId,
    username: resultUsername,
    status: (updatedRow?.status || effectiveStatus) as LicenseStatus,
  };
}

export function unbindLicenseDevice(
  options: { licenseId: string; bindingId?: string },
  db: DatabaseSync = getDb()
): boolean {
  return runInTransaction(() => {
    if (options.bindingId) {
      const del = db
        .prepare('DELETE FROM license_device_bindings WHERE id = ? AND license_id = ?')
        .run(options.bindingId, options.licenseId);
      const rem = (
        db.prepare('SELECT COUNT(*) as c FROM license_device_bindings WHERE license_id = ?').get(options.licenseId) as any
      ).c;
      db.prepare('UPDATE licenses SET activation_count = ?, updated_at = ? WHERE id = ?').run(rem, Date.now(), options.licenseId);
      return del.changes > 0;
    }

    db.prepare('DELETE FROM license_device_bindings WHERE license_id = ?').run(options.licenseId);
    db.prepare(
      'UPDATE licenses SET machine_fingerprint = NULL, bound_platform = NULL, activation_count = 0, updated_at = ? WHERE id = ?'
    ).run(Date.now(), options.licenseId);
    return true;
  });
}

export function validateLicenseCrossPlatform(
  input: {
    licenseKey: string;
    machineFingerprint?: string;
    deviceName?: string;
    osPlatform?: string;
    osArch?: string;
  },
  db: DatabaseSync = getDb()
):
  | {
      valid: true;
      licenseId: string;
      plan: string;
      status: string;
      expiresAt: number | null;
      keyHint: string;
      boundDevices: number;
      maxActivations: number;
    }
  | { valid: false; statusCode: number; error: string } {
  const norm = normalizeLicenseKey(input.licenseKey);
  const keyHash = hashLicenseKey(norm);
  const row = db.prepare('SELECT * FROM licenses WHERE key_hash = ?').get(keyHash) as any;

  if (!row) {
    return { valid: false, statusCode: 403, error: 'Geçersiz lisans anahtarı.' };
  }
  if (row.status === 'revoked') {
    return { valid: false, statusCode: 403, error: 'Bu lisans anahtarı iptal edilmiştir.' };
  }
  if (row.status === 'suspended') {
    return {
      valid: false,
      statusCode: 403,
      error: row.suspended_reason ? `Lisans askıda: ${row.suspended_reason}` : 'Lisans anahtarı askıya alınmış.',
    };
  }
  if (row.expires_at && Date.now() > Number(row.expires_at)) {
    return { valid: false, statusCode: 403, error: 'Lisans süresi dolmuştur.' };
  }

  const fp = (input.machineFingerprint || getMachineFingerprint()).trim().slice(0, 128);
  const platform = (input.osPlatform || process.platform).trim().slice(0, 32);
  const arch = (input.osArch || process.arch).trim().slice(0, 24);
  const devName = (input.deviceName || `${platform}-${arch}`).trim().slice(0, 80);
  const now = Date.now();

  const existingBinding = db
    .prepare('SELECT id FROM license_device_bindings WHERE license_id = ? AND machine_fingerprint = ?')
    .get(row.id, fp);

  const currentBindingsCount = (
    db.prepare('SELECT COUNT(*) as c FROM license_device_bindings WHERE license_id = ?').get(row.id) as { c: number }
  ).c;

  if (!existingBinding && currentBindingsCount >= Number(row.max_activations || 1)) {
    return {
      valid: false,
      statusCode: 403,
      error: `Lisans cihaz limiti (${row.max_activations}) doldu. Yönetici panelinden cihaz sıfırlaması yapın.`,
    };
  }

  runInTransaction(() => {
    if (existingBinding) {
      db.prepare(
        'UPDATE license_device_bindings SET device_name = ?, os_platform = ?, os_arch = ?, last_seen_at = ? WHERE license_id = ? AND machine_fingerprint = ?'
      ).run(devName, platform, arch, now, row.id, fp);
    } else {
      db.prepare(
        `INSERT INTO license_device_bindings (id, license_id, machine_fingerprint, device_name, os_platform, os_arch, last_seen_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(`ldb-${now}-${crypto.randomBytes(3).toString('hex')}`, row.id, fp, devName, platform, arch, now, now);
    }

    const totalNow = (
      db.prepare('SELECT COUNT(*) as c FROM license_device_bindings WHERE license_id = ?').get(row.id) as { c: number }
    ).c;

    db.prepare(
      `UPDATE licenses SET
        status = CASE WHEN status = 'available' THEN 'active' ELSE status END,
        machine_fingerprint = COALESCE(machine_fingerprint, ?),
        bound_platform = COALESCE(bound_platform, ?),
        activation_count = ?,
        activated_at = COALESCE(activated_at, ?),
        last_verified_at = ?,
        updated_at = ?
       WHERE id = ?`
    ).run(fp, `${platform}/${arch}`, totalNow, now, now, now, row.id);
  });

  const updated = db.prepare('SELECT * FROM licenses WHERE id = ?').get(row.id) as any;
  return {
    valid: true,
    licenseId: updated.id,
    plan: updated.plan,
    status: updated.status,
    expiresAt: updated.expires_at ? Number(updated.expires_at) : null,
    keyHint: updated.key_hint,
    boundDevices: Number(updated.activation_count || 1),
    maxActivations: Number(updated.max_activations || 1),
  };
}
