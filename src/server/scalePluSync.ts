import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { getDb, runInTransaction } from './db/connection.ts';
import { writeAuditLog } from './auth/authMiddleware.ts';
import { validateLanHardwareTarget } from './hardwareBridge.ts';
import { getActiveSectorSqlFilter, getBusinessProfile } from './pos/businessService.ts';
import type {
  ScaleHotkeyAssignment,
  ScaleProfileRecord,
  ScaleProgrammingSettings,
  ScaleProtocol,
  ScaleTransportType,
} from '../types/pos.ts';

export type ScaleProgramAction =
  | 'sync_plu'
  | 'push_price'
  | 'sync_settings'
  | 'sync_hotkeys'
  | 'sync_all'
  | 'clear_plu'
  | 'sync_clock'
  | 'test_label'
  | 'zero'
  | 'tare';

export interface ScalePluItem {
  productId?: string;
  pluCode: string;
  barcode: string;
  name: string;
  unitPrice: number;
  unit: string;
  isWeighable: boolean;
  tareGrams?: number;
  shelfLifeDays?: number;
  departmentCode?: string;
  vatRate?: number;
  hotkeyNumber?: number;
}

export interface ScalePluProfileRow {
  id: string;
  business_id: string;
  name: string;
  brand: string;
  model: string;
  connection_type?: string | null;
  ip_address: string;
  tcp_port: number;
  serial_port?: string | null;
  baud_rate?: number | null;
  bluetooth_address?: string | null;
  protocol: string;
  settings_json?: string | null;
  programmed_items_count?: number | null;
  is_active: number;
  last_synced_at: number | null;
  last_status: string | null;
  last_error: string | null;
  created_at: number;
  updated_at: number;
}

export interface ScaleSyncScaleResult {
  scaleId: string;
  scaleName: string;
  connectionType: ScaleTransportType;
  targetEndpoint: string;
  ipAddress: string;
  tcpPort: number;
  serialPort?: string;
  baudRate?: number;
  bluetoothAddress?: string;
  protocol: string;
  actionType: ScaleProgramAction;
  success: boolean;
  clientTransportRequired?: boolean;
  hostDirectDelivered?: boolean;
  itemCount: number;
  attempts: number;
  latencyMs: number;
  bytesSent: number;
  payloadText?: string;
  base64Payload?: string;
  hexPreview?: string;
  error?: string;
  recoveryHint?: string;
}

export const DEFAULT_SCALE_PROGRAMMING_SETTINGS: ScaleProgrammingSettings = {
  barcodeFormat: 'EAN13_27',
  departmentCode: '01',
  currencySymbol: 'TL',
  priceDecimals: 2,
  weightDecimals: 3,
  defaultTareGrams: 0,
  defaultShelfLifeDays: 3,
  labelFormatId: 1,
  headerLine1: 'TG POS PERAKENDE',
  headerLine2: 'TAZE VE KALITELI URUNLER',
  footerMessage: 'TARTILI ETIKET / TESEKKURLER',
  autoPrintLabel: true,
  autoZeroOnPowerOn: true,
  beepOnKey: true,
  autoPriceSync: true,
  hotkeyPresetCount: 56,
  dateDisplayFormat: 'DD.MM.YYYY',
};

export function normalizeAsciiTitle(name: string, maxLen = 32): string {
  return String(name || '')
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'G')
    .replace(/ü/g, 'u')
    .replace(/Ü/g, 'U')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 'S')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/ö/g, 'o')
    .replace(/Ö/g, 'O')
    .replace(/ç/g, 'c')
    .replace(/Ç/g, 'C')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/[|;\r\n]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function parseScaleSettings(
  rawJson?: string | null,
  fallbackHeader?: string
): ScaleProgrammingSettings {
  let parsed: Partial<ScaleProgrammingSettings> = {};
  if (rawJson) {
    try {
      const obj = JSON.parse(rawJson);
      if (obj && typeof obj === 'object') {
        parsed = obj;
      }
    } catch {
      // keep defaults
    }
  }
  return {
    ...DEFAULT_SCALE_PROGRAMMING_SETTINGS,
    ...(fallbackHeader ? { headerLine1: normalizeAsciiTitle(fallbackHeader, 36) || DEFAULT_SCALE_PROGRAMMING_SETTINGS.headerLine1 } : {}),
    ...parsed,
  };
}

export function normalizeScaleTransport(raw?: string | null): ScaleTransportType {
  const val = String(raw || 'ethernet_tcp').toLowerCase();
  if (
    val === 'usb_serial' ||
    val === 'rs232_serial' ||
    val === 'bluetooth_spp' ||
    val === 'bluetooth_ble' ||
    val === 'ethernet_tcp'
  ) {
    return val;
  }
  return 'ethernet_tcp';
}

export function formatScaleEndpoint(row: Pick<ScalePluProfileRow, 'connection_type' | 'ip_address' | 'tcp_port' | 'serial_port' | 'baud_rate' | 'bluetooth_address'>): string {
  const conn = normalizeScaleTransport(row.connection_type);
  if (conn === 'ethernet_tcp') {
    return `${row.ip_address}:${row.tcp_port || 4001}`;
  }
  if (conn === 'bluetooth_ble' || conn === 'bluetooth_spp') {
    return row.bluetooth_address || row.serial_port || 'Bluetooth Cihaz';
  }
  return `${row.serial_port || 'USB/COM'} @ ${row.baud_rate || 9600}`;
}

