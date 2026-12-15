export type ScannerHardwareType =
  | 'usb_hid'
  | 'serial_com'
  | 'bluetooth'
  | 'counter_fixed'
  | 'laser_ccd_2d';

export type BarcodeSymbology =
  | 'EAN-13'
  | 'EAN-8'
  | 'UPC-A'
  | 'UPC-E'
  | 'Code 128'
  | 'Code 39'
  | 'ITF'
  | 'QR';

export interface ScannerConfig {
  scannerType: ScannerHardwareType;
  prefix: string;
  suffix: string;
  speedThresholdMs: number;
  minLength: number;
  baudRate: number;
  enabledSymbologies: BarcodeSymbology[];
  stripAimIdentifier: boolean;
}

export interface ScannedBarcodeEvent {
  raw: string;
  code: string;
  symbology: BarcodeSymbology;
  source: 'hid_burst' | 'serial_com' | 'bluetooth_spp' | 'camera' | 'test_panel';
  avgKeystrokeMs?: number;
  timestamp: number;
}

const SCANNER_STORAGE_KEY = 'tg_pos_scanner_config_v1';

export const ALL_SUPPORTED_SYMBOLOGIES: BarcodeSymbology[] = [
  'EAN-13',
  'EAN-8',
  'UPC-A',
  'UPC-E',
  'Code 128',
  'Code 39',
  'ITF',
  'QR',
];

export const DEFAULT_SCANNER_CONFIG: ScannerConfig = {
  scannerType: 'usb_hid',
  prefix: '',
  suffix: 'ENTER',
  speedThresholdMs: 65,
  minLength: 3,
  baudRate: 9600,
  enabledSymbologies: [...ALL_SUPPORTED_SYMBOLOGIES],
  stripAimIdentifier: true,
};

export function loadScannerConfig(): ScannerConfig {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(SCANNER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...DEFAULT_SCANNER_CONFIG,
          ...parsed,
          enabledSymbologies: Array.isArray(parsed.enabledSymbologies)
            ? parsed.enabledSymbologies
            : DEFAULT_SCANNER_CONFIG.enabledSymbologies,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_SCANNER_CONFIG };
}

export function saveScannerConfig(next: Partial<ScannerConfig>): ScannerConfig {
  const merged = { ...loadScannerConfig(), ...next };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SCANNER_STORAGE_KEY, JSON.stringify(merged));
    }
  } catch {
    // ignore
  }
  return merged;
}

function isValidUpcACheckDigit(code: string): boolean {
  if (!/^\d{12}$/.test(code)) return false;
  let odd = 0;
  let even = 0;
  for (let i = 0; i < 11; i++) {
    const d = Number(code[i]);
    if (i % 2 === 0) odd += d;
    else even += d;
  }
  const check = (10 - ((odd * 3 + even) % 10)) % 10;
  return check === Number(code[11]);
}

function isValidEan8CheckDigit(code: string): boolean {
  if (!/^\d{8}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    sum += Number(code[i]) * (i % 2 === 0 ? 3 : 1);
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(code[7]);
}

export function classifyBarcodeSymbology(code: string): BarcodeSymbology {
  const trimmed = String(code || '').trim();
  if (!trimmed) return 'Code 128';

  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('{') ||
    trimmed.includes('\n') ||
    trimmed.length > 32
  ) {
    return 'QR';
  }

  if (/^\d{13}$/.test(trimmed)) return 'EAN-13';
  if (/^\d{12}$/.test(trimmed) && isValidUpcACheckDigit(trimmed)) return 'UPC-A';
  if (/^\d{8}$/.test(trimmed)) {
    return isValidEan8CheckDigit(trimmed) ? 'EAN-8' : 'UPC-E';
  }
  if (/^\d{6,7}$/.test(trimmed)) return 'UPC-E';
  if (/^\d{10,20}$/.test(trimmed) && trimmed.length % 2 === 0) return 'ITF';
  if (/^[A-Z0-9\-. $/+%]+$/.test(trimmed) && trimmed.length <= 20 && /[A-Z]/.test(trimmed)) {
    return 'Code 39';
  }
  if (/^[\x20-\x7E]+$/.test(trimmed)) return 'Code 128';
  return 'QR';
}

export function normalizeScannedPayload(rawInput: string, config: ScannerConfig): string {
  let cleaned = String(rawInput || '').replace(/[\r\n\t]+$/g, '').trim();

  // Strip ISO/IEC 15424 AIM symbology prefixes like ]E0, ]C1, ]Q1, ]I0
  if (config.stripAimIdentifier) {
    cleaned = cleaned.replace(/^\][A-Za-z][0-9A-Za-z]/, '');
  }

  if (config.prefix && cleaned.startsWith(config.prefix)) {
    cleaned = cleaned.slice(config.prefix.length);
  }

  if (
    config.suffix &&
    config.suffix !== 'ENTER' &&
    config.suffix !== 'TAB' &&
    config.suffix !== 'CRLF' &&
    config.suffix !== 'NONE' &&
    cleaned.endsWith(config.suffix)
  ) {
    cleaned = cleaned.slice(0, -config.suffix.length);
  }

  return cleaned.trim();
}

export interface HidBurstTrackerOptions {
  onScan: (evt: ScannedBarcodeEvent) => void;
  allowInsideInputs?: boolean;
  shouldInterceptInput?: (el: HTMLElement | null) => boolean;
}

/**
 * Attaches an ultra-responsive HID keyboard-wedge scanner detector to `window`.
 * Distinguishes rapid hardware scanner bursts (< speedThresholdMs) from normal human typing.
 */
