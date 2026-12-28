export type CustomerDisplayColumnKey =
  | 'cBARKOD'
  | 'cURUNADI'
  | 'cURUNTANIM'
  | 'cADET'
  | 'cBIRIM'
  | 'cBRFIYAT'
  | 'cKDVORAN'
  | 'cINDIRIM'
  | 'cINDTUTAR'
  | 'cTUTAR'
  | 'cNetTutar';

export interface CustomerDisplayColumnConfig {
  key: CustomerDisplayColumnKey;
  caption: string;
  visible: boolean;
  index: number;
  lineCount: number;
  colIndex: number;
  rowIndex: number;
  bandIndex: number;
  sortOrder: string;
  sortIndex: number;
  realMinWidth: number;
  realWidth: number;
  sourceDpi: number;
  align: 'left' | 'center' | 'right';
}

export interface CustomerDisplaySettings {
  version: number;
  sourceDpi: number;
  bandCaption: string;
  bandVisible: boolean;
  columnsQuickCustomizationSorted: boolean;
  bandsQuickCustomizationSorted: boolean;
  conditionalFormattingCount: number;
  columns: CustomerDisplayColumnConfig[];
  sourceName: string;
  updatedAt: number;
}

const SETTINGS_STORAGE_KEY = 'tg_pos_customer_display_ini_v1';
const SETTINGS_CHANNEL_NAME = 'tg_pos_customer_display_config';

export const DEFAULT_MUSTERI_EKRAN_SETTINGS: CustomerDisplaySettings = {
  version: 2,
  sourceDpi: 96,
  bandCaption: 'ALIŞVERİŞ SEPETİ',
  bandVisible: true,
  columnsQuickCustomizationSorted: false,
  bandsQuickCustomizationSorted: false,
  conditionalFormattingCount: 0,
  sourceName: 'MusteriEkran_bb1fe94d.ini',
  updatedAt: 0,
  columns: [
    {
      key: 'cBARKOD',
      caption: 'BARKOD NO',
      visible: true,
      index: 0,
      lineCount: 1,
      colIndex: 0,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 87,
      sourceDpi: 96,
      align: 'left',
    },
    {
      key: 'cURUNADI',
      caption: 'ÜRÜN ADI',
      visible: true,
      index: 1,
      lineCount: 1,
      colIndex: 1,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 182,
      sourceDpi: 96,
      align: 'left',
    },
    {
      key: 'cURUNTANIM',
      caption: 'ÜRÜN TANIM',
      visible: false,
      index: 2,
      lineCount: 1,
      colIndex: 2,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 182,
      sourceDpi: 96,
      align: 'left',
    },
    {
      key: 'cADET',
      caption: 'MİKTAR',
      visible: true,
      index: 3,
      lineCount: 1,
      colIndex: 3,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 40,
      sourceDpi: 96,
      align: 'center',
    },
    {
      key: 'cBIRIM',
      caption: 'BİRİM',
      visible: false,
      index: 4,
      lineCount: 1,
      colIndex: 4,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 46,
      sourceDpi: 96,
      align: 'center',
    },
    {
      key: 'cBRFIYAT',
      caption: 'BR. FİYAT',
      visible: true,
      index: 5,
      lineCount: 1,
      colIndex: 5,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 54,
      sourceDpi: 96,
      align: 'right',
    },
    {
      key: 'cKDVORAN',
      caption: 'KDV %',
      visible: false,
      index: 6,
      lineCount: 1,
      colIndex: 6,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 35,
      sourceDpi: 96,
      align: 'center',
    },
    {
      key: 'cINDIRIM',
      caption: 'İND. %',
      visible: true,
      index: 7,
      lineCount: 1,
      colIndex: 7,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 38,
      sourceDpi: 96,
      align: 'right',
    },
    {
      key: 'cINDTUTAR',
      caption: 'İND. TUTAR',
      visible: true,
      index: 8,
      lineCount: 1,
      colIndex: 8,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 50,
      sourceDpi: 96,
      align: 'right',
    },
    {
      key: 'cTUTAR',
      caption: 'TUTAR',
      visible: true,
      index: 9,
      lineCount: 1,
      colIndex: 9,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 61,
      sourceDpi: 96,
      align: 'right',
    },
    {
      key: 'cNetTutar',
      caption: 'NET TUTAR',
      visible: true,
      index: 10,
      lineCount: 1,
      colIndex: 10,
      rowIndex: 0,
      bandIndex: 0,
      sortOrder: 'soNone',
      sortIndex: -1,
      realMinWidth: 20,
      realWidth: 60,
      sourceDpi: 96,
      align: 'right',
    },
  ],
};

function stripIniQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseIniBool(raw: string | undefined, fallback: boolean): boolean {
  if (!raw) return fallback;
  const val = stripIniQuotes(raw).toLowerCase();
  if (val === 'true' || val === '1') return true;
  if (val === 'false' || val === '0') return false;
  return fallback;
}

function parseIniInt(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const num = Number.parseInt(stripIniQuotes(raw), 10);
  return Number.isFinite(num) ? num : fallback;
}

export function cloneDefaultCustomerDisplaySettings(): CustomerDisplaySettings {
  return {
    ...DEFAULT_MUSTERI_EKRAN_SETTINGS,
    columns: DEFAULT_MUSTERI_EKRAN_SETTINGS.columns.map((c) => ({ ...c })),
  };
}

export function parseMusteriEkranIni(
  iniText: string,
  sourceName = 'MusteriEkran.ini'
): CustomerDisplaySettings {
  const cleaned = iniText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/);

  const sections = new Map<string, Map<string, string>>();
  let currentSection = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith(';') || line.startsWith('#')) continue;
    const sectionMatch = line.match(/^\[(.+)\]$/);
    if (sectionMatch) {
      currentSection = sectionMatch[1].trim();
      if (!sections.has(currentSection)) {
        sections.set(currentSection, new Map<string, string>());
      }
      continue;
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0 || !currentSection) continue;
    const key = line.slice(0, eqIdx).trim();
    const val = line.slice(eqIdx + 1).trim();
    sections.get(currentSection)!.set(key, val);
  }

  const base = cloneDefaultCustomerDisplaySettings();
  const mainSec = sections.get('Main');
  const rootSec = sections.get('Sepet.Sepet: TcxTreeList');
  const bandSec = sections.get('Sepet.Sepet/Bands/Band0: TcxTreeListBand');
  const condSec = sections.get(
    'Sepet.Sepet/ConditionalFormattingProvider: TcxTreeListConditionalFormattingProvider'
  );

  base.version = parseIniInt(mainSec?.get('Version'), base.version);
  base.sourceDpi = parseIniInt(rootSec?.get('SourceDPI'), base.sourceDpi);
  base.columnsQuickCustomizationSorted = parseIniBool(
    rootSec?.get('ColumnsQuickCustomizationSorted'),
    base.columnsQuickCustomizationSorted
  );
  base.bandsQuickCustomizationSorted = parseIniBool(
    rootSec?.get('BandsQuickCustomizationSorted'),
    base.bandsQuickCustomizationSorted
  );
  if (bandSec?.has('Caption')) {
    base.bandCaption = stripIniQuotes(bandSec.get('Caption')!) || base.bandCaption;
  }
  base.bandVisible = parseIniBool(bandSec?.get('Visible'), base.bandVisible);
  base.conditionalFormattingCount = parseIniInt(condSec?.get('Count'), 0);

  const byKey = new Map<string, CustomerDisplayColumnConfig>(
    base.columns.map((c) => [c.key.toLowerCase(), c])
  );

  for (const [secName, kv] of sections.entries()) {
    const colMatch = secName.match(/^Sepet\.Sepet\/([^:]+):\s*TcxTreeListColumn$/i);
    if (!colMatch) continue;
    const colKey = colMatch[1].trim();
    const existing = byKey.get(colKey.toLowerCase());
    if (!existing) continue;

    if (kv.has('Caption')) {
      const cap = stripIniQuotes(kv.get('Caption')!);
      if (cap) existing.caption = cap;
    }
    existing.visible = parseIniBool(kv.get('Visible'), existing.visible);
    existing.index = parseIniInt(kv.get('Index'), existing.index);
    existing.lineCount = parseIniInt(kv.get('LineCount'), existing.lineCount);
    existing.colIndex = parseIniInt(kv.get('ColIndex'), existing.colIndex);
    existing.rowIndex = parseIniInt(kv.get('RowIndex'), existing.rowIndex);
    existing.bandIndex = parseIniInt(kv.get('BandIndex'), existing.bandIndex);
    if (kv.has('SortOrder')) {
      existing.sortOrder = stripIniQuotes(kv.get('SortOrder')!) || existing.sortOrder;
    }
    existing.sortIndex = parseIniInt(kv.get('SortIndex'), existing.sortIndex);
    existing.realMinWidth = Math.max(12, parseIniInt(kv.get('RealMinWidth'), existing.realMinWidth));
    existing.realWidth = Math.max(
      existing.realMinWidth,
      parseIniInt(kv.get('RealWidth'), existing.realWidth)
    );
    existing.sourceDpi = parseIniInt(kv.get('SourceDPI'), existing.sourceDpi);
  }

  base.columns.sort((a, b) => a.index - b.index || a.colIndex - b.colIndex);
  base.sourceName = sourceName;
  base.updatedAt = Date.now();
  return base;
}

