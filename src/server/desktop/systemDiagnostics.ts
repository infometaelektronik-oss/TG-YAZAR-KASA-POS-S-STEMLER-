import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { getDbPath } from '../db/connection.ts';
import { getSqliteDriverInfo } from '../db/sqliteAdapter.ts';
import { getDataRootDir } from '../security/tenantManager.ts';
import { scanHostSerialAndUsbPorts } from '../hardwareBridge.ts';

export type SupportedPlatformKey = 'win32' | 'darwin' | 'linux';
export type NormalizedArchKey = 'x86' | 'x64' | 'arm64' | 'other';
export type RuntimeStrategyKey = 'modern_electron' | 'legacy_win7_electron' | 'plan_c_portable_kiosk';

export interface SystemTelemetryHint {
  screenWidth?: number;
  screenHeight?: number;
  devicePixelRatio?: number;
}

export interface PackageCompatibilityRule {
  id: string;
  title: string;
  platform: SupportedPlatformKey;
  arch: NormalizedArchKey;
  minWindowsBuild?: number;
  maxWindowsMajorMinor?: string;
  runtime: RuntimeStrategyKey;
  compatible: boolean;
  blockReason?: string;
}

export interface SystemCompatibilityReport {
  timestamp: number;
  os: {
    platform: SupportedPlatformKey | string;
    name: string;
    release: string;
    versionText: string;
    distroName?: string;
    distroVersion?: string;
    windowsMajorMinor?: string;
    windowsBuild?: number;
    isWindowsLegacy: boolean;
    isMacAppleSilicon?: boolean;
  };
  cpu: {
    model: string;
    cores: number;
    rawArch: string;
    normalizedArch: NormalizedArchKey;
    bitness: 32 | 64;
  };
  memory: {
    totalMb: number;
    freeMb: number;
    lowMemoryProfile: boolean;
  };
  disk: {
    dataDir: string;
    freeMb: number | null;
    totalMb: number | null;
    writable: boolean;
    sufficientSpace: boolean;
  };
  display: {
    screenWidth: number | null;
    screenHeight: number | null;
    devicePixelRatio: number | null;
    touchFriendlyHint: boolean;
  };
  localDatabase: {
    engine: string;
    driver: string;
    builtInNodeSqlite: boolean;
    legacyFallbackAvailable: boolean;
    dbPath: string;
    customerDatabaseMode: 'local_only_zero_cloud_db';
    guaranteedOfflineReady: boolean;
  };
  hardware: {
    detectedPortsCount: number;
    usbPrintersAndScannersCount: number;
    portsSample: { path: string; label: string; isUsb: boolean }[];
  };
  libraries: {
    glibcVersion?: string;
    fuseAvailable?: boolean;
    gtk3Available?: boolean;
    nssAvailable?: boolean;
    missingDependencies: string[];
    warnings: string[];
  };
  recommendation: {
    strategy: RuntimeStrategyKey;
    strategyLabel: string;
    packageFilename: string;
    secondaryPackageFilename?: string;
    unsupportedFeatures: string[];
    blockedPackages: PackageCompatibilityRule[];
    summaryText: string;
  };
}

function normalizeArch(rawArch: string): NormalizedArchKey {
  if (rawArch === 'ia32' || rawArch === 'x86' || rawArch === 'i386' || rawArch === 'i686') return 'x86';
  if (rawArch === 'x64' || rawArch === 'amd64' || rawArch === 'x86_64') return 'x64';
  if (rawArch === 'arm64' || rawArch === 'aarch64') return 'arm64';
  return 'other';
}

function parseWindowsBuild(release: string): { majorMinor: string; build: number } {
  const parts = release.split('.').map((p) => Number(p) || 0);
  const majorMinor = `${parts[0] || 0}.${parts[1] || 0}`;
  const build = parts[2] || 0;
  return { majorMinor, build };
}

