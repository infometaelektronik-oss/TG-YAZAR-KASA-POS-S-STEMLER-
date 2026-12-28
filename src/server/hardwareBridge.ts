import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { getDefaultScalePollCommand, parseScaleData } from '../services/scaleProtocolParser.ts';
import {
  matchHardwareByDescriptors,
  normalizeHexId,
  type MarketHardwareModel,
} from '../shared/hardwareCatalog.ts';
import type { ScaleProtocol } from '../types/pos.ts';

export interface TcpScaleTestResult {
  success: boolean;
  ipAddress: string;
  tcpPort: number;
  latencyMs: number;
  rawAscii?: string;
  hex?: string;
  parsedWeight?: number;
  isStable?: boolean;
  error?: string;
}

export interface TcpPrinterSendResult {
  success: boolean;
  ipAddress: string;
  tcpPort: number;
  latencyMs: number;
  bytesSent: number;
  hexPreview: string;
  error?: string;
}

export interface OkcTcpTestResult {
  success: boolean;
  ipAddress: string;
  tcpPort: number;
  latencyMs: number;
  protocol: string;
  message?: string;
  error?: string;
}

export interface DiscoveredHardwareEntry {
  id: string;
  detectionSource: 'auto_scan' | 'browser_usb' | 'browser_serial' | 'lan_probe';
  connectionType: string;
  portOrAddress: string;
  tcpPort?: number;
  baudRate?: number;
  usbVendorId?: string;
  usbProductId?: string;
  manufacturer?: string;
  productName?: string;
  chipsetLabel?: string;
  confidence: number;
  reason: string;
  recommendedModel?: MarketHardwareModel;
  candidateModels: MarketHardwareModel[];
  isLiveReachable: boolean;
}

const VALID_HOST_REGEX =
  /^(?:(?:\d{1,3}\.){3}\d{1,3}|[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9-]+)*)$/;

export function isBlockedHardwareAddress(rawHost: string): boolean {
  const h = (rawHost || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  return (
    h === '0.0.0.0' ||
    h === '::' ||
    h === '::0' ||
    h === '::ffff:0.0.0.0' ||
    h === '169.254.169.254' ||
    h.startsWith('169.254.') ||
    h === '::ffff:169.254.169.254' ||
    h.startsWith('::ffff:169.254.') ||
    h === 'fd00:ec2::254' ||
    h === '100.100.100.200' ||
    h === 'metadata.google.internal' ||
    h === 'metadata.goog' ||
    h === 'metadata.azure.com' ||
    h.includes('169.254.169.254')
  );
}

export function validateLanHardwareTarget(
  ipAddress: string,
  tcpPort: number
): { valid: true; host: string; port: number } | { valid: false; error: string } {
  const host = (ipAddress || '').trim();
  if (!host || !VALID_HOST_REGEX.test(host) || isBlockedHardwareAddress(host)) {
    return { valid: false, error: 'Geçersiz veya engellenmiş IP adresi / yerel ağ ana bilgisayar adı.' };
  }

  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const octets = host.split('.').map(Number);
    if (octets.some((o) => isNaN(o) || o < 0 || o > 255)) {
      return { valid: false, error: 'IPv4 oktetleri 0-255 aralığında olmalıdır.' };
    }
  }

  if (!Number.isInteger(tcpPort) || tcpPort < 1 || tcpPort > 65535) {
    return { valid: false, error: 'TCP Port 1-65535 aralığında olmalıdır.' };
  }

  return { valid: true, host, port: tcpPort };
}

export function buildEscPosBuffer(options: {
  receiptText?: string;
  openDrawer?: boolean;
  cutPaper?: boolean;
}): Buffer {
  const chunks: Buffer[] = [];
  chunks.push(Buffer.from([0x1b, 0x40]));
  chunks.push(Buffer.from([0x1b, 0x74, 0x12]));

  if (options.receiptText) {
    chunks.push(Buffer.from(options.receiptText + '\n', 'utf8'));
  }

  if (options.cutPaper) {
    chunks.push(Buffer.from([0x1d, 0x56, 0x42, 0x00]));
  }

  if (options.openDrawer) {
    chunks.push(Buffer.from([0x1b, 0x70, 0x00, 0x19, 0xfa]));
  }

  return Buffer.concat(chunks);
}

export function bufferToHex(buf: Buffer, maxBytes = 48): string {
  const slice = buf.subarray(0, maxBytes);
  return Array.from(slice)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
}

