import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { getDb } from '../db/connection.ts';
import { createEncryptedDatabaseBackup } from '../db/backup.ts';
import { writeAuditLog } from '../auth/authMiddleware.ts';
import { getActiveSectorSqlFilter, getBusinessProfile, updateBusinessProfile } from '../pos/businessService.ts';
import { diagnoseSystemCompatibility } from '../desktop/systemDiagnostics.ts';
import { getInstalledAppVersion } from '../desktop/updateManager.ts';
import { checkForUpdates } from '../desktop/updateManager.ts';
import { safeFetchNoSsrf, validateScraperSourceUrl } from '../scraper/security.ts';
import { decryptForTenant, encryptForTenant } from '../security/cryptoEngine.ts';
import { getMachineFingerprint } from './licenseService.ts';
import type { DatabaseSync } from '../db/sqliteAdapter.ts';

export type RemoteRepairCommandType =
  | 'run_db_integrity_check'
  | 'create_safety_backup'
  | 'reset_stuck_jobs_and_scales'
  | 'clear_login_lockouts'
  | 'update_feature_flags'
  | 'check_software_update'
  | 'send_support_notice'
  | 'diagnose_and_reset_hardware'
  | 'update_sector_config'
  | 'sync_catalog_and_prices'
  | 'trigger_remote_update';

export interface RemoteSupportDiagnostics {
  collectedAt: number;
  host: {
    hostname: string;
    platform: string;
    arch: string;
    distroName: string;
    appVersion: string;
    runtimeStrategy: string;
    memoryFreeMb: number;
    memoryTotalMb: number;
    uptimeSec: number;
    dbDriver: string;
    dbWritable: boolean;
  };
  business: {
    businessId: string;
    businessName: string;
    primarySector: string;
    secondarySectors: string[];
    easyMode: boolean;
    featureFlags: Record<string, boolean>;
  };
  health: {
    productsCount: number;
    hardwareDevicesCount: number;
    scaleProfilesCount: number;
    scaleErrorsCount: number;
    stuckScraperJobsCount: number;
    lockedUsersCount: number;
    openAnomaliesCount: number;
  };
  scales: Array<{
    id: string;
    name: string;
    brand: string;
    ipAddress: string;
    tcpPort: number;
    protocol: string;
    lastStatus: string | null;
    lastError: string | null;
    lastSyncedAt: number | null;
  }>;
  recentAuditWarnings: Array<{
    action: string;
    entityType: string;
    username: string | null;
    createdAt: number;
    details: string;
  }>;
}

function readLinuxDistroSafe(): string {
  try {
    if (process.platform === 'linux' && fs.existsSync('/etc/os-release')) {
      const raw = fs.readFileSync('/etc/os-release', 'utf8');
      const m = raw.match(/^PRETTY_NAME=["']?([^"'\n]+)["']?/m) || raw.match(/^NAME=["']?([^"'\n]+)["']?/m);
      if (m) return m[1].trim();
    }
  } catch {
    // ignore
  }
  return `${os.type()} ${os.release()}`;
}

export function hashRemoteAgentToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || '')).digest('hex');
}