function readLinuxOsRelease(): { name?: string; version?: string; id?: string } {
  try {
    if (!fs.existsSync('/etc/os-release')) return {};
    const raw = fs.readFileSync('/etc/os-release', 'utf8');
    const getVal = (key: string) => {
      const m = raw.match(new RegExp(`^${key}=["']?([^"'\n]+)["']?`, 'm'));
      return m ? m[1].trim() : undefined;
    };
    return {
      name: getVal('PRETTY_NAME') || getVal('NAME'),
      version: getVal('VERSION_ID'),
      id: getVal('ID'),
    };
  } catch {
    return {};
  }
}

function checkLdconfigLibrary(libToken: string): boolean {
  try {
    const out = execFileSync('ldconfig', ['-p'], { timeout: 1200, encoding: 'utf8' });
    return out.includes(libToken);
  } catch {
    return false;
  }
}

function checkLinuxLibraries(options?: { hasGuiDisplay?: boolean }): {
  glibcVersion?: string;
  fuseAvailable?: boolean;
  gtk3Available?: boolean;
  nssAvailable?: boolean;
  missingDependencies: string[];
  warnings: string[];
} {
  const missing: string[] = [];
  const warnings: string[] = [];
  let glibcVersion: string | undefined;

  try {
    const out = execFileSync('ldd', ['--version'], { timeout: 1200, encoding: 'utf8' });
    const firstLine = out.split('\n')[0] || '';
    const m = firstLine.match(/(\d+\.\d+)/);
    if (m) glibcVersion = m[1];
  } catch {
    // non-glibc or unavailable
  }

  const hasGuiDisplay =
    typeof options?.hasGuiDisplay === 'boolean'
      ? options.hasGuiDisplay
      : Boolean(
          process.env.DISPLAY ||
            process.env.WAYLAND_DISPLAY ||
            (process.versions as Record<string, string | undefined>)?.electron
        );

  const fuseAvailable =
    fs.existsSync('/dev/fuse') ||
    fs.existsSync('/usr/lib/x86_64-linux-gnu/libfuse.so.2') ||
    fs.existsSync('/usr/lib/aarch64-linux-gnu/libfuse.so.2') ||
    fs.existsSync('/usr/lib/libfuse.so.2') ||
    checkLdconfigLibrary('libfuse.so.2');

  const gtk3Available =
    fs.existsSync('/usr/lib/x86_64-linux-gnu/libgtk-3.so.0') ||
    fs.existsSync('/usr/lib/aarch64-linux-gnu/libgtk-3.so.0') ||
    fs.existsSync('/usr/lib/libgtk-3.so.0') ||
    fs.existsSync('/usr/lib64/libgtk-3.so.0') ||
    checkLdconfigLibrary('libgtk-3.so.0');

  const nssAvailable =
    fs.existsSync('/usr/lib/x86_64-linux-gnu/libnss3.so') ||
    fs.existsSync('/usr/lib/aarch64-linux-gnu/libnss3.so') ||
    fs.existsSync('/usr/lib/libnss3.so') ||
    fs.existsSync('/usr/lib64/libnss3.so') ||
    checkLdconfigLibrary('libnss3.so');

  if (!fuseAvailable) {
    warnings.push('AppImage çalıştırmak için libfuse2 eksik olabilir; bunun yerine .deb/.rpm veya Taşınabilir Kiosk paketi önerilir.');
  }
  if (!gtk3Available) {
    if (hasGuiDisplay) {
      missing.push('libgtk-3-0 (Masaüstü pencere motoru için gerekli)');
    } else {
      warnings.push(
        'Başsız (web/sunucu) Linux ortamı algılandı: libgtk-3-0 bu modda gerekmez; yalnızca yerel masaüstü Electron penceresi açılacaksa kurulmalıdır.'
      );
    }
  }
  if (!nssAvailable) {
    if (hasGuiDisplay) {
      missing.push('libnss3 (Güvenlik/sertifika modülü için gerekli)');
    } else {
      warnings.push(
        'Başsız (web/sunucu) Linux ortamında libnss3 bulunamadı; yalnızca yerel masaüstü Electron sürümü için gereklidir.'
      );
    }
  }

  return {
    glibcVersion,
    fuseAvailable,
    gtk3Available,
    nssAvailable,
    missingDependencies: missing,
    warnings,
  };
}