function safeReadTrimmedFile(filePath: string): string | undefined {
  try {
    return fs.readFileSync(filePath, 'utf8').trim() || undefined;
  } catch {
    return undefined;
  }
}

export function scanHostSerialAndUsbPorts(): DiscoveredHardwareEntry[] {
  const discovered: DiscoveredHardwareEntry[] = [];
  const seenKeys = new Set<string>();

  // 1. Inspect /sys/bus/usb/devices on Linux (zero shell commands)
  const usbSysDir = '/sys/bus/usb/devices';
  try {
    if (fs.existsSync(usbSysDir)) {
      const entries = fs.readdirSync(usbSysDir);
      for (const entry of entries) {
        if (entry.includes(':')) continue; // skip interface subdirs
        const fullDir = path.join(usbSysDir, entry);
        const vid = normalizeHexId(safeReadTrimmedFile(path.join(fullDir, 'idVendor')));
        const pid = normalizeHexId(safeReadTrimmedFile(path.join(fullDir, 'idProduct')));
        if (!vid) continue;
        // Skip Linux Foundation root hubs (1d6b)
        if (vid === '1d6b') continue;

        const manufacturer = safeReadTrimmedFile(path.join(fullDir, 'manufacturer'));
        const productName = safeReadTrimmedFile(path.join(fullDir, 'product'));
        const match = matchHardwareByDescriptors({
          usbVendorId: vid,
          usbProductId: pid,
          manufacturer,
          productName,
          portPath: entry,
        });

        const uniqueKey = `usb:${vid}:${pid || '0000'}:${entry}`;
        if (seenKeys.has(uniqueKey)) continue;
        seenKeys.add(uniqueKey);

        discovered.push({
          id: uniqueKey,
          detectionSource: 'auto_scan',
          connectionType: 'usb_serial',
          portOrAddress: `USB (${vid}:${pid || '0000'})`,
          baudRate: match.vendorDescriptor?.suggestedBaudRate || match.matchedModels[0]?.defaultBaudRate || 9600,
          usbVendorId: vid,
          usbProductId: pid,
          manufacturer: manufacturer || match.vendorDescriptor?.vendorName,
          productName: productName || match.vendorDescriptor?.chipsetOrBrand,
          chipsetLabel: match.vendorDescriptor?.chipsetOrBrand,
          confidence: match.confidence,
          reason: match.reason,
          recommendedModel: match.confidence >= 55 ? match.matchedModels[0] : undefined,
          candidateModels: match.matchedModels,
          isLiveReachable: true,
        });
      }
    }
  } catch {
    // Non-Linux or restricted sysfs
  }

  // 2. Inspect /dev/ttyUSB*, /dev/ttyACM*, /dev/rfcomm*, /dev/usb/lp*
  const devTargets: Array<{ dir: string; prefix: string; connType: string }> = [
    { dir: '/dev', prefix: 'ttyUSB', connType: 'usb_serial' },
    { dir: '/dev', prefix: 'ttyACM', connType: 'usb_serial' },
    { dir: '/dev', prefix: 'rfcomm', connType: 'bluetooth_spp' },
    { dir: '/dev/usb', prefix: 'lp', connType: 'usb_serial' },
  ];

  for (const target of devTargets) {
    try {
      if (!fs.existsSync(target.dir)) continue;
      const files = fs.readdirSync(target.dir);
      for (const file of files) {
        if (!file.startsWith(target.prefix)) continue;
        const devPath = path.join(target.dir, file);
        const match = matchHardwareByDescriptors({ portPath: devPath });
        const uniqueKey = `dev:${devPath}`;
        if (seenKeys.has(uniqueKey)) continue;
        seenKeys.add(uniqueKey);

        discovered.push({
          id: uniqueKey,
          detectionSource: 'auto_scan',
          connectionType: target.connType,
          portOrAddress: devPath,
          baudRate: match.matchedModels[0]?.defaultBaudRate || 9600,
          confidence: Math.max(match.confidence, 45),
          reason:
            target.prefix === 'lp'
              ? 'İşletim sistemi USB yazıcı portu algılandı'
              : `${devPath} seri/USB aygıt düğümü bulundu — model seçimi gerekli`,
          recommendedModel: match.confidence >= 55 ? match.matchedModels[0] : undefined,
          candidateModels: match.matchedModels,
          isLiveReachable: true,
        });
      }
    } catch {
      // ignore inaccessible /dev entries
    }
  }

  // 3. Inspect /dev/ttyS0..3 if hardware UART driver actually exposes a valid /sys/class/tty/*/device
  try {
    const sysTty = '/sys/class/tty';
    if (fs.existsSync(sysTty)) {
      const ttyDirs = fs.readdirSync(sysTty);
      for (const name of ttyDirs) {
        if (!/^ttyS[0-3]$/.test(name)) continue;
        const devLink = path.join(sysTty, name, 'device');
        if (!fs.existsSync(devLink)) continue;
        const devPath = `/dev/${name}`;
        if (!fs.existsSync(devPath)) continue;
        const uniqueKey = `dev:${devPath}`;
        if (seenKeys.has(uniqueKey)) continue;
        seenKeys.add(uniqueKey);
        const match = matchHardwareByDescriptors({ portPath: devPath });
        discovered.push({
          id: uniqueKey,
          detectionSource: 'auto_scan',
          connectionType: 'rs232_serial',
          portOrAddress: devPath,
          baudRate: 9600,
          confidence: match.confidence,
          reason: `Donanımsal RS-232 UART portu algılandı (${devPath}) — model seçimi gerekli`,
          recommendedModel: match.confidence >= 55 ? match.matchedModels[0] : undefined,
          candidateModels: match.matchedModels,
          isLiveReachable: true,
        });
      }
    }
  } catch {
    // ignore
  }

  // 4. Inspect macOS /dev/cu.* and /dev/tty.* POS/Serial nodes
  if (process.platform === 'darwin') {
    try {
      const macFiles = fs.readdirSync('/dev');
      for (const file of macFiles) {
        if (!file.startsWith('cu.') && !file.startsWith('tty.')) continue;
        if (!/(usbserial|usbmodem|slab|wchusb|bluetooth|pos|printer|scale|ftdi)/i.test(file)) {
          continue;
        }
        const devPath = `/dev/${file}`;
        const uniqueKey = `mac:${devPath}`;
        if (seenKeys.has(uniqueKey)) continue;
        seenKeys.add(uniqueKey);
        const match = matchHardwareByDescriptors({ portPath: devPath });
        discovered.push({
          id: uniqueKey,
          detectionSource: 'auto_scan',
          connectionType: /bluetooth/i.test(file) ? 'bluetooth_spp' : 'usb_serial',
          portOrAddress: devPath,
          baudRate: match.matchedModels[0]?.defaultBaudRate || 9600,
          confidence: match.confidence,
          reason: `macOS seri/USB cihaz noktası algılandı (${devPath})`,
          recommendedModel: match.confidence >= 55 ? match.matchedModels[0] : undefined,
          candidateModels: match.matchedModels,
          isLiveReachable: true,
        });
      }
    } catch {
      // ignore macOS /dev scan failure
    }
  }

  // 5. Inspect Windows COM* serial ports safely via .NET SerialPort::GetPortNames
  if (process.platform === 'win32') {
    try {
      const rawPorts = execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', '[System.IO.Ports.SerialPort]::GetPortNames()'],
        { encoding: 'utf8', timeout: 1200, windowsHide: true }
      );
      for (const line of rawPorts.split(/\r?\n/)) {
        const comName = line.trim();
        if (!/^COM\d{1,3}$/i.test(comName)) continue;
        const uniqueKey = `win:${comName.toUpperCase()}`;
        if (seenKeys.has(uniqueKey)) continue;
        seenKeys.add(uniqueKey);
        const match = matchHardwareByDescriptors({ portPath: comName });
        discovered.push({
          id: uniqueKey,
          detectionSource: 'auto_scan',
          connectionType: 'rs232_serial',
          portOrAddress: comName.toUpperCase(),
          baudRate: match.matchedModels[0]?.defaultBaudRate || 9600,
          confidence: match.confidence,
          reason: `Windows seri portu algılandı (${comName.toUpperCase()}) — model seçimi gerekli`,
          recommendedModel: match.confidence >= 55 ? match.matchedModels[0] : undefined,
          candidateModels: match.matchedModels,
          isLiveReachable: true,
        });
      }
    } catch {
      // ignore if powershell unavailable
    }
  }

  return discovered;
}