export function mapScaleProfileRow(row: ScalePluProfileRow, businessName?: string): ScaleProfileRecord {
  return {
    id: row.id,
    businessId: row.business_id,
    name: row.name,
    brand: row.brand,
    model: row.model,
    connectionType: normalizeScaleTransport(row.connection_type),
    ipAddress: row.ip_address || '192.168.1.50',
    tcpPort: Number(row.tcp_port || 4001),
    serialPort: row.serial_port || 'COM3',
    baudRate: Number(row.baud_rate || 9600),
    bluetoothAddress: row.bluetooth_address || '',
    protocol: row.protocol || 'ACLAS',
    isActive: row.is_active === 1,
    settings: parseScaleSettings(row.settings_json, businessName),
    programmedItemsCount: Number(row.programmed_items_count || 0),
    lastSyncedAt: row.last_synced_at,
    lastStatus: row.last_status,
    lastError: row.last_error,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getBarcodePrefixDigits(format: ScaleProgrammingSettings['barcodeFormat']): string {
  switch (format) {
    case 'EAN13_28':
      return '28';
    case 'EAN13_29':
      return '29';
    case 'EAN13_20':
      return '20';
    case 'EAN13_27':
    default:
      return '27';
  }
}

/**
 * Formats weighable/labeled products into vendor-specific PLU frames
 * across all major commercial, retail, checkout scanner-scale, and industrial scale brands.
 */
export function buildPluPayload(
  items: ScalePluItem[],
  protocol: ScaleProtocol | string,
  settings?: Partial<ScaleProgrammingSettings>,
  hotkeyByProductId?: Map<string, number>
): Buffer {
  const proto = String(protocol || 'ACLAS').toUpperCase();
  const cfg = { ...DEFAULT_SCALE_PROGRAMMING_SETTINGS, ...(settings || {}) };
  const lines: string[] = [];
  const dept = String(cfg.departmentCode || '01').replace(/\D/g, '').slice(0, 2).padStart(2, '0');
  const scaleFactor = cfg.priceDecimals === 3 ? 1000 : 100;

  for (const item of items) {
    const cleanName = normalizeAsciiTitle(item.name);
    const plu = String(item.pluCode || item.barcode || '1')
      .replace(/\D/g, '')
      .slice(0, 6)
      .padStart(4, '0');
    const priceUnits = Math.max(1, Math.round(Number(item.unitPrice || 0) * scaleFactor));
    const unitFlag = item.isWeighable || item.unit === 'kg' ? 'K' : 'P';
    const barcodeItemCode = String(item.barcode || plu)
      .replace(/\D/g, '')
      .slice(-5)
      .padStart(5, '0');
    const shelfDays = Math.max(0, Math.min(3650, item.shelfLifeDays ?? cfg.defaultShelfLifeDays ?? 3));
    const tareGrams = Math.max(0, Math.min(9999, Math.round(item.tareGrams ?? cfg.defaultTareGrams ?? 0)));
    const itemDept = String(item.departmentCode || dept).replace(/\D/g, '').slice(0, 2).padStart(2, '0');
    const hotkey =
      item.hotkeyNumber ??
      (item.productId && hotkeyByProductId ? hotkeyByProductId.get(item.productId) : undefined);

    if (proto === 'ACLAS') {
      // Aclas LS2X / OS2X / PS1X PLU frame: !PLU|<PLU>|<ITEMCODE>|<NAME>|<PRICE>|<UNIT>|<SHELF>|<TARE_G>|<DEPT>
      const base = `!PLU|${plu}|${barcodeItemCode}|${cleanName}|${priceUnits}|${unitFlag}|${shelfDays}`;
      lines.push(tareGrams > 0 || hotkey ? `${base}|${tareGrams}|${itemDept}|${hotkey || 0}` : base);
    } else if (proto === 'CAS') {
      // CAS CL5000 / CL3000 / ER-Plus PLU frame
      lines.push(
        `W01PLU${plu},${barcodeItemCode},${cleanName},${priceUnits},${unitFlag === 'K' ? '0' : '1'},${shelfDays},${tareGrams},${itemDept},${hotkey || 0}`
      );
    } else if (proto === 'DIGI' || proto === 'BIZERBA') {
      lines.push(
        `@PLU=${plu};BC=${barcodeItemCode};NM=${cleanName};PR=${priceUnits};UN=${unitFlag};EX=${shelfDays};TR=${tareGrams};DP=${itemDept}${
          hotkey ? `;HK=${hotkey}` : ''
        }`
      );
    } else if (proto === 'DIBAL') {
      // Dibal D-900 / G-310 / Mistral PC frame
      lines.push(
        `L1${plu};${barcodeItemCode};${cleanName};${priceUnits};${unitFlag === 'K' ? '0' : '1'};${itemDept};${tareGrams};${shelfDays};${hotkey || 0}`
      );
    } else if (proto === 'ISHIDA') {
      // Ishida Uni-3 / Uni-7 / Astra PLU frame
      lines.push(
        `PLU,${plu},${barcodeItemCode},${cleanName},${priceUnits},${unitFlag},${itemDept},${tareGrams},${shelfDays},${hotkey || 0}`
      );
    } else if (proto === 'RONGTA') {
      // Rongta RLS1000 / RLS1100 label scale protocol
      lines.push(
        `!RTPLU|${plu}|${barcodeItemCode}|${cleanName}|${priceUnits}|${unitFlag}|${itemDept}|${tareGrams}|${shelfDays}|${hotkey || 0}`
      );
    } else if (proto === 'EPELSA' || proto === 'MARQUES') {
      // Epelsa & Balanzas Marques commercial framing
      lines.push(
        `#${proto}|PLU=${plu}|CODE=${barcodeItemCode}|NAME=${cleanName}|PRICE=${priceUnits}|UNIT=${unitFlag}|DEPT=${itemDept}|TARE=${tareGrams}|EXP=${shelfDays}|KEY=${hotkey || 0}`
      );
    } else if (proto === 'TEM' || proto === 'DIKOMSAN' || proto === 'DESIS' || proto === 'T_SCALE' || proto === 'JADEVER') {
      lines.push(
        `$PLU,${plu},${barcodeItemCode},${cleanName},${(priceUnits / scaleFactor).toFixed(cfg.priceDecimals)},${unitFlag},${tareGrams},${shelfDays},${hotkey || 0}`
      );
    } else if (proto === 'BAYKON' || proto === 'ESIT') {
      // Industrial indicators (Baykon BX / Esit PWI)
      lines.push(
        `$IND,${plu},${barcodeItemCode},${cleanName},${(priceUnits / scaleFactor).toFixed(cfg.priceDecimals)},${unitFlag},${tareGrams},${itemDept}`
      );
    } else if (proto === 'OHAUS' || proto === 'SARTORIUS' || proto === 'KERN') {
      // Precision / laboratory / jewelery scale memory item entry
      lines.push(
        `MEM;PLU=${plu};CODE=${barcodeItemCode};NAME=${cleanName};PRICE=${(priceUnits / scaleFactor).toFixed(cfg.priceDecimals)};TARE=${tareGrams};UNIT=${unitFlag}`
      );
    } else if (proto === 'DATALOGIC' || proto === 'HONEYWELL' || proto === 'ZEBRA_SCALE') {
      // Checkout scanner-scale reference frame
      lines.push(
        `POS_PLU|${plu}|${barcodeItemCode}|${cleanName}|${priceUnits}|${unitFlag}|TARE=${tareGrams}`
      );
    } else if (proto === 'METTLER_TOLEDO' || proto === 'AVERY_BERKEL') {
      lines.push(
        `PLU|${plu}|${barcodeItemCode}|${cleanName}|${priceUnits}|${unitFlag}|TARE=${tareGrams}|EXP=${shelfDays}|DEPT=${itemDept}`
      );
    } else {
      lines.push(
        `PLU:${plu};CODE:${barcodeItemCode};NAME:${cleanName};PRICE:${(priceUnits / scaleFactor).toFixed(cfg.priceDecimals)};UNIT:${unitFlag};TARE:${tareGrams};SHELF:${shelfDays}`
      );
    }
  }

  return Buffer.from(lines.join('\r\n') + '\r\n', 'ascii');
}

export function buildScaleSettingsPayload(
  settings: ScaleProgrammingSettings,
  protocol: ScaleProtocol | string,
  nowTs = Date.now()
): Buffer {
  const proto = String(protocol || 'ACLAS').toUpperCase();
  const cfg = { ...DEFAULT_SCALE_PROGRAMMING_SETTINGS, ...settings };
  const h1 = normalizeAsciiTitle(cfg.headerLine1, 36);
  const h2 = normalizeAsciiTitle(cfg.headerLine2, 36);
  const ft = normalizeAsciiTitle(cfg.footerMessage, 36);
  const prefix = getBarcodePrefixDigits(cfg.barcodeFormat);
  const dept = String(cfg.departmentCode || '01').replace(/\D/g, '').slice(0, 2).padStart(2, '0');
  const dt = new Date(nowTs);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const isoClock = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(
    dt.getMinutes()
  )}:${pad2(dt.getSeconds())}`;

  const lines: string[] = [];

  if (proto === 'ACLAS' || proto === 'RONGTA') {
    const tag = proto === 'RONGTA' ? '!RT' : '!';
    lines.push(`${tag}CFG|DEPT=${dept}|BARCODE_PREFIX=${prefix}|FMT=${cfg.labelFormatId}|PDEC=${cfg.priceDecimals}|WDEC=${cfg.weightDecimals}`);
    lines.push(`${tag}CFG|TARE=${cfg.defaultTareGrams}|SHELF=${cfg.defaultShelfLifeDays}|AUTOPRT=${cfg.autoPrintLabel ? 1 : 0}|AUTOZERO=${cfg.autoZeroOnPowerOn ? 1 : 0}|BEEP=${cfg.beepOnKey ? 1 : 0}`);
    lines.push(`${tag}HDR|1|${h1}`);
    lines.push(`${tag}HDR|2|${h2}`);
    lines.push(`${tag}FTR|${ft}`);
    lines.push(`${tag}TIME|${isoClock}|${cfg.dateDisplayFormat}`);
  } else if (proto === 'CAS') {
    lines.push(`W01CFG,${dept},${prefix},${cfg.labelFormatId},${cfg.priceDecimals},${cfg.weightDecimals},${cfg.defaultTareGrams},${cfg.defaultShelfLifeDays},${cfg.autoPrintLabel ? 1 : 0},${cfg.beepOnKey ? 1 : 0}`);
    lines.push(`W01HDR1,${h1}`);
    lines.push(`W01HDR2,${h2}`);
    lines.push(`W01FTR,${ft}`);
    lines.push(`W01CLK,${isoClock}`);
  } else if (proto === 'DIGI' || proto === 'BIZERBA') {
    lines.push(`@CFG=1;DEPT=${dept};PFX=${prefix};LBL=${cfg.labelFormatId};PD=${cfg.priceDecimals};WD=${cfg.weightDecimals};TR=${cfg.defaultTareGrams};EX=${cfg.defaultShelfLifeDays};AP=${cfg.autoPrintLabel ? 1 : 0}`);
    lines.push(`@HDR1=${h1};HDR2=${h2};FTR=${ft}`);
    lines.push(`@CLK=${isoClock}`);
  } else if (proto === 'DIBAL' || proto === 'ISHIDA' || proto === 'EPELSA' || proto === 'MARQUES') {
    lines.push(`CFG,${proto},DEPT=${dept},PFX=${prefix},LBL=${cfg.labelFormatId},PD=${cfg.priceDecimals},WD=${cfg.weightDecimals},TR=${cfg.defaultTareGrams},EX=${cfg.defaultShelfLifeDays},AP=${cfg.autoPrintLabel ? 1 : 0}`);
    lines.push(`HDR,${h1},${h2},${ft}`);
    lines.push(`CLK,${isoClock}`);
  } else {
    lines.push(`CFG:DEPT=${dept};PREFIX=${prefix};LBL=${cfg.labelFormatId};PDEC=${cfg.priceDecimals};WDEC=${cfg.weightDecimals};TARE=${cfg.defaultTareGrams};SHELF=${cfg.defaultShelfLifeDays}`);
    lines.push(`HEADER1:${h1}`);
    lines.push(`HEADER2:${h2}`);
    lines.push(`FOOTER:${ft}`);
    lines.push(`CLOCK:${isoClock}`);
  }

  return Buffer.from(lines.join('\r\n') + '\r\n', 'ascii');
}

export function buildHotkeyPayload(
  hotkeys: ScaleHotkeyAssignment[],
  protocol: ScaleProtocol | string
): Buffer {
  const proto = String(protocol || 'ACLAS').toUpperCase();
  const sorted = [...hotkeys].sort((a, b) => a.keyNumber - b.keyNumber);
  const lines: string[] = [];

  for (const hk of sorted) {
    const k = Math.max(1, Math.min(224, Math.round(hk.keyNumber)));
    const plu = String(hk.pluCode || '1').replace(/\D/g, '').slice(0, 6).padStart(4, '0');
    const lbl = normalizeAsciiTitle(hk.labelOverride || hk.productName || `PLU ${plu}`, 20);
    if (proto === 'ACLAS') {
      lines.push(`!KEY|${k}|${plu}|${lbl}`);
    } else if (proto === 'RONGTA') {
      lines.push(`!RTKEY|${k}|${plu}|${lbl}`);
    } else if (proto === 'CAS') {
      lines.push(`W01KEY${String(k).padStart(3, '0')},${plu},${lbl}`);
    } else if (proto === 'DIGI' || proto === 'BIZERBA') {
      lines.push(`@KEY=${k};PLU=${plu};LBL=${lbl}`);
    } else if (proto === 'DIBAL' || proto === 'ISHIDA' || proto === 'EPELSA' || proto === 'MARQUES') {
      lines.push(`KEY,${k},${plu},${lbl}`);
    } else {
      lines.push(`KEY:${k};PLU:${plu};LABEL:${lbl}`);
    }
  }

  return Buffer.from(lines.join('\r\n') + (lines.length > 0 ? '\r\n' : ''), 'ascii');
}

export function buildScaleControlCommand(
  action: 'ZERO' | 'TARE' | 'CLEAR_PLU' | 'SYNC_CLOCK' | 'TEST_LABEL',
  protocol: ScaleProtocol | string
): Buffer {
  const proto = String(protocol || 'ACLAS').toUpperCase();
  const dt = new Date();
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const isoClock = `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:${pad2(
    dt.getMinutes()
  )}:${pad2(dt.getSeconds())}`;

  if (proto === 'ACLAS' || proto === 'RONGTA') {
    const pfx = proto === 'RONGTA' ? '!RT' : '!';
    const map: Record<typeof action, string> = {
      ZERO: `${pfx}ZERO\r\n`,
      TARE: `${pfx}TARE\r\n`,
      CLEAR_PLU: `${pfx}CLEARPLU\r\n`,
      SYNC_CLOCK: `${pfx}TIME|${isoClock}\r\n`,
      TEST_LABEL: `${pfx}TESTLBL\r\n`,
    };
    return Buffer.from(map[action], 'ascii');
  }
  if (proto === 'CAS') {
    const map: Record<typeof action, string> = {
      ZERO: 'KZ\r\n',
      TARE: 'KT\r\n',
      CLEAR_PLU: 'W01CLRPLU\r\n',
      SYNC_CLOCK: `W01CLK,${isoClock}\r\n`,
      TEST_LABEL: 'W01TEST\r\n',
    };
    return Buffer.from(map[action], 'ascii');
  }
  if (proto === 'DIGI' || proto === 'BIZERBA') {
    const map: Record<typeof action, string> = {
      ZERO: '@CMD=ZERO\r\n',
      TARE: '@CMD=TARE\r\n',
      CLEAR_PLU: '@CMD=CLRPLU\r\n',
      SYNC_CLOCK: `@CLK=${isoClock}\r\n`,
      TEST_LABEL: '@CMD=TESTLBL\r\n',
    };
    return Buffer.from(map[action], 'ascii');
  }
  if (proto === 'DIBAL' || proto === 'ISHIDA' || proto === 'EPELSA' || proto === 'MARQUES') {
    const map: Record<typeof action, string> = {
      ZERO: 'CMD,ZERO\r\n',
      TARE: 'CMD,TARE\r\n',
      CLEAR_PLU: 'CMD,CLRPLU\r\n',
      SYNC_CLOCK: `CLK,${isoClock}\r\n`,
      TEST_LABEL: 'CMD,TESTLBL\r\n',
    };
    return Buffer.from(map[action], 'ascii');
  }
  const map: Record<typeof action, string> = {
    ZERO: 'Z\r\n',
    TARE: 'T\r\n',
    CLEAR_PLU: 'CLRPLU\r\n',
    SYNC_CLOCK: `CLOCK:${isoClock}\r\n`,
    TEST_LABEL: 'TEST\r\n',
  };
  return Buffer.from(map[action], 'ascii');
}

export function deriveRecoveryHint(
  errorMsg: string,
  endpoint: string,
  protocol: string,
  connectionType: ScaleTransportType = 'ethernet_tcp'
): string {
  const lower = (errorMsg || '').toLowerCase();
  if (connectionType === 'usb_serial' || connectionType === 'rs232_serial') {
    return `${endpoint} seri/USB portuna doğrudan erişilemediyse tarayıcıdaki "USB Port Seç" veya "Seri Port Bağla" düğmesiyle teraziyi yetkilendirin (${protocol} @ baud ayarı).`;
  }
  if (connectionType === 'bluetooth_ble' || connectionType === 'bluetooth_spp') {
    return `${endpoint} Bluetooth terazisinin eşleştirilmiş ve açık olduğundan emin olun; tarayıcıdan Bluetooth cihazını seçerek doğrudan gönderebilirsiniz.`;
  }
  if (lower.includes('econnrefused')) {
    return `${endpoint} adresi bağlantıyı reddetti. Terazide TCP sunucu modunun (${protocol}) açık olduğunu ve port numarasının eşleştiğini kontrol edin.`;
  }
  if (lower.includes('etimedout') || lower.includes('zaman aşımı')) {
    return `${endpoint} IP adresine ağ üzerinden ulaşılamıyor. Terazi Ethernet kablosunun takılı olduğunu ve POS bilgisayarıyla aynı ağ alt ağında (ör. 192.168.1.x) bulunduğunu doğrulayın.`;
  }
  if (lower.includes('ehostunreach') || lower.includes('enetunreach')) {
    return `Ağ yönlendirmesi bulunamadı. POS bilgisayarının Ethernet/Wi-Fi bağlantısını ve yerel güvenlik duvarını kontrol edin.`;
  }
  return `Terazi ayarlarından bağlantı (${endpoint}) ve protokol (${protocol}) bilgilerini doğrulayıp yeniden deneyin.`;
}

function sendPluBufferOnce(options: {
  ipAddress: string;
  tcpPort: number;
  payload: Buffer;
  timeoutMs?: number;
}): Promise<{ ok: boolean; latencyMs: number; bytesSent: number; error?: string }> {
  const check = validateLanHardwareTarget(options.ipAddress, options.tcpPort);
  if (!check.valid) {
    return Promise.resolve({
      ok: false,
      latencyMs: 0,
      bytesSent: 0,
      error: check.error,
    });
  }

  const timeoutMs = Math.min(Math.max(options.timeoutMs ?? 2000, 300), 6000);
  const start = Date.now();

  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;

    const done = (res: { ok: boolean; latencyMs: number; bytesSent: number; error?: string }) => {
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
      socket.write(options.payload, () => {
        const latencyMs = Date.now() - start;
        socket.end();
        done({ ok: true, latencyMs, bytesSent: options.payload.length });
      });
    });

    socket.on('timeout', () => {
      done({
        ok: false,
        latencyMs: Date.now() - start,
        bytesSent: 0,
        error: `${check.host}:${check.port} terazi bağlantısı zaman aşımına uğradı (${timeoutMs}ms).`,
      });
    });

    socket.on('error', (err: NodeJS.ErrnoException) => {
      done({
        ok: false,
        latencyMs: Date.now() - start,
        bytesSent: 0,
        error: err.code ? `${err.code}: ${err.message}` : err.message,
      });
    });
  });
}

function isSafeHostSerialNode(portPath: string): boolean {
  const trimmed = (portPath || '').trim();
  if (!trimmed || trimmed.includes('..') || !trimmed.startsWith('/dev/')) return false;
  const resolved = path.posix.normalize(trimmed);
  return /^\/dev\/(ttyUSB\d+|ttyACM\d+|rfcomm\d+|ttyS[0-3]|cu\.[A-Za-z0-9._-]+|tty\.[A-Za-z0-9._-]+)$/.test(
    resolved
  );
}

function sendBufferToHostDeviceNode(
  portPath: string,
  payload: Buffer
): { attempted: boolean; ok: boolean; bytesSent: number; latencyMs: number; error?: string } {
  if (!isSafeHostSerialNode(portPath)) {
    return { attempted: false, ok: false, bytesSent: 0, latencyMs: 0 };
  }
  const normalized = path.posix.normalize(portPath.trim());
  if (!fs.existsSync(normalized)) {
    return { attempted: false, ok: false, bytesSent: 0, latencyMs: 0 };
  }
  const start = Date.now();
  let fd: number | null = null;
  try {
    fd = fs.openSync(normalized, fs.constants.O_WRONLY | fs.constants.O_NOCTTY | fs.constants.O_NONBLOCK);
    const bytesSent = fs.writeSync(fd, payload);
    return {
      attempted: true,
      ok: bytesSent > 0,
      bytesSent,
      latencyMs: Date.now() - start,
    };
  } catch (err: any) {
    return {
      attempted: true,
      ok: false,
      bytesSent: 0,
      latencyMs: Date.now() - start,
      error: err?.message || `${normalized} portuna yazılamadı`,
    };
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore
      }
    }
  }
}

export function sanitizePluItem(item: ScalePluItem, fallbackIdx: number): { fixed: ScalePluItem; changed: boolean } {
  let changed = false;
  let cleanPlu = String(item.pluCode || '').replace(/\D/g, '').slice(0, 6);
  if (!cleanPlu) {
    cleanPlu = String(fallbackIdx + 1).padStart(4, '0');
    changed = true;
  }
  const normalizedName = normalizeAsciiTitle(item.name);
  if (!normalizedName || normalizedName !== item.name) {
    changed = true;
  }
  const safePrice = Number.isFinite(item.unitPrice) && item.unitPrice > 0 ? Number(item.unitPrice.toFixed(2)) : 0.01;
  if (safePrice !== item.unitPrice) {
    changed = true;
  }
  return {
    changed,
    fixed: {
      ...item,
      pluCode: cleanPlu,
      name: normalizedName || `URUN ${cleanPlu}`,
      unitPrice: safePrice,
    },
  };
}

function loadScaleHotkeys(businessId: string, scaleId: string, db = getDb()): ScaleHotkeyAssignment[] {
  const rows = db
    .prepare(
      `SELECT h.key_number, h.product_id, h.plu_code, h.label_override, p.name as product_name, p.price as unit_price
       FROM scale_hotkey_assignments h
       LEFT JOIN products p ON p.id = h.product_id AND p.business_id = h.business_id
       WHERE h.business_id = ? AND h.scale_id = ?
       ORDER BY h.key_number ASC`
    )
    .all(businessId, scaleId) as any[];
  return rows.map((r) => ({
    keyNumber: Number(r.key_number),
    productId: r.product_id,
    pluCode: r.plu_code,
    productName: r.product_name || undefined,
    unitPrice: r.unit_price !== null && r.unit_price !== undefined ? Number(r.unit_price) : undefined,
    labelOverride: r.label_override || undefined,
  }));
}

export function getScaleHotkeys(businessId: string, scaleId: string): ScaleHotkeyAssignment[] {
  return loadScaleHotkeys(businessId, scaleId);
}

export function saveScaleHotkeys(
  businessId: string,
  scaleId: string,
  assignments: Array<{ keyNumber: number; productId: string; pluCode: string; labelOverride?: string }>
): ScaleHotkeyAssignment[] {
  const db = getDb();
  const now = Date.now();
  runInTransaction(() => {
    db.prepare('DELETE FROM scale_hotkey_assignments WHERE business_id = ? AND scale_id = ?').run(
      businessId,
      scaleId
    );
    const ins = db.prepare(
      `INSERT INTO scale_hotkey_assignments (id, business_id, scale_id, key_number, product_id, plu_code, label_override, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const seenKeys = new Set<number>();
    for (const item of assignments) {
      const k = Math.max(1, Math.min(224, Math.round(item.keyNumber)));
      if (seenKeys.has(k) || !item.productId) continue;
      seenKeys.add(k);
      ins.run(
        `shk-${scaleId}-${k}`,
        businessId,
        scaleId,
        k,
        item.productId,
        String(item.pluCode || k).replace(/\D/g, '').slice(0, 6).padStart(4, '0'),
        item.labelOverride?.trim() || null,
        now
      );
    }
  });
  return loadScaleHotkeys(businessId, scaleId, db);
}