function getDiskSpaceInfo(targetDir: string): { freeMb: number | null; totalMb: number | null; writable: boolean } {
  let writable = false;
  let freeMb: number | null = null;
  let totalMb: number | null = null;

  try {
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const probeFile = path.join(targetDir, `.tg_write_probe_${process.pid}`);
    fs.writeFileSync(probeFile, 'ok');
    fs.unlinkSync(probeFile);
    writable = true;
  } catch {
    writable = false;
  }

  try {
    if (typeof (fs as any).statfsSync === 'function') {
      const stat = (fs as any).statfsSync(targetDir);
      const bsize = Number(stat.bsize || 4096);
      const bavail = Number(stat.bavail || 0);
      const blocks = Number(stat.blocks || 0);
      freeMb = Math.round((bavail * bsize) / (1024 * 1024));
      totalMb = Math.round((blocks * bsize) / (1024 * 1024));
    }
  } catch {
    // ignore statfs unsupported
  }

  return { freeMb, totalMb, writable };
}

export function evaluatePackageCompatibility(
  packageMeta: { platform: string; arch: string; runtime?: string; minWindowsBuild?: number },
  host?: { platform: string; normalizedArch: NormalizedArchKey; windowsBuild?: number; isWindowsLegacy?: boolean }
): { compatible: boolean; reason?: string } {
  const actualPlatform = host?.platform || process.platform;
  const actualArch = host?.normalizedArch || normalizeArch(process.arch);
  const pkgArch = normalizeArch(packageMeta.arch);

  if (packageMeta.platform !== actualPlatform) {
    return {
      compatible: false,
      reason: `Bu paket ${packageMeta.platform} işletim sistemi içindir; mevcut sistem (${actualPlatform}) ile uyumsuz.`,
    };
  }

  if (actualArch === 'x86' && pkgArch === 'x64') {
    return {
      compatible: false,
      reason: '32-bit x86 işlemci/işletim sistemine 64-bit (x64) paket kurulamaz.',
    };
  }
  if (actualArch !== 'arm64' && pkgArch === 'arm64') {
    return {
      compatible: false,
      reason: `ARM64 paketi mevcut ${actualArch} işlemci mimarisi ile uyumlu değil.`,
    };
  }
  if (actualPlatform === 'darwin' && pkgArch === 'x86') {
    return {
      compatible: false,
      reason: 'Modern macOS sürümleri 32-bit x86 ikili dosyalarını desteklemez.',
    };
  }
  if (actualPlatform === 'win32' && host?.isWindowsLegacy && packageMeta.runtime === 'modern_electron') {
    return {
      compatible: false,
      reason: 'Windows 7/8/8.1 için Electron 45 desteklenmez; Windows Legacy (Electron 22) veya Taşınabilir Kiosk kurulmalıdır.',
    };
  }
  if (
    actualPlatform === 'win32' &&
    typeof packageMeta.minWindowsBuild === 'number' &&
    typeof host?.windowsBuild === 'number' &&
    host.windowsBuild > 0 &&
    host.windowsBuild < packageMeta.minWindowsBuild
  ) {
    return {
      compatible: false,
      reason: `Bu paket en az Windows yapı ${packageMeta.minWindowsBuild} gerektirir (Mevcut: ${host.windowsBuild}).`,
    };
  }

  return { compatible: true };
}