export function serializeMusteriEkranIni(settings: CustomerDisplaySettings): string {
  const boolStr = (b: boolean) => (b ? '"True"' : '"False"');
  const lines: string[] = [
    '[Main]',
    `Version=${settings.version}`,
    '',
    '[Sepet.Sepet: TcxTreeList]',
    '=',
    `SourceDPI=${settings.sourceDpi}`,
    `ColumnsQuickCustomizationSorted=${boolStr(settings.columnsQuickCustomizationSorted)}`,
    `BandsQuickCustomizationSorted=${boolStr(settings.bandsQuickCustomizationSorted)}`,
    '',
    '[Sepet.Sepet/Bands: TcxTreeListBands]',
    '=',
    '',
    '[Sepet.Sepet/Bands/Band0: TcxTreeListBand]',
    '=',
    `Caption="${settings.bandCaption}"`,
    'RealMinWidth=20',
    'RealWidth=0',
    `Visible=${boolStr(settings.bandVisible)}`,
    'Index=0',
    'BandIndex=-1',
    'ColIndex=0',
    '',
  ];

  const ordered = [...settings.columns].sort((a, b) => a.index - b.index);
  for (const col of ordered) {
    lines.push(`[Sepet.Sepet/${col.key}: TcxTreeListColumn]`);
    lines.push('=');
    lines.push(`SourceDPI=${col.sourceDpi}`);
    lines.push(`Visible=${boolStr(col.visible)}`);
    lines.push(`Index=${col.index}`);
    lines.push(`LineCount=${col.lineCount}`);
    lines.push(`ColIndex=${col.colIndex}`);
    lines.push(`RowIndex=${col.rowIndex}`);
    lines.push(`BandIndex=${col.bandIndex}`);
    lines.push(`Caption="${col.caption}"`);
    lines.push(`SortOrder="${col.sortOrder}"`);
    lines.push(`SortIndex=${col.sortIndex}`);
    lines.push(`RealMinWidth=${col.realMinWidth}`);
    lines.push(`RealWidth=${col.realWidth}`);
    lines.push('');
  }

  lines.push('[Sepet.Sepet/ConditionalFormattingProvider: TcxTreeListConditionalFormattingProvider]');
  lines.push('=');
  lines.push(`Count=${settings.conditionalFormattingCount}`);
  lines.push('');

  return lines.join('\r\n');
}