function probeSingleTcpPort(
  host: string,
  port: number,
  timeoutMs = 350
): Promise<{ open: boolean; latencyMs: number }> {
  const start = Date.now();
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const done = (open: boolean) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve({ open, latencyMs: Date.now() - start });
    };
    socket.setTimeout(timeoutMs);
    socket.connect(port, host, () => done(true));
    socket.on('timeout', () => done(false));
    socket.on('error', () => done(false));
  });
}

export async function probeLanHardwarePorts(
  targets: Array<{ ipAddress: string; tcpPort: number }>
): Promise<DiscoveredHardwareEntry[]> {
  const safeTargets = targets.slice(0, 24);
  const results = await Promise.all(
    safeTargets.map(async (t): Promise<DiscoveredHardwareEntry | null> => {
      const check = validateLanHardwareTarget(t.ipAddress, Number(t.tcpPort));
      if (!check.valid) return null;
      const probe = await probeSingleTcpPort(check.host, check.port, 350);
      if (!probe.open) return null;

      const match = matchHardwareByDescriptors({
        portPath: `${check.host}:${check.port}`,
        tcpPort: check.port,
      });

      return {
        id: `lan:${check.host}:${check.port}`,
        detectionSource: 'lan_probe',
        connectionType: 'ethernet_tcp',
        portOrAddress: check.host,
        tcpPort: check.port,
        baudRate: match.matchedModels[0]?.defaultBaudRate,
        confidence: match.confidence,
        reason: `${check.host}:${check.port} TCP servisi aktif (${probe.latencyMs} ms)${match.confidence >= 55 ? ` — ${match.reason}` : ' — model seçimi önerilir'}`,
        recommendedModel: match.confidence >= 55 ? match.matchedModels[0] : undefined,
        candidateModels: match.matchedModels,
        isLiveReachable: true,
      };
    })
  );

  return results.filter((r): r is DiscoveredHardwareEntry => r !== null);
}