export async function diagnoseSystemCompatibility(
  hint?: SystemTelemetryHint,
  options?: {
    skipHardwareProbe?: boolean;
    overrideHost?: {
      platform?: string;
      release?: string;
      arch?: string;
      totalMemBytes?: number;
      hasGuiDisplay?: boolean;
    };
  }
): Promise<SystemCompatibilityReport> {
  const platform = options?.overrideHost?.platform || process.platform;
  const release = options?.overrideHost?.release || os.release();
  const rawArch = options?.overrideHost?.arch || process.arch;
  const normalizedArch = normalizeArch(rawArch);
  const bitness: 32 | 64 = normalizedArch === 'x86' ? 32 : 64;

  const cpus = os.cpus() || [];
  const totalBytes = options?.overrideHost?.totalMemBytes ?? os.totalmem();
  const freeBytes = os.freemem();
  const totalMb = Math.round(totalBytes / (1024 * 1024));
  const freeMb = Math.round(freeBytes / (1024 * 1024));
  const lowMemoryProfile = totalMb < 2560;

  let osName = 'Bilinmeyen İşletim Sistemi';
  let windowsMajorMinor: string | undefined;
  let windowsBuild: number | undefined;
  let isWindowsLegacy = false;
  let distroName: string | undefined;
  let distroVersion: string | undefined;
  let isMacAppleSilicon: boolean | undefined;

  if (platform === 'win32') {
    const win = parseWindowsBuild(release);
    windowsMajorMinor = win.majorMinor;
    windowsBuild = win.build;
    if (win.majorMinor === '6.1') {
      osName = 'Microsoft Windows 7 SP1';
      isWindowsLegacy = true;
    } else if (win.majorMinor === '6.2') {
      osName = 'Microsoft Windows 8';
      isWindowsLegacy = true;
    } else if (win.majorMinor === '6.3') {
      osName = 'Microsoft Windows 8.1';
      isWindowsLegacy = true;
    } else if (win.build >= 22000) {
      osName = 'Microsoft Windows 11';
    } else {
      osName = 'Microsoft Windows 10';
    }
  } else if (platform === 'darwin') {
    osName = normalizedArch === 'arm64' ? 'macOS Apple Silicon' : 'macOS Intel';
    isMacAppleSilicon = normalizedArch === 'arm64';
  } else if (platform === 'linux') {
    const lnx = readLinuxOsRelease();
    distroName = lnx.name || 'Linux';
    distroVersion = lnx.version;
    osName = `${distroName} (${normalizedArch === 'x86' ? '32-bit i386' : normalizedArch === 'arm64' ? 'ARM64' : '64-bit x86_64'})`;
  }

  const dataDir = getDataRootDir();
  const diskInfo = getDiskSpaceInfo(dataDir);
  const sufficientSpace = diskInfo.freeMb === null ? true : diskInfo.freeMb >= 300;
  const sqliteInfo = getSqliteDriverInfo();

  let portsSample: { path: string; label: string; isUsb: boolean }[] = [];
  if (!options?.skipHardwareProbe) {
    try {
      const scanned = await scanHostSerialAndUsbPorts();
      portsSample = scanned.slice(0, 8).map((p) => ({
        path: p.portOrAddress,
        label: p.productName || p.manufacturer || p.chipsetLabel || p.portOrAddress,
        isUsb: Boolean(p.usbVendorId || p.connectionType === 'usb' || p.connectionType === 'usb_serial'),
      }));
    } catch {
      portsSample = [];
    }
  }

  const libraries =
    platform === 'linux' && !options?.overrideHost
      ? checkLinuxLibraries()
      : platform === 'linux' && typeof options?.overrideHost?.hasGuiDisplay === 'boolean'
      ? checkLinuxLibraries({ hasGuiDisplay: options.overrideHost.hasGuiDisplay })
      : {
          missingDependencies: [] as string[],
          warnings: [] as string[],
        };

  if (lowMemoryProfile) {
    libraries.warnings.push(
      `RAM kapasitesi düşük (${totalMb} MB). Maksimum hız için Plan C Taşınabilir Kiosk modu önerilir.`
    );
  }
  if (!diskInfo.writable) {
    libraries.missingDependencies.push(`Veritabanı dizinine yazma izni yok: ${dataDir}`);
  }
  if (!sufficientSpace) {
    libraries.missingDependencies.push(`Yetersiz disk alanı (${diskInfo.freeMb} MB; en az 300 MB önerilir)`);
  }

  let strategy: RuntimeStrategyKey = 'modern_electron';
  let strategyLabel = 'Plan A: Tam Masaüstü (Modern Electron)';
  let packageFilename = 'TG-POS-Setup-Windows-x64.exe';
  let secondaryPackageFilename: string | undefined;
  const unsupportedFeatures: string[] = [];

  if (platform === 'win32') {
    if (isWindowsLegacy) {
      strategy = 'legacy_win7_electron';
      strategyLabel = 'Plan B: Windows 7 / 8 / 8.1 Legacy Masaüstü (Electron 22)';
      packageFilename =
        normalizedArch === 'x86'
          ? 'TG-POS-Legacy-Windows7-x86.exe'
          : 'TG-POS-Legacy-Windows7-x64.exe';
      secondaryPackageFilename = `TG-POS-Portable-Kiosk-Windows-${normalizedArch}.zip`;
      unsupportedFeatures.push('Windows 7 üzerinde modern Electron 45 ve donanım WebGL hızlandırma kapalı çalıştırılır (2D kanvas güvenli mod aktif).');
    } else if (lowMemoryProfile) {
      strategy = 'plan_c_portable_kiosk';
      strategyLabel = 'Plan C: Düşük RAM Taşınabilir Kiosk Modu';
      packageFilename = `TG-POS-Portable-Kiosk-Windows-${normalizedArch}.zip`;
      secondaryPackageFilename = `TG-POS-Setup-Windows-${normalizedArch}.exe`;
    } else {
      packageFilename =
        normalizedArch === 'x86'
          ? 'TG-POS-Setup-Windows-x86.exe'
          : normalizedArch === 'arm64'
          ? 'TG-POS-Setup-Windows-ARM64.exe'
          : 'TG-POS-Setup-Windows-x64.exe';
      secondaryPackageFilename = `TG-POS-Setup-Windows-${normalizedArch}.msi`;
    }
  } else if (platform === 'darwin') {
    packageFilename = normalizedArch === 'arm64' ? 'TG-POS-macOS-ARM64.dmg' : 'TG-POS-macOS-Intel.dmg';
    secondaryPackageFilename = normalizedArch === 'arm64' ? 'TG-POS-macOS-ARM64.pkg' : 'TG-POS-macOS-Intel.pkg';
    strategyLabel = 'Plan A: macOS Native Masaüstü';
  } else {
    // Linux
    if (normalizedArch === 'x86') {
      strategy = 'plan_c_portable_kiosk';
      strategyLabel = 'Plan C: Linux 32-bit (i386) Hafif Sunucu + Kiosk Tarayıcı';
      packageFilename = 'TG-POS-Portable-Kiosk-Linux-x86.tar.gz';
      unsupportedFeatures.push('Modern Electron 32-bit Linux (i386) ikili desteğini sonlandırdığı için 32-bit Linux sistemlerde Plan C Hafif Kiosk kullanılır.');
    } else if (lowMemoryProfile) {
      strategy = 'plan_c_portable_kiosk';
      strategyLabel = 'Plan C: Düşük RAM Linux Taşınabilir Kiosk';
      packageFilename = `TG-POS-Portable-Kiosk-Linux-${normalizedArch}.tar.gz`;
      secondaryPackageFilename =
        normalizedArch === 'arm64' ? 'TG-POS-Linux-ARM64.deb' : 'TG-POS-Linux-x64.deb';
    } else {
      const id = (distroName || '').toLowerCase();
      if (id.includes('ubuntu') || id.includes('debian') || id.includes('mint')) {
        packageFilename = normalizedArch === 'arm64' ? 'TG-POS-Linux-ARM64.deb' : 'TG-POS-Linux-x64.deb';
        secondaryPackageFilename = normalizedArch === 'arm64' ? 'TG-POS-Linux-ARM64.AppImage' : 'TG-POS-Linux-x64.AppImage';
      } else if (id.includes('fedora') || id.includes('red hat') || id.includes('opensuse')) {
        packageFilename = normalizedArch === 'arm64' ? 'TG-POS-Linux-ARM64.rpm' : 'TG-POS-Linux-x64.rpm';
        secondaryPackageFilename = normalizedArch === 'arm64' ? 'TG-POS-Linux-ARM64.AppImage' : 'TG-POS-Linux-x64.AppImage';
      } else {
        packageFilename = normalizedArch === 'arm64' ? 'TG-POS-Linux-ARM64.AppImage' : 'TG-POS-Linux-x64.AppImage';
        secondaryPackageFilename = normalizedArch === 'arm64' ? 'TG-POS-Linux-ARM64.deb' : 'TG-POS-Linux-x64.deb';
      }
    }
  }

  const candidateRules: Array<{ id: string; title: string; platform: SupportedPlatformKey; arch: NormalizedArchKey; runtime: RuntimeStrategyKey; minWindowsBuild?: number }> = [
    { id: 'win-x64', title: 'Windows 10/11 64-bit (x64)', platform: 'win32', arch: 'x64', runtime: 'modern_electron', minWindowsBuild: 10240 },
    { id: 'win-x86', title: 'Windows 10/11 32-bit (x86)', platform: 'win32', arch: 'x86', runtime: 'modern_electron', minWindowsBuild: 10240 },
    { id: 'win-arm64', title: 'Windows ARM64', platform: 'win32', arch: 'arm64', runtime: 'modern_electron', minWindowsBuild: 19041 },
    { id: 'win7-legacy', title: 'Windows 7/8/8.1 Legacy', platform: 'win32', arch: normalizedArch === 'x86' ? 'x86' : 'x64', runtime: 'legacy_win7_electron' },
    { id: 'mac-intel', title: 'macOS Intel (x64)', platform: 'darwin', arch: 'x64', runtime: 'modern_electron' },
    { id: 'mac-arm64', title: 'macOS Apple Silicon (ARM64)', platform: 'darwin', arch: 'arm64', runtime: 'modern_electron' },
    { id: 'linux-x64', title: 'Linux 64-bit (x64)', platform: 'linux', arch: 'x64', runtime: 'modern_electron' },
    { id: 'linux-arm64', title: 'Linux ARM64', platform: 'linux', arch: 'arm64', runtime: 'modern_electron' },
    { id: 'kiosk-portable', title: 'Plan C Taşınabilir Kiosk', platform: (platform as SupportedPlatformKey) || 'linux', arch: normalizedArch === 'other' ? 'x64' : normalizedArch, runtime: 'plan_c_portable_kiosk' },
  ];

  const blockedPackages: PackageCompatibilityRule[] = candidateRules
    .map((rule) => {
      const check = evaluatePackageCompatibility(rule, {
        platform,
        normalizedArch,
        windowsBuild,
        isWindowsLegacy,
      });
      return {
        ...rule,
        compatible: check.compatible,
        blockReason: check.reason,
      };
    })
    .filter((r) => !r.compatible);

  const summaryText = `Algılanan Sistem: ${osName} (${rawArch}, ${bitness}-bit) • RAM: ${totalMb} MB • Yerel SQLite DB: ${getDbPath()} • Önerilen Paket: ${packageFilename}`;

  return {
    timestamp: Date.now(),
    os: {
      platform,
      name: osName,
      release,
      versionText: typeof (os as any).version === 'function' ? (os as any).version() : release,
      distroName,
      distroVersion,
      windowsMajorMinor,
      windowsBuild,
      isWindowsLegacy,
      isMacAppleSilicon,
    },
    cpu: {
      model: cpus[0]?.model || 'Bilinmeyen İşlemci',
      cores: cpus.length || 1,
      rawArch,
      normalizedArch,
      bitness,
    },
    memory: {
      totalMb,
      freeMb,
      lowMemoryProfile,
    },
    disk: {
      dataDir,
      freeMb: diskInfo.freeMb,
      totalMb: diskInfo.totalMb,
      writable: diskInfo.writable,
      sufficientSpace,
    },
    display: {
      screenWidth: hint?.screenWidth ?? null,
      screenHeight: hint?.screenHeight ?? null,
      devicePixelRatio: hint?.devicePixelRatio ?? null,
      touchFriendlyHint: Boolean(hint?.screenWidth && hint.screenWidth <= 1280),
    },
    localDatabase: {
      engine: 'SQLite Yerel İlişkisel Veritabanı (Bulut DB Yok)',
      driver: sqliteInfo.driver,
      builtInNodeSqlite: sqliteInfo.builtInNodeSqlite,
      legacyFallbackAvailable: sqliteInfo.legacyFallbackAvailable,
      dbPath: getDbPath(),
      customerDatabaseMode: 'local_only_zero_cloud_db',
      guaranteedOfflineReady: sqliteInfo.driver !== 'unavailable' && diskInfo.writable,
    },
    hardware: {
      detectedPortsCount: portsSample.length,
      usbPrintersAndScannersCount: portsSample.filter((p) => p.isUsb).length,
      portsSample,
    },
    libraries,
    recommendation: {
      strategy,
      strategyLabel,
      packageFilename,
      secondaryPackageFilename,
      unsupportedFeatures,
      blockedPackages,
      summaryText,
    },
  };
}

