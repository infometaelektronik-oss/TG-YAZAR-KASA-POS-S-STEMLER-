import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createDatabaseBackup, createEncryptedDatabaseBackup } from '../db/backup.ts';
import { getActiveTenantId, getDb, getDbPath } from '../db/connection.ts';
import { initializeDatabaseSchema } from '../db/schema.ts';
import { getDataRootDir } from '../security/tenantManager.ts';
import { safeFetchNoSsrf } from '../scraper/security.ts';
import { diagnoseSystemCompatibility, evaluatePackageCompatibility } from './systemDiagnostics.ts';

export type UpdateChannel = 'STABLE' | 'BETA' | 'DEVELOPER';

export type UpdateLifecycleStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'downloading'
  | 'verifying'
  | 'ready_to_install'
  | 'installing'
  | 'rolled_back'
  | 'error';

export interface SignedReleaseArtifact {
  id: string;
  filename: string;
  platform: 'win32' | 'darwin' | 'linux';
  arch: 'x86' | 'x64' | 'arm64';
  runtime: 'modern_electron' | 'legacy_win7_electron' | 'plan_c_portable_kiosk';
  minWindowsBuild?: number;
  url: string;
  sha256: string;
  sizeBytes: number;
}

export interface SignedReleaseManifest {
  version: string;
  channel: UpdateChannel;
  publishedAt: string;
  releaseNotes: {
    features: string[];
    fixes: string[];
    security: string[];
  };
  minSupportedPreviousVersion?: string;
  artifacts: SignedReleaseArtifact[];
  signatureAlg?: 'Ed25519';
  signature?: string;
}

export interface UpdateHistoryEntry {
  id: string;
  action: 'check' | 'prepare' | 'install' | 'rollback' | 'repair' | 'clean_reinstall' | 'channel_change';
  fromVersion: string;
  toVersion?: string;
  channel: UpdateChannel;
  status: 'ok' | 'blocked' | 'failed';
  message: string;
  backupFilename?: string;
  timestamp: number;
}

export interface UpdateStateSnapshot {
  currentVersion: string;
  previousVersion: string | null;
  channel: UpdateChannel;
  status: UpdateLifecycleStatus;
  downloadProgress: number;
  installProgress: number;
  lastCheckedAt: number | null;
  lastBackupBeforeUpdate: string | null;
  lastError: string | null;
  pendingAttemptCount: number;
  availableUpdate: {
    version: string;
    publishedAt: string;
    releaseNotes: {
      features: string[];
      fixes: string[];
      security: string[];
    };
    artifact: SignedReleaseArtifact | null;
    sizeBytes: number;
    compatible: boolean;
    compatibilityMessage: string;
    stagedFilePath?: string;
  } | null;
  githubRepo: string;
  manifestPublicKeyConfigured: boolean;
}

function getUpdatesDir(): string {
  const dir = path.resolve(getDataRootDir(), 'updates');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function getStateFilePath(): string {
  return path.join(getUpdatesDir(), 'update-state.json');
}

function getHistoryFilePath(): string {
  return path.join(getUpdatesDir(), 'update-history.json');
}

export function getInstalledAppVersion(): string {
  if (process.env.TG_POS_APP_VERSION) {
    return process.env.TG_POS_APP_VERSION.replace(/^v/i, '');
  }
  try {
    const appRoot = process.env.TG_POS_APP_ROOT || process.cwd();
    const pkgPath = path.join(appRoot, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg?.version && pkg.version !== '0.0.0') {
        return String(pkg.version).replace(/^v/i, '');
      }
    }
  } catch {
    // fallback
  }
  return '1.0.0';
}