export async function testOkcGmp3TcpHandshake(options: {
  ipAddress: string;
  tcpPort: number;
  brand?: string;
  timeoutMs?: number;
}): Promise<OkcTcpTestResult> {
  const check = validateLanHardwareTarget(options.ipAddress, options.tcpPort);
  if (!check.valid) {
    return {
      success: false,
      ipAddress: options.ipAddress,
      tcpPort: options.tcpPort,
      latencyMs: 0,
      protocol: 'gib_gmp3_okc',
      error: check.error,
    };
  }

  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 2000, 300), 6000);
  const start = Date.now();

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (res: OkcTcpTestResult) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve(res);
    };

    socket.setTimeout(timeoutMs);
    socket.connect(check.port, check.host, () => {
      const latencyMs = Date.now() - start;
      socket.end();
      finish({
        success: true,
        ipAddress: check.host,
        tcpPort: check.port,
        latencyMs,
        protocol: 'gib_gmp3_okc',
        message: `${options.brand || 'Yeni Nesil ÖKC'} (${check.host}:${check.port}) TCP bağlantısı doğrulandı.`,
      });
    });

    socket.on('timeout', () => {
      finish({
        success: false,
        ipAddress: check.host,
        tcpPort: check.port,
        latencyMs: Date.now() - start,
        protocol: 'gib_gmp3_okc',
        error: `${check.host}:${check.port} ÖKC terminali ${timeoutMs}ms içinde yanıt vermedi.`,
      });
    });

    socket.on('error', (err: NodeJS.ErrnoException) => {
      finish({
        success: false,
        ipAddress: check.host,
        tcpPort: check.port,
        latencyMs: Date.now() - start,
        protocol: 'gib_gmp3_okc',
        error:
          err.code === 'ECONNREFUSED'
            ? `${check.host}:${check.port} üzerinde açık ÖKC/GMP3 servisi bulunamadı (ECONNREFUSED).`
            : err.message,
      });
    });
  });
}

