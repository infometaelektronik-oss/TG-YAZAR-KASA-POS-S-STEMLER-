const { app, BrowserWindow, ipcMain, screen, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

// Single-instance lock prevents parallel writes against local SQLite DB
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

// Disable GPU acceleration on legacy Windows 7/8/8.1 or old GPUs to guarantee clean 2D POS rendering
const osRelease = os.release();
const isLegacyWindows =
  process.platform === 'win32' &&
  (osRelease.startsWith('6.1') || osRelease.startsWith('6.2') || osRelease.startsWith('6.3'));

if (isLegacyWindows || process.env.TG_POS_DISABLE_GPU === '1') {
  app.disableHardwareAcceleration();
}

const APP_ROOT = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
const UNPACKED_ROOT = APP_ROOT.endsWith('.asar')
  ? APP_ROOT.replace(/\.asar$/, '.asar.unpacked')
  : APP_ROOT;
const SERVER_APP_ROOT = fs.existsSync(path.join(UNPACKED_ROOT, 'dist-server'))
  ? UNPACKED_ROOT
  : APP_ROOT;
const DATA_DIR = path.join(app.getPath('userData'), 'tg-pos-data');
const LOGS_DIR = path.join(DATA_DIR, 'logs');
const LOG_FILE = path.join(LOGS_DIR, 'desktop-main.log');
const UPDATES_STATE_FILE = path.join(DATA_DIR, 'updates', 'update-state.json');
const CUSTOMER_DISPLAY_CONFIG_FILE = path.join(DATA_DIR, 'customer-display-config.json');

const GITHUB_OWNER = 'infometaelektronik-oss';
const GITHUB_REPO = 'TG-YAZAR-KASA-POS-S-STEMLER-';

let mainWindow = null;
let bootSplashWindow = null;
let customerDisplayWindow = null;
let customerDisplayTargetId = null;
let lastCustomerDisplayPayload = null;
let serverProc = null;
let activePort = 0;
let updaterInitialized = false;
let lastAutoUpdateState = null;

function appendLog(line) {
  try {
    if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });
    fs.appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch {
    // ignore logging failure
  }
}

function ensureLocalDataDirectories() {
  for (const sub of ['', 'logs', 'backups', 'updates', 'updates/staged', 'assets/uploads', 'assets/scraped']) {
    const dir = sub ? path.join(DATA_DIR, sub) : DATA_DIR;
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function backupSqliteBeforeUpdate() {
  try {
    ensureLocalDataDirectories();
    const backupsDir = path.join(DATA_DIR, 'backups');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const candidateFiles = [];
    const rootDb = path.join(DATA_DIR, 'tg_pos.db');
    if (fs.existsSync(rootDb)) candidateFiles.push(rootDb);

    const tenantsDir = path.join(DATA_DIR, 'tenants');
    if (fs.existsSync(tenantsDir)) {
      for (const f of fs.readdirSync(tenantsDir)) {
        if (f.endsWith('.db')) candidateFiles.push(path.join(tenantsDir, f));
      }
    }

    let copied = 0;
    for (const src of candidateFiles) {
      const dest = path.join(backupsDir, `pre-auto-update-${stamp}-${path.basename(src)}`);
      fs.copyFileSync(src, dest);
      copied++;
    }
    appendLog(`Pre-update SQLite backup completed (${copied} database files backed up).`);
    return { ok: true, count: copied };
  } catch (err) {
    appendLog(`Pre-update SQLite backup failed: ${err?.message || err}`);
    return { ok: false, error: err?.message || String(err) };
  }
}

function getFreeLoopbackPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const port = addr && typeof addr === 'object' ? addr.port : 3477;
      srv.close(() => resolve(port));
    });
  });
}

function waitForHealth(port, timeoutMs = 15000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const req = http.get(
        {
          host: '127.0.0.1',
          port,
          path: '/api/health',
          timeout: 1200,
        },
        (res) => {
          res.resume();
          if (res.statusCode === 200) {
            resolve(true);
          } else if (Date.now() - startedAt < timeoutMs) {
            setTimeout(attempt, 220);
          } else {
            reject(new Error(`Server /api/health returned HTTP ${res.statusCode}`));
          }
        }
      );
      req.on('error', () => {
        if (Date.now() - startedAt < timeoutMs) {
          setTimeout(attempt, 220);
        } else {
          reject(new Error('Yerel POS sunucusu zamanında yanıt vermedi.'));
        }
      });
    };
    attempt();
  });
}