export function getVisibleCustomerDisplayColumns(
  settings: CustomerDisplaySettings
): CustomerDisplayColumnConfig[] {
  const visible = [...settings.columns]
    .filter((c) => c.visible)
    .sort((a, b) => a.index - b.index || a.colIndex - b.colIndex);
  if (visible.length === 0) {
    return DEFAULT_MUSTERI_EKRAN_SETTINGS.columns.filter((c) => c.visible);
  }
  return visible;
}

export function loadCustomerDisplaySettings(): CustomerDisplaySettings {
  try {
    if (typeof localStorage === 'undefined') return cloneDefaultCustomerDisplaySettings();
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return cloneDefaultCustomerDisplaySettings();
    const parsed = JSON.parse(raw) as Partial<CustomerDisplaySettings>;
    if (!parsed || !Array.isArray(parsed.columns) || parsed.columns.length === 0) {
      return cloneDefaultCustomerDisplaySettings();
    }
    const defaults = cloneDefaultCustomerDisplaySettings();
    const incomingMap = new Map(parsed.columns.map((c) => [c.key, c]));
    const mergedCols = defaults.columns.map((defCol) => {
      const inc = incomingMap.get(defCol.key);
      if (!inc) return defCol;
      return {
        ...defCol,
        caption: typeof inc.caption === 'string' && inc.caption.trim() ? inc.caption.trim() : defCol.caption,
        visible: typeof inc.visible === 'boolean' ? inc.visible : defCol.visible,
        index: Number.isFinite(inc.index) ? inc.index : defCol.index,
        colIndex: Number.isFinite(inc.colIndex) ? inc.colIndex : defCol.colIndex,
        realWidth: Number.isFinite(inc.realWidth) ? Math.max(20, inc.realWidth) : defCol.realWidth,
        realMinWidth: Number.isFinite(inc.realMinWidth)
          ? Math.max(12, inc.realMinWidth)
          : defCol.realMinWidth,
      };
    });
    mergedCols.sort((a, b) => a.index - b.index || a.colIndex - b.colIndex);
    return {
      ...defaults,
      version: Number.isFinite(parsed.version) ? Number(parsed.version) : defaults.version,
      sourceDpi: Number.isFinite(parsed.sourceDpi) ? Number(parsed.sourceDpi) : defaults.sourceDpi,
      bandCaption:
        typeof parsed.bandCaption === 'string' && parsed.bandCaption.trim()
          ? parsed.bandCaption.trim()
          : defaults.bandCaption,
      bandVisible: typeof parsed.bandVisible === 'boolean' ? parsed.bandVisible : defaults.bandVisible,
      sourceName: typeof parsed.sourceName === 'string' ? parsed.sourceName : defaults.sourceName,
      updatedAt: Number.isFinite(parsed.updatedAt) ? Number(parsed.updatedAt) : Date.now(),
      columns: mergedCols,
    };
  } catch {
    return cloneDefaultCustomerDisplaySettings();
  }
}

export function saveCustomerDisplaySettings(settings: CustomerDisplaySettings): CustomerDisplaySettings {
  const stamped: CustomerDisplaySettings = {
    ...settings,
    updatedAt: Date.now(),
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(stamped));
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SETTINGS_CHANNEL_NAME);
      ch.postMessage(stamped);
      ch.close();
    }
  } catch {
    // ignore storage/channel errors
  }
  return stamped;
}

export function subscribeCustomerDisplaySettings(
  onChange: (settings: CustomerDisplaySettings) => void
): () => void {
  let ch: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      ch = new BroadcastChannel(SETTINGS_CHANNEL_NAME);
      ch.onmessage = (evt) => {
        if (evt?.data && Array.isArray(evt.data.columns)) {
          onChange(evt.data as CustomerDisplaySettings);
        }
      };
    }
  } catch {
    // ignore
  }

  const onStorage = (e: StorageEvent) => {
    if (e.key === SETTINGS_STORAGE_KEY) {
      onChange(loadCustomerDisplaySettings());
    }
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }

  return () => {
    if (ch) {
      try {
        ch.close();
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}
