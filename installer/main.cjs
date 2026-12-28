const { app, BrowserWindow, dialog, ipcMain, shell } = require('electron');
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

const APP_ID = 'com.tgpos.yazarkasa';
const PRODUCT_NAME = 'TG POS Yazar Kasa';
const PUBLISHER = 'TG Bilişim';
const EXE_NAME = 'TG POS Yazar Kasa.exe';
const UNINSTALLER_EXE_NAME = 'TG-POS-Uninstaller.exe';

const ROOT_DIR = app.isPackaged ? app.getAppPath() : path.resolve(__dirname, '..');
const UNPACKED_DIR = ROOT_DIR.endsWith('.asar')
  ? ROOT_DIR.replace(/\.asar$/, '.asar.unpacked')
  : ROOT_DIR;

const PKG_PATH = path.join(ROOT_DIR, 'package.json');
const APP_VERSION = (() => {
  try {
    return String(JSON.parse(fs.readFileSync(PKG_PATH, 'utf8')).version || '1.0.0').replace(/^v/i, '');
  } catch {
    return '1.0.0';
  }
})();

const USER_DATA_ROOT = path.join(
  process.env.APPDATA || app.getPath('appData'),
  PRODUCT_NAME,
  'tg-pos-data'
);
const INSTALLER_LOGS_DIR = path.join(os.tmpdir(), 'tg-pos-installer-logs');
const INSTALLER_LOG_FILE = path.join(INSTALLER_LOGS_DIR, 'tg-pos-setup.log');

let mainWindow = null;

function appendLog(line) {
  try {
    if (!fs.existsSync(INSTALLER_LOGS_DIR)) {
      fs.mkdirSync(INSTALLER_LOGS_DIR, { recursive: true });
    }
    fs.appendFileSync(INSTALLER_LOG_FILE, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch {
    // ignore log failure
  }
}

function parseCustomInstallArg(argv = process.argv) {
  for (let i = 0; i < argv.length; i++) {
    const arg = String(argv[i] || '').trim();
    if (/^\/D=/i.test(arg)) {
      const val = arg.slice(3).replace(/^"(.*)"$/, '$1').trim();
      if (val) return path.resolve(val);
    }
    if (/^--dir=/i.test(arg)) {
      const val = arg.slice(6).replace(/^"(.*)"$/, '$1').trim();
      if (val) return path.resolve(val);
    }
  }
  return null;
}

async function readExistingInstallDirFromRegistry() {
  if (process.platform !== 'win32') return null;
  try {
    const regKey = `HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_ID}`;
    const { stdout } = await execAsync('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      `(Get-ItemProperty -Path '${regKey}' -Name 'InstallLocation' -ErrorAction SilentlyContinue).InstallLocation`,
    ]);
    const candidate = String(stdout || '').trim();
    if (candidate && fs.existsSync(candidate)) {
      return path.resolve(candidate);
    }
  } catch {
    // ignore missing registry entry
  }
  return null;
}

function defaultInstallDir() {
  const argDir = parseCustomInstallArg();
  if (argDir) return argDir;
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'Programs', PRODUCT_NAME);
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Applications', `${PRODUCT_NAME}.app`);
  }
  return path.join(os.homedir(), '.local', 'share', 'tg-pos-yazar-kasa');
}

async function resolveTargetInstallDir(explicitDir) {
  if (explicitDir && String(explicitDir).trim()) {
    return path.resolve(String(explicitDir).trim());
  }
  const argDir = parseCustomInstallArg();
  if (argDir) return argDir;
  const regDir = await readExistingInstallDirFromRegistry();
  if (regDir) return regDir;
  return defaultInstallDir();
}