export function getScalePluCatalog(businessId: string): Array<{
  id: string;
  barcode: string;
  pluCode: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  vatRate: number;
  stock: number;
  isWeighable: boolean;
  tareGrams: number;
  shelfLifeDays: number;
}> {
  const db = getDb();
  const sectorFilter = getActiveSectorSqlFilter(
    businessId,
    "COALESCE(NULLIF(TRIM(sector_key), ''), 'market')",
    db
  );
  const rows = db
    .prepare(
      `SELECT id, barcode, plu_code, name, category_name, unit, price, vat_rate, stock, is_weighable, attributes_json
       FROM products
       WHERE business_id = ? AND status = 'active' AND ${sectorFilter.sqlClause}
       ORDER BY CASE WHEN is_weighable = 1 OR plu_code IS NOT NULL THEN 0 ELSE 1 END ASC, name ASC
       LIMIT 500`
    )
    .all(businessId, ...sectorFilter.params) as any[];

  return rows.map((r, idx) => {
    let attrs: Record<string, any> = {};
    try {
      attrs = JSON.parse(r.attributes_json || '{}') || {};
    } catch {
      attrs = {};
    }
    return {
      id: r.id,
      barcode: r.barcode,
      pluCode: r.plu_code || String(idx + 1).padStart(4, '0'),
      name: r.name,
      category: r.category_name,
      unit: r.unit,
      price: Number(r.price || 0),
      vatRate: Number(r.vat_rate || 10),
      stock: Number(r.stock || 0),
      isWeighable: Boolean(r.is_weighable || r.unit === 'kg'),
      tareGrams: Number(attrs.tareGrams ?? 0),
      shelfLifeDays: Number(attrs.shelfLifeDays ?? 3),
    };
  });
}