export function verifyRemoteAgentToken(rawToken: string, expectedHash: string | null | undefined): boolean {
  if (!rawToken || !expectedHash || typeof expectedHash !== 'string') return false;
  const provided = hashRemoteAgentToken(rawToken);
  const a = Buffer.from(provided, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  return a.length === 32 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

function controlServerSettingKey(businessId = 'biz-default'): string {
  return `remote_control_server_url:${businessId}`;
}

export function getControlServerUrlSetting(db: DatabaseSync = getDb(), businessId = 'biz-default'): string {
  try {
    const scopedRow = db
      .prepare('SELECT value_json FROM automation_settings WHERE key = ?')
      .get(controlServerSettingKey(businessId)) as { value_json: string } | undefined;
    if (scopedRow?.value_json) {
      const parsed = JSON.parse(scopedRow.value_json);
      if (typeof parsed === 'string' && parsed.trim()) return parsed.trim().replace(/\/+$/, '');
    }
    const legacyRow = db
      .prepare("SELECT value_json FROM automation_settings WHERE key = 'remote_control_server_url'")
      .get() as { value_json: string } | undefined;
    if (legacyRow?.value_json) {
      const parsed = JSON.parse(legacyRow.value_json);
      if (typeof parsed === 'string' && parsed.trim()) return parsed.trim().replace(/\/+$/, '');
    }
  } catch {
    // ignore
  }
  const envUrl = process.env.TG_POS_CONTROL_SERVER_URL?.trim();
  return envUrl ? envUrl.replace(/\/+$/, '') : '';
}

export function setControlServerUrlSetting(url: string, db: DatabaseSync = getDb(), businessId = 'biz-default'): string {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (clean && !/^https:\/\/[a-zA-Z0-9.-]+(:\d+)?(\/.*)?$/.test(clean)) {
    throw new Error('Geçersiz merkezi kontrol sunucusu URL formatı (güvenlik gereği https:// ile başlamalıdır).');
  }
  db.prepare(
    `INSERT INTO automation_settings (key, value_json, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
  ).run(controlServerSettingKey(businessId), JSON.stringify(clean), Date.now());
  return clean;
}

export async function validateAndSetControlServerUrlSetting(
  url: string,
  db: DatabaseSync = getDb(),
  businessId = 'biz-default'
): Promise<string> {
  const clean = String(url || '').trim().replace(/\/+$/, '');
  if (clean) {
    const check = await validateScraperSourceUrl(clean);
    if (!check.safe || check.isBuiltinFeed) {
      throw new Error(check.error || 'Merkezi kontrol sunucusu URL adresi güvenlik doğrulamasından geçemedi.');
    }
  }
  return setControlServerUrlSetting(clean, db, businessId);
}

export function getLatestSupportNotice(businessId: string, db: DatabaseSync = getDb()): {
  message: string;
  issuedBy: string;
  createdAt: number;
} | null {
  try {
    const row = db
      .prepare(
        `SELECT details_json, username, created_at FROM audit_logs
         WHERE business_id = ? AND action = 'REMOTE_SUPPORT_NOTICE'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(businessId) as { details_json: string; username: string | null; created_at: number } | undefined;
    if (!row) return null;
    const details = JSON.parse(row.details_json || '{}');
    return {
      message: String(details.message || ''),
      issuedBy: String(details.issuedBy || row.username || 'Yönetici'),
      createdAt: Number(row.created_at),
    };
  } catch {
    return null;
  }
}

export async function collectLocalSupportDiagnostics(
  businessId: string,
  db: DatabaseSync = getDb()
): Promise<RemoteSupportDiagnostics> {
  const profile = getBusinessProfile(businessId);
  let compat: Awaited<ReturnType<typeof diagnoseSystemCompatibility>> | null = null;
  try {
    compat = await diagnoseSystemCompatibility();
  } catch {
    compat = null;
  }

  const sectorFilter = getActiveSectorSqlFilter(businessId, "COALESCE(NULLIF(TRIM(sector_key), ''), 'market')", db);
  const productsCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM products WHERE business_id = ? AND status = 'active' AND ${sectorFilter.sqlClause}`)
      .get(businessId, ...sectorFilter.params) as { c: number }
  ).c;
  const hardwareDevicesCount = (
    db.prepare('SELECT COUNT(*) as c FROM hardware_devices WHERE business_id = ?').get(businessId) as { c: number }
  ).c;
  const scales = db
    .prepare(
      `SELECT id, name, brand, ip_address, tcp_port, protocol, last_status, last_error, last_synced_at
       FROM scale_plu_profiles WHERE business_id = ? ORDER BY created_at DESC LIMIT 20`
    )
    .all(businessId) as any[];
  const stuckScraperJobsCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM scraper_jobs WHERE business_id = ? AND status = 'running'")
      .get(businessId) as { c: number }
  ).c;
  const lockedUsersCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM users WHERE business_id = ? AND locked_until IS NOT NULL AND locked_until > ?')
      .get(businessId, Date.now()) as { c: number }
  ).c;
  const openAnomaliesCount = (
    db
      .prepare("SELECT COUNT(*) as c FROM anomaly_events WHERE business_id = ? AND status = 'open'")
      .get(businessId) as { c: number }
  ).c;
  const auditRows = db
    .prepare(
      `SELECT action, entity_type, username, details_json, created_at
       FROM audit_logs WHERE business_id = ?
       ORDER BY created_at DESC LIMIT 12`
    )
    .all(businessId) as any[];

  return {
    collectedAt: Date.now(),
    host: {
      hostname: os.hostname(),
      platform: compat?.os.platform || process.platform,
      arch: compat?.cpu.rawArch || process.arch,
      distroName: compat?.os.distroName || readLinuxDistroSafe(),
      appVersion: getInstalledAppVersion(),
      runtimeStrategy: compat?.recommendation.strategy || 'plan_c_portable_kiosk',
      memoryFreeMb: compat?.memory.freeMb ?? Math.round(os.freemem() / (1024 * 1024)),
      memoryTotalMb: compat?.memory.totalMb ?? Math.round(os.totalmem() / (1024 * 1024)),
      uptimeSec: Math.round(os.uptime()),
      dbDriver: compat?.localDatabase.driver || 'sqlite',
      dbWritable: compat?.disk.writable ?? true,
    },
    business: {
      businessId: profile.businessId,
      businessName: profile.businessName,
      primarySector: profile.primarySector,
      secondarySectors: profile.secondarySectors || [],
      easyMode: Boolean(profile.setupAnswers?.easyMode),
      featureFlags: (profile.featureFlags || {}) as Record<string, boolean>,
    },
    health: {
      productsCount,
      hardwareDevicesCount,
      scaleProfilesCount: scales.length,
      scaleErrorsCount: scales.filter((s) => s.last_status === 'error' || Boolean(s.last_error)).length,
      stuckScraperJobsCount,
      lockedUsersCount,
      openAnomaliesCount,
    },
    scales: scales.map((s) => ({
      id: s.id,
      name: s.name,
      brand: s.brand,
      ipAddress: s.ip_address,
      tcpPort: Number(s.tcp_port),
      protocol: s.protocol,
      lastStatus: s.last_status || null,
      lastError: s.last_error || null,
      lastSyncedAt: s.last_synced_at ? Number(s.last_synced_at) : null,
    })),
    recentAuditWarnings: auditRows.map((a) => ({
      action: String(a.action),
      entityType: String(a.entity_type || ''),
      username: a.username || null,
      createdAt: Number(a.created_at),
      details: String(a.details_json || '{}').slice(0, 200),
    })),
  };
}

export async function executeRemoteRepairAction(options: {
  businessId: string;
  scope: string;
  commandType: RemoteRepairCommandType;
  payload?: Record<string, any>;
  issuedBy: string;
  db?: DatabaseSync;
}): Promise<{ ok: true; result: Record<string, any> } | { ok: false; status: number; error: string }> {
  const db = options.db || getDb();
  const readOnlyAllowed: RemoteRepairCommandType[] = ['run_db_integrity_check', 'check_software_update'];
  if (options.scope !== 'full_assisted' && !readOnlyAllowed.includes(options.commandType)) {
    return {
      ok: false,
      status: 403,
      error: 'Müşteri oturumu yalnızca "Teşhis Okuma" izni vermiş. Onarım/yazma işlemleri için "Tam Yardımlı Destek" izni gerekir.',
    };
  }

  let result: Record<string, any> = {};
  const now = Date.now();

  switch (options.commandType) {
    case 'run_db_integrity_check': {
      const checkRow = db.prepare('PRAGMA integrity_check').get() as Record<string, any> | undefined;
      const integrityValue = checkRow ? Object.values(checkRow)[0] : 'ok';
      let walStatus: any = null;
      try {
        walStatus = db.prepare('PRAGMA wal_checkpoint(PASSIVE)').get();
      } catch {
        walStatus = null;
      }
      result = {
        integrity: String(integrityValue),
        healthy: String(integrityValue).toLowerCase() === 'ok',
        walCheckpoint: walStatus,
        checkedAt: now,
      };
      break;
    }

    case 'create_safety_backup': {
      const backup = createEncryptedDatabaseBackup('remote-support', options.businessId);
      result = {
        filename: backup.filename,
        sizeBytes: backup.sizeBytes,
        sha256: backup.sha256,
        createdAt: now,
      };
      break;
    }

    case 'reset_stuck_jobs_and_scales': {
      const jobRes = db
        .prepare("UPDATE scraper_jobs SET status = 'failed', finished_at = ? WHERE business_id = ? AND status = 'running'")
        .run(now, options.businessId);
      const scaleRes = db
        .prepare("UPDATE scale_plu_profiles SET last_status = 'idle', last_error = NULL, updated_at = ? WHERE business_id = ?")
        .run(now, options.businessId);
      result = {
        resetScraperJobs: Number(jobRes.changes || 0),
        resetScaleErrors: Number(scaleRes.changes || 0),
        message: 'Takılan scraper işleri ve terazi hata durumları sıfırlandı.',
      };
      break;
    }

    case 'clear_login_lockouts': {
      const unlockRes = db
        .prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = ? WHERE business_id = ?')
        .run(now, options.businessId);
      result = {
        unlockedUsers: Number(unlockRes.changes || 0),
        message: 'Hatalı deneme nedeniyle kilitlenen kasiyer/yönetici hesapları açıldı.',
      };
      break;
    }

    case 'update_feature_flags': {
      const incomingFlags = options.payload?.featureFlags;
      const easyMode = options.payload?.easyMode;
      const currentProfile = getBusinessProfile(options.businessId);
      const patch: Record<string, any> = {};
      if (incomingFlags && typeof incomingFlags === 'object') {
        const cleanFlags: Record<string, boolean> = {};
        for (const [k, v] of Object.entries(incomingFlags)) {
          if (typeof v === 'boolean') cleanFlags[k] = v;
        }
        patch.featureFlags = cleanFlags;
      }
      if (typeof easyMode === 'boolean') {
        patch.setupAnswers = {
          ...(currentProfile.setupAnswers || {}),
          easyMode,
        };
      }
      const updated = updateBusinessProfile(options.businessId, patch);
      result = {
        updatedFlagsCount: Object.keys(patch.featureFlags || {}).length,
        easyMode: Boolean(updated.setupAnswers?.easyMode),
        featureFlags: updated.featureFlags,
      };
      break;
    }

    case 'check_software_update': {
      const updateInfo = await checkForUpdates();
      result = {
        currentVersion: updateInfo.currentVersion,
        latestVersion: updateInfo.availableUpdate?.version || updateInfo.currentVersion,
        updateAvailable: Boolean(updateInfo.availableUpdate),
        status: updateInfo.status,
        message: updateInfo.lastError || 'Güncelleme kontrolü tamamlandı.',
      };
      break;
    }

    case 'send_support_notice': {
      const msg = String(options.payload?.message || '').trim().slice(0, 400);
      if (!msg) {
        return { ok: false, status: 400, error: 'Destek mesajı boş olamaz.' };
      }
      writeAuditLog({
        businessId: options.businessId,
        username: options.issuedBy,
        action: 'REMOTE_SUPPORT_NOTICE',
        entityType: 'support',
        details: { message: msg, issuedBy: options.issuedBy },
      });
      result = { delivered: true, message: msg, sentAt: now };
      break;
    }

    case 'diagnose_and_reset_hardware': {
      let compatSummary: Record<string, any> = {};
      try {
        const diag = await diagnoseSystemCompatibility(undefined, { skipHardwareProbe: false });
        compatSummary = {
          os: diag.os?.name,
          arch: diag.cpu?.normalizedArch,
          writable: diag.disk?.writable,
          warnings: diag.libraries?.warnings || [],
          missingDependencies: diag.libraries?.missingDependencies || [],
        };
      } catch {
        compatSummary = { note: 'Donanım sistem taraması kısmi tamamlandı.' };
      }
      const hwRes = db
        .prepare("UPDATE hardware_devices SET connection_status = 'driver_ready', updated_at = ? WHERE business_id = ?")
        .run(now, options.businessId);
      const scaleRes = db
        .prepare("UPDATE scale_plu_profiles SET last_status = 'idle', last_error = NULL, updated_at = ? WHERE business_id = ?")
        .run(now, options.businessId);
      result = {
        resetHardwareDevices: Number(hwRes.changes || 0),
        resetScaleProfiles: Number(scaleRes.changes || 0),
        systemDiagnostics: compatSummary,
        message: 'Donanım ve terazi durumları teşhis edilip sıfırlandı.',
      };
      break;
    }

    case 'update_sector_config': {
      const patch: Record<string, any> = {};
      if (typeof options.payload?.primarySector === 'string' && options.payload.primarySector.trim()) {
        patch.primarySector = options.payload.primarySector.trim();
      }
      if (Array.isArray(options.payload?.secondarySectors)) {
        patch.secondarySectors = options.payload.secondarySectors.filter((s: unknown) => typeof s === 'string');
      }
      if (typeof options.payload?.hybridMode === 'boolean') {
        patch.hybridMode = options.payload.hybridMode;
      }
      if (Array.isArray(options.payload?.enabledModules)) {
        patch.enabledModules = options.payload.enabledModules.filter((m: unknown) => typeof m === 'string');
      }
      if (Array.isArray(options.payload?.hiddenMenus)) {
        patch.hiddenMenus = options.payload.hiddenMenus.filter((m: unknown) => typeof m === 'string');
      }
      const updated = updateBusinessProfile(options.businessId, patch);
      result = {
        primarySector: updated.primarySector,
        secondarySectors: updated.secondarySectors,
        hybridMode: updated.hybridMode,
        message: 'İşletme sektör ve menü yapılandırması uzaktan güncellendi.',
      };
      break;
    }

    case 'sync_catalog_and_prices': {
      const countRow = db
        .prepare("SELECT COUNT(*) as c FROM products WHERE business_id = ? AND status = 'active'")
        .get(options.businessId) as { c: number };
      const clearedJobs = db
        .prepare("UPDATE scraper_jobs SET status = 'failed', finished_at = ? WHERE business_id = ? AND status = 'running'")
        .run(now, options.businessId);
      result = {
        activeProducts: Number(countRow?.c || 0),
        clearedStuckJobs: Number(clearedJobs.changes || 0),
        syncedAt: now,
        message: 'Katalog önbelleği doğrulandı ve askıda kalan fiyat senkron işleri temizlendi.',
      };
      break;
    }

    case 'trigger_remote_update': {
      const upd = await checkForUpdates();
      result = {
        currentVersion: upd.currentVersion,
        latestVersion: upd.availableUpdate?.version || upd.currentVersion,
        updateAvailable: Boolean(upd.availableUpdate),
        compatible: Boolean(upd.availableUpdate?.compatible),
        status: upd.status,
        message: upd.availableUpdate
          ? `v ${upd.availableUpdate.version} sürümü algılandı ve müşteri bildirimine düşürüldü.`
          : 'Müşteri sistemi zaten güncel.',
      };
      break;
    }

    default:
      return { ok: false, status: 400, error: 'Desteklenmeyen uzaktan onarım komutu.' };
  }

  writeAuditLog({
    businessId: options.businessId,
    username: options.issuedBy,
    action: 'REMOTE_REPAIR_EXECUTED',
    entityType: 'support',
    details: { commandType: options.commandType, result },
  });

  return { ok: true, result };
}

export function upsertRemoteAgentNode(
  input: {
    sessionCode: string;
    businessId: string;
    licenseKeyHint?: string;
    customerName?: string;
    businessName?: string;
    machineFingerprint?: string;
    osPlatform?: string;
    osArch?: string;
    distroName?: string;
    appVersion?: string;
    runtimeStrategy?: string;
    scope: string;
    expiresAt: number;
    agentToken?: string;
    diagnostics: RemoteSupportDiagnostics | Record<string, any>;
    completedCommands?: Array<{ id: string; status: 'completed' | 'failed' | 'rejected'; result?: any; error?: string }>;
  },
  db: DatabaseSync = getDb()
) {
  const now = Date.now();
  const code = input.sessionCode.trim().toUpperCase();
  const tokenHash = input.agentToken ? hashRemoteAgentToken(input.agentToken) : null;

  db.prepare(
    `INSERT INTO remote_support_nodes (
      session_code, business_id, license_key_hint, customer_name, business_name, machine_fingerprint,
      os_platform, os_arch, distro_name, app_version, runtime_strategy, scope, status, expires_at,
      diagnostics_json, agent_token_hash, last_heartbeat_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)
    ON CONFLICT(session_code) DO UPDATE SET
      business_id = excluded.business_id,
      license_key_hint = COALESCE(excluded.license_key_hint, remote_support_nodes.license_key_hint),
      customer_name = COALESCE(excluded.customer_name, remote_support_nodes.customer_name),
      business_name = COALESCE(excluded.business_name, remote_support_nodes.business_name),
      machine_fingerprint = COALESCE(excluded.machine_fingerprint, remote_support_nodes.machine_fingerprint),
      os_platform = excluded.os_platform,
      os_arch = excluded.os_arch,
      distro_name = excluded.distro_name,
      app_version = excluded.app_version,
      runtime_strategy = excluded.runtime_strategy,
      scope = excluded.scope,
      status = CASE WHEN remote_support_nodes.status = 'revoked' THEN 'revoked' ELSE 'active' END,
      expires_at = excluded.expires_at,
      diagnostics_json = excluded.diagnostics_json,
      agent_token_hash = COALESCE(remote_support_nodes.agent_token_hash, excluded.agent_token_hash),
      last_heartbeat_at = excluded.last_heartbeat_at`
  ).run(
    code,
    input.businessId || 'biz-default',
    input.licenseKeyHint || null,
    input.customerName || null,
    input.businessName || null,
    input.machineFingerprint || null,
    input.osPlatform || null,
    input.osArch || null,
    input.distroName || null,
    input.appVersion || null,
    input.runtimeStrategy || null,
    input.scope === 'full_assisted' ? 'full_assisted' : 'read_diagnostics',
    input.expiresAt,
    JSON.stringify(input.diagnostics || {}),
    tokenHash,
    now,
    now
  );

  // Mark any command results sent back by the remote agent
  if (Array.isArray(input.completedCommands)) {
    const updCmd = db.prepare(
      `UPDATE remote_support_commands
       SET status = ?, result_json = ?, error_message = ?, executed_at = ?
       WHERE id = ? AND session_code = ?`
    );
    for (const done of input.completedCommands) {
      updCmd.run(
        done.status,
        done.result ? JSON.stringify(done.result) : null,
        done.error || null,
        now,
        done.id,
        code
      );
    }
  }

  const pendingCommands = db
    .prepare(
      `SELECT id, command_type, payload_json, issued_by, created_at
       FROM remote_support_commands
       WHERE session_code = ? AND status = 'pending'
       ORDER BY created_at ASC LIMIT 20`
    )
    .all(code) as any[];

  return {
    ok: true,
    pendingCommands: pendingCommands.map((c) => ({
      id: c.id,
      commandType: c.command_type as RemoteRepairCommandType,
      payload: JSON.parse(c.payload_json || '{}'),
      issuedBy: c.issued_by,
      createdAt: Number(c.created_at),
    })),
  };
}

export function revokeRemoteAgentNode(sessionCode: string, db: DatabaseSync = getDb()): void {
  const code = sessionCode.trim().toUpperCase();
  db.prepare("UPDATE remote_support_nodes SET status = 'revoked' WHERE session_code = ?").run(code);
  db.prepare("UPDATE remote_support_sessions SET status = 'revoked', revoked_at = ? WHERE session_code = ?").run(
    Date.now(),
    code
  );
  db.prepare("UPDATE remote_support_commands SET status = 'rejected', error_message = 'Oturum müşteri tarafından sonlandırıldı.' WHERE session_code = ? AND status = 'pending'").run(code);
}

export function listActiveAdminRemoteSessions(db: DatabaseSync = getDb()) {
  const now = Date.now();
  const localSessions = db
    .prepare(
      `SELECT s.id, s.business_id, s.session_code, s.scope, s.granted_by, s.status, s.expires_at, s.created_at,
              b.name AS business_name, bp.primary_sector
       FROM remote_support_sessions s
       LEFT JOIN businesses b ON b.id = s.business_id
       LEFT JOIN business_profiles bp ON bp.business_id = s.business_id
       WHERE s.status = 'active' AND s.expires_at > ?
       ORDER BY s.created_at DESC LIMIT 50`
    )
    .all(now) as any[];

  const remoteNodes = db
    .prepare(
      `SELECT * FROM remote_support_nodes
       WHERE status = 'active' AND expires_at > ?
       ORDER BY last_heartbeat_at DESC LIMIT 100`
    )
    .all(now) as any[];

  const byCode = new Map<string, any>();

  for (const r of remoteNodes) {
    byCode.set(r.session_code, {
      sessionCode: r.session_code,
      source: 'remote_agent',
      businessId: r.business_id,
      businessName: r.business_name || r.customer_name || 'Uzak Müşteri Terminali',
      licenseKeyHint: r.license_key_hint || null,
      osPlatform: r.os_platform || 'unknown',
      osArch: r.os_arch || 'unknown',
      distroName: r.distro_name || r.os_platform || 'Bilinmiyor',
      appVersion: r.app_version || getInstalledAppVersion(),
      runtimeStrategy: r.runtime_strategy || 'plan_c_portable_kiosk',
      scope: r.scope,
      expiresAt: Number(r.expires_at),
      lastHeartbeatAt: Number(r.last_heartbeat_at),
      isOnline: now - Number(r.last_heartbeat_at) < 45_000,
    });
  }

  for (const l of localSessions) {
    if (!byCode.has(l.session_code)) {
      byCode.set(l.session_code, {
        sessionCode: l.session_code,
        source: 'local_host',
        businessId: l.business_id,
        businessName: l.business_name || `Yerel İşletme (${l.business_id})`,
        licenseKeyHint: null,
        osPlatform: process.platform,
        osArch: process.arch,
        distroName: readLinuxDistroSafe(),
        appVersion: getInstalledAppVersion(),
        runtimeStrategy: 'local_server',
        scope: l.scope,
        expiresAt: Number(l.expires_at),
        lastHeartbeatAt: now,
        isOnline: true,
      });
    }
  }

  return Array.from(byCode.values());
}

export async function getAdminRemoteSessionDetail(sessionCode: string, db: DatabaseSync = getDb()) {
  const code = sessionCode.trim().toUpperCase();
  const now = Date.now();

  const localSess = db
    .prepare("SELECT * FROM remote_support_sessions WHERE session_code = ? AND status = 'active' AND expires_at > ?")
    .get(code, now) as any;

  const remoteNode = db
    .prepare("SELECT * FROM remote_support_nodes WHERE session_code = ? AND status = 'active' AND expires_at > ?")
    .get(code, now) as any;

  if (!localSess && !remoteNode) {
    return null;
  }

  const commands = db
    .prepare('SELECT * FROM remote_support_commands WHERE session_code = ? ORDER BY created_at DESC LIMIT 30')
    .all(code) as any[];

  if (localSess) {
    const diagnostics = await collectLocalSupportDiagnostics(localSess.business_id, db);
    return {
      sessionCode: code,
      mode: 'local_direct' as const,
      businessId: localSess.business_id,
      scope: localSess.scope,
      grantedBy: localSess.granted_by,
      expiresAt: Number(localSess.expires_at),
      lastHeartbeatAt: now,
      diagnostics,
      commands: commands.map((c) => ({
        id: c.id,
        commandType: c.command_type,
        status: c.status,
        issuedBy: c.issued_by,
        result: c.result_json ? JSON.parse(c.result_json) : null,
        errorMessage: c.error_message || null,
        createdAt: Number(c.created_at),
        executedAt: c.executed_at ? Number(c.executed_at) : null,
      })),
    };
  }

  return {
    sessionCode: code,
    mode: 'remote_agent_queue' as const,
    businessId: remoteNode.business_id,
    scope: remoteNode.scope,
    grantedBy: remoteNode.customer_name || remoteNode.business_name || 'Müşteri',
    expiresAt: Number(remoteNode.expires_at),
    lastHeartbeatAt: Number(remoteNode.last_heartbeat_at),
    diagnostics: JSON.parse(remoteNode.diagnostics_json || '{}'),
    commands: commands.map((c) => ({
      id: c.id,
      commandType: c.command_type,
      status: c.status,
      issuedBy: c.issued_by,
      result: c.result_json ? JSON.parse(c.result_json) : null,
      errorMessage: c.error_message || null,
      createdAt: Number(c.created_at),
      executedAt: c.executed_at ? Number(c.executed_at) : null,
    })),
  };
}

export async function dispatchAdminRemoteCommand(options: {
  sessionCode: string;
  commandType: RemoteRepairCommandType;
  payload?: Record<string, any>;
  issuedBy: string;
  db?: DatabaseSync;
}): Promise<
  | { ok: true; executedImmediately: boolean; commandId: string; status: string; result?: any }
  | { ok: false; status: number; error: string }
> {
  const db = options.db || getDb();
  const code = options.sessionCode.trim().toUpperCase();
  const now = Date.now();

  const localSess = db
    .prepare("SELECT * FROM remote_support_sessions WHERE session_code = ? AND status = 'active' AND expires_at > ?")
    .get(code, now) as any;

  const remoteNode = db
    .prepare("SELECT * FROM remote_support_nodes WHERE session_code = ? AND status = 'active' AND expires_at > ?")
    .get(code, now) as any;

  if (!localSess && !remoteNode) {
    return { ok: false, status: 404, error: 'Aktif destek oturumu bulunamadı veya süresi dolmuş.' };
  }

  const activeScope = localSess?.scope || remoteNode?.scope || 'read_diagnostics';
  const readOnlyAllowed: RemoteRepairCommandType[] = ['run_db_integrity_check', 'check_software_update'];
  if (activeScope !== 'full_assisted' && !readOnlyAllowed.includes(options.commandType)) {
    return {
      ok: false,
      status: 403,
      error: 'Bu oturum yalnızca Teşhis Okuma modunda. Müşteriden Tam Yardımlı Destek kodu isteyin.',
    };
  }

  const cmdId = `rcmd-${now}-${crypto.randomBytes(3).toString('hex')}`;

  if (localSess) {
    const execRes = await executeRemoteRepairAction({
      businessId: localSess.business_id,
      scope: localSess.scope,
      commandType: options.commandType,
      payload: options.payload,
      issuedBy: options.issuedBy,
      db,
    });
    if (!execRes.ok) {
      db.prepare(
        `INSERT INTO remote_support_commands (id, session_code, command_type, payload_json, issued_by, status, error_message, created_at, executed_at)
         VALUES (?, ?, ?, ?, ?, 'failed', ?, ?, ?)`
      ).run(cmdId, code, options.commandType, JSON.stringify(options.payload || {}), options.issuedBy, execRes.error, now, now);
      return execRes;
    }

    db.prepare(
      `INSERT INTO remote_support_commands (id, session_code, command_type, payload_json, issued_by, status, result_json, created_at, executed_at)
       VALUES (?, ?, ?, ?, ?, 'completed', ?, ?, ?)`
    ).run(cmdId, code, options.commandType, JSON.stringify(options.payload || {}), options.issuedBy, JSON.stringify(execRes.result), now, now);

    return { ok: true, executedImmediately: true, commandId: cmdId, status: 'completed', result: execRes.result };
  }

  // Queue for remote customer agent
  db.prepare(
    `INSERT INTO remote_support_commands (id, session_code, command_type, payload_json, issued_by, status, created_at)
     VALUES (?, ?, ?, ?, ?, 'pending', ?)`
  ).run(cmdId, code, options.commandType, JSON.stringify(options.payload || {}), options.issuedBy, now);

  return { ok: true, executedImmediately: false, commandId: cmdId, status: 'pending' };
}

// Outbound customer agent sync loop (only active when a remote_support_sessions is open + controlServerUrl is configured)
const pendingCompletedResults: Array<{ id: string; status: 'completed' | 'failed' | 'rejected'; result?: any; error?: string }> = [];
let syncTimer: ReturnType<typeof setInterval> | null = null;
let syncInFlight = false;

export async function runCustomerSupportOutboundSyncOnce(db: DatabaseSync = getDb()): Promise<void> {
  if (syncInFlight) return;

  const now = Date.now();
  const activeSess = db
    .prepare("SELECT * FROM remote_support_sessions WHERE status = 'active' AND expires_at > ? ORDER BY created_at DESC LIMIT 1")
    .get(now) as any;
  if (!activeSess) return;

  const controlUrl = getControlServerUrlSetting(db, activeSess.business_id || 'biz-default');
  if (!controlUrl) return;

  let rawAgentToken = '';
  if (activeSess.agent_token_enc) {
    try {
      rawAgentToken = decryptForTenant(activeSess.agent_token_enc, activeSess.business_id || 'biz-default');
    } catch {
      rawAgentToken = '';
    }
  }
  if (!rawAgentToken) return;

  syncInFlight = true;
  try {
    const diagnostics = await collectLocalSupportDiagnostics(activeSess.business_id, db);
    const completedBatch = pendingCompletedResults.splice(0, pendingCompletedResults.length);
    const sharedKey = process.env.TG_POS_REMOTE_AGENT_KEY?.trim();

    const res = await safeFetchNoSsrf(`${controlUrl}/api/remote-agent/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-TG-Agent-Token': rawAgentToken,
        ...(sharedKey ? { 'X-TG-Agent-Key': sharedKey } : {}),
      },
      body: JSON.stringify({
        sessionCode: activeSess.session_code,
        businessId: activeSess.business_id,
        businessName: diagnostics.business.businessName,
        machineFingerprint: getMachineFingerprint(),
        osPlatform: diagnostics.host.platform,
        osArch: diagnostics.host.arch,
        distroName: diagnostics.host.distroName,
        appVersion: diagnostics.host.appVersion,
        runtimeStrategy: diagnostics.host.runtimeStrategy,
        scope: activeSess.scope,
        expiresAt: Number(activeSess.expires_at),
        diagnostics,
        completedCommands: completedBatch,
      }),
      signal: AbortSignal.timeout(6000),
    });

    if (!res.ok) return;
    const data = (await res.json().catch(() => ({}))) as {
      pendingCommands?: Array<{ id: string; commandType: RemoteRepairCommandType; payload?: any; issuedBy?: string }>;
    };

    for (const cmd of data.pendingCommands || []) {
      const execRes = await executeRemoteRepairAction({
        businessId: activeSess.business_id,
        scope: activeSess.scope,
        commandType: cmd.commandType,
        payload: cmd.payload,
        issuedBy: cmd.issuedBy || 'remote-admin',
        db,
      });
      if (execRes.ok) {
        pendingCompletedResults.push({ id: cmd.id, status: 'completed', result: execRes.result });
      } else {
        pendingCompletedResults.push({
          id: cmd.id,
          status: execRes.status === 403 ? 'rejected' : 'failed',
          error: execRes.error,
        });
      }
    }
  } catch {
    // Non-fatal network retry on next tick
  } finally {
    syncInFlight = false;
  }
}

export function startRemoteSupportAgentPoller(): void {
  if (syncTimer) return;
  syncTimer = setInterval(() => {
    runCustomerSupportOutboundSyncOnce().catch(() => {});
  }, 5000);
  if (typeof syncTimer.unref === 'function') syncTimer.unref();
}