function resolvePayloadZip() {
  const candidates = [
    path.join(UNPACKED_DIR, 'installer', 'payload', 'app-win-x64.zip'),
    path.join(ROOT_DIR, 'installer', 'payload', 'app-win-x64.zip'),
    path.join(__dirname, 'payload', 'app-win-x64.zip'),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function resolveInstallerIcon() {
  const candidates = [
    path.join(UNPACKED_DIR, 'build', 'icon.ico'),
    path.join(UNPACKED_DIR, 'build', 'icon.png'),
    path.join(ROOT_DIR, 'build', 'icon.png'),
    path.join(ROOT_DIR, 'public', 'assets', 'aistudio', 'TG_Yazar_Kasa_POS__konu_85b31b65.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function loadSlidesConfig() {
  const cfgPath = path.join(__dirname, 'slides-config.json');
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    if (Array.isArray(raw?.slides)) {
      return raw.slides.map((s) => {
        let resolvedImage = '';
        if (s.imagePath && typeof s.imagePath === 'string' && s.imagePath.trim()) {
          const candidate = path.isAbsolute(s.imagePath)
            ? s.imagePath
            : path.join(ROOT_DIR, s.imagePath.replace(/^\/+/, ''));
          if (fs.existsSync(candidate)) {
            resolvedImage = candidate;
          }
        }
        return {
          id: String(s.id || ''),
          slotLabel: String(s.slotLabel || ''),
          title: String(s.title || ''),
          description: String(s.description || ''),
          imagePath: resolvedImage,
        };
      });
    }
  } catch (err) {
    appendLog(`Failed loading slides-config.json: ${err?.message}`);
  }
  return [];
}

function execAsync(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(stderr?.trim() || stdout?.trim() || err.message));
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

function backupCustomerSqliteData() {
  try {
    if (!fs.existsSync(USER_DATA_ROOT)) return null;
    const backupsDir = path.join(USER_DATA_ROOT, 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const candidateFiles = [];
    const rootDb = path.join(USER_DATA_ROOT, 'tg_pos.db');
    if (fs.existsSync(rootDb)) candidateFiles.push(rootDb);

    const tenantsDir = path.join(USER_DATA_ROOT, 'tenants');
    if (fs.existsSync(tenantsDir)) {
      for (const f of fs.readdirSync(tenantsDir)) {
        if (f.endsWith('.db')) candidateFiles.push(path.join(tenantsDir, f));
      }
    }

    for (const src of candidateFiles) {
      const dest = path.join(backupsDir, `pre-installer-${stamp}-${path.basename(src)}`);
      fs.copyFileSync(src, dest);
    }
    appendLog(`Customer SQLite backup created (${candidateFiles.length} DB files).`);
    return candidateFiles.length;
  } catch (err) {
    appendLog(`Warning: could not back up customer SQLite before install: ${err?.message}`);
    return 0;
  }
}

async function stopRunningPosProcess() {
  if (process.platform !== 'win32') return;
  try {
    await execAsync('taskkill.exe', ['/F', '/IM', EXE_NAME, '/T']);
    await new Promise((r) => setTimeout(r, 700));
  } catch {
    // not running
  }
}

function cleanPreviousInstallDirectory(targetDir) {
  if (!fs.existsSync(targetDir)) return;
  const entries = fs.readdirSync(targetDir);
  for (const name of entries) {
    if (name.toLowerCase() === 'tg-pos-data') continue; // safeguard if user ever placed portable data
    const full = path.join(targetDir, name);
    fs.rmSync(full, { recursive: true, force: true });
  }
}

async function extractPayloadZip(zipPath, targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  if (process.platform === 'win32') {
    try {
      await execAsync('tar.exe', ['-xf', zipPath, '-C', targetDir]);
      return;
    } catch (tarErr) {
      appendLog(`tar.exe extract fallback triggered: ${tarErr?.message}`);
      const safeZip = zipPath.replace(/'/g, "''");
      const safeTarget = targetDir.replace(/'/g, "''");
      await execAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `Expand-Archive -LiteralPath '${safeZip}' -DestinationPath '${safeTarget}' -Force`,
      ]);
      return;
    }
  }
  await execAsync('unzip', ['-oq', zipPath, '-d', targetDir]);
}

function resolveInstalledExecutable(targetDir) {
  const direct = path.join(targetDir, EXE_NAME);
  if (fs.existsSync(direct)) return direct;
  const unpackedNested = path.join(targetDir, 'win-unpacked', EXE_NAME);
  if (fs.existsSync(unpackedNested)) {
    // Flatten win-unpacked contents up to targetDir cleanly
    const entries = fs.readdirSync(path.join(targetDir, 'win-unpacked'));
    for (const e of entries) {
      fs.renameSync(path.join(targetDir, 'win-unpacked', e), path.join(targetDir, e));
    }
    fs.rmSync(path.join(targetDir, 'win-unpacked'), { recursive: true, force: true });
    return direct;
  }
  return direct;
}

async function registerWindowsShortcutsAndUninstall(installDir, exePath, opts) {
  if (process.platform !== 'win32') return;

  const selfPortable = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  const uninstallerPath = path.join(installDir, UNINSTALLER_EXE_NAME);
  try {
    if (fs.existsSync(selfPortable)) {
      fs.copyFileSync(selfPortable, uninstallerPath);
    }
  } catch (err) {
    appendLog(`Warning: could not copy uninstaller binary: ${err?.message}`);
  }

  const esc = (s) => String(s || '').replace(/'/g, "''");
  const desktopLnk = path.join(os.homedir(), 'Desktop', `${PRODUCT_NAME}.lnk`);
  const startMenuFolder = path.join(
    process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
    'Microsoft',
    'Windows',
    'Start Menu',
    'Programs',
    PRODUCT_NAME
  );
  const startMenuLnk = path.join(startMenuFolder, `${PRODUCT_NAME}.lnk`);
  const startMenuUninstallLnk = path.join(startMenuFolder, `${PRODUCT_NAME} Kaldır.lnk`);

  const psLines = [
    `$Wsh = New-Object -ComObject WScript.Shell`,
  ];

  if (opts.desktopShortcut !== false) {
    psLines.push(
      `$sc = $Wsh.CreateShortcut('${esc(desktopLnk)}')`,
      `$sc.TargetPath = '${esc(exePath)}'`,
      `$sc.WorkingDirectory = '${esc(installDir)}'`,
      `$sc.IconLocation = '${esc(exePath)},0'`,
      `$sc.Description = '${esc(PRODUCT_NAME)}'`,
      `$sc.Save()`
    );
  }

  if (opts.startMenuShortcut !== false) {
    fs.mkdirSync(startMenuFolder, { recursive: true });
    psLines.push(
      `$sm = $Wsh.CreateShortcut('${esc(startMenuLnk)}')`,
      `$sm.TargetPath = '${esc(exePath)}'`,
      `$sm.WorkingDirectory = '${esc(installDir)}'`,
      `$sm.IconLocation = '${esc(exePath)},0'`,
      `$sm.Description = '${esc(PRODUCT_NAME)}'`,
      `$sm.Save()`
    );
    if (fs.existsSync(uninstallerPath)) {
      psLines.push(
        `$smu = $Wsh.CreateShortcut('${esc(startMenuUninstallLnk)}')`,
        `$smu.TargetPath = '${esc(uninstallerPath)}'`,
        `$smu.Arguments = '--uninstall'`,
        `$smu.WorkingDirectory = '${esc(installDir)}'`,
        `$smu.IconLocation = '${esc(exePath)},0'`,
        `$smu.Save()`
      );
    }
  }

  const regKey = `HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_ID}`;
  const uninstallCmd = fs.existsSync(uninstallerPath)
    ? `"${uninstallerPath}" --uninstall`
    : `"${exePath}"`;

  psLines.push(
    `New-Item -Path '${esc(regKey)}' -Force | Out-Null`,
    `Set-ItemProperty -Path '${esc(regKey)}' -Name 'DisplayName' -Value '${esc(PRODUCT_NAME)}'`,
    `Set-ItemProperty -Path '${esc(regKey)}' -Name 'DisplayVersion' -Value '${esc(APP_VERSION)}'`,
    `Set-ItemProperty -Path '${esc(regKey)}' -Name 'Publisher' -Value '${esc(PUBLISHER)}'`,
    `Set-ItemProperty -Path '${esc(regKey)}' -Name 'InstallLocation' -Value '${esc(installDir)}'`,
    `Set-ItemProperty -Path '${esc(regKey)}' -Name 'DisplayIcon' -Value '${esc(exePath)}'`,
    `Set-ItemProperty -Path '${esc(regKey)}' -Name 'UninstallString' -Value '${esc(uninstallCmd)}'`,
    `Set-ItemProperty -Path '${esc(regKey)}' -Name 'NoModify' -Value 1 -Type DWord`,
    `Set-ItemProperty -Path '${esc(regKey)}' -Name 'NoRepair' -Value 1 -Type DWord`
  );

  await execAsync('powershell.exe', [
    '-NoProfile',
    '-NonInteractive',
    '-ExecutionPolicy',
    'Bypass',
    '-Command',
    psLines.join('; '),
  ]);
}

function sendProgress(step, pct, message) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('installer:progress', { step, pct, message });
    } catch {
      // ignore
    }
  }
}

async function performInstallation(options = {}) {
  const installDir = await resolveTargetInstallDir(options.installDir);
  const payloadZip = resolvePayloadZip();
  if (!payloadZip) {
    throw new Error('Kurulum paketi (app-win-x64.zip) bulunamadı. Lütfen resmi yayın kurulum dosyasını yeniden indirin.');
  }

  appendLog(`Starting installation v${APP_VERSION} into ${installDir}`);
  sendProgress('backup', 12, 'Mevcut çalışan kasa oturumu kapatılıyor ve veriler yedekleniyor...');
  await stopRunningPosProcess();
  backupCustomerSqliteData();

  sendProgress('clean', 28, 'Eski uygulama dosyaları temizleniyor...');
  cleanPreviousInstallDirectory(installDir);

  sendProgress('extract', 58, 'TG POS Yazar Kasa dosyaları kuruluyor...');
  await extractPayloadZip(payloadZip, installDir);
  const exePath = resolveInstalledExecutable(installDir);

  if (process.platform === 'win32' && !fs.existsSync(exePath)) {
    throw new Error(`Kurulum doğrulaması başarısız: ${exePath} bulunamadı.`);
  }

  sendProgress('shortcuts', 84, 'Masaüstü ve Başlat Menüsü kısayolları oluşturuluyor...');
  await registerWindowsShortcutsAndUninstall(installDir, exePath, options);

  sendProgress('done', 100, `TG POS Yazar Kasa v${APP_VERSION} kurulumu başarıyla tamamlandı.`);
  appendLog(`Installation finished cleanly at ${installDir}`);
  return { ok: true, installDir, exePath, version: APP_VERSION };
}

async function findExistingInstallDirForUninstall() {
  if (process.platform !== 'win32') return defaultInstallDir();
  const exeDir = path.dirname(process.env.PORTABLE_EXECUTABLE_FILE || process.execPath);
  if (fs.existsSync(path.join(exeDir, EXE_NAME))) {
    return exeDir;
  }
  const regDir = await readExistingInstallDirFromRegistry();
  if (regDir) return regDir;
  return defaultInstallDir();
}

async function performUninstallation(options = {}) {
  const deleteCustomerData = Boolean(options.deleteCustomerData);
  const installDir = path.resolve(options.installDir || (await findExistingInstallDirForUninstall()));

  appendLog(`Starting uninstall (installDir=${installDir}, deleteCustomerData=${deleteCustomerData})`);
  sendProgress('stop', 20, 'Çalışan TG POS Yazar Kasa kapatılıyor...');
  await stopRunningPosProcess();

  if (!deleteCustomerData) {
    backupCustomerSqliteData();
  }

  sendProgress('shortcuts', 45, 'Kısayollar ve Windows program kaydı kaldırılıyor...');
  if (process.platform === 'win32') {
    const desktopLnk = path.join(os.homedir(), 'Desktop', `${PRODUCT_NAME}.lnk`);
    const startMenuFolder = path.join(
      process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      PRODUCT_NAME
    );
    try {
      if (fs.existsSync(desktopLnk)) fs.unlinkSync(desktopLnk);
      if (fs.existsSync(startMenuFolder)) fs.rmSync(startMenuFolder, { recursive: true, force: true });
    } catch {
      // ignore
    }
    try {
      const regKey = `HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${APP_ID}`;
      await execAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        `if (Test-Path '${regKey}') { Remove-Item -Path '${regKey}' -Recurse -Force }`,
      ]);
    } catch {
      // ignore registry cleanup warning
    }
  }

  sendProgress('files', 75, 'Program dosyaları siliniyor...');
  if (fs.existsSync(installDir)) {
    for (const entry of fs.readdirSync(installDir)) {
      if (entry.toLowerCase() === UNINSTALLER_EXE_NAME.toLowerCase()) continue;
      try {
        fs.rmSync(path.join(installDir, entry), { recursive: true, force: true });
      } catch {
        // ignore locked self-binary
      }
    }
  }

  if (deleteCustomerData && fs.existsSync(USER_DATA_ROOT)) {
    sendProgress('data', 90, 'Müşteri ve satış veritabanı siliniyor...');
    fs.rmSync(USER_DATA_ROOT, { recursive: true, force: true });
  }

  sendProgress(
    'done',
    100,
    deleteCustomerData
      ? 'TG POS Yazar Kasa ve tüm müşteri verileri kaldırıldı.'
      : 'TG POS Yazar Kasa kaldırıldı. Müşteri ve satış verileriniz güvenle korundu.'
  );
  appendLog('Uninstallation completed.');
  return { ok: true, installDir, dataPreserved: !deleteCustomerData };
}