function loadPluItemsForBusiness(
  businessId: string,
  options: {
    productIds?: string[];
    weighableOnly?: boolean;
    priceOverrides?: Record<string, number>;
  }
): ScalePluItem[] {
  const db = getDb();
  const sectorFilter = getActiveSectorSqlFilter(
    businessId,
    "COALESCE(NULLIF(TRIM(sector_key), ''), 'market')",
    db
  );
  let productQuery = `SELECT id, barcode, plu_code, name, price, unit, vat_rate, is_weighable, attributes_json
                      FROM products
                      WHERE business_id = ? AND status = 'active' AND ${sectorFilter.sqlClause}`;
  const params: any[] = [businessId, ...sectorFilter.params];

  if (options.weighableOnly !== false) {
    productQuery += " AND (is_weighable = 1 OR unit = 'kg' OR plu_code IS NOT NULL)";
  }
  if (options.productIds && options.productIds.length > 0) {
    const placeholders = options.productIds.map(() => '?').join(',');
    productQuery += ` AND id IN (${placeholders})`;
    params.push(...options.productIds);
  }
  productQuery += ' ORDER BY name ASC LIMIT 500';

  const rawProds = db.prepare(productQuery).all(...params) as any[];
  return rawProds.map((p, idx) => {
    let attrs: Record<string, any> = {};
    try {
      attrs = JSON.parse(p.attributes_json || '{}') || {};
    } catch {
      attrs = {};
    }
    const override = options.priceOverrides?.[p.id];
    const effectivePrice =
      override !== undefined && Number.isFinite(override) && override > 0
        ? Number(override)
        : Number(p.price || 0);
    return {
      productId: p.id,
      pluCode: p.plu_code || String(idx + 1).padStart(4, '0'),
      barcode: p.barcode,
      name: p.name,
      unitPrice: effectivePrice,
      unit: p.unit || 'kg',
      isWeighable: Boolean(p.is_weighable || p.unit === 'kg'),
      tareGrams: Number.isFinite(Number(attrs.tareGrams)) ? Number(attrs.tareGrams) : undefined,
      shelfLifeDays: Number.isFinite(Number(attrs.shelfLifeDays)) ? Number(attrs.shelfLifeDays) : undefined,
      vatRate: Number(p.vat_rate || 10),
    };
  });
}

