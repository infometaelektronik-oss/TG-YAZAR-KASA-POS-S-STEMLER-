import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from './sqliteAdapter.ts';

interface TenantDbContext {
  tenantId: string;
  dbPath: string;
}

const tenantStorage = new AsyncLocalStorage<TenantDbContext>();
const tenantDbPool = new Map<string, DatabaseSync>();

const defaultDataDir = process.env.TG_POS_DATA_DIR
  ? path.resolve(process.env.TG_POS_DATA_DIR)
  : path.resolve(process.cwd(), 'data');
let dbInstance: DatabaseSync | null = null;
let currentDbPath: string = path.join(defaultDataDir, 'tg_pos.db');

export function getActiveTenantId(): string {
  return tenantStorage.getStore()?.tenantId || 'biz-default';
}

export function getDbPath(): string {
  const ctx = tenantStorage.getStore();
  if (ctx?.dbPath) return ctx.dbPath;
  return currentDbPath;
}

export function runWithTenantContext<T>(ctx: TenantDbContext, fn: () => T): T {
  return tenantStorage.run(ctx, fn);
}

export function setDbPathForTesting(customPath: string): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
  }
  for (const conn of tenantDbPool.values()) {
    try {
      conn.close();
    } catch {
      // ignore
    }
  }
  tenantDbPool.clear();
  currentDbPath = customPath;
}

function openSqliteFile(targetPath: string): DatabaseSync {
  if (targetPath !== ':memory:') {
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  const conn = new DatabaseSync(targetPath);
  conn.exec('PRAGMA busy_timeout = 5000;');
  conn.exec('PRAGMA foreign_keys = ON;');
  if (targetPath !== ':memory:') {
    conn.exec('PRAGMA journal_mode = WAL;');
  }
  return conn;
}

export function getDb(): DatabaseSync {
  const ctx = tenantStorage.getStore();
  if (ctx?.dbPath && ctx.dbPath !== currentDbPath) {
    const existing = tenantDbPool.get(ctx.dbPath);
    if (existing) return existing;
    const opened = openSqliteFile(ctx.dbPath);
    tenantDbPool.set(ctx.dbPath, opened);
    return opened;
  }

  if (dbInstance) return dbInstance;
  dbInstance = openSqliteFile(currentDbPath);
  return dbInstance;
}

export function runInTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}

export function closeDb(specificPath?: string): void {
  if (specificPath) {
    if (specificPath === currentDbPath && dbInstance) {
      try {
        dbInstance.close();
      } catch {
        // ignore
      }
      dbInstance = null;
    }
    const pooled = tenantDbPool.get(specificPath);
    if (pooled) {
      try {
        pooled.close();
      } catch {
        // ignore
      }
      tenantDbPool.delete(specificPath);
    }
    return;
  }

  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore
    }
    dbInstance = null;
  }
  for (const conn of tenantDbPool.values()) {
    try {
      conn.close();
    } catch {
      // ignore
    }
  }
  tenantDbPool.clear();
}
