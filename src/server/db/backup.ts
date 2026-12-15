import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from './sqliteAdapter.ts';
import { closeDb, getActiveTenantId, getDb, getDbPath } from './connection.ts';
import { decryptBufferForTenant, encryptBufferForTenant } from '../security/cryptoEngine.ts';
import { getDataRootDir, getTenantKeySalt, isValidIsolatedTenantId } from '../security/tenantManager.ts';

function getBackupDir(tenantId = getActiveTenantId()): string {
  const dbPath = getDbPath();
  if (dbPath === ':memory:') {
    throw new Error('In-memory veritabanı için disk yedeği alınamaz.');
  }
  const backupDir = isValidIsolatedTenantId(tenantId)
    ? path.resolve(getDataRootDir(), 'backups', tenantId)
    : path.resolve(path.dirname(dbPath), 'backups');

  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }
  return backupDir;
}

function resolveSafeBackupPath(filename: string, tenantId = getActiveTenantId()): string {
  const backupDir = getBackupDir(tenantId);
  const base = path.basename(filename);
  const validExt = base.endsWith('.db') || base.endsWith('.tgbackup');
  if (!validExt || base.includes('..') || /[^a-zA-Z0-9._-]/.test(base)) {
    throw new Error('Geçersiz yedek dosya adı.');
  }
  const resolved = path.resolve(backupDir, base);
  if (!resolved.startsWith(backupDir + path.sep)) {
    throw new Error('Güvenlik ihlali: geçersiz yedek yolu.');
  }
  return resolved;
}

export function createDatabaseBackup(label = 'manual', tenantId = getActiveTenantId()): {
  filename: string;
  path: string;
  sizeBytes: number;
  createdAt: number;
  encrypted: boolean;
} {
  const dbPath = getDbPath();
  if (dbPath === ':memory:') {
    throw new Error('In-memory veritabanı için disk yedeği alınamaz.');
  }
  const backupDir = getBackupDir(tenantId);
  const db = getDb();
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore
  }

  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'manual';
  const ts = Date.now();
  const filename = `tg_pos_${safeLabel}_${ts}.db`;
  const destPath = path.join(backupDir, filename);

  fs.copyFileSync(dbPath, destPath);
  const stat = fs.statSync(destPath);

  return {
    filename,
    path: destPath,
    sizeBytes: stat.size,
    createdAt: ts,
    encrypted: false,
  };
}

export function createEncryptedDatabaseBackup(label = 'secure', tenantId = getActiveTenantId()): {
  filename: string;
  path: string;
  sizeBytes: number;
  sha256: string;
  createdAt: number;
  encrypted: boolean;
} {
  const dbPath = getDbPath();
  if (dbPath === ':memory:') {
    throw new Error('In-memory veritabanı için şifreli yedek alınamaz.');
  }
  const backupDir = getBackupDir(tenantId);
  const db = getDb();
  try {
    db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  } catch {
    // ignore
  }

  const rawBytes = fs.readFileSync(dbPath);
  const sha256 = crypto.createHash('sha256').update(rawBytes).digest('hex');
  const salt = getTenantKeySalt(tenantId);
  const encryptedBytes = encryptBufferForTenant(rawBytes, tenantId, salt);

  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 24) || 'secure';
  const ts = Date.now();
  const filename = `tg_pos_${safeLabel}_${ts}.tgbackup`;
  const destPath = path.join(backupDir, filename);
  fs.writeFileSync(destPath, encryptedBytes, { mode: 0o600 });

  return {
    filename,
    path: destPath,
    sizeBytes: encryptedBytes.length,
    sha256,
    createdAt: ts,
    encrypted: true,
  };
}