function createWizardWindow(isUninstallMode) {
  mainWindow = new BrowserWindow({
    width: 860,
    height: 600,
    minWidth: 780,
    minHeight: 540,
    resizable: false,
    autoHideMenuBar: true,
    backgroundColor: '#020714',
    icon: resolveInstallerIcon(),
    title: isUninstallMode
      ? `${PRODUCT_NAME} v${APP_VERSION} — Kaldırma Sihirbazı`
      : `${PRODUCT_NAME} v${APP_VERSION} — Kurulum Sihirbazı`,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const htmlFile = path.join(__dirname, 'ui', isUninstallMode ? 'uninstaller.html' : 'installer.html');
  mainWindow.loadFile(htmlFile);
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

ipcMain.handle('installer:get-context', async () => ({
  productName: PRODUCT_NAME,
  publisher: PUBLISHER,
  appId: APP_ID,
  version: APP_VERSION,
  defaultInstallDir: await resolveTargetInstallDir(),
  userDataDir: USER_DATA_ROOT,
  logFile: INSTALLER_LOG_FILE,
  hasPayload: Boolean(resolvePayloadZip()),
  slides: loadSlidesConfig(),
}));

ipcMain.handle('installer:pick-directory', async (_evt, currentPath) => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Kurulum Klasörünü Seçin',
    defaultPath: currentPath || defaultInstallDir(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths?.[0]) return { canceled: true };
  let selected = res.filePaths[0];
  if (!selected.toLowerCase().includes('tg')) {
    selected = path.join(selected, PRODUCT_NAME);
  }
  return { canceled: false, path: selected };
});

ipcMain.handle('installer:start-install', async (_evt, opts) => {
  try {
    return await performInstallation(opts || {});
  } catch (err) {
    appendLog(`Installation error: ${err?.stack || err?.message}`);
    return {
      ok: false,
      error: err?.message || 'Kurulum sırasında beklenmeyen bir hata oluştu.',
      logFile: INSTALLER_LOG_FILE,
    };
  }
});

ipcMain.handle('uninstaller:start', async (_evt, opts) => {
  try {
    return await performUninstallation(opts || {});
  } catch (err) {
    appendLog(`Uninstall error: ${err?.stack || err?.message}`);
    return {
      ok: false,
      error: err?.message || 'Kaldırma sırasında beklenmeyen bir hata oluştu.',
      logFile: INSTALLER_LOG_FILE,
    };
  }
});

ipcMain.handle('installer:launch-app', async (_evt, installDir) => {
  const exePath = path.join(installDir || defaultInstallDir(), EXE_NAME);
  if (!fs.existsSync(exePath)) {
    return { ok: false, error: `Uygulama dosyası bulunamadı: ${exePath}` };
  }
  const errMsg = await shell.openPath(exePath);
  if (errMsg) return { ok: false, error: errMsg };
  setTimeout(() => app.quit(), 300);
  return { ok: true };
});

ipcMain.handle('installer:open-logs-dir', async () => {
  if (!fs.existsSync(INSTALLER_LOGS_DIR)) fs.mkdirSync(INSTALLER_LOGS_DIR, { recursive: true });
  await shell.openPath(INSTALLER_LOGS_DIR);
  return { ok: true };
});

ipcMain.handle('installer:close', async () => {
  app.quit();
});

app.whenReady().then(async () => {
  const argvLower = process.argv.map((a) => String(a).toLowerCase());
  const isSilent = argvLower.includes('--silent') || argvLower.includes('/s') || argvLower.includes('--updated');
  const isForceRun = argvLower.includes('--force-run') || argvLower.includes('--updated');
  const isUninstall = argvLower.includes('--uninstall') || argvLower.includes('/uninstall');

  if (isSilent && !isUninstall) {
    try {
      const result = await performInstallation({ desktopShortcut: true, startMenuShortcut: true });
      if (isForceRun && result.exePath && fs.existsSync(result.exePath)) {
        await shell.openPath(result.exePath);
      }
      app.exit(0);
    } catch (err) {
      appendLog(`Silent update install error: ${err?.stack || err?.message}`);
      app.exit(1);
    }
    return;
  }

  createWizardWindow(isUninstall);
});