export function attachUniversalHidScannerListener(options: HidBurstTrackerOptions): () => void {
  let buffer = '';
  let lastKeyTime = 0;
  let deltas: number[] = [];

  const reset = () => {
    buffer = '';
    deltas = [];
  };

  const handleKeyDown = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;
    const isInput =
      target?.tagName === 'INPUT' ||
      target?.tagName === 'TEXTAREA' ||
      target?.tagName === 'SELECT';

    const cfg = loadScannerConfig();
    const now = performance.now ? performance.now() : Date.now();
    const diff = lastKeyTime > 0 ? now - lastKeyTime : 9999;
    lastKeyTime = now;

    // Terminator check (Enter or configured Tab suffix)
    const isTerminator =
      e.key === 'Enter' || (cfg.suffix === 'TAB' && e.key === 'Tab');

    if (isTerminator && buffer.length >= cfg.minLength) {
      const avgDelta =
        deltas.length > 0 ? deltas.reduce((s, d) => s + d, 0) / deltas.length : 999;

      const isFastHardwareBurst =
        deltas.length >= 2 && avgDelta <= Math.max(25, cfg.speedThresholdMs);

      const acceptInContext =
        !isInput ||
        (options.allowInsideInputs &&
          isFastHardwareBurst &&
          (!options.shouldInterceptInput || options.shouldInterceptInput(target)));

      if (acceptInContext && (isFastHardwareBurst || !isInput)) {
        const cleaned = normalizeScannedPayload(buffer, cfg);
        reset();
        if (cleaned.length >= cfg.minLength) {
          const symbology = classifyBarcodeSymbology(cleaned);
          if (cfg.enabledSymbologies.includes(symbology)) {
            e.preventDefault();
            e.stopPropagation();
            options.onScan({
              raw: buffer,
              code: cleaned,
              symbology,
              source: cfg.scannerType === 'bluetooth' ? 'bluetooth_spp' : 'hid_burst',
              avgKeystrokeMs: Math.round(avgDelta),
              timestamp: Date.now(),
            });
            return;
          }
        }
      }
      reset();
      return;
    }

    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Allow wider jitter outside inputs (e.g. legacy laser/Bluetooth wedges), strict inside inputs
      const maxGap = isInput ? Math.max(25, cfg.speedThresholdMs + 15) : 140;
      if (diff > maxGap) {
        buffer = e.key;
        deltas = [];
      } else {
        buffer += e.key;
        deltas.push(diff);
      }
    } else if (e.key !== 'Shift') {
      reset();
    }
  };

  window.addEventListener('keydown', handleKeyDown, true);
  return () => window.removeEventListener('keydown', handleKeyDown, true);
}

let activeScannerSerialPort: any = null;
let scannerSerialLoopRunning = false;
const serialScanSubscribers = new Set<(evt: ScannedBarcodeEvent) => void>();

export function subscribeSerialScans(onScan: (evt: ScannedBarcodeEvent) => void): () => void {
  serialScanSubscribers.add(onScan);
  return () => {
    serialScanSubscribers.delete(onScan);
  };
}

function emitSerialScan(evt: ScannedBarcodeEvent, directCallback?: (evt: ScannedBarcodeEvent) => void) {
  directCallback?.(evt);
  serialScanSubscribers.forEach((fn) => {
    try {
      fn(evt);
    } catch {
      // ignore subscriber errors
    }
  });
}

export async function connectScannerSerialPort(
  onScan?: (evt: ScannedBarcodeEvent) => void
): Promise<{ success: boolean; error?: string; portLabel?: string }> {
  if (typeof navigator === 'undefined' || !('serial' in navigator)) {
    return {
      success: false,
      error: 'Tarayıcı Web Serial API desteklemiyor (Chrome/Edge veya Masaüstü Kiosk kullanın).',
    };
  }

  try {
    await disconnectScannerSerialPort();
    const cfg = loadScannerConfig();
    const port = await (navigator as any).serial.requestPort();
    await port.open({ baudRate: cfg.baudRate || 9600, dataBits: 8, stopBits: 1, parity: 'none' });
    activeScannerSerialPort = port;
    scannerSerialLoopRunning = true;

    const info = port.getInfo ? port.getInfo() : {};
    const portLabel = info.usbVendorId
      ? `COM/USB (${info.usbVendorId.toString(16).toUpperCase()})`
      : 'Seri Port Okuyucu';

    (async () => {
      try {
        const decoder = new TextDecoderStream();
        port.readable.pipeTo(decoder.writable);
        const reader = decoder.readable.getReader();
        let buffer = '';
        while (scannerSerialLoopRunning) {
          const { value, done } = await reader.read();
          if (done) break;
          if (!value) continue;
          buffer += value;
          const lines = buffer.split(/[\r\n]+/);
          buffer = lines.pop() || '';
          for (const line of lines) {
            const latestCfg = loadScannerConfig();
            const cleaned = normalizeScannedPayload(line, latestCfg);
            if (cleaned.length >= latestCfg.minLength) {
              const symbology = classifyBarcodeSymbology(cleaned);
              emitSerialScan(
                {
                  raw: line,
                  code: cleaned,
                  symbology,
                  source: latestCfg.scannerType === 'bluetooth' ? 'bluetooth_spp' : 'serial_com',
                  timestamp: Date.now(),
                },
                onScan
              );
            }
          }
        }
      } catch {
        scannerSerialLoopRunning = false;
      }
    })();

    return { success: true, portLabel };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Seri port barkod okuyucu açılamadı.' };
  }
}

export async function disconnectScannerSerialPort(): Promise<void> {
  scannerSerialLoopRunning = false;
  if (activeScannerSerialPort) {
    try {
      await activeScannerSerialPort.close();
    } catch {
      // ignore
    }
    activeScannerSerialPort = null;
  }
}
