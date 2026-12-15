import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = (process.env.TG_POS_APP_VERSION || pkg.version || '1.0.0').replace(/^v/i, '');

const releaseDir = path.join(root, 'release');
const stagingRoot = path.join(releaseDir, `.portable-staging-${Date.now()}`);
const bundleName = `TG-POS-Portable-Kiosk-Universal-v${version}`;
const bundleDir = path.join(stagingRoot, bundleName);

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function run() {
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) {
    throw new Error('Web derlemesi (dist/index.html) eksik. Önce npm run build çalıştırın.');
  }
  if (!fs.existsSync(path.join(root, 'dist-server', 'server.cjs'))) {
    throw new Error('Sunucu paketi (dist-server/server.cjs) eksik. Önce npm run build:server çalıştırın.');
  }

  fs.mkdirSync(releaseDir, { recursive: true });
  fs.mkdirSync(bundleDir, { recursive: true });

  copyRecursive(path.join(root, 'dist'), path.join(bundleDir, 'dist'));
  copyRecursive(path.join(root, 'dist-server'), path.join(bundleDir, 'dist-server'));
  copyRecursive(path.join(root, 'public', 'assets'), path.join(bundleDir, 'public', 'assets'));
  copyRecursive(path.join(root, 'electron', 'kiosk-launcher.cjs'), path.join(bundleDir, 'electron', 'kiosk-launcher.cjs'));

  fs.writeFileSync(
    path.join(bundleDir, 'package.json'),
    JSON.stringify(
      {
        name: pkg.name || 'tg-yazarkasa-pos',
        version,
        description: pkg.description || 'TG Yazar Kasa POS Portable Kiosk',
        private: true,
        main: 'electron/kiosk-launcher.cjs',
      },
      null,
      2
    )
  );

  fs.writeFileSync(
    path.join(bundleDir, 'Start-TG-POS.bat'),
    `@echo off\r\ncd /d "%~dp0"\r\necho TG Yazar Kasa POS (Plan C Kiosk) Baslatiliyor...\r\nnode electron\\kiosk-launcher.cjs\r\npause\r\n`,
    'utf8'
  );

  const shPath = path.join(bundleDir, 'Start-TG-POS.sh');
  fs.writeFileSync(
    shPath,
    [
      '#!/usr/bin/env bash',
      'set -e',
      'cd "$(dirname "$0")"',
      'CONF_FILE="${XDG_CONFIG_HOME:-$HOME/.config}/tg-pos/control-server.env"',
      'if [ -f "$CONF_FILE" ]; then',
      '  set -a',
      '  # shellcheck disable=SC1090',
      '  . "$CONF_FILE"',
      '  set +a',
      'fi',
      'echo "TG Yazar Kasa POS (Plan C Kiosk) baslatiliyor..."',
      'exec node electron/kiosk-launcher.cjs',
      '',
    ].join('\n'),
    'utf8'
  );
  fs.chmodSync(shPath, 0o755);

  const installLinuxPath = path.join(bundleDir, 'install-linux.sh');
  fs.writeFileSync(
    installLinuxPath,
    [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      '',
      'APP_DIR="$(cd "$(dirname "$0")" && pwd)"',
      'CONTROL_URL="${TG_POS_CONTROL_SERVER_URL:-}"',
      '',
      'for arg in "$@"; do',
      '  case "$arg" in',
      '    --control-url=*) CONTROL_URL="${arg#*=}" ;;',
      '  esac',
      'done',
      '',
      'DISTRO="Bilinmeyen Linux"',
      'if [ -f /etc/os-release ]; then',
      '  # shellcheck disable=SC1091',
      '  . /etc/os-release',
      '  DISTRO="${PRETTY_NAME:-${NAME:-Linux}}"',
      'fi',
      'ARCH="$(uname -m)"',
      'echo "[TG-POS Linux Kurulum] Dagitim: $DISTRO ($ARCH)"',
      '',
      'if ! command -v node >/dev/null 2>&1; then',
      '  echo "[UYARI] Node.js bulunamadi. Lutfen Node.js 18+ veya 22+ kurun:"',
      '  echo "  - Debian/Ubuntu/Pardus/Mint: sudo apt install -y nodejs"',
      '  echo "  - Fedora/RHEL/CentOS:        sudo dnf install -y nodejs"',
      '  echo "  - Arch/Manjaro:              sudo pacman -S nodejs"',
      '  echo "  - Alpine Linux:              apk add nodejs"',
      '  echo "  - openSUSE:                  sudo zypper install nodejs22"',
      'fi',
      '',
      'CONF_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/tg-pos"',
      'mkdir -p "$CONF_DIR"',
      'if [ -n "$CONTROL_URL" ]; then',
      '  printf "TG_POS_CONTROL_SERVER_URL=%s\\n" "$CONTROL_URL" > "$CONF_DIR/control-server.env"',
      '  echo "[TG-POS] Merkezi yonetim sunucusu kaydedildi: $CONTROL_URL"',
      'fi',
      '',
      'BIN_DIR="$HOME/.local/bin"',
      'mkdir -p "$BIN_DIR"',
      'ln -sf "$APP_DIR/Start-TG-POS.sh" "$BIN_DIR/tg-pos"',
      '',
      'DESKTOP_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"',
      'mkdir -p "$DESKTOP_DIR"',
      'cat > "$DESKTOP_DIR/tg-yazar-kasa-pos.desktop" <<EOF',
      '[Desktop Entry]',
      'Type=Application',
      'Name=TG Yazar Kasa POS',
      'Comment=TG Yazar Kasa POS Yerel Kasa Terminali',
      `Exec="$APP_DIR/Start-TG-POS.sh"`,
      `Icon=$APP_DIR/public/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png`,
      'Terminal=false',
      'Categories=Office;Finance;',
      'EOF',
      'chmod +x "$DESKTOP_DIR/tg-yazar-kasa-pos.desktop"',
      '',
      'echo "[TG-POS] Masaustu kisayolu olusturuldu: $DESKTOP_DIR/tg-yazar-kasa-pos.desktop"',
      'echo "[TG-POS] Baslatmak icin: tg-pos veya $APP_DIR/Start-TG-POS.sh"',
      '',
    ].join('\n'),
    'utf8'
  );
  fs.chmodSync(installLinuxPath, 0o755);

  fs.writeFileSync(
    path.join(bundleDir, 'README-KIOSK.txt'),
    [
      `TG Yazar Kasa POS — Plan C Taşınabilir Kiosk Paketi (v${version})`,
      '====================================================================',
      'Hedef: Windows 7/8/10/11, macOS (Intel & Apple Silicon) ve TÜM Linux',
      '       dağıtımları (Ubuntu, Debian, Pardus, Mint, Fedora, RHEL, Arch,',
      '       Manjaro, openSUSE, Alpine, Raspberry Pi OS, 32-bit/ARM/x64).',
      '',
      'Veri Depolama Garantisi:',
      '- Tüm müşteri, ürün, stok, cari ve satış kayıtları %100 YEREL SQLite üzerinde saklanır.',
      '- Müşteri yalnızca izinli Uzaktan Destek oturumu açtığında teşhis/onarım paylaşılır.',
      '',
      'Başlatma:',
      '- Windows: Start-TG-POS.bat dosyasına çift tıklayın.',
      '- Linux (Tüm Dağıtımlar): ./install-linux.sh ile menüye ekleyin veya ./Start-TG-POS.sh çalıştırın.',
      '- macOS: ./Start-TG-POS.sh çalıştırın.',
      '- Merkezi Uzaktan Yönetim Bağlantısı: ./install-linux.sh --control-url=https://SUNUCU_ADRESINIZ',
      '- Gereksinim: Node.js 22+ (veya legacy sistemlerde Node 16 + better-sqlite3).',
    ].join('\n'),
    'utf8'
  );

  const tarOut = path.join(releaseDir, `${bundleName}.tar.gz`);
  if (fs.existsSync(tarOut)) fs.unlinkSync(tarOut);
  execFileSync('tar', ['-czf', tarOut, '-C', stagingRoot, bundleName]);
  console.log(`[kiosk] Created ${tarOut}`);

  // Also create ZIP archive for Windows using zip or python3 zipfile fallback
  const zipOut = path.join(releaseDir, `${bundleName}.zip`);
  if (fs.existsSync(zipOut)) fs.unlinkSync(zipOut);
  try {
    execFileSync('zip', ['-rq', zipOut, bundleName], { cwd: stagingRoot });
    console.log(`[kiosk] Created ${zipOut}`);
  } catch {
    try {
      execFileSync(
        'python3',
        [
          '-c',
          `import shutil, sys; shutil.make_archive(sys.argv[1], 'zip', sys.argv[2], sys.argv[3])`,
          zipOut.replace(/\.zip$/i, ''),
          stagingRoot,
          bundleName,
        ]
      );
      console.log(`[kiosk] Created ${zipOut} via python3`);
    } catch (zipErr) {
      console.warn('[kiosk] Could not create .zip archive cleanly:', zipErr?.message);
    }
  }

  fs.rmSync(stagingRoot, { recursive: true, force: true });
}

run();