export async function pollScaleOverTcp(options: {
  ipAddress: string;
  tcpPort: number;
  protocol: ScaleProtocol;
  pollCommand?: string;
  customRegex?: string;
  timeoutMs?: number;
}): Promise<TcpScaleTestResult> {
  const check = validateLanHardwareTarget(options.ipAddress, options.tcpPort);
  if (!check.valid) {
    return {
      success: false,
      ipAddress: options.ipAddress,
      tcpPort: options.tcpPort,
      latencyMs: 0,
      error: check.error,
    };
  }

  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 2000, 300), 8000);
  const start = Date.now();

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    let receivedBuf = Buffer.alloc(0);

    const finish = (res: TcpScaleTestResult) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve(res);
    };

    socket.setTimeout(timeoutMs);

    socket.connect(check.port, check.host, () => {
      const resolvedPoll = options.pollCommand || getDefaultScalePollCommand(options.protocol);
      if (resolvedPoll) {
        const unescaped = resolvedPoll.replace(/\\r/g, '\r').replace(/\\n/g, '\n');
        socket.write(Buffer.from(unescaped, 'utf8'));
      } else {
        socket.write(Buffer.from([0x05]));
      }
    });

    socket.on('data', (chunk) => {
      const chunkBuf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      receivedBuf = Buffer.concat([receivedBuf, chunkBuf]);
      const rawAscii = receivedBuf.toString('utf8').trim();
      if (rawAscii.length >= 4 || chunkBuf.includes(0x0a) || chunkBuf.includes(0x0d)) {
        const latencyMs = Date.now() - start;
        const parsed = parseScaleData(rawAscii, options.protocol, options.customRegex, 1);
        finish({
          success: true,
          ipAddress: check.host,
          tcpPort: check.port,
          latencyMs,
          rawAscii,
          hex: bufferToHex(receivedBuf),
          parsedWeight: parsed.isValid ? parsed.weight : undefined,
          isStable: parsed.isValid ? parsed.isStable : undefined,
        });
      }
    });

    socket.on('timeout', () => {
      const latencyMs = Date.now() - start;
      if (receivedBuf.length > 0) {
        const rawAscii = receivedBuf.toString('utf8').trim();
        const parsed = parseScaleData(rawAscii, options.protocol, options.customRegex, 1);
        finish({
          success: true,
          ipAddress: check.host,
          tcpPort: check.port,
          latencyMs,
          rawAscii,
          hex: bufferToHex(receivedBuf),
          parsedWeight: parsed.isValid ? parsed.weight : undefined,
          isStable: parsed.isValid ? parsed.isStable : undefined,
        });
      } else {
        finish({
          success: false,
          ipAddress: check.host,
          tcpPort: check.port,
          latencyMs,
          error: `TCP bağlantısı kuruldu ancak teraziden ${timeoutMs}ms içinde veri paketi gelmedi.`,
        });
      }
    });

    socket.on('error', (err: NodeJS.ErrnoException) => {
      finish({
        success: false,
        ipAddress: check.host,
        tcpPort: check.port,
        latencyMs: Date.now() - start,
        error:
          err.code === 'ECONNREFUSED'
            ? `${check.host}:${check.port} üzerinde dinleyen terazi/LAN dönüştürücüsü yanıt vermedi (ECONNREFUSED).`
            : err.message,
      });
    });
  });
}

export async function sendEscPosOverTcp(options: {
  ipAddress: string;
  tcpPort: number;
  receiptText?: string;
  openDrawer?: boolean;
  cutPaper?: boolean;
  timeoutMs?: number;
}): Promise<TcpPrinterSendResult> {
  const check = validateLanHardwareTarget(options.ipAddress, options.tcpPort);
  if (!check.valid) {
    return {
      success: false,
      ipAddress: options.ipAddress,
      tcpPort: options.tcpPort,
      latencyMs: 0,
      bytesSent: 0,
      hexPreview: '',
      error: check.error,
    };
  }

  const payload = buildEscPosBuffer({
    receiptText: options.receiptText,
    openDrawer: options.openDrawer,
    cutPaper: options.cutPaper ?? Boolean(options.receiptText),
  });

  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 2500, 300), 8000);
  const start = Date.now();

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const finish = (res: TcpPrinterSendResult) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch {
        // ignore
      }
      resolve(res);
    };

    socket.setTimeout(timeoutMs);

    socket.connect(check.port, check.host, () => {
      socket.write(payload, () => {
        const latencyMs = Date.now() - start;
        socket.end();
        finish({
          success: true,
          ipAddress: check.host,
          tcpPort: check.port,
          latencyMs,
          bytesSent: payload.length,
          hexPreview: bufferToHex(payload),
        });
      });
    });

    socket.on('timeout', () => {
      finish({
        success: false,
        ipAddress: check.host,
        tcpPort: check.port,
        latencyMs: Date.now() - start,
        bytesSent: 0,
        hexPreview: bufferToHex(payload),
        error: `${check.host}:${check.port} ağ yazıcısına bağlantı zaman aşımına uğradı.`,
      });
    });

    socket.on('error', (err: NodeJS.ErrnoException) => {
      finish({
        success: false,
        ipAddress: check.host,
        tcpPort: check.port,
        latencyMs: Date.now() - start,
        bytesSent: 0,
        hexPreview: bufferToHex(payload),
        error:
          err.code === 'ECONNREFUSED'
            ? `${check.host}:${check.port} yazıcı portu erişilemiyor (ECONNREFUSED).`
            : err.message,
      });
    });
  });
}