function buildPayloadForAction(options: {
  action: ScaleProgramAction;
  scale: ScalePluProfileRow;
  businessId: string;
  businessName?: string;
  pluItems: ScalePluItem[];
}): { payload: Buffer; itemCount: number } {
  const settings = parseScaleSettings(options.scale.settings_json, options.businessName);
  const hotkeys = loadScaleHotkeys(options.businessId, options.scale.id);
  const hotkeyMap = new Map<string, number>(hotkeys.map((h) => [h.productId, h.keyNumber]));

  switch (options.action) {
    case 'sync_settings':
      return {
        payload: buildScaleSettingsPayload(settings, options.scale.protocol),
        itemCount: 1,
      };
    case 'sync_hotkeys':
      return {
        payload: buildHotkeyPayload(hotkeys, options.scale.protocol),
        itemCount: hotkeys.length,
      };
    case 'sync_all': {
      const settingsBuf = buildScaleSettingsPayload(settings, options.scale.protocol);
      const hotkeysBuf = buildHotkeyPayload(hotkeys, options.scale.protocol);
      const pluBuf = buildPluPayload(options.pluItems, options.scale.protocol, settings, hotkeyMap);
      return {
        payload: Buffer.concat([settingsBuf, hotkeysBuf, pluBuf]),
        itemCount: options.pluItems.length + hotkeys.length + 1,
      };
    }
    case 'clear_plu':
      return {
        payload: buildScaleControlCommand('CLEAR_PLU', options.scale.protocol),
        itemCount: 0,
      };
    case 'sync_clock':
      return {
        payload: buildScaleControlCommand('SYNC_CLOCK', options.scale.protocol),
        itemCount: 1,
      };
    case 'test_label':
      return {
        payload: buildScaleControlCommand('TEST_LABEL', options.scale.protocol),
        itemCount: 1,
      };
    case 'zero':
      return {
        payload: buildScaleControlCommand('ZERO', options.scale.protocol),
        itemCount: 1,
      };
    case 'tare':
      return {
        payload: buildScaleControlCommand('TARE', options.scale.protocol),
        itemCount: 1,
      };
    case 'push_price':
    case 'sync_plu':
    default:
      return {
        payload: buildPluPayload(options.pluItems, options.scale.protocol, settings, hotkeyMap),
        itemCount: options.pluItems.length,
      };
  }
}