function resolveServerEntrypoint() {
  const nodeMajor = Number(process.versions.node.split('.')[0] || 0);
  const modernBundle = path.join(SERVER_APP_ROOT, 'dist-server', 'server.cjs');
  const legacyBundle = path.join(SERVER_APP_ROOT, 'dist-server', 'server-legacy.cjs');

  if (nodeMajor < 22 && fs.existsSync(legacyBundle)) {
    return { command: process.execPath, args: [legacyBundle], isDevTsx: false };
  }
  if (fs.existsSync(modernBundle)) {
    return { command: process.execPath, args: [modernBundle], isDevTsx: false };
  }
  if (fs.existsSync(legacyBundle)) {
    return { command: process.execPath, args: [legacyBundle], isDevTsx: false };
  }
  return { command: process.execPath, args: [path.join(SERVER_APP_ROOT, 'server.ts')], isDevTsx: true };
}

function resolveUiEntryFile() {
  const unpackedUi = path.join(UNPACKED_ROOT, 'dist', 'index.html');
  const asarUi = path.join(APP_ROOT, 'dist', 'index.html');
  if (fs.existsSync(unpackedUi)) return unpackedUi;
  if (fs.existsSync(asarUi)) return asarUi;
  return null;
}

function recordPostUpdateBootRollbackCheck(failed) {
  try {
    if (!fs.existsSync(UPDATES_STATE_FILE)) return;
    const state = JSON.parse(fs.readFileSync(UPDATES_STATE_FILE, 'utf8'));
    if (failed && (state.status === 'installing' || state.pendingAttemptCount > 0)) {
      state.pendingAttemptCount = Number(state.pendingAttemptCount || 0) + 1;
      if (state.pendingAttemptCount >= 2) {
        state.status = 'rolled_back';
        state.lastError = 'Güncelleme sonrası açılış başarısız olduğu için sistem önceki güvenli duruma geri alındı.';
        state.pendingAttemptCount = 0;
        appendLog('Post-update boot failed repeatedly; marked update state as rolled_back.');
      }
      fs.writeFileSync(UPDATES_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
    } else if (!failed && state.pendingAttemptCount > 0) {
      state.pendingAttemptCount = 0;
      state.status = 'up_to_date';
      fs.writeFileSync(UPDATES_STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
    }
  } catch {
    // ignore
  }
}

async function startEmbeddedServer() {
  ensureLocalDataDirectories();

  if (serverProc && !serverProc.killed && activePort > 0) {
    try {
      await waitForHealth(activePort, 2500);
      return activePort;
    } catch {
      try {
        serverProc.kill('SIGTERM');
      } catch {
        // ignore
      }
      serverProc = null;
      activePort = 0;
    }
  }

  activePort = await getFreeLoopbackPort();
  const entry = resolveServerEntrypoint();
  const uiIndexPath = resolveUiEntryFile();
  const distDirExists = Boolean(uiIndexPath);

  appendLog(
    `Starting local POS server on 127.0.0.1:${activePort} (entry=${entry.args[0]}, appRoot=${APP_ROOT}, serverRoot=${SERVER_APP_ROOT}, uiIndex=${uiIndexPath || 'vite-dev'}, dataDir=${DATA_DIR})`
  );

  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: distDirExists ? 'production' : 'development',
    PORT: String(activePort),
    TG_POS_DESKTOP: '1',
    TG_POS_APP_ROOT: SERVER_APP_ROOT,
    TG_POS_DATA_DIR: DATA_DIR,
    TG_POS_APP_VERSION: app.getVersion(),
  };

  serverProc = spawn(entry.command, entry.args, {
    cwd: SERVER_APP_ROOT,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  serverProc.stdout.on('data', (chunk) => appendLog(`[server] ${String(chunk).trim()}`));
  serverProc.stderr.on('data', (chunk) => appendLog(`[server-err] ${String(chunk).trim()}`));
  serverProc.on('exit', (code) => {
    appendLog(`Local POS server exited with code ${code}`);
    serverProc = null;
  });

  await waitForHealth(activePort, 18000);
  recordPostUpdateBootRollbackCheck(false);
  return activePort;
}

function readCustomerDisplayConfig() {
  try {
    if (fs.existsSync(CUSTOMER_DISPLAY_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(CUSTOMER_DISPLAY_CONFIG_FILE, 'utf8'));
      return {
        autoOpen: parsed?.autoOpen !== false,
        preferredDisplayId:
          typeof parsed?.preferredDisplayId === 'number' && Number.isFinite(parsed.preferredDisplayId)
            ? parsed.preferredDisplayId
            : null,
      };
    }
  } catch {
    // ignore corrupt config
  }
  return { autoOpen: true, preferredDisplayId: null };
}

function writeCustomerDisplayConfig(nextCfg) {
  try {
    ensureLocalDataDirectories();
    const merged = {
      ...readCustomerDisplayConfig(),
      ...nextCfg,
    };
    fs.writeFileSync(CUSTOMER_DISPLAY_CONFIG_FILE, JSON.stringify(merged, null, 2), 'utf8');
    return merged;
  } catch {
    return readCustomerDisplayConfig();
  }
}

function resolveDisplaysLayout(preferredDisplayId = null) {
  const allDisplays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  let mainDisplay = primary;
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainDisplay = screen.getDisplayMatching(mainWindow.getBounds());
    } catch {
      mainDisplay = primary;
    }
  }
  const secondaryDisplays = allDisplays.filter((d) => d.id !== mainDisplay.id);
  let targetDisplay = null;
  if (preferredDisplayId !== null) {
    targetDisplay = secondaryDisplays.find((d) => d.id === preferredDisplayId) || null;
  }
  if (!targetDisplay && secondaryDisplays.length > 0) {
    targetDisplay = secondaryDisplays[0];
  }
  return { allDisplays, primary, mainDisplay, secondaryDisplays, targetDisplay };
}

function buildCustomerDisplayStatus() {
  const cfg = readCustomerDisplayConfig();
  const { allDisplays, primary, mainDisplay, secondaryDisplays } = resolveDisplaysLayout(cfg.preferredDisplayId);
  const isActive = Boolean(customerDisplayWindow && !customerDisplayWindow.isDestroyed());
  return {
    isDesktop: true,
    autoOpen: cfg.autoOpen,
    preferredDisplayId: cfg.preferredDisplayId,
    active: isActive,
    activeDisplayId: isActive ? customerDisplayTargetId : null,
    secondaryCount: secondaryDisplays.length,
    displays: allDisplays.map((d, idx) => ({
      id: d.id,
      label: d.label ? `${d.label} (${d.bounds.width}×${d.bounds.height})` : `Ekran ${idx + 1} (${d.bounds.width}×${d.bounds.height})`,
      isPrimary: d.id === primary.id,
      isMainWindowDisplay: d.id === mainDisplay.id,
      isCustomerWindowDisplay: isActive && customerDisplayTargetId === d.id,
      bounds: { ...d.bounds },
      scaleFactor: Number(d.scaleFactor || 1),
    })),
  };
}

function closeCustomerDisplayWindow() {
  if (customerDisplayWindow && !customerDisplayWindow.isDestroyed()) {
    try {
      customerDisplayWindow.close();
    } catch {
      // ignore
    }
  }
  customerDisplayWindow = null;
  customerDisplayTargetId = null;
}

function openCustomerDisplayOnSecondPanel(port, options = {}) {
  if (!port) return { ok: false, reason: 'server_not_ready' };
  const cfg = readCustomerDisplayConfig();
  const preferredId = options.displayId !== undefined ? options.displayId : cfg.preferredDisplayId;
  const { allDisplays, mainDisplay, targetDisplay } = resolveDisplaysLayout(preferredId);
  const chosenDisplay = targetDisplay || (options.forceIfSingle ? mainDisplay : null);

  if (!chosenDisplay) {
    return {
      ok: false,
      reason: 'no_secondary_display',
      displayCount: allDisplays.length,
      activeDisplayId: null,
    };
  }

  const isSecondary = chosenDisplay.id !== mainDisplay.id;
  const bounds = chosenDisplay.bounds;

  if (customerDisplayWindow && !customerDisplayWindow.isDestroyed()) {
    customerDisplayTargetId = chosenDisplay.id;
    try {
      customerDisplayWindow.setFullScreen(false);
      customerDisplayWindow.setBounds(bounds);
      if (isSecondary) {
        customerDisplayWindow.setFullScreen(true);
      }
      customerDisplayWindow.showInactive();
      if (lastCustomerDisplayPayload) {
        customerDisplayWindow.webContents.send('desktop:customer-display-update', lastCustomerDisplayPayload);
      }
    } catch (err) {
      appendLog(`Failed updating customer display bounds: ${err?.message}`);
    }
    return { ok: true, activeDisplayId: chosenDisplay.id, displayCount: allDisplays.length };
  }

  const iconPath = resolveAppIconPath();
  customerDisplayTargetId = chosenDisplay.id;
  customerDisplayWindow = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    fullscreen: isSecondary,
    frame: !isSecondary,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#020714',
    icon: iconPath,
    title: `TG POS Yazar Kasa v${app.getVersion()} — Müşteri Ekranı`,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  customerDisplayWindow.once('ready-to-show', () => {
    if (!customerDisplayWindow || customerDisplayWindow.isDestroyed()) return;
    try {
      customerDisplayWindow.setBounds(bounds);
      if (isSecondary) {
        customerDisplayWindow.setFullScreen(true);
      }
      customerDisplayWindow.showInactive();
      if (lastCustomerDisplayPayload) {
        customerDisplayWindow.webContents.send('desktop:customer-display-update', lastCustomerDisplayPayload);
      }
    } catch {
      // ignore
    }
  });

  customerDisplayWindow.on('closed', () => {
    customerDisplayWindow = null;
    customerDisplayTargetId = null;
  });

  customerDisplayWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  customerDisplayWindow.loadURL(`http://127.0.0.1:${port}/#/customer-display`);
  appendLog(`Customer screen launched automatically on display #${chosenDisplay.id} (${bounds.width}x${bounds.height} @ ${bounds.x},${bounds.y})`);
  return { ok: true, activeDisplayId: chosenDisplay.id, displayCount: allDisplays.length };
}

function resolveAppIconPath() {
  const icoPath = path.join(SERVER_APP_ROOT, 'build', 'icon.ico');
  const primaryIcon = path.join(SERVER_APP_ROOT, 'build', 'icon.png');
  const legacyIcon = path.join(SERVER_APP_ROOT, 'public', 'assets', 'aistudio', 'TG_Yazar_Kasa_POS__konu_85b31b65.png');
  const asarPrimaryIcon = path.join(APP_ROOT, 'build', 'icon.png');
  if (process.platform === 'win32' && fs.existsSync(icoPath)) return icoPath;
  if (fs.existsSync(primaryIcon)) return primaryIcon;
  if (fs.existsSync(legacyIcon)) return legacyIcon;
  if (fs.existsSync(asarPrimaryIcon)) return asarPrimaryIcon;
  return undefined;
}

function closeBootSplashWindow() {
  if (bootSplashWindow && !bootSplashWindow.isDestroyed()) {
    try {
      bootSplashWindow.close();
    } catch {
      // ignore
    }
  }
  bootSplashWindow = null;
}

function showBootSplashWindow() {
  if (bootSplashWindow && !bootSplashWindow.isDestroyed()) return;
  const splashFile = path.join(__dirname, 'boot-splash.html');
  bootSplashWindow = new BrowserWindow({
    width: 440,
    height: 310,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    center: true,
    backgroundColor: '#020714',
    icon: resolveAppIconPath(),
    title: `TG POS Yazar Kasa v${app.getVersion()}`,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  bootSplashWindow.loadFile(splashFile, { query: { v: app.getVersion() } }).catch(() => {});
  bootSplashWindow.on('closed', () => {
    bootSplashWindow = null;
  });
}

function ensureMainWindowShell() {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;

  const iconPath = resolveAppIconPath();
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#020714',
    autoHideMenuBar: true,
    icon: iconPath,
    title: `TG POS Yazar Kasa v${app.getVersion()}`,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on('closed', () => {
    closeCustomerDisplayWindow();
    mainWindow = null;
  });

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return; // ignore subframe or intentional ERR_ABORTED
    const msg = `Arayüz yüklenemedi (${errorCode}: ${errorDescription || 'Bilinmeyen ağ/dosya hatası'}) URL=${validatedURL}`;
    appendLog(`[did-fail-load] ${msg}`);
    showErrorFallbackScreen(msg);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    const msg = `Görsel arayüz süreci beklenmedik biçimde sonlandı (${details?.reason || 'unknown'}).`;
    appendLog(`[render-process-gone] ${msg}`);
    showErrorFallbackScreen(msg);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (activePort && url.startsWith(`http://127.0.0.1:${activePort}`)) {
      return { action: 'allow' };
    }
    try {
      const parsedUrl = new URL(url);
      if (parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:') {
        shell.openExternal(parsedUrl.toString());
      }
    } catch {
      // ignore invalid external URLs
    }
    return { action: 'deny' };
  });

  return mainWindow;
}

function showErrorFallbackScreen(reasonText) {
  closeBootSplashWindow();
  const win = ensureMainWindowShell();
  const errorFile = path.join(__dirname, 'error-screen.html');
  win
    .loadFile(errorFile, {
      query: {
        reason: String(reasonText || 'Bilinmeyen başlatma hatası.'),
        log: LOG_FILE,
        ver: app.getVersion(),
      },
    })
    .then(() => {
      if (!win.isDestroyed() && !win.isVisible()) {
        win.show();
      }
    })
    .catch((err) => {
      appendLog(`Failed loading error-screen.html: ${err?.message}`);
    });
}

function loadAppWindow(port) {
  const win = ensureMainWindowShell();
  win.once('ready-to-show', () => {
    closeBootSplashWindow();
    if (!win.isDestroyed()) {
      win.show();
      const cfg = readCustomerDisplayConfig();
      if (cfg.autoOpen) {
        openCustomerDisplayOnSecondPanel(port, { forceIfSingle: false });
      }
    }
  });
  win.loadURL(`http://127.0.0.1:${port}/`);
}

function emitAutoUpdateEvent(payload) {
  lastAutoUpdateState = {
    ...payload,
    currentVersion: app.getVersion(),
    timestamp: Date.now(),
  };
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('desktop:auto-update-event', lastAutoUpdateState);
    } catch {
      // ignore
    }
  }
}

