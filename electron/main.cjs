const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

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

const APP_ROOT = path.resolve(__dirname, '..');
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

let mainWindow = null;
let serverProc = null;
let activePort = 0;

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

  // Electron >= 29 uses Node >= 20/22 with built-in node:sqlite in server.cjs;
  // Electron 22 on Windows 7 runs Node 16 and uses server-legacy.cjs + better-sqlite3 fallback.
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
  activePort = await getFreeLoopbackPort();
  const entry = resolveServerEntrypoint();

  appendLog(`Starting local POS server on 127.0.0.1:${activePort} using ${entry.args[0]} (DATA_DIR=${DATA_DIR})`);

  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: fs.existsSync(path.join(SERVER_APP_ROOT, 'dist', 'index.html')) ? 'production' : 'development',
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
  });

  await waitForHealth(activePort, 18000);
  recordPostUpdateBootRollbackCheck(false);
}

function createWindow(port) {
  const primaryIcon = path.join(SERVER_APP_ROOT, 'build', 'icon.png');
  const legacyIcon = path.join(SERVER_APP_ROOT, 'public', 'assets', 'aistudio', 'TG_Yazar_Kasa_POS__konu_85b31b65.png');
  const asarPrimaryIcon = path.join(APP_ROOT, 'build', 'icon.png');
  const iconPath = fs.existsSync(primaryIcon)
    ? primaryIcon
    : fs.existsSync(legacyIcon)
    ? legacyIcon
    : asarPrimaryIcon;
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    autoHideMenuBar: true,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    title: 'TG Yazar Kasa POS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // Restrict external navigation inside Electron shell
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://127.0.0.1:${port}`)) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);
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
  if (serverProc && !serverProc.killed) {
    try {
      serverProc.kill('SIGTERM');
    } catch {
      // ignore
    }
  }
});

ipcMain.handle('desktop:get-info', async () => ({
  isDesktopApp: true,
  version: app.getVersion(),
  platform: process.platform,
  arch: process.arch,
  nodeVersion: process.versions.node,
  electronVersion: process.versions.electron,
  dataDir: DATA_DIR,
  logsDir: LOGS_DIR,
  port: activePort,
  isLegacyWindows,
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

ipcMain.handle('desktop:launch-staged-installer', async (_evt, stagedPath) => {
  if (!stagedPath || typeof stagedPath !== 'string') {
    return { ok: false, error: 'Geçersiz kurulum dosyası yolu.' };
  }
  const stagedRoot = path.resolve(DATA_DIR, 'updates', 'staged');
  const resolved = path.resolve(stagedPath);
  if (!resolved.startsWith(stagedRoot + path.sep) || !fs.existsSync(resolved)) {
    return { ok: false, error: 'Doğrulanmış kurulum paketi yerel önbellekte bulunamadı.' };
  }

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

app.whenReady().then(async () => {
  try {
    await startEmbeddedServer();
    createWindow(activePort);
  } catch (err) {
    recordPostUpdateBootRollbackCheck(true);
    appendLog(`Fatal startup failure: ${err?.stack || err?.message}`);
    dialog.showErrorBox(
      'TG Yazar Kasa POS — Başlatma Hatası',
      `Yerel POS veritabanı sunucusu başlatılamadı.\n\nDetay: ${err?.message || err}\nVeri Klasörü: ${DATA_DIR}`
    );
    app.quit();
  }
});