export async function programScaleTargets(options: {
  businessId: string;
  action?: ScaleProgramAction;
  scaleIds?: string[];
  productIds?: string[];
  weighableOnly?: boolean;
  priceOverrides?: Record<string, number>;
  maxRetries?: number;
  timeoutMs?: number;
}): Promise<{
  actionType: ScaleProgramAction;
  totalScales: number;
  successCount: number;
  failedCount: number;
  pendingClientCount: number;
  results: ScaleSyncScaleResult[];
}> {
  const db = getDb();
  const actionType: ScaleProgramAction = options.action || 'sync_plu';
  const maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? 2));
  let businessName: string | undefined;
  try {
    businessName = getBusinessProfile(options.businessId).businessName;
  } catch {
    businessName = undefined;
  }

  const scalesAll = db
    .prepare('SELECT * FROM scale_plu_profiles WHERE business_id = ? AND is_active = 1 ORDER BY created_at ASC')
    .all(options.businessId) as ScalePluProfileRow[];

  const targetScales =
    options.scaleIds && options.scaleIds.length > 0
      ? scalesAll.filter((s) => options.scaleIds!.includes(s.id))
      : scalesAll;

  const needsPlu =
    actionType === 'sync_plu' || actionType === 'push_price' || actionType === 'sync_all';
  const pluItems = needsPlu
    ? loadPluItemsForBusiness(options.businessId, {
        productIds: options.productIds,
        weighableOnly: options.weighableOnly,
        priceOverrides: options.priceOverrides,
      })
    : [];

  const results: ScaleSyncScaleResult[] = [];
  const insLog = db.prepare(
    `INSERT INTO scale_plu_sync_logs (
      id, business_id, scale_id, scale_name, transport, action_type, item_count, bytes_sent, status, attempts, error_message, recovery_hint, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const updProfile = db.prepare(
    `UPDATE scale_plu_profiles
     SET last_synced_at = ?, last_status = ?, last_error = ?, programmed_items_count = CASE WHEN ? > 0 THEN ? ELSE programmed_items_count END, updated_at = ?
     WHERE id = ? AND business_id = ?`
  );

  for (const scale of targetScales) {
    const connType = normalizeScaleTransport(scale.connection_type);
    const endpoint = formatScaleEndpoint(scale);
    const { payload, itemCount } = buildPayloadForAction({
      action: actionType,
      scale,
      businessId: options.businessId,
      businessName,
      pluItems,
    });
    const payloadText = payload.toString('ascii');
    const base64Payload = payload.toString('base64');
    const hexPreview = Array.from(payload.subarray(0, 32))
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ');

    if (connType !== 'ethernet_tcp') {
      // USB / RS-232 / Bluetooth transport: try host /dev/* device node first if physically exposed on server OS,
      // and always return exact protocol payload for browser Web Serial / WebUSB / Web Bluetooth transmission.
      const hostNodeResult = scale.serial_port
        ? sendBufferToHostDeviceNode(scale.serial_port, payload)
        : { attempted: false, ok: false, bytesSent: 0, latencyMs: 0 };

      const now = Date.now();
      if (hostNodeResult.attempted && hostNodeResult.ok) {
        updProfile.run(
          now,
          'synced',
          null,
          needsPlu ? itemCount : 0,
          itemCount,
          now,
          scale.id,
          options.businessId
        );
        insLog.run(
          `plulog-${now}-${Math.random().toString(36).slice(2, 7)}`,
          options.businessId,
          scale.id,
          scale.name,
          connType,
          actionType,
          itemCount,
          hostNodeResult.bytesSent,
          'success',
          1,
          null,
          `${connType.toUpperCase()} portuna (${scale.serial_port}) doğrudan iletildi.`,
          now
        );
      }

      results.push({
        scaleId: scale.id,
        scaleName: scale.name,
        connectionType: connType,
        targetEndpoint: endpoint,
        ipAddress: scale.ip_address,
        tcpPort: scale.tcp_port,
        serialPort: scale.serial_port || undefined,
        baudRate: scale.baud_rate || 9600,
        bluetoothAddress: scale.bluetooth_address || undefined,
        protocol: scale.protocol,
        actionType,
        success: hostNodeResult.ok,
        clientTransportRequired: !hostNodeResult.ok,
        hostDirectDelivered: hostNodeResult.ok,
        itemCount,
        attempts: 1,
        latencyMs: hostNodeResult.latencyMs,
        bytesSent: hostNodeResult.ok ? hostNodeResult.bytesSent : payload.length,
        payloadText,
        base64Payload,
        hexPreview,
        error: hostNodeResult.attempted && !hostNodeResult.ok ? hostNodeResult.error : undefined,
        recoveryHint: !hostNodeResult.ok
          ? deriveRecoveryHint('', endpoint, scale.protocol, connType)
          : undefined,
      });
      continue;
    }

    // Ethernet TCP/IP socket transmission
    let attempts = 0;
    let totalBytesSent = 0;
    let recoveredViaChunk = false;
    let sanitizedCount = 0;
    let lastAttempt: { ok: boolean; latencyMs: number; bytesSent: number; error?: string } = {
      ok: false,
      latencyMs: 0,
      bytesSent: 0,
      error: 'Bilinmeyen hata',
    };

    for (let a = 0; a <= maxRetries; a++) {
      attempts++;
      lastAttempt = await sendPluBufferOnce({
        ipAddress: scale.ip_address,
        tcpPort: scale.tcp_port,
        payload,
        timeoutMs: options.timeoutMs ?? 1500,
      });
      if (lastAttempt.ok) {
        totalBytesSent = lastAttempt.bytesSent;
        break;
      }

      if (
        needsPlu &&
        a < maxRetries &&
        pluItems.length > 1 &&
        lastAttempt.error &&
        !lastAttempt.error.includes('ECONNREFUSED')
      ) {
        const sanitized = pluItems.map((it, i) => sanitizePluItem(it, i));
        sanitizedCount = sanitized.filter((s) => s.changed).length;
        const cleanItems = sanitized.map((s) => s.fixed);
        const half = Math.ceil(cleanItems.length / 2);
        const chunks = [cleanItems.slice(0, half), cleanItems.slice(half)].filter((c) => c.length > 0);
        let chunkOk = true;
        let chunkBytes = 0;
        const settings = parseScaleSettings(scale.settings_json, businessName);
        for (const ch of chunks) {
          const r = await sendPluBufferOnce({
            ipAddress: scale.ip_address,
            tcpPort: scale.tcp_port,
            payload: buildPluPayload(ch, scale.protocol, settings),
            timeoutMs: options.timeoutMs ?? 1500,
          });
          chunkBytes += r.bytesSent;
          if (!r.ok) {
            chunkOk = false;
            lastAttempt = r;
            break;
          }
        }
        if (chunkOk) {
          recoveredViaChunk = true;
          totalBytesSent = chunkBytes;
          lastAttempt = { ok: true, latencyMs: lastAttempt.latencyMs, bytesSent: chunkBytes };
          break;
        }
      }
    }

    const now = Date.now();
    const recoveryHint = lastAttempt.ok
      ? recoveredViaChunk
        ? `Otonom AI Kurtarma: Bağlantı kesintisi sonrası ${sanitizedCount} ürün düzeltilip parçalı gönderimle tamamlandı.`
        : undefined
      : deriveRecoveryHint(lastAttempt.error || '', endpoint, scale.protocol, connType);

    updProfile.run(
      now,
      lastAttempt.ok ? 'synced' : 'error',
      lastAttempt.ok ? null : lastAttempt.error || 'Bağlantı hatası',
      lastAttempt.ok && needsPlu ? itemCount : 0,
      itemCount,
      now,
      scale.id,
      options.businessId
    );

    insLog.run(
      `plulog-${now}-${Math.random().toString(36).slice(2, 7)}`,
      options.businessId,
      scale.id,
      scale.name,
      connType,
      actionType,
      itemCount,
      totalBytesSent || lastAttempt.bytesSent,
      lastAttempt.ok ? 'success' : 'failed',
      attempts,
      lastAttempt.ok ? null : lastAttempt.error || null,
      recoveryHint || null,
      now
    );

    results.push({
      scaleId: scale.id,
      scaleName: scale.name,
      connectionType: connType,
      targetEndpoint: endpoint,
      ipAddress: scale.ip_address,
      tcpPort: scale.tcp_port,
      protocol: scale.protocol,
      actionType,
      success: lastAttempt.ok,
      itemCount,
      attempts,
      latencyMs: lastAttempt.latencyMs,
      bytesSent: totalBytesSent || lastAttempt.bytesSent,
      payloadText,
      base64Payload,
      hexPreview,
      error: lastAttempt.ok ? undefined : lastAttempt.error,
      recoveryHint,
    });
  }

  return {
    actionType,
    totalScales: results.length,
    successCount: results.filter((r) => r.success).length,
    failedCount: results.filter((r) => !r.success && !r.clientTransportRequired).length,
    pendingClientCount: results.filter((r) => Boolean(r.clientTransportRequired)).length,
    results,
  };
}

export async function syncPluToScales(options: {
  businessId: string;
  scaleIds?: string[];
  productIds?: string[];
  weighableOnly?: boolean;
  maxRetries?: number;
  timeoutMs?: number;
}): Promise<{
  totalScales: number;
  successCount: number;
  failedCount: number;
  pendingClientCount: number;
  results: ScaleSyncScaleResult[];
}> {
  const summary = await programScaleTargets({
    ...options,
    action: 'sync_plu',
  });
  return {
    totalScales: summary.totalScales,
    successCount: summary.successCount,
    failedCount: summary.failedCount,
    pendingClientCount: summary.pendingClientCount,
    results: summary.results,
  };
}

export function recordClientScaleSyncResult(options: {
  businessId: string;
  scaleId: string;
  transport: ScaleTransportType;
  actionType: ScaleProgramAction;
  itemCount: number;
  bytesSent: number;
  success: boolean;
  errorMessage?: string;
}): void {
  const db = getDb();
  const scale = db
    .prepare('SELECT id, name, protocol, connection_type FROM scale_plu_profiles WHERE id = ? AND business_id = ?')
    .get(options.scaleId, options.businessId) as any;
  if (!scale) return;

  const now = Date.now();
  db.prepare(
    `UPDATE scale_plu_profiles
     SET last_synced_at = ?, last_status = ?, last_error = ?, programmed_items_count = CASE WHEN ? > 0 AND ? = 1 THEN ? ELSE programmed_items_count END, updated_at = ?
     WHERE id = ? AND business_id = ?`
  ).run(
    now,
    options.success ? 'synced' : 'error',
    options.success ? null : options.errorMessage || 'İstemci port hatası',
    options.itemCount,
    options.success ? 1 : 0,
    options.itemCount,
    now,
    options.scaleId,
    options.businessId
  );

  db.prepare(
    `INSERT INTO scale_plu_sync_logs (
      id, business_id, scale_id, scale_name, transport, action_type, item_count, bytes_sent, status, attempts, error_message, recovery_hint, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    `plulog-${now}-${Math.random().toString(36).slice(2, 7)}`,
    options.businessId,
    scale.id,
    scale.name,
    options.transport,
    options.actionType,
    options.itemCount,
    options.bytesSent,
    options.success ? 'success' : 'failed',
    1,
    options.success ? null : options.errorMessage || null,
    options.success ? `${options.transport.toUpperCase()} bağlantısı üzerinden teraziye yazıldı.` : null,
    now
  );
}