export function listDatabaseBackups(tenantId = getActiveTenantId()): {
  filename: string;
  sizeBytes: number;
  createdAt: number;
  encrypted: boolean;
}[] {
  const dbPath = getDbPath();
  if (dbPath === ':memory:') return [];
  const backupDir = isValidIsolatedTenantId(tenantId)
    ? path.resolve(getDataRootDir(), 'backups', tenantId)
    : path.resolve(path.dirname(dbPath), 'backups');
  if (!fs.existsSync(backupDir)) return [];

  return fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith('.db') || f.endsWith('.tgbackup'))
    .map((f) => {
      const st = fs.statSync(path.join(backupDir, f));
      return {
        filename: f,
        sizeBytes: st.size,
        createdAt: Math.round(st.mtimeMs),
        encrypted: f.endsWith('.tgbackup'),
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
}

export function verifyDatabaseBackup(filename: string, tenantId = getActiveTenantId()): {
  valid: boolean;
  integrityResult: string;
  tableCount: number;
  sizeBytes: number;
  encrypted: boolean;
} {
  const target = resolveSafeBackupPath(filename, tenantId);
  if (!fs.existsSync(target)) {
    throw new Error('Yedek dosyası bulunamadı.');
  }
  const stat = fs.statSync(target);

  if (filename.endsWith('.tgbackup')) {
    const encryptedBlob = fs.readFileSync(target);
    const salt = getTenantKeySalt(tenantId);
    const decrypted = decryptBufferForTenant(encryptedBlob, tenantId, salt);
    const tmpFile = path.join(os.tmpdir(), `tg_verify_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.db`);
    fs.writeFileSync(tmpFile, decrypted, { mode: 0o600 });
    const checkDb = new DatabaseSync(tmpFile, { readOnly: true });
    try {
      const res = checkDb.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };
      const tbls = checkDb
        .prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table'")
        .get() as { c: number };
      return {
        valid: res?.integrity_check === 'ok',
        integrityResult: res?.integrity_check || 'unknown',
        tableCount: tbls?.c || 0,
        sizeBytes: stat.size,
        encrypted: true,
      };
    } finally {
      checkDb.close();
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    }
  }

  const checkDb = new DatabaseSync(target, { readOnly: true });
  try {
    const res = checkDb.prepare('PRAGMA integrity_check;').get() as { integrity_check: string };
    const tbls = checkDb
      .prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table'")
      .get() as { c: number };
    const ok = res?.integrity_check === 'ok';
    return {
      valid: ok,
      integrityResult: res?.integrity_check || 'unknown',
      tableCount: tbls?.c || 0,
      sizeBytes: stat.size,
      encrypted: false,
    };
  } finally {
    checkDb.close();
  }
}

export function restoreDatabaseBackup(filename: string, tenantId = getActiveTenantId()): {
  restoredFrom: string;
  safetyBackup: string;
} {
  const dbPath = getDbPath();
  if (dbPath === ':memory:') {
    throw new Error('In-memory veritabanı geri yüklenemez.');
  }
  const sourcePath = resolveSafeBackupPath(filename, tenantId);
  const verification = verifyDatabaseBackup(filename, tenantId);
  if (!verification.valid) {
    throw new Error(`Yedek dosyası bütünlük kontrolünden geçemedi: ${verification.integrityResult}`);
  }

  const safety = createEncryptedDatabaseBackup('pre_restore', tenantId);
  let decryptedPayload: Buffer | null = null;
  if (filename.endsWith('.tgbackup')) {
    const blob = fs.readFileSync(sourcePath);
    decryptedPayload = decryptBufferForTenant(blob, tenantId, getTenantKeySalt(tenantId));
  }

  closeDb(dbPath);

  for (const suffix of ['-wal', '-shm']) {
    if (fs.existsSync(dbPath + suffix)) {
      fs.unlinkSync(dbPath + suffix);
    }
  }

  if (decryptedPayload) {
    fs.writeFileSync(dbPath, decryptedPayload);
  } else {
    fs.copyFileSync(sourcePath, dbPath);
  }
  getDb();

  return {
    restoredFrom: path.basename(sourcePath),
    safetyBackup: safety.filename,
  };
}
