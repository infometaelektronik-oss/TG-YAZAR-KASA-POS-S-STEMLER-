#!/usr/bin/env node
/**
 * TG POS — Plan C Lightweight Portable Kiosk Launcher
 *
 * Designed for low-RAM PCs (<2.5 GB), Linux 32-bit (i386), Windows 7/8/10/11,
 * and systems without Electron runtime overhead. Launches local bundled
 * SQLite + Express server in OS userData directory and opens system browser
 * in standalone --app kiosk mode.
 */
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');

function resolveUserDataDir() {
  if (process.env.TG_POS_DATA_DIR) {
    return path.resolve(process.env.TG_POS_DATA_DIR);
  }
  const home = os.homedir();
  if (process.platform === 'win32') {
    const base = process.env.LOCALAPPDATA || process.env.APPDATA || path.join(home, 'AppData', 'Local');
    return path.join(base, 'TG-Yazar-Kasa-POS', 'tg-pos-data');
  }
  if (process.platform === 'darwin') {
    return path.join(home, 'Library', 'Application Support', 'TG-Yazar-Kasa-POS', 'tg-pos-data');
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  return path.join(xdg, 'tg-yazar-kasa-pos', 'tg-pos-data');
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      const port = addr && typeof addr === 'object' ? addr.port : 3488;
      s.close(() => resolve(port));
    });
  });
}

function waitForHealth(port, timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 1000 }, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve(true);
        if (Date.now() - start < timeoutMs) return setTimeout(tick, 200);
        reject(new Error(`HTTP ${res.statusCode}`));
      });
      req.on('error', () => {
        if (Date.now() - start < timeoutMs) return setTimeout(tick, 200);
        reject(new Error('Sunucu yanıt vermedi'));
      });
    };
    tick();
  });
}

function findKioskBrowser() {
  if (process.platform === 'win32') {
    const pf = process.env['ProgramFiles'] || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const localApp = process.env.LOCALAPPDATA || '';
    const candidates = [
      path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
      path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(localApp, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }

  if (process.platform === 'darwin') {
    const candidates = [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
    ];
    return candidates.find((p) => fs.existsSync(p)) || null;
  }

  for (const bin of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']) {
    try {
      const found = execFileSync('which', [bin], { encoding: 'utf8' }).trim();
      if (found) return found;
    } catch {
      // continue
    }
  }
  return null;
}

function detectSecondaryDisplayBounds() {
  try {
    if (process.platform === 'win32') {
      const psOut = execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-Command',
          'Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::AllScreens | Where-Object { -not $_.Primary } | Select-Object -First 1 | ForEach-Object { "$($_.Bounds.X),$($_.Bounds.Y),$($_.Bounds.Width),$($_.Bounds.Height)" }',
        ],
        { encoding: 'utf8', timeout: 1500 }
      ).trim();
      const parts = psOut.split(',').map((n) => Number(n.trim()));
      if (parts.length === 4 && parts.every(Number.isFinite)) {
        return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
      }
    } else if (process.platform === 'linux') {
      const xrandrOut = execFileSync('xrandr', ['--listmonitors'], { encoding: 'utf8', timeout: 1200 });
      const lines = xrandrOut.split('\n').slice(1).filter(Boolean);
      for (const line of lines) {
        if (line.includes('*')) continue;
        const m = line.match(/(\d+)\/\d+x(\d+)\/\d+\+(-?\d+)\+(-?\d+)/);
        if (m) {
          return { x: Number(m[3]), y: Number(m[4]), width: Number(m[1]), height: Number(m[2]) };
        }
      }
    }
  } catch {
    // non-fatal when display query unavailable
  }
  return null;
}

function openBrowserKiosk(url) {
  const browser = findKioskBrowser();
  if (browser) {
    const secondary = detectSecondaryDisplayBounds();
    if (secondary) {
      try {
        const customerProfileDir = path.join(resolveUserDataDir(), 'kiosk-customer-profile');
        const customerArgs = [
          `--app=${url}/customer-display`,
          '--new-window',
          '--no-first-run',
          `--user-data-dir=${customerProfileDir}`,
          `--window-position=${secondary.x},${secondary.y}`,
          `--window-size=${secondary.width},${secondary.height}`,
          '--start-fullscreen',
        ];
        spawn(browser, customerArgs, { detached: true, stdio: 'ignore' }).unref();
      } catch {
        // non-fatal
      }
    }

    const args = [`--app=${url}`, '--new-window', '--no-first-run'];
    const proc = spawn(browser, args, { detached: true, stdio: 'ignore' });
    proc.unref();
    return { launched: true, mode: 'app_kiosk', browser, dualScreen: Boolean(secondary) };
  }

  // Fallback to default OS URL opener
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
    return { launched: true, mode: 'default_browser', browser: 'system-default' };
  } catch {
    return { launched: false, mode: 'manual', browser: null };
  }
}

async function main() {
  const dataDir = resolveUserDataDir();
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const port = await getFreePort();
  const nodeMajor = Number(process.versions.node.split('.')[0] || 0);
  const serverCjs = path.join(APP_ROOT, 'dist-server', 'server.cjs');
  const serverLegacy = path.join(APP_ROOT, 'dist-server', 'server-legacy.cjs');
  const entry = nodeMajor < 22 && fs.existsSync(serverLegacy) ? serverLegacy : serverCjs;

  if (!fs.existsSync(entry)) {
    console.error(`[TG-POS Kiosk] HATA: Sunucu paketi bulunamadı: ${entry}`);
    process.exit(1);
  }

  console.log(`[TG-POS Kiosk] Yerel SQLite Veri Klasörü: ${dataDir}`);
  console.log(`[TG-POS Kiosk] Sunucu başlatılıyor: http://127.0.0.1:${port}`);

  const serverChild = spawn(process.execPath, [entry], {
    cwd: APP_ROOT,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      TG_POS_DESKTOP: '1',
      TG_POS_APP_ROOT: APP_ROOT,
      TG_POS_DATA_DIR: dataDir,
    },
    stdio: 'inherit',
  });

  const shutdown = () => {
    if (serverChild && !serverChild.killed) {
      try {
        serverChild.kill('SIGTERM');
      } catch {
        // ignore
      }
    }
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  await waitForHealth(port, 15000);
  const url = `http://127.0.0.1:${port}`;
  const res = openBrowserKiosk(url);
  console.log(`[TG-POS Kiosk] Arayüz açıldı (${res.mode}: ${res.browser || url})`);
}

main().catch((err) => {
  console.error('[TG-POS Kiosk] Başlatma hatası:', err);
  process.exit(1);
});
