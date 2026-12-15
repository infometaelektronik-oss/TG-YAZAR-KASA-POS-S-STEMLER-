import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from '../db/sqliteAdapter.ts';
import { closeDb, getDb, getDbPath, runWithTenantContext } from '../db/connection.ts';
import { initializeDatabaseSchema } from '../db/schema.ts';
import { seedInitialDatabase } from '../db/seed.ts';
import { getSectorDefinition } from '../../shared/sectorRegistry.ts';

let customRootDir: string | null = null;
let registryDb: DatabaseSync | null = null;

export function getDataRootDir(): string {
  if (customRootDir) return customRootDir;
  const defaultPath = getDbPath();
  if (defaultPath !== ':memory:') {
    return path.dirname(defaultPath);
  }
  return process.env.TG_POS_DATA_DIR
    ? path.resolve(process.env.TG_POS_DATA_DIR)
    : path.resolve(process.cwd(), 'data');
}

export function setTenantRootDirForTesting(dir: string | null): void {
  closeTenantRegistry();
  customRootDir = dir;
}

export function closeTenantRegistry(): void {
  if (registryDb) {
    try {
      registryDb.close();
    } catch {
      // ignore
    }
    registryDb = null;
  }
}

export function getTenantsDbDir(): string {
  return path.resolve(getDataRootDir(), 'tenants');
}

export function getRegistryDb(): DatabaseSync {
  if (registryDb) return registryDb;
  const root = getDataRootDir();
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
  }
  const regPath = path.resolve(root, 'tenants_registry.db');
  registryDb = new DatabaseSync(regPath);
  registryDb.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS tenants (
      tenant_id TEXT PRIMARY KEY,
      db_filename TEXT NOT NULL UNIQUE,
      sector_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      key_salt TEXT NOT NULL,
      license_key_hash TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);
  return registryDb;
}

export interface TenantRegistryEntry {
  tenantId: string;
  dbPath: string;
  sectorKey: string;
  status: 'provisioning' | 'active' | 'suspended' | 'failed';
  keySalt: string;
}

export function isValidIsolatedTenantId(id: string): boolean {
  return /^ten_[a-f0-9]{16}$/.test(id);
}

export function resolveTenantInfo(tenantId: string): TenantRegistryEntry | null {
  if (tenantId === 'biz-default') {
    return {
      tenantId: 'biz-default',
      dbPath: getDbPath(),
      sectorKey: 'market',
      status: 'active',
      keySalt: 'default-local-salt',
    };
  }
  if (!isValidIsolatedTenantId(tenantId)) {
    return null;
  }
  const reg = getRegistryDb();
  const row = reg
    .prepare('SELECT tenant_id, db_filename, sector_key, status, key_salt FROM tenants WHERE tenant_id = ?')
    .get(tenantId) as
    | { tenant_id: string; db_filename: string; sector_key: string; status: string; key_salt: string }
    | undefined;
  if (!row || row.status !== 'active') return null;

  const tenantsDir = getTenantsDbDir();
  const baseName = path.basename(row.db_filename);
  const fullPath = path.resolve(tenantsDir, baseName);
  if (!fullPath.startsWith(tenantsDir + path.sep)) {
    return null;
  }
  return {
    tenantId: row.tenant_id,
    dbPath: fullPath,
    sectorKey: row.sector_key,
    status: row.status as TenantRegistryEntry['status'],
    keySalt: row.key_salt,
  };
}

export function getTenantKeySalt(tenantId: string): string {
  if (tenantId === 'biz-default') return 'default-local-salt';
  const info = resolveTenantInfo(tenantId);
  return info?.keySalt || `fallback-${tenantId}`;
}

export function listRegisteredTenants(): {
  tenantId: string;
  sectorKey: string;
  status: string;
  createdAt: number;
}[] {
  const reg = getRegistryDb();
  const rows = reg
    .prepare('SELECT tenant_id, sector_key, status, created_at FROM tenants ORDER BY created_at DESC')
    .all() as any[];
  return rows.map((r) => ({
    tenantId: r.tenant_id,
    sectorKey: r.sector_key,
    status: r.status,
    createdAt: r.created_at,
  }));
}

export function updateTenantStatus(tenantId: string, status: 'active' | 'suspended'): boolean {
  if (!isValidIsolatedTenantId(tenantId)) return false;
  const res = getRegistryDb()
    .prepare('UPDATE tenants SET status = ?, updated_at = ? WHERE tenant_id = ?')
    .run(status, Date.now(), tenantId);
  return res.changes > 0;
}

export interface ProvisionTenantInput {
  businessName: string;
  sectorKey: string;
  secondarySectors?: string[];
  hybridMode?: boolean;
  theme?: 'dark' | 'light' | 'navy';
  taxNumber?: string;
  phone?: string;
  address?: string;
  setupAnswers?: Record<string, unknown>;
  seedStarterCatalog?: boolean;
  adminUsername: string;
  adminFullName: string;
  passwordHash: string;
  passwordSalt: string;
  officialLicense?: {
    id: string;
    keyHash: string;
    keyHint: string;
    plan: 'ENTERPRISE_22' | 'PRO' | 'STANDARD' | 'PRO_SINGLE' | 'PRO_MULTI';
    machineFingerprint: string;
  };
}