function setupElectronAutoUpdater() {
  if (updaterInitialized) return;
  updaterInitialized = true;

  if (!autoUpdater) {
    appendLog('electron-updater module is not loaded; native auto-update disabled.');
    return;
  }

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.allowDowngrade = false;
  try {
    autoUpdater.setFeedURL({
      provider: 'github',
      owner: GITHUB_OWNER,
      repo: GITHUB_REPO,
    });
  } catch (err) {
    appendLog(`autoUpdater.setFeedURL warning: ${err?.message}`);
  }

  autoUpdater.on('checking-for-update', () => {
    appendLog('[updater] GitHub Releases üzerinden yeni sürüm denetleniyor...');
    emitAutoUpdateEvent({ phase: 'checking', message: 'GitHub Releases denetleniyor...' });
  });

  autoUpdater.on('update-available', (info) => {
    appendLog(`[updater] Yeni sürüm bulundu: v${info?.version}`);
    emitAutoUpdateEvent({
      phase: 'available',
      version: info?.version,
      releaseName: info?.releaseName,
      releaseNotes: typeof info?.releaseNotes === 'string' ? info.releaseNotes : '',
      message: `Yeni sürüm bulundu: v${info?.version}`,
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    appendLog(`[updater] Uygulama güncel (v${info?.version || app.getVersion()}).`);
    emitAutoUpdateEvent({
      phase: 'up_to_date',
      version: info?.version || app.getVersion(),
      message: `Uygulama güncel (v${app.getVersion()}).`,
    });
  });

  autoUpdater.on('download-progress', (progress) => {
    const pct = Math.round(Number(progress?.percent || 0));
    emitAutoUpdateEvent({
      phase: 'downloading',
      percent: pct,
      bytesPerSecond: progress?.bytesPerSecond,
      message: `Güncelleme indiriliyor (%${pct})...`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    appendLog(`[updater] Güncelleme indirildi ve doğrulandı: v${info?.version}`);
    emitAutoUpdateEvent({
      phase: 'downloaded',
      version: info?.version,
      percent: 100,
      message: `v${info?.version} indirildi. Kurulum onayınızı bekliyor.`,
    });
  });

  autoUpdater.on('error', (err) => {
    const rawMsg = err?.message || 'Bilinmeyen güncelleme hatası';
    appendLog(`[updater-error] ${rawMsg}`);
    emitAutoUpdateEvent({
      phase: 'error',
      message: 'Güncelleme sunucusuna şu anda ulaşılamıyor; kasa çevrimdışı modda çalışmaya devam ediyor.',
      detail: rawMsg,
    });
  });

  if (app.isPackaged || process.env.TG_POS_FORCE_UPDATER === '1') {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch((err) => {
        appendLog(`[updater] Başlangıç denetimi atlandı: ${err?.message}`);
      });
    }, 6000);

    setInterval(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 4 * 60 * 60 * 1000);
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  closeBootSplashWindow();
  if (serverProc && !serverProc.killed) {
    try {
      serverProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
});

ipcMain.handle('desktop:get-info', async () => ({
  isDesktop: true,
  isDesktopApp: true,
  appVersion: app.getVersion(),
  version: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  nodeVersion: process.versions.node,
  electronVersion: process.versions.electron,
  dataDir: DATA_DIR,
  logsDir: LOGS_DIR,
  port: activePort,
  isLegacyWindows,
  lastAutoUpdateState,
}));

ipcMain.handle('desktop:open-data-dir', async () => {
  ensureLocalDataDirectories();
  await shell.openPath(DATA_DIR);
  return { ok: true, path: DATA_DIR };
});

ipcMain.handle('desktop:open-logs-dir', async () => {
  ensureLocalDataDirectories();
  await shell.openPath(LOGS_DIR);
  return { ok: true, path: LOGS_DIR };
});

ipcMain.handle('desktop:retry-boot', async () => {
  appendLog('User triggered Retry Boot from recovery screen.');
  try {
    showBootSplashWindow();
    const port = await startEmbeddedServer();
    loadAppWindow(port);
    return { ok: true, port };
  } catch (err) {
    appendLog(`Retry Boot failed: ${err?.stack || err?.message}`);
    showErrorFallbackScreen(err?.message || 'Sunucu yeniden başlatılamadı.');
    return { ok: false, error: err?.message };
  }
});

ipcMain.handle('desktop:updater-check', async () => {
  if (!autoUpdater) {
    return { ok: false, error: 'Otomatik güncelleme modülü bu ortamda yüklü değil.' };
  }
  if (!app.isPackaged && process.env.TG_POS_FORCE_UPDATER !== '1') {
    return { ok: true, phase: 'dev_skipped', message: 'Geliştirme modunda otomatik GitHub güncellemesi devre dışı.' };
  }
  try {
    const res = await autoUpdater.checkForUpdates();
    return { ok: true, version: res?.updateInfo?.version || app.getVersion() };
  } catch (err) {
    appendLog(`Manual updaterCheck error: ${err?.message}`);
    return { ok: false, error: 'Güncelleme denetlenemedi (ağ veya sürüm yayını kontrol ediliyor).' };
  }
});

ipcMain.handle('desktop:updater-download', async () => {
  if (!autoUpdater) return { ok: false, error: 'Otomatik güncelleme modülü bulunamadı.' };
  try {
    backupSqliteBeforeUpdate();
    await autoUpdater.downloadUpdate();
    return { ok: true };
  } catch (err) {
    appendLog(`Manual updaterDownload error: ${err?.message}`);
    return { ok: false, error: err?.message || 'Güncelleme paketi indirilemedi.' };
  }
});

ipcMain.handle('desktop:updater-install', async () => {
  if (!autoUpdater) return { ok: false, error: 'Otomatik güncelleme modülü bulunamadı.' };
  try {
    backupSqliteBeforeUpdate();
    setImmediate(() => {
      autoUpdater.quitAndInstall(true, true);
    });
    return { ok: true };
  } catch (err) {
    appendLog(`Manual updaterInstall error: ${err?.message}`);
    return { ok: false, error: err?.message || 'Kurulum başlatılamadı.' };
  }
});

ipcMain.handle('desktop:launch-staged-installer', async (_evt, stagedPath) => {
  if (!stagedPath || typeof stagedPath !== 'string') {
    return { ok: false, error: 'Geçersiz kurulum dosyası yolu.' };
  }
  const stagedRoot = path.resolve(DATA_DIR, 'updates', 'staged');
  const resolved = path.resolve(stagedPath);
  if (!resolved.startsWith(stagedRoot + path.sep) || !fs.existsSync(resolved)) {
    return { ok: false, error: 'Doğrulanmış kurulum paketi yerel önbellekte bulunamadı.' };
  }

  backupSqliteBeforeUpdate();
  appendLog(`Launching staged verified installer: ${resolved}`);
  const errStr = await shell.openPath(resolved);
  if (errStr) {
    return { ok: false, error: errStr };
  }
  return { ok: true };
});

ipcMain.handle('desktop:relaunch', async () => {
  app.relaunch();
  app.exit(0);
});

ipcMain.handle('desktop:get-customer-display-status', async () => buildCustomerDisplayStatus());

ipcMain.handle('desktop:open-customer-display', async (_evt, opts = {}) =>
  openCustomerDisplayOnSecondPanel(activePort, {
    displayId: opts?.displayId,
    forceIfSingle: Boolean(opts?.forceIfSingle),
  })
);

ipcMain.handle('desktop:close-customer-display', async () => {
  closeCustomerDisplayWindow();
  return { ok: true };
});

ipcMain.handle('desktop:set-customer-display-config', async (_evt, cfg = {}) => {
  const next = writeCustomerDisplayConfig({
    ...(typeof cfg?.autoOpen === 'boolean' ? { autoOpen: cfg.autoOpen } : {}),
    ...(cfg?.preferredDisplayId !== undefined ? { preferredDisplayId: cfg.preferredDisplayId } : {}),
  });
  if (next.autoOpen) {
    openCustomerDisplayOnSecondPanel(activePort, {
      displayId: next.preferredDisplayId,
      forceIfSingle: false,
    });
  } else {
    closeCustomerDisplayWindow();
  }
  return buildCustomerDisplayStatus();
});

ipcMain.on('desktop:sync-customer-display', (_evt, payload) => {
  lastCustomerDisplayPayload = payload;
  if (customerDisplayWindow && !customerDisplayWindow.isDestroyed()) {
    try {
      customerDisplayWindow.webContents.send('desktop:customer-display-update', payload);
    } catch {
      // ignore closed/reloading window
    }
  }
});

app.whenReady().then(async () => {
  showBootSplashWindow();
  setupElectronAutoUpdater();

  try {
    const port = await startEmbeddedServer();
    loadAppWindow(port);

    screen.on('display-added', () => {
      const cfg = readCustomerDisplayConfig();
      if (cfg.autoOpen && activePort) {
        openCustomerDisplayOnSecondPanel(activePort, { forceIfSingle: false });
      }
    });

    screen.on('display-removed', (_evt, oldDisplay) => {
      if (customerDisplayTargetId === oldDisplay.id) {
        const { secondaryDisplays } = resolveDisplaysLayout();
        if (secondaryDisplays.length > 0 && readCustomerDisplayConfig().autoOpen) {
          openCustomerDisplayOnSecondPanel(activePort, { forceIfSingle: false });
        } else {
          closeCustomerDisplayWindow();
        }
      }
    });
  } catch (err) {
    recordPostUpdateBootRollbackCheck(true);
    appendLog(`Fatal startup failure: ${err?.stack || err?.message}`);
    showErrorFallbackScreen(err?.message || 'Yerel POS veritabanı sunucusu başlatılamadı.');
  }
});
