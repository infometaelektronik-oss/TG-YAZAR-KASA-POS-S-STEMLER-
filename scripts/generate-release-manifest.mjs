import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = (process.env.TG_POS_APP_VERSION || pkg.version || '1.0.0').replace(/^v/i, '');
const releaseDir = path.join(root, 'release');
const repoSlug = process.env.TG_POS_GITHUB_REPO || 'infometaelektronik-oss/TG-YAZAR-KASA-POS-S-STEMLER-';
const tag = `v${version}`;
const channel = (process.env.TG_POS_RELEASE_CHANNEL || 'STABLE').toUpperCase();

const ALLOWED_EXTENSIONS = ['.exe', '.msi', '.dmg', '.pkg', '.appimage', '.deb', '.rpm', '.tar.gz', '.zip'];

function classifyArtifact(filename) {
  const lower = filename.toLowerCase();
  let platform = 'linux';
  let arch = 'x64';
  let runtime = 'modern_electron';
  let minWindowsBuild = undefined;

  if (lower.includes('portable-kiosk')) {
    runtime = 'plan_c_portable_kiosk';
    platform = lower.endsWith('.zip') ? 'win32' : 'linux';
    arch = lower.includes('arm64') ? 'arm64' : lower.includes('x86') || lower.includes('i386') ? 'x86' : 'x64';
  } else if (lower.includes('legacy-windows7') || lower.includes('legacy')) {
    platform = 'win32';
    runtime = 'legacy_win7_electron';
    arch = lower.includes('ia32') || lower.includes('x86') ? 'x86' : 'x64';
  } else if (lower.includes('windows') || lower.endsWith('.exe') || lower.endsWith('.msi')) {
    platform = 'win32';
    minWindowsBuild = 10240;
    arch = lower.includes('arm64') ? 'arm64' : lower.includes('ia32') || lower.includes('x86') ? 'x86' : 'x64';
  } else if (lower.includes('macos') || lower.endsWith('.dmg') || lower.endsWith('.pkg')) {
    platform = 'darwin';
    arch = lower.includes('arm64') ? 'arm64' : 'x64';
  } else {
    platform = 'linux';
    arch = lower.includes('arm64') || lower.includes('aarch64') ? 'arm64' : lower.includes('i386') || lower.includes('x86.') ? 'x86' : 'x64';
  }

  return { platform, arch, runtime, minWindowsBuild };
}

function canonicalizeManifestForSigning(manifest) {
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

function run() {
  if (!fs.existsSync(releaseDir)) {
    fs.mkdirSync(releaseDir, { recursive: true });
  }

  const entries = fs.readdirSync(releaseDir);
  const artifacts = [];
  const checksumLines = [];

  for (const name of entries.sort()) {
    const full = path.join(releaseDir, name);
    const st = fs.statSync(full);
    if (!st.isFile() || st.size === 0) continue;

    const lower = name.toLowerCase();
    if (!ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext))) continue;

    const buf = fs.readFileSync(full);
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    const meta = classifyArtifact(name);

    checksumLines.push(`${sha256}  ${name}`);
    artifacts.push({
      id: name.replace(/[^a-zA-Z0-9._-]/g, '-').toLowerCase(),
      filename: name,
      platform: meta.platform,
      arch: meta.arch,
      runtime: meta.runtime,
      ...(meta.minWindowsBuild ? { minWindowsBuild: meta.minWindowsBuild } : {}),
      url: `https://github.com/${repoSlug}/releases/download/${tag}/${encodeURIComponent(name)}`,
      sha256,
      sizeBytes: st.size,
    });
  }

  fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), checksumLines.join('\n') + (checksumLines.length ? '\n' : ''), 'utf8');

  const manifest = {
    version,
    channel,
    publishedAt: new Date().toISOString(),
    releaseNotes: {
      features: [
        '22 sektör için tamamen yerel SQLite müşteri veritabanı (sıfır bulut veritabanı)',
        'Otomatik işletim sistemi, mimari, RAM ve donanım uyumluluk algılama',
        'Plan A (Modern Electron), Plan B (Windows 7 Legacy), Plan C (Taşınabilir Kiosk)',
      ],
      fixes: [
        'Otomotiv ve diğer seri takipli sektörlerde IMEI yerine Seri Numarası standardı',
        'Yerel testlerde şifresiz hızlı kasa ve 1 tıkla sektör değiştirme akışı',
      ],
      security: [
        'SHA-256 paket doğrulama ve Ed25519 imzalı güncelleme manifesti',
        'Güncelleme öncesi otomatik .tgbackup yerel veritabanı koruması',
      ],
    },
    artifacts,
  };

  const privateKeyPem = process.env.TG_POS_UPDATE_PRIVATE_KEY_PEM;
  if (privateKeyPem && privateKeyPem.includes('BEGIN PRIVATE KEY')) {
    const canonical = canonicalizeManifestForSigning(manifest);
    const sig = crypto.sign(null, Buffer.from(canonical, 'utf8'), privateKeyPem).toString('base64');
    manifest.signatureAlg = 'Ed25519';
    manifest.signature = sig;
    console.log('[manifest] Signed update-manifest.json with Ed25519 private key.');
  } else {
    console.log('[manifest] TG_POS_UPDATE_PRIVATE_KEY_PEM not set; wrote unsigned manifest with real SHA256SUMS.');
  }

  fs.writeFileSync(path.join(releaseDir, 'update-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`[manifest] Cataloged ${artifacts.length} real artifacts into release/update-manifest.json & SHA256SUMS.txt.`);
}

run();
