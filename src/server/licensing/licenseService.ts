import crypto from 'node:crypto';
import os from 'node:os';
import { getDb, runInTransaction } from '../db/connection.ts';
import { type LicensePlan, OFFICIAL_LICENSE_CATALOG } from './licenseCatalog.ts';
import type { DatabaseSync } from '../db/sqliteAdapter.ts';

export type LicenseStatus = 'available' | 'active' | 'suspended' | 'revoked';

export interface LicenseRecord {
  id: string;
  keyHash: string;
  keyHint: string;
  plan: LicensePlan;
  status: LicenseStatus;
  boundUserId: string | null;
  boundUsername: string | null;
  boundBusinessId: string | null;
  machineFingerprint: string | null;
  maxActivations: number;
  activationCount: number;
  activatedAt: number | null;
  expiresAt: number | null;
  lastVerifiedAt: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface SafeLicenseSummary {
  licensed: boolean;
  requiresRegistration: boolean;
  status: LicenseStatus | 'unregistered';
  licenseId?: string;
  keyHint?: string;
  plan?: LicensePlan;
  boundUsername?: string | null;
  boundBusinessId?: string | null;
  activatedAt?: number | null;
  expiresAt?: number | null;
  lastVerifiedAt?: number | null;
  availablePoolCount: number;
  activeLicensesCount: number;
}

const LICENSE_HASH_DOMAIN = 'TGPOS-LIC-V1:';

export function normalizeLicenseKey(rawKey: string): string {
  return String(rawKey || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[–—]/g, '-')
    .replace(/[\s_]+/g, '-');
}

export function isPlausibleLicenseKeyFormat(rawKey: string): boolean {
  const norm = normalizeLicenseKey(rawKey);
  return /^TGPOS-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(norm);
}

export function hashLicenseKey(rawKey: string): string {
  const normalized = normalizeLicenseKey(rawKey);
  return crypto.createHash('sha256').update(`${LICENSE_HASH_DOMAIN}${normalized}`, 'utf8').digest('hex');
}

export function maskLicenseKey(rawKey: string): string {
  const norm = normalizeLicenseKey(rawKey);
  const parts = norm.split('-');
  if (parts.length >= 2) {
    return `${parts[0]}-****-****-****-${parts[parts.length - 1]}`;
  }
  return 'TGPOS-****-****';
}

export function getMachineFingerprint(): string {
  const raw = [
    os.hostname(),
    os.platform(),
    os.arch(),
    os.cpus()?.[0]?.model || 'cpu',
    process.env.TG_POS_DATA_DIR || 'default-local',
  ].join('|');
  return crypto.createHash('sha256').update(raw, 'utf8').digest('hex');
}

function mapLicenseRow(r: any): LicenseRecord {
  return {
    id: r.id,
    keyHash: r.key_hash,
    keyHint: r.key_hint,
    plan: (r.plan || 'ENTERPRISE_22') as LicensePlan,
    status: (r.status || 'available') as LicenseStatus,
    boundUserId: r.bound_user_id || null,
    boundUsername: r.bound_username || null,
    boundBusinessId: r.bound_business_id || null,
    machineFingerprint: r.machine_fingerprint || null,
    maxActivations: Number(r.max_activations ?? 1),
    activationCount: Number(r.activation_count ?? 0),
    activatedAt: r.activated_at ? Number(r.activated_at) : null,
    expiresAt: r.expires_at ? Number(r.expires_at) : null,
    lastVerifiedAt: r.last_verified_at ? Number(r.last_verified_at) : null,
    createdAt: Number(r.created_at || 0),
    updatedAt: Number(r.updated_at || 0),
  };
}

/**
 * Resmi 25 lisans anahtarının SHA-256 özetlerini veritabanına (yalnızca özet + maskeli ipucu) ekler.
 */
export function seedLicenseCatalogIntoDb(db: DatabaseSync = getDb()): void {
  const now = Date.now();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO licenses (
      id, key_hash, key_hint, plan, status, max_activations, activation_count, created_at, updated_at
    ) VALUES (?, ?, ?, ?, 'available', 1, 0, ?, ?)`
  );
  for (const entry of OFFICIAL_LICENSE_CATALOG) {
    stmt.run(entry.id, entry.keyHash, entry.keyHint, entry.plan, now, now);
  }
}

export function findLicenseByRawKey(rawKey: string, db: DatabaseSync = getDb()): LicenseRecord | null {
  const keyHash = hashLicenseKey(rawKey);
  const row = db.prepare('SELECT * FROM licenses WHERE key_hash = ?').get(keyHash);
  return row ? mapLicenseRow(row) : null;
}

export function findLicenseById(licenseId: string, db: DatabaseSync = getDb()): LicenseRecord | null {
  const row = db.prepare('SELECT * FROM licenses WHERE id = ?').get(licenseId);
  return row ? mapLicenseRow(row) : null;
}

export function getActiveLicenseForUserOrBusiness(
  params: { userId?: string | null; businessId?: string | null; licenseId?: string | null },
  db: DatabaseSync = getDb()
): LicenseRecord | null {
  const now = Date.now();
  if (params.licenseId) {
    const byId = db
      .prepare(
        `SELECT * FROM licenses
         WHERE id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)
         LIMIT 1`
      )
      .get(params.licenseId, now);
    if (byId) return mapLicenseRow(byId);
  }

  if (params.userId) {
    const byUser = db
      .prepare(
        `SELECT * FROM licenses
         WHERE bound_user_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY activated_at DESC LIMIT 1`
      )
      .get(params.userId, now);
    if (byUser) return mapLicenseRow(byUser);
  }

  if (params.businessId) {
    const byBiz = db
      .prepare(
        `SELECT * FROM licenses
         WHERE bound_business_id = ? AND status = 'active' AND (expires_at IS NULL OR expires_at > ?)
         ORDER BY activated_at DESC LIMIT 1`
      )
      .get(params.businessId, now);
    if (byBiz) return mapLicenseRow(byBiz);
  }

  return null;
}

export function getLicenseOverview(
  options: { userId?: string | null; businessId?: string | null; licenseId?: string | null } = {},
  db: DatabaseSync = getDb()
): SafeLicenseSummary {
  const activeCountRow = db
    .prepare("SELECT COUNT(*) as c FROM licenses WHERE status = 'active' AND (expires_at IS NULL OR expires_at > ?)")
    .get(Date.now()) as { c: number };
  const availCountRow = db
    .prepare("SELECT COUNT(*) as c FROM licenses WHERE status = 'available'")
    .get() as { c: number };

  const active =
    options.userId || options.businessId || options.licenseId
      ? getActiveLicenseForUserOrBusiness(options, db)
      : (() => {
          const row = db
            .prepare(
              `SELECT * FROM licenses
               WHERE status = 'active' AND (expires_at IS NULL OR expires_at > ?)
               ORDER BY activated_at DESC LIMIT 1`
            )
            .get(Date.now());
          return row ? mapLicenseRow(row) : null;
        })();

  if (!active) {
    return {
      licensed: false,
      requiresRegistration: true,
      status: 'unregistered',
      availablePoolCount: Number(availCountRow?.c || 0),
      activeLicensesCount: Number(activeCountRow?.c || 0),
    };
  }

  return {
    licensed: true,
    requiresRegistration: false,
    status: active.status,
    licenseId: active.id,
    keyHint: active.keyHint,
    plan: active.plan,
    boundUsername: active.boundUsername,
    boundBusinessId: active.boundBusinessId,
    activatedAt: active.activatedAt,
    expiresAt: active.expiresAt,
    lastVerifiedAt: active.lastVerifiedAt,
    availablePoolCount: Number(availCountRow?.c || 0),
    activeLicensesCount: Number(activeCountRow?.c || 0),
  };
}

export function validateLicenseForRegistration(
  rawKey: string,
  username: string,
  db: DatabaseSync = getDb()
): { ok: true; license: LicenseRecord } | { ok: false; status: number; error: string } {
  const cleanUser = username.trim().toLowerCase();
  const lic = findLicenseByRawKey(rawKey, db);
  if (!lic) {
    return {
      ok: false,
      status: 403,
      error: 'Geçersiz lisans anahtarı. Lütfen size verilen resmi TG POS lisans kodunu eksiksiz girin.',
    };
  }

  if (lic.status === 'revoked') {
    return { ok: false, status: 403, error: 'Bu lisans anahtarı iptal edilmiştir.' };
  }
  if (lic.status === 'suspended') {
    return { ok: false, status: 403, error: 'Bu lisans anahtarı askıya alınmıştır.' };
  }
  if (lic.expiresAt && Date.now() > lic.expiresAt) {
    return { ok: false, status: 403, error: 'Bu lisans anahtarının kullanım süresi dolmuştur.' };
  }

  if (lic.status === 'active') {
    if (lic.boundUsername && lic.boundUsername.toLowerCase() !== cleanUser) {
      return {
        ok: false,
        status: 409,
        error: 'Bu lisans anahtarı başka bir kullanıcı adına zaten tanımlanmış. Giriş sekmesini kullanın.',
      };
    }
    if (lic.boundUserId) {
      return {
        ok: false,
        status: 409,
        error: 'Bu lisans ile daha önce kayıt tamamlanmış. "Lisanslı Giriş Yap" sekmesinden oturum açın.',
      };
    }
  }

  return { ok: true, license: lic };
}

export function activateLicenseForUser(
  params: {
    licenseId: string;
    userId: string;
    username: string;
    businessId: string;
  },
  db: DatabaseSync = getDb()
): LicenseRecord {
  const now = Date.now();
  const fp = getMachineFingerprint();
  db.prepare(
    `UPDATE licenses
     SET status = 'active',
         bound_user_id = ?,
         bound_username = ?,
         bound_business_id = ?,
         machine_fingerprint = ?,
         activation_count = COALESCE(activation_count, 0) + 1,
         activated_at = COALESCE(activated_at, ?),
         last_verified_at = ?,
         updated_at = ?
     WHERE id = ?`
  ).run(
    params.userId,
    params.username.trim().toLowerCase(),
    params.businessId,
    fp,
    now,
    now,
    now,
    params.licenseId
  );

  db.prepare('UPDATE users SET license_id = ?, updated_at = ? WHERE id = ?').run(
    params.licenseId,
    now,
    params.userId
  );

  return findLicenseById(params.licenseId, db)!;
}

export function validateLicenseForUserLogin(
  params: {
    rawKey: string;
    userId: string;
    username: string;
    businessId: string;
    userLicenseId?: string | null;
    userRole: string;
  },
  db: DatabaseSync = getDb()
): { ok: true; license: LicenseRecord } | { ok: false; status: number; error: string } {
  const lic = findLicenseByRawKey(params.rawKey, db);
  if (!lic) {
    return { ok: false, status: 403, error: 'Girilen lisans anahtarı geçersiz.' };
  }
  if (lic.status === 'available') {
    return {
      ok: false,
      status: 403,
      error: 'Bu lisans anahtarı henüz kayıt edilmemiş. Önce "İlk Kayıt & Lisans Aktivasyonu" ile hesabınızı oluşturun.',
    };
  }
  if (lic.status === 'revoked') {
    return { ok: false, status: 403, error: 'Lisans anahtarı iptal edildiği için erişim engellendi.' };
  }
  if (lic.status === 'suspended') {
    return { ok: false, status: 403, error: 'Lisans anahtarı askıya alınmış.' };
  }
  if (lic.expiresAt && Date.now() > lic.expiresAt) {
    return { ok: false, status: 403, error: 'Lisans süresi dolmuş.' };
  }

  const sameUser = lic.boundUserId === params.userId;
  const sameUserLicense = Boolean(params.userLicenseId && params.userLicenseId === lic.id);
  const sameBusinessStaff =
    lic.boundBusinessId === params.businessId &&
    (params.userRole !== 'admin' || !lic.boundUserId);

  if (!sameUser && !sameUserLicense && !sameBusinessStaff) {
    return {
      ok: false,
      status: 403,
      error: 'Bu lisans anahtarı girilen kullanıcı hesabıyla eşleşmiyor.',
    };
  }

  const now = Date.now();
  db.prepare('UPDATE licenses SET last_verified_at = ?, updated_at = ? WHERE id = ?').run(now, now, lic.id);
  if (!params.userLicenseId) {
    db.prepare('UPDATE users SET license_id = ?, updated_at = ? WHERE id = ?').run(lic.id, now, params.userId);
  }
  return { ok: true, license: findLicenseById(lic.id, db)! };
}

export function setLicenseStatus(
  licenseId: string,
  status: LicenseStatus,
  db: DatabaseSync = getDb()
): boolean {
  const res = db
    .prepare('UPDATE licenses SET status = ?, updated_at = ? WHERE id = ?')
    .run(status, Date.now(), licenseId);
  return res.changes > 0;
}

/**
 * Yalnızca otomatik testlerde geçici test lisansı üretmek için kullanılır.
 * Test veritabanı dışında çağrılmamalıdır.
 */
export function issueSyntheticLicenseForTesting(
  options: {
    plan?: LicensePlan;
    activateFor?: { userId: string; username: string; businessId: string };
  } = {},
  db: DatabaseSync = getDb()
): { licenseId: string; rawKey: string; keyHint: string } {
  const b = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  const payload = `${b()}-${b()}-${b()}`;
  const chk = crypto.createHash('sha256').update(`TGPOS-CHK:${payload}`).digest('hex').slice(0, 4).toUpperCase();
  const rawKey = `TGPOS-${payload}-${chk}`;
  const keyHash = hashLicenseKey(rawKey);
  const keyHint = maskLicenseKey(rawKey);
  const licenseId = `lic-test-${crypto.randomBytes(4).toString('hex')}`;
  const now = Date.now();

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO licenses (
        id, key_hash, key_hint, plan, status, bound_user_id, bound_username, bound_business_id,
        machine_fingerprint, max_activations, activation_count, activated_at, last_verified_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`
    ).run(
      licenseId,
      keyHash,
      keyHint,
      options.plan || 'ENTERPRISE_22',
      options.activateFor ? 'active' : 'available',
      options.activateFor?.userId || null,
      options.activateFor?.username || null,
      options.activateFor?.businessId || null,
      options.activateFor ? getMachineFingerprint() : null,
      options.activateFor ? 1 : 0,
      options.activateFor ? now : null,
      options.activateFor ? now : null,
      now,
      now
    );

    if (options.activateFor) {
      db.prepare('UPDATE users SET license_id = ?, updated_at = ? WHERE id = ?').run(
        licenseId,
        now,
        options.activateFor.userId
      );
    }
  });

  return { licenseId, rawKey, keyHint };
}
