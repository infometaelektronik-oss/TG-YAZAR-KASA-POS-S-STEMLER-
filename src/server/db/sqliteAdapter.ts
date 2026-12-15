import { createRequire } from 'node:module';

export interface SqliteRunResult {
  changes: number | bigint;
  lastInsertRowid: number | bigint;
}

export interface SqliteStatementLike {
  get(...params: any[]): any;
  all(...params: any[]): any[];
  run(...params: any[]): SqliteRunResult;
}

export interface SqliteDatabaseLike {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatementLike;
  close(): void;
}

export interface SqliteDatabaseOptions {
  readOnly?: boolean;
}

type SqliteDriverKind = 'node:sqlite' | 'better-sqlite3';

let cachedDriver: {
  kind: SqliteDriverKind;
  ctor: any;
} | null = null;

function getRuntimeRequire(): NodeRequire {
  if (typeof require === 'function') {
    return require;
  }
  return createRequire(import.meta.url);
}

function resolveSqliteDriver(): { kind: SqliteDriverKind; ctor: any } {
  if (cachedDriver) return cachedDriver;

  const runtimeReq = getRuntimeRequire();
  try {
    // Node.js 22.5+ built-in SQLite (used on Electron 35+ & Node 22 LTS)
    const modName = 'node:' + 'sqlite';
    const nodeSqlite = runtimeReq(modName);
    if (nodeSqlite && typeof nodeSqlite.DatabaseSync === 'function') {
      cachedDriver = { kind: 'node:sqlite', ctor: nodeSqlite.DatabaseSync };
      return cachedDriver;
    }
  } catch {
    // Fallback below for older Node runtimes (e.g. Electron 22 / Node 16 on Windows 7 SP1)
  }

  try {
    const betterName = 'better-sqlite3';
    const BetterSqlite3 = runtimeReq(betterName);
    if (typeof BetterSqlite3 === 'function') {
      cachedDriver = { kind: 'better-sqlite3', ctor: BetterSqlite3 };
      return cachedDriver;
    }
  } catch {
    // Neither driver found
  }

  throw new Error(
    'Yerel SQLite sürücüsü bulunamadı. Node.js 22+ (node:sqlite) veya legacy sistemlerde better-sqlite3 gereklidir.'
  );
}

export class DatabaseSync implements SqliteDatabaseLike {
  private readonly inner: any;
  public readonly driverKind: SqliteDriverKind;

  constructor(location: string, options?: SqliteDatabaseOptions) {
    const resolved = resolveSqliteDriver();
    this.driverKind = resolved.kind;

    if (resolved.kind === 'node:sqlite') {
      this.inner = options ? new resolved.ctor(location, options) : new resolved.ctor(location);
    } else {
      const legacyOpts = options?.readOnly ? { readonly: true } : undefined;
      this.inner = legacyOpts ? new resolved.ctor(location, legacyOpts) : new resolved.ctor(location);
    }
  }

  exec(sql: string): void {
    this.inner.exec(sql);
  }

  prepare(sql: string): SqliteStatementLike {
    const stmt = this.inner.prepare(sql);
    return {
      get: (...params: any[]) => stmt.get(...params),
      all: (...params: any[]) => stmt.all(...params),
      run: (...params: any[]) => {
        const res = stmt.run(...params);
        return {
          changes: res?.changes ?? 0,
          lastInsertRowid: res?.lastInsertRowid ?? 0,
        };
      },
    };
  }

  close(): void {
    if (typeof this.inner?.close === 'function') {
      this.inner.close();
    }
  }
}

export function getSqliteDriverInfo(): {
  driver: SqliteDriverKind | 'unavailable';
  nodeVersion: string;
  builtInNodeSqlite: boolean;
  legacyFallbackAvailable: boolean;
} {
  let driver: SqliteDriverKind | 'unavailable' = 'unavailable';
  let builtInNodeSqlite = false;
  let legacyFallbackAvailable = false;

  const runtimeReq = getRuntimeRequire();
  try {
    const modName = 'node:' + 'sqlite';
    const m = runtimeReq(modName);
    if (m && typeof m.DatabaseSync === 'function') {
      builtInNodeSqlite = true;
      driver = 'node:sqlite';
    }
  } catch {
    // not available
  }

  try {
    const b = runtimeReq('better-sqlite3');
    if (typeof b === 'function') {
      legacyFallbackAvailable = true;
      if (driver === 'unavailable') driver = 'better-sqlite3';
    }
  } catch {
    // optional dependency not installed
  }

  return {
    driver,
    nodeVersion: process.version,
    builtInNodeSqlite,
    legacyFallbackAvailable,
  };
}