export function getPrivilegeElevationGuide(platform: string = process.platform): {
  platform: string;
  mechanism: string;
  requiresRootOrAdminFor: string[];
  recommendedCommand: string;
  udevRuleHint?: string;
  plainTurkishSummary: string;
} {
  if (platform === 'win32') {
    return {
      platform: 'win32',
      mechanism: 'Windows UAC (ShellExecute runas)',
      requiresRootOrAdminFor: ['COM/USB Seri Sürücü Kurulumu', 'Güvenlik Duvarı 3000/4001/9100 Port İzni', 'Program Files Güncellemesi'],
      recommendedCommand: 'powershell -Command "Start-Process \'TG-POS.exe\' -Verb RunAs"',
      plainTurkishSummary: 'Windows üzerinde seri port veya ağ yazıcı izinleri için uygulamayı bir kez "Yönetici olarak çalıştır" seçeneğiyle onaylayın.',
    };
  }
  if (platform === 'darwin') {
    return {
      platform: 'darwin',
      mechanism: 'macOS Authorization Services (osascript administrator privileges)',
      requiresRootOrAdminFor: ['USB Seri /dev/cu.* İzinleri', 'Uygulama /Applications Taşıma'],
      recommendedCommand: 'osascript -e \'do shell script "chown $USER /dev/cu.usbserial*" with administrator privileges\'',
      plainTurkishSummary: 'macOS üzerinde USB barkod/terazi adaptörü izni gerektiğinde sistem yönetici parolası penceresi üzerinden onay istenir.',
    };
  }
  return {
    platform: 'linux',
    mechanism: 'Linux PolicyKit (pkexec) & udev rules',
    requiresRootOrAdminFor: ['Seri /dev/ttyUSB* ve /dev/ttyACM* Erişimi (dialout grubu)', 'USB HID Barkod / Yazıcı udev Kuralları'],
    recommendedCommand: 'pkexec usermod -aG dialout,lp "$USER"',
    udevRuleHint: 'SUBSYSTEM=="usb", MODE="0666", GROUP="plugdev"',
    plainTurkishSummary: 'Linux sistemlerde USB yazıcı, terazi ve seri barkod okuyucular için kullanıcıyı dialout/lp grubuna ekleyin veya pkexec ile tek tık izin verin.',
  };
}