export function provisionIsolatedTenant(input: ProvisionTenantInput): {
  tenantId: string;
  dbPath: string;
  licenseKey: string;
  userId: string;
} {
  // Always use random non-identifying identifier (never business name / VKN / phone)
  const tenantId = `ten_${crypto.randomBytes(8).toString('hex')}`;
  const dbFilename = `${tenantId}.db`;
  const keySalt = crypto.randomBytes(16).toString('hex');
  const licenseKey = input.officialLicense?.keyHint || `TG-${crypto.randomBytes(4).toString('hex').toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const licenseKeyHash = input.officialLicense?.keyHash || crypto.createHash('sha256').update(licenseKey).digest('hex');

  const tenantsDir = getTenantsDbDir();
  if (!fs.existsSync(tenantsDir)) {
    fs.mkdirSync(tenantsDir, { recursive: true });
  }
  const dbPath = path.resolve(tenantsDir, dbFilename);
  const tenantBackupDir = path.resolve(getDataRootDir(), 'backups', tenantId);
  const reg = getRegistryDb();
  const now = Date.now();

  reg
    .prepare(
      `INSERT INTO tenants (tenant_id, db_filename, sector_key, status, key_salt, license_key_hash, created_at, updated_at)
       VALUES (?, ?, ?, 'provisioning', ?, ?, ?, ?)`
    )
    .run(tenantId, dbFilename, input.sectorKey || 'market', keySalt, licenseKeyHash, now, now);

  try {
    if (!fs.existsSync(tenantBackupDir)) {
      fs.mkdirSync(tenantBackupDir, { recursive: true });
    }

    const userId = `usr-admin-${now}`;

    runWithTenantContext({ tenantId, dbPath }, () => {
      initializeDatabaseSchema();
      const sectorDef = getSectorDefinition(input.sectorKey || 'market');
      seedInitialDatabase({
        businessId: tenantId,
        businessName: input.businessName,
        taxNumber: input.taxNumber,
        phone: input.phone,
        address: input.address,
        primarySector: sectorDef.key,
        secondarySectors: input.secondarySectors || [],
        hybridMode: Boolean(input.hybridMode),
        theme: input.theme || 'dark',
        isSetupComplete: true,
        setupAnswers: input.setupAnswers || {},
        seedStarterCatalog: input.seedStarterCatalog !== false,
        seedSampleData: false,
      });

      const db = getDb();
      const licId = input.officialLicense?.id || `lic-ten-${now}`;
      db.prepare(
        `INSERT INTO users (
          id, business_id, branch_id, username, full_name, role,
          password_hash, password_salt, license_id, is_active, session_version, created_at, updated_at
        ) VALUES (?, ?, 'br-main', ?, ?, 'admin', ?, ?, ?, 1, 1, ?, ?)`
      ).run(
        userId,
        tenantId,
        input.adminUsername.trim().toLowerCase(),
        input.adminFullName.trim(),
        input.passwordHash,
        input.passwordSalt,
        licId,
        now,
        now
      );

      db.prepare(
        `INSERT OR REPLACE INTO licenses (
          id, key_hash, key_hint, plan, status, bound_user_id, bound_username, bound_business_id,
          machine_fingerprint, max_activations, activation_count, activated_at, last_verified_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?, 1, 1, ?, ?, ?, ?)`
      ).run(
        licId,
        licenseKeyHash,
        input.officialLicense?.keyHint || 'TGPOS-****-TENANT',
        input.officialLicense?.plan || 'ENTERPRISE_22',
        userId,
        input.adminUsername.trim().toLowerCase(),
        tenantId,
        input.officialLicense?.machineFingerprint || 'isolated-tenant',
        now,
        now,
        now,
        now
      );

      // Verify tenant isolation inside the newly created database
      const checkBiz = db.prepare('SELECT id FROM businesses WHERE id = ?').get(tenantId) as { id: string } | undefined;
      if (!checkBiz || checkBiz.id !== tenantId) {
        throw new Error('Kiracı veritabanı izolasyon doğrulaması başarısız.');
      }
    });

    reg.prepare("UPDATE tenants SET status = 'active', updated_at = ? WHERE tenant_id = ?").run(Date.now(), tenantId);

    return { tenantId, dbPath, licenseKey, userId };
  } catch (err) {
    // Cleanup partial resources cleanly if provisioning fails
    closeDb(dbPath);
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(dbPath + suffix)) {
        try {
          fs.unlinkSync(dbPath + suffix);
        } catch {
          // ignore
        }
      }
    }
    if (fs.existsSync(tenantBackupDir)) {
      try {
        fs.rmSync(tenantBackupDir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
    try {
      reg.prepare('DELETE FROM tenants WHERE tenant_id = ?').run(tenantId);
    } catch {
      // ignore
    }
    throw err;
  }
}

export function deleteTenantForTesting(tenantId: string): void {
  const info = resolveTenantInfo(tenantId);
  if (info && info.dbPath !== ':memory:') {
    closeDb(info.dbPath);
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(info.dbPath + suffix)) {
        fs.unlinkSync(info.dbPath + suffix);
      }
    }
  }
  const bDir = path.resolve(getDataRootDir(), 'backups', tenantId);
  if (fs.existsSync(bDir)) {
    fs.rmSync(bDir, { recursive: true, force: true });
  }
  getRegistryDb().prepare('DELETE FROM tenants WHERE tenant_id = ?').run(tenantId);
}