export async function quickUpdatePriceAndProgramScales(options: {
  businessId: string;
  userId: string;
  username: string;
  updates: Array<{
    productId: string;
    price: number;
    pluCode?: string;
    tareGrams?: number;
    shelfLifeDays?: number;
    isWeighable?: boolean;
  }>;
  scaleIds?: string[];
}): Promise<{
  updatedCount: number;
  syncSummary: Awaited<ReturnType<typeof programScaleTargets>>;
}> {
  const db = getDb();
  const now = Date.now();
  const updatedProductIds: string[] = [];

  runInTransaction(() => {
    for (const upd of options.updates) {
      const existing = db
        .prepare('SELECT id, name, price, plu_code, attributes_json FROM products WHERE id = ? AND business_id = ?')
        .get(upd.productId, options.businessId) as any;
      if (!existing) continue;

      let attrs: Record<string, any> = {};
      try {
        attrs = JSON.parse(existing.attributes_json || '{}') || {};
      } catch {
        attrs = {};
      }
      if (upd.tareGrams !== undefined) attrs.tareGrams = Math.max(0, Math.round(upd.tareGrams));
      if (upd.shelfLifeDays !== undefined) attrs.shelfLifeDays = Math.max(0, Math.round(upd.shelfLifeDays));

      const nextPrice = Number(Number(upd.price).toFixed(2));
      const nextPlu = upd.pluCode !== undefined ? upd.pluCode.trim() || null : existing.plu_code;

      db.prepare(
        `UPDATE products
         SET price = ?,
             plu_code = ?,
             is_weighable = COALESCE(?, is_weighable),
             attributes_json = ?,
             updated_at = ?
         WHERE id = ? AND business_id = ?`
      ).run(
        nextPrice,
        nextPlu,
        upd.isWeighable === undefined ? null : upd.isWeighable ? 1 : 0,
        JSON.stringify(attrs),
        now,
        upd.productId,
        options.businessId
      );

      if (Number(existing.price) !== nextPrice) {
        db.prepare(
          `INSERT INTO price_history (id, product_id, price_type, old_price, new_price, recorded_at)
           VALUES (?, ?, 'scale_plu_push', ?, ?, ?)`
        ).run(`ph-${now}-${Math.random().toString(36).slice(2, 6)}`, upd.productId, existing.price, nextPrice, now);
      }

      writeAuditLog({
        businessId: options.businessId,
        userId: options.userId,
        username: options.username,
        action: 'SCALE_PLU_PRICE_UPDATED',
        entityType: 'product',
        entityId: upd.productId,
        details: {
          name: existing.name,
          oldPrice: existing.price,
          newPrice: nextPrice,
          pluCode: nextPlu,
        },
      });

      updatedProductIds.push(upd.productId);
    }
  });

  const syncSummary = await programScaleTargets({
    businessId: options.businessId,
    action: 'push_price',
    scaleIds: options.scaleIds,
    productIds: updatedProductIds,
    weighableOnly: false,
    maxRetries: 2,
    timeoutMs: 1500,
  });

  return {
    updatedCount: updatedProductIds.length,
    syncSummary,
  };
}

export function scheduleAutoPluSyncForProduct(businessId: string, productId: string): void {
  try {
    const profile = getBusinessProfile(businessId);
    if (profile.featureFlags?.scaleAutoPluSync === false) return;
  } catch {
    // if profile check fails, continue safely
  }
  const db = getDb();
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM scale_plu_profiles WHERE business_id = ? AND is_active = 1')
    .get(businessId) as { c: number } | undefined;
  if (!countRow || countRow.c === 0) return;

  setImmediate(() => {
    programScaleTargets({
      businessId,
      action: 'push_price',
      productIds: [productId],
      weighableOnly: false,
      maxRetries: 2,
      timeoutMs: 1200,
    }).catch(() => {});
  });
}