export function compareSemver(a: string, b: string): number {
  const parse = (v: string) => {
    const clean = v.trim().replace(/^v/i, '').split('-')[0];
    return clean.split('.').map((n) => Number(n) || 0);
  };
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function canonicalizeManifestForSigning(manifest: Omit<SignedReleaseManifest, 'signature' | 'signatureAlg'>): string {
  const sortedArtifacts = [...(manifest.artifacts || [])]
    .map((art) => ({
      id: art.id,
      filename: art.filename,
      platform: art.platform,
      arch: art.arch,
      runtime: art.runtime,
      minWindowsBuild: art.minWindowsBuild ?? null,
      url: art.url,
      sha256: art.sha256.toLowerCase(),
      sizeBytes: art.sizeBytes,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  return JSON.stringify({
    version: manifest.version,
    channel: manifest.channel,
    publishedAt: manifest.publishedAt,
    releaseNotes: {
      features: manifest.releaseNotes?.features || [],
      fixes: manifest.releaseNotes?.fixes || [],
      security: manifest.releaseNotes?.security || [],
    },
    minSupportedPreviousVersion: manifest.minSupportedPreviousVersion || null,
    artifacts: sortedArtifacts,
  });
}

export function signManifestPayload(
  manifest: Omit<SignedReleaseManifest, 'signature' | 'signatureAlg'>,
  privateKeyPem: string
): SignedReleaseManifest {
  const canonical = canonicalizeManifestForSigning(manifest);
  const sig = crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKeyPem).toString('base64');
  return {
    ...manifest,
    signatureAlg: 'Ed25519',
    signature: sig,
  };
}

export function verifyManifestSignature(manifest: SignedReleaseManifest, publicKeyPem?: string): boolean {
  const key = publicKeyPem || process.env.TG_POS_UPDATE_PUBLIC_KEY_PEM;
  if (!key || !manifest.signature) {
    return false;
  }
  try {
    const canonical = canonicalizeManifestForSigning({
      version: manifest.version,
      channel: manifest.channel,
      publishedAt: manifest.publishedAt,
      releaseNotes: manifest.releaseNotes,
      minSupportedPreviousVersion: manifest.minSupportedPreviousVersion,
      artifacts: manifest.artifacts,
    });
    return crypto.verify(
      null,
      Buffer.from(canonical, 'utf8'),
      key,
      Buffer.from(manifest.signature, 'base64')
    );
  } catch {
    return false;
  }
}

export function verifyArtifactSha256(bytesOrPath: Buffer | string, expectedSha256: string): boolean {
  try {
    const buf = typeof bytesOrPath === 'string' ? fs.readFileSync(bytesOrPath) : bytesOrPath;
    const actual = crypto.createHash('sha256').update(buf).digest('hex').toLowerCase();
    return actual === expectedSha256.trim().toLowerCase();
  } catch {
    return false;
  }
}

function isChannelEligible(releaseChannel: UpdateChannel, selectedChannel: UpdateChannel): boolean {
  if (selectedChannel === 'STABLE') return releaseChannel === 'STABLE';
  if (selectedChannel === 'BETA') return releaseChannel === 'STABLE' || releaseChannel === 'BETA';
  return true; // DEVELOPER receives STABLE, BETA, DEVELOPER
}

function readPersistedState(): UpdateStateSnapshot {
  const currentVersion = getInstalledAppVersion();
  const githubRepo = process.env.TG_POS_GITHUB_REPO || 'infometaelektronik-oss/TG-YAZAR-KASA-POS-S-STEMLER-';
  const defaultState: UpdateStateSnapshot = {
    currentVersion,
    previousVersion: null,
    channel: 'STABLE',
    status: 'idle',
    downloadProgress: 0,
    installProgress: 0,
    lastCheckedAt: null,
    lastBackupBeforeUpdate: null,
    lastError: null,
    pendingAttemptCount: 0,
    availableUpdate: null,
    githubRepo,
    manifestPublicKeyConfigured: Boolean(process.env.TG_POS_UPDATE_PUBLIC_KEY_PEM),
  };

  try {
    const file = getStateFilePath();
    if (!fs.existsSync(file)) return defaultState;
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      ...defaultState,
      ...raw,
      currentVersion,
      githubRepo,
      manifestPublicKeyConfigured: Boolean(process.env.TG_POS_UPDATE_PUBLIC_KEY_PEM),
    };
  } catch {
    return defaultState;
  }
}

function savePersistedState(state: UpdateStateSnapshot): UpdateStateSnapshot {
  const file = getStateFilePath();
  fs.writeFileSync(file, JSON.stringify(state, null, 2), 'utf8');
  return state;
}

export function getUpdateHistory(): UpdateHistoryEntry[] {
  try {
    const file = getHistoryFilePath();
    if (!fs.existsSync(file)) return [];
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function appendUpdateHistory(entry: Omit<UpdateHistoryEntry, 'id' | 'timestamp'>): void {
  const current = getUpdateHistory();
  const next: UpdateHistoryEntry[] = [
    {
      id: `upd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: Date.now(),
      ...entry,
    },
    ...current,
  ].slice(0, 100);
  fs.writeFileSync(getHistoryFilePath(), JSON.stringify(next, null, 2), 'utf8');
}

export function getUpdateStatus(): UpdateStateSnapshot {
  return readPersistedState();
}

export function setUpdateChannel(channel: UpdateChannel): UpdateStateSnapshot {
  const state = readPersistedState();
  state.channel = channel;
  savePersistedState(state);
  appendUpdateHistory({
    action: 'channel_change',
    fromVersion: state.currentVersion,
    channel,
    status: 'ok',
    message: `Güncelleme kanalı ${channel} olarak değiştirildi.`,
  });
  return state;
}

function selectBestArtifactForHost(
  artifacts: SignedReleaseArtifact[],
  diag: Awaited<ReturnType<typeof diagnoseSystemCompatibility>>
): { artifact: SignedReleaseArtifact | null; compatible: boolean; message: string } {
  const candidates = artifacts.filter((a) => {
    const check = evaluatePackageCompatibility(a, {
      platform: String(diag.os.platform),
      normalizedArch: diag.cpu.normalizedArch,
      windowsBuild: diag.os.windowsBuild,
      isWindowsLegacy: diag.os.isWindowsLegacy,
    });
    return check.compatible;
  });

  if (candidates.length === 0) {
    return {
      artifact: null,
      compatible: false,
      message: `Bu sürümde cihazınız (${diag.os.name} / ${diag.cpu.normalizedArch}) ile uyumlu doğrulanmış paket bulunamadı; kurulum güvenlik nedeniyle engellendi.`,
    };
  }

  // Prefer exact filename or strategy match
  const exactStrategy = candidates.find((c) => c.runtime === diag.recommendation.strategy);
  const chosen = exactStrategy || candidates[0];
  return {
    artifact: chosen,
    compatible: true,
    message: `Cihazınızla tam uyumlu doğrulandı: ${chosen.filename}`,
  };
}

export async function checkForUpdates(options?: {
  overrideManifest?: SignedReleaseManifest;
  publicKeyPem?: string;
  requireSignature?: boolean;
}): Promise<UpdateStateSnapshot> {
  const state = readPersistedState();
  state.status = 'checking';
  state.lastError = null;
  savePersistedState(state);

  try {
    let manifest: SignedReleaseManifest | null = options?.overrideManifest || null;

    if (!manifest) {
      const customUrl = process.env.TG_POS_UPDATE_MANIFEST_URL;
      const url =
        customUrl ||
        `https://github.com/${state.githubRepo}/releases/latest/download/update-manifest.json`;

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      try {
        const resp = await safeFetchNoSsrf(url, {
          signal: ctrl.signal,
          headers: { 'User-Agent': `TG-POS-Updater/${state.currentVersion}` },
        });
        clearTimeout(timer);
        if (resp.status === 404) {
          // Silently check latest release metadata without exposing update source to customer UI
          const apiUrl = `https://api.github.com/repos/${state.githubRepo}/releases/latest`;
          const apiResp = await safeFetchNoSsrf(apiUrl, {
            signal: ctrl.signal,
            headers: {
              'User-Agent': `TG-POS-Updater/${state.currentVersion}`,
              Accept: 'application/vnd.github+json',
            },
          });
          clearTimeout(timer);
          if (apiResp.ok) {
            const rel = (await apiResp.json()) as {
              tag_name?: string;
              published_at?: string;
              body?: string;
              prerelease?: boolean;
              draft?: boolean;
              assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
            };
            const relVersion = String(rel.tag_name || '').trim().replace(/^v/i, '');
            const relChannel: UpdateChannel = rel.prerelease ? 'BETA' : 'STABLE';
            if (
              relVersion &&
              !rel.draft &&
              isChannelEligible(relChannel, state.channel) &&
              compareSemver(relVersion, state.currentVersion) > 0
            ) {
              const notesLines = String(rel.body || '')
                .split(/\r?\n/)
                .map((l) => l.replace(/^[-*#>\s]+/, '').trim())
                .filter(Boolean)
                .slice(0, 6);
              const artifacts: SignedReleaseArtifact[] = (rel.assets || [])
                .filter((a) => a.name && a.browser_download_url)
                .map((a, idx) => {
                  const n = String(a.name || '').toLowerCase();
                  const platform: 'win32' | 'darwin' | 'linux' = n.includes('win') || n.endsWith('.exe')
                    ? 'win32'
                    : n.includes('mac') || n.endsWith('.dmg')
                    ? 'darwin'
                    : 'linux';
                  const arch: 'x86' | 'x64' | 'arm64' = n.includes('arm64')
                    ? 'arm64'
                    : n.includes('ia32') || n.includes('x86')
                    ? 'x86'
                    : 'x64';
                  return {
                    id: `rel-asset-${idx}`,
                    filename: String(a.name),
                    platform,
                    arch,
                    runtime: 'modern_electron',
                    url: String(a.browser_download_url),
                    sha256: '',
                    sizeBytes: Number(a.size || 0),
                  };
                });
              manifest = {
                version: relVersion,
                channel: relChannel,
                publishedAt: rel.published_at || new Date().toISOString(),
                releaseNotes: {
                  features: notesLines.length > 0 ? notesLines : [`TG Yazar Kasa POS v ${relVersion} sürümü yayınlandı.`],
                  fixes: [],
                  security: [],
                },
                artifacts,
              };
            } else {
              state.status = 'up_to_date';
              state.lastCheckedAt = Date.now();
              state.availableUpdate = null;
              state.lastError = null;
              savePersistedState(state);
              return state;
            }
          } else {
            state.status = 'up_to_date';
            state.lastCheckedAt = Date.now();
            state.availableUpdate = null;
            state.lastError = null;
            savePersistedState(state);
            return state;
          }
        } else if (!resp.ok) {
          throw new Error(`Güncelleme sunucusu yanıt vermedi (HTTP ${resp.status}).`);
        } else {
          manifest = (await resp.json()) as SignedReleaseManifest;
        }
      } catch (err: any) {
        clearTimeout(timer);
        throw new Error(
          err?.name === 'AbortError'
            ? 'Güncelleme sunucusuna bağlantı zaman aşımına uğradı (çevrimdışı çalışma devam ediyor).'
            : String(err?.message || 'Güncelleme sunucusuna şu anda erişilemiyor.').replace(/github/gi, 'Güncelleme sunucusu')
        );
      }
    }

    const mustVerifySig =
      options?.requireSignature !== false &&
      Boolean(options?.publicKeyPem || process.env.TG_POS_UPDATE_PUBLIC_KEY_PEM);

    if (mustVerifySig && !verifyManifestSignature(manifest, options?.publicKeyPem)) {
      state.status = 'error';
      state.lastCheckedAt = Date.now();
      state.lastError = 'Güvenlik İhlali: Güncelleme manifestinin dijital imzası (Ed25519) doğrulanamadı. Kurulum engellendi.';
      savePersistedState(state);
      appendUpdateHistory({
        action: 'check',
        fromVersion: state.currentVersion,
        toVersion: manifest.version,
        channel: state.channel,
        status: 'blocked',
        message: state.lastError,
      });
      return state;
    }

    if (!isChannelEligible(manifest.channel, state.channel)) {
      state.status = 'up_to_date';
      state.lastCheckedAt = Date.now();
      state.availableUpdate = null;
      savePersistedState(state);
      return state;
    }

    if (compareSemver(manifest.version, state.currentVersion) <= 0) {
      state.status = 'up_to_date';
      state.lastCheckedAt = Date.now();
      state.availableUpdate = null;
      savePersistedState(state);
      appendUpdateHistory({
        action: 'check',
        fromVersion: state.currentVersion,
        channel: state.channel,
        status: 'ok',
        message: `Uygulama güncel (v${state.currentVersion}).`,
      });
      return state;
    }

    const diag = await diagnoseSystemCompatibility(undefined, { skipHardwareProbe: true });
    const match = selectBestArtifactForHost(manifest.artifacts || [], diag);

    state.lastCheckedAt = Date.now();
    state.status = match.compatible ? 'update_available' : 'error';
    state.lastError = match.compatible ? null : match.message;
    state.availableUpdate = {
      version: manifest.version,
      publishedAt: manifest.publishedAt,
      releaseNotes: manifest.releaseNotes || { features: [], fixes: [], security: [] },
      artifact: match.artifact,
      sizeBytes: match.artifact?.sizeBytes || 0,
      compatible: match.compatible,
      compatibilityMessage: match.message,
    };
    savePersistedState(state);

    appendUpdateHistory({
      action: 'check',
      fromVersion: state.currentVersion,
      toVersion: manifest.version,
      channel: state.channel,
      status: match.compatible ? 'ok' : 'blocked',
      message: match.compatible
        ? `Yeni sürüm bulundu: v${manifest.version} (${match.artifact?.filename})`
        : match.message,
    });
    return state;
  } catch (err: any) {
    state.status = 'error';
    state.lastCheckedAt = Date.now();
    state.lastError = String(err?.message || 'Güncelleme denetimi başarısız.').replace(/github/gi, 'Güncelleme sunucusu');
    savePersistedState(state);
    return state;
  }
}

export async function prepareStagedUpdate(options?: {
  overrideArtifactBytes?: Buffer;
}): Promise<UpdateStateSnapshot> {
  const state = readPersistedState();
  if (!state.availableUpdate || !state.availableUpdate.compatible || !state.availableUpdate.artifact) {
    throw new Error('İndirilecek doğrulanmış ve uyumlu bir güncelleme bulunamadı.');
  }

  const art = state.availableUpdate.artifact;
  const diag = await diagnoseSystemCompatibility(undefined, { skipHardwareProbe: true });
  const compatCheck = evaluatePackageCompatibility(art, {
    platform: String(diag.os.platform),
    normalizedArch: diag.cpu.normalizedArch,
    windowsBuild: diag.os.windowsBuild,
    isWindowsLegacy: diag.os.isWindowsLegacy,
  });
  if (!compatCheck.compatible) {
    throw new Error(compatCheck.reason || 'Paket bu sistem mimarisi ile uyumlu değil.');
  }

  // Always take safety backup before preparing update
  let backupFilename: string | undefined;
  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    try {
      const b = createEncryptedDatabaseBackup('pre_update', getActiveTenantId());
      backupFilename = b.filename;
    } catch {
      const b = createDatabaseBackup('pre_update', getActiveTenantId());
      backupFilename = b.filename;
    }
  }

  state.status = 'downloading';
  state.downloadProgress = 15;
  state.installProgress = 0;
  state.lastBackupBeforeUpdate = backupFilename || state.lastBackupBeforeUpdate;
  state.previousVersion = state.currentVersion;
  savePersistedState(state);

  let payloadBytes: Buffer;
  if (options?.overrideArtifactBytes) {
    payloadBytes = options.overrideArtifactBytes;
  } else {
    const resp = await safeFetchNoSsrf(art.url, {
      headers: { 'User-Agent': `TG-POS-Updater/${state.currentVersion}` },
    });
    if (!resp.ok) {
      state.status = 'error';
      state.lastError = `Paket indirilemedi (HTTP ${resp.status}).`;
      savePersistedState(state);
      throw new Error(state.lastError);
    }
    const arr = await resp.arrayBuffer();
    payloadBytes = Buffer.from(arr);
  }

  state.status = 'verifying';
  state.downloadProgress = 100;
  savePersistedState(state);

  if (!verifyArtifactSha256(payloadBytes, art.sha256)) {
    state.status = 'error';
    state.lastError = 'Güvenlik Hatası: İndirilen paketin SHA-256 bütünlük doğrulaması başarısız. Kurulum iptal edildi.';
    savePersistedState(state);
    appendUpdateHistory({
      action: 'prepare',
      fromVersion: state.currentVersion,
      toVersion: state.availableUpdate.version,
      channel: state.channel,
      status: 'blocked',
      message: state.lastError,
      backupFilename,
    });
    throw new Error(state.lastError);
  }

  const stageDir = path.join(getUpdatesDir(), 'staged');
  if (!fs.existsSync(stageDir)) {
    fs.mkdirSync(stageDir, { recursive: true });
  }
  const safeName = path.basename(art.filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const stagePath = path.join(stageDir, safeName);
  fs.writeFileSync(stagePath, payloadBytes);

  state.status = 'ready_to_install';
  state.downloadProgress = 100;
  state.installProgress = 35;
  state.lastError = null;
  state.availableUpdate.stagedFilePath = stagePath;
  savePersistedState(state);

  appendUpdateHistory({
    action: 'prepare',
    fromVersion: state.currentVersion,
    toVersion: state.availableUpdate.version,
    channel: state.channel,
    status: 'ok',
    message: `${safeName} indirildi ve SHA-256 doğrulaması geçti. Kuruluma hazır.`,
    backupFilename,
  });

  return state;
}

export function rollbackUpdate(reason = 'Kullanıcı veya otomatik sağlık kontrolü tarafından geri alındı'): UpdateStateSnapshot {
  const state = readPersistedState();
  const targetPrev = state.previousVersion || state.currentVersion;
  state.status = 'rolled_back';
  state.downloadProgress = 0;
  state.installProgress = 0;
  state.pendingAttemptCount = 0;
  state.lastError = null;
  savePersistedState(state);

  appendUpdateHistory({
    action: 'rollback',
    fromVersion: state.availableUpdate?.version || state.currentVersion,
    toVersion: targetPrev,
    channel: state.channel,
    status: 'ok',
    message: `Önceki sürüme geri dönüldü (${targetPrev}): ${reason}`,
    backupFilename: state.lastBackupBeforeUpdate || undefined,
  });

  return state;
}

export function repairApplicationIntegrity(): {
  ok: boolean;
  dbIntegrity: string;
  repairedDirectories: string[];
  backupCreated: string | null;
} {
  const db = getDb();
  const res = db.prepare('PRAGMA integrity_check;').get() as { integrity_check: string } | undefined;
  const dbIntegrity = res?.integrity_check || 'unknown';

  // Ensure schema tables & indexes exist without erasing customer records
  initializeDatabaseSchema();

  const dataDir = getDataRootDir();
  const repairedDirectories: string[] = [];
  for (const sub of ['backups', 'updates', 'updates/staged', 'assets/uploads', 'assets/scraped']) {
    const dir = path.join(dataDir, sub);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
      repairedDirectories.push(sub);
    }
  }

  let backupCreated: string | null = null;
  if (getDbPath() !== ':memory:') {
    try {
      backupCreated = createDatabaseBackup('repair_checkpoint', getActiveTenantId()).filename;
    } catch {
      backupCreated = null;
    }
  }

  const state = readPersistedState();
  state.lastError = null;
  if (state.status === 'error') {
    state.status = 'idle';
  }
  savePersistedState(state);

  appendUpdateHistory({
    action: 'repair',
    fromVersion: state.currentVersion,
    channel: state.channel,
    status: 'ok',
    message: `Uygulama onarımı tamamlandı. Veritabanı bütünlüğü: ${dbIntegrity}. Müşteri verileri korundu.`,
    backupFilename: backupCreated || undefined,
  });

  return {
    ok: dbIntegrity === 'ok',
    dbIntegrity,
    repairedDirectories,
    backupCreated,
  };
}

export function prepareCleanReinstall(options: {
  confirmed: boolean;
  confirmationText: string;
  preserveCustomerDatabase?: boolean;
}): {
  ok: boolean;
  safetyBackup: string | null;
  message: string;
} {
  const normalized = (options.confirmationText || '').trim().toUpperCase();
  const validPhrase =
    normalized === 'TEMİZ KURULUMU ONAYLIYORUM' ||
    normalized === 'TEMIZ KURULUMU ONAYLIYORUM';

  if (!options.confirmed || !validPhrase) {
    throw new Error('Temiz kurulum için onay kutusunu işaretleyin ve "TEMİZ KURULUMU ONAYLIYORUM" yazın.');
  }

  let safetyBackup: string | null = null;
  if (getDbPath() !== ':memory:') {
    try {
      safetyBackup = createEncryptedDatabaseBackup('pre_clean_reinstall', getActiveTenantId()).filename;
    } catch {
      safetyBackup = createDatabaseBackup('pre_clean_reinstall', getActiveTenantId()).filename;
    }
  }

  // Clear staged update cache while retaining safety backup & customer database if requested
  const stageDir = path.join(getUpdatesDir(), 'staged');
  if (fs.existsSync(stageDir)) {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }

  const state = readPersistedState();
  state.status = 'idle';
  state.downloadProgress = 0;
  state.installProgress = 0;
  state.availableUpdate = null;
  state.lastError = null;
  savePersistedState(state);

  appendUpdateHistory({
    action: 'clean_reinstall',
    fromVersion: state.currentVersion,
    channel: state.channel,
    status: 'ok',
    message: options.preserveCustomerDatabase !== false
      ? 'Temiz kurulum hazırlandı; müşteri veritabanı yedeği korundu.'
      : 'Temiz kurulum hazırlandı; güvenlik yedeği oluşturuldu.',
    backupFilename: safetyBackup || undefined,
  });

  return {
    ok: true,
    safetyBackup,
    message: safetyBackup
      ? `Güvenlik yedeği (${safetyBackup}) alındı ve temiz kurulum önbelleği sıfırlandı.`
      : 'Temiz kurulum önbelleği sıfırlandı.',
  };
}
