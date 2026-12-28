import type { Product, UnitType } from '../types/pos';
import { classifyMarketProduct } from './marketCategoryClassifier.ts';

export const STOCK_CARD_CSV_COLUMNS = [
  'URUN_ID',
  'URUN_PID',
  'BARKOD_ID',
  'URUN_ADI',
  'URUN_TANIM',
  'BIRIM_REF',
  'URUN_ALIS_FIYAT',
  'URUN_SATIS_FIYAT',
  'URUN_SATIS_FIYAT2',
  'URUN_SATIS_FIYAT3',
  'URUN_BEDEN',
  'URUN_RENK',
  'URUN_CESIT',
  'URUN_STOK_SEVIYE',
  'URUN_OZELKOD',
  'URETICI_KODU',
  'MARKA_REF',
  'GRUP_REF',
  'NPLU_BARKOD_BAYRAK',
  'URUN_DOVIZ_SATIS_FIYAT',
  'URUN_DOVIZ_SATIS_CINSI',
  'URUN_RAF',
  'URUN_B2C',
  'URUN_SATIS_FIYAT_ISK',
  'URUN_SATIS_FIYAT2_ISK',
  'URUN_SATIS_FIYAT3_ISK',
  'KDV_SATIS',
  'KDV_ALIS',
  'MEVCUT_STOK',
  'KUY_CINSI',
  'KUY_CESIT',
  'KUY_AYAR',
  'KUY_GRAMAJ',
  'KUY_TAS1CINSI',
  'KUY_TAS1CRT',
  'KUY_TAS2CINSI',
  'KUY_TAS2CRT',
  'KUY_TAS3CINSI',
  'KUY_TAS3CRT',
  'KUY_TAS4CINSI',
  'KUY_TAS4CRT',
  'KUY_TAS5CINSI',
  'KUY_TAS5CRT',
  'HALI_EN',
  'HALI_BOY',
  'HALI_MK',
  'HALI_ENFEET',
  'HALI_BOYFEET',
  'HALI_ALANFEETKARE',
] as const;

export interface ParsedStockCardStats {
  totalRows: number;
  validCount: number;
  skippedEmptyNameCount: number;
  zeroPriceCount: number;
  negativeStockCount: number;
  withJewelryFields: number;
  withCarpetFields: number;
  delimiter: '\t' | ';' | ',';
  encoding: 'utf-8' | 'windows-1254';
  format: 'legacy_stock_card' | 'standard_csv';
  headers: string[];
}

export interface ParsedStockCardResult {
  products: Product[];
  stats: ParsedStockCardStats;
}

const KNOWN_LEGACY_HEADER_MARKERS = ['URUN_ID', 'BARKOD_ID', 'URUN_ADI', 'URUN_SATIS_FIYAT'];

/**
 * Decodes raw bytes as UTF-8 first; falls back to Windows-1254 (Turkish)
 * when replacement characters (U+FFFD) indicate legacy ANSI/Turkish encoding.
 */
export function decodeStockCardBytes(buffer: ArrayBuffer | Uint8Array): {
  text: string;
  encoding: 'utf-8' | 'windows-1254';
} {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  // Check UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(bytes).replace(/^\uFEFF/, ''),
      encoding: 'utf-8',
    };
  }
  const utf8Text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  const fffdCount = (utf8Text.match(/\uFFFD/g) || []).length;
  if (fffdCount > 0) {
    try {
      const cp1254Text = new TextDecoder('windows-1254').decode(bytes);
      return { text: cp1254Text, encoding: 'windows-1254' };
    } catch {
      return { text: utf8Text, encoding: 'utf-8' };
    }
  }
  return { text: utf8Text, encoding: 'utf-8' };
}

export function detectCsvDelimiter(firstLine: string): '\t' | ';' | ',' {
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semiCount = (firstLine.match(/;/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  if (tabCount >= semiCount && tabCount >= commaCount && tabCount > 0) return '\t';
  if (semiCount >= commaCount && semiCount > 0) return ';';
  return ',';
}

export function parseDelimitedLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

export function parseTurkishNumber(raw: string | undefined, fallback = 0): number {
  if (!raw) return fallback;
  let cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return fallback;

  // Handle both "1.234,56" (Turkish thousands+decimal) and "47,5" (Turkish decimal)
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');
  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    cleaned = cleaned.replace(',', '.');
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : fallback;
}

export function normalizeStockCardUnit(rawUnit: string | undefined): {
  unit: UnitType;
  isWeighable: boolean;
} {
  const u = (rawUnit || '').trim().toLocaleUpperCase('tr-TR');
  if (!u || u === 'ADET' || u === 'ADT' || u === 'PIECE' || u === 'PCS') {
    return { unit: 'piece', isWeighable: false };
  }
  if (u === 'KG' || u === 'KILO' || u === 'KİLO' || u === 'KILOGRAM' || u === 'KİLOGRAM') {
    return { unit: 'kg', isWeighable: true };
  }
  if (u === 'G' || u === 'GR' || u === 'GRAM' || u.includes('GRAM')) {
    return { unit: 'g', isWeighable: true };
  }
  if (u === 'LT' || u === 'LITRE' || u === 'LİTRE' || u === 'L' || u === 'LITER') {
    return { unit: 'liter', isWeighable: false };
  }
  if (u === 'KOLİ' || u === 'KOLI' || u === 'BOX' || u === 'KUTU') {
    return { unit: 'box', isWeighable: false };
  }
  if (u === 'PAKET' || u === 'PKT' || u === 'PACK' || u === 'BAG') {
    return { unit: 'pack', isWeighable: false };
  }
  if (u === 'M' || u === 'MT' || u === 'METRE') {
    return { unit: 'm', isWeighable: false };
  }
  if (u === 'M2' || u === 'MK' || u === 'METREKARE') {
    return { unit: 'm2', isWeighable: false };
  }
  if (u === 'SET' || u === 'TAKIM') {
    return { unit: 'set', isWeighable: false };
  }
  return { unit: 'piece', isWeighable: false };
}

function normalizeVatRate(rawVat: number): 1 | 10 | 20 {
  if (rawVat <= 1) return 1;
  if (rawVat <= 10) return 10;
  return 20;
}

export function isLegacyStockCardHeader(headers: string[]): boolean {
  const upperSet = new Set(headers.map((h) => h.replace(/^\uFEFF/, '').trim().toUpperCase()));
  return KNOWN_LEGACY_HEADER_MARKERS.every((marker) => upperSet.has(marker));
}

export function parseStockCardCsv(
  text: string,
  sectorKey = 'market',
  encoding: 'utf-8' | 'windows-1254' = 'utf-8'
): ParsedStockCardResult {
  const cleanText = text.replace(/^\uFEFF/, '');
  const lines = cleanText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    return {
      products: [],
      stats: {
        totalRows: 0,
        validCount: 0,
        skippedEmptyNameCount: 0,
        zeroPriceCount: 0,
        negativeStockCount: 0,
        withJewelryFields: 0,
        withCarpetFields: 0,
        delimiter: '\t',
        encoding,
        format: 'standard_csv',
        headers: [],
      },
    };
  }

  const delimiter = detectCsvDelimiter(lines[0]);
  const headers = parseDelimitedLine(lines[0], delimiter).map((h) =>
    h.replace(/^\uFEFF/, '').trim()
  );
  const headerIdx = new Map<string, number>();
  headers.forEach((h, idx) => {
    const key = h.toUpperCase();
    if (key && key !== '__PROTO__' && key !== 'CONSTRUCTOR' && key !== 'PROTOTYPE') {
      headerIdx.set(key, idx);
    }
  });

  const legacy = isLegacyStockCardHeader(headers);

  const getVal = (cells: string[], colName: string): string => {
    const idx = headerIdx.get(colName.toUpperCase());
    if (idx === undefined || idx >= cells.length) return '';
    return cells[idx].trim();
  };

  const products: Product[] = [];
  let skippedEmptyNameCount = 0;
  let zeroPriceCount = 0;
  let negativeStockCount = 0;
  let withJewelryFields = 0;
  let withCarpetFields = 0;

  for (let i = 1; i < lines.length; i++) {
    const cells = parseDelimitedLine(lines[i], delimiter);
    if (cells.length === 0) continue;

    if (legacy) {
      const urunId = getVal(cells, 'URUN_ID');
      const urunPid = getVal(cells, 'URUN_PID');
      const barcodeRaw = getVal(cells, 'BARKOD_ID');
      const name = getVal(cells, 'URUN_ADI');
      if (!name) {
        skippedEmptyNameCount++;
        continue;
      }

      const description = getVal(cells, 'URUN_TANIM');
      const unitRaw = getVal(cells, 'BIRIM_REF');
      const { unit, isWeighable } = normalizeStockCardUnit(unitRaw);
      const costPrice = Math.max(0, parseTurkishNumber(getVal(cells, 'URUN_ALIS_FIYAT'), 0));
      const price = Math.max(0, parseTurkishNumber(getVal(cells, 'URUN_SATIS_FIYAT'), 0));
      const price2 = Math.max(0, parseTurkishNumber(getVal(cells, 'URUN_SATIS_FIYAT2'), 0));
      const price3 = Math.max(0, parseTurkishNumber(getVal(cells, 'URUN_SATIS_FIYAT3'), 0));
      const stock = parseTurkishNumber(getVal(cells, 'MEVCUT_STOK'), 0);
      const minStockAlert = Math.max(0, parseTurkishNumber(getVal(cells, 'URUN_STOK_SEVIYE'), 5));
      const rawVat = Math.round(parseTurkishNumber(getVal(cells, 'KDV_SATIS'), 10));
      const rawPurchaseVat = Math.round(parseTurkishNumber(getVal(cells, 'KDV_ALIS'), rawVat));
      const vatRate = normalizeVatRate(rawVat);

      const brand = getVal(cells, 'MARKA_REF') || undefined;
      const rawCategory = getVal(cells, 'GRUP_REF');
      const category =
        rawCategory && rawCategory.toUpperCase() !== 'GENEL'
          ? rawCategory
          : sectorKey === 'market'
          ? classifyMarketProduct(name, brand, rawCategory)
          : 'GENEL';
      const manufacturerCode = getVal(cells, 'URETICI_KODU') || undefined;
      const specialCode = getVal(cells, 'URUN_OZELKOD');
      const shelfCode = getVal(cells, 'URUN_RAF');
      const size = getVal(cells, 'URUN_BEDEN');
      const color = getVal(cells, 'URUN_RENK');
      const variant = getVal(cells, 'URUN_CESIT');
      const npluFlag = getVal(cells, 'NPLU_BARKOD_BAYRAK');
      const fxPrice = parseTurkishNumber(getVal(cells, 'URUN_DOVIZ_SATIS_FIYAT'), 0);
      const fxCurrency = getVal(cells, 'URUN_DOVIZ_SATIS_CINSI');
      const b2c = getVal(cells, 'URUN_B2C');
      const isk1 = getVal(cells, 'URUN_SATIS_FIYAT_ISK');
      const isk2 = getVal(cells, 'URUN_SATIS_FIYAT2_ISK');
      const isk3 = getVal(cells, 'URUN_SATIS_FIYAT3_ISK');

      if (price === 0) zeroPriceCount++;
      if (stock < 0) negativeStockCount++;

      // Build extended attributes map preserving every non-empty stock card parameter
      const attrs: Record<string, string> = {};
      if (urunId) attrs.sourceUrunId = urunId;
      if (urunPid && urunPid !== '0') attrs.sourceParentId = urunPid;
      if (description && description !== name) attrs.description = description;
      if (unitRaw) attrs.sourceUnit = unitRaw;
      if (price2 > 0) attrs.price2 = String(price2);
      if (price3 > 0) attrs.price3 = String(price3);
      if (size) attrs.size = size;
      if (color) attrs.color = color;
      if (variant) attrs.variant = variant;
      if (specialCode) attrs.specialCode = specialCode;
      if (shelfCode) attrs.shelfCode = shelfCode;
      if (npluFlag) attrs.npluFlag = npluFlag;
      if (fxPrice > 0) attrs.currencyPrice = String(fxPrice);
      if (fxCurrency) attrs.currencyCode = fxCurrency;
      if (b2c && b2c !== '0') attrs.b2cEnabled = b2c;
      if (isk1) attrs.discount1 = isk1;
      if (isk2) attrs.discount2 = isk2;
      if (isk3) attrs.discount3 = isk3;
      if (rawVat === 0) attrs.sourceVatRate = '0';
      if (Number.isFinite(rawPurchaseVat)) attrs.purchaseVatRate = String(rawPurchaseVat);

      let hasJewelry = false;
      const jewelryKeys = [
        'KUY_CINSI',
        'KUY_CESIT',
        'KUY_AYAR',
        'KUY_GRAMAJ',
        'KUY_TAS1CINSI',
        'KUY_TAS1CRT',
        'KUY_TAS2CINSI',
        'KUY_TAS2CRT',
        'KUY_TAS3CINSI',
        'KUY_TAS3CRT',
        'KUY_TAS4CINSI',
        'KUY_TAS4CRT',
        'KUY_TAS5CINSI',
        'KUY_TAS5CRT',
      ];
      for (const jk of jewelryKeys) {
        const jv = getVal(cells, jk);
        if (jv && jv !== '0') {
          attrs[jk.toLowerCase()] = jv;
          hasJewelry = true;
        }
      }
      if (hasJewelry) withJewelryFields++;

      let hasCarpet = false;
      const carpetKeys = [
        'HALI_EN',
        'HALI_BOY',
        'HALI_MK',
        'HALI_ENFEET',
        'HALI_BOYFEET',
        'HALI_ALANFEETKARE',
      ];
      for (const ck of carpetKeys) {
        const cv = getVal(cells, ck);
        if (cv && cv !== '0') {
          attrs[ck.toLowerCase()] = cv;
          hasCarpet = true;
        }
      }
      if (hasCarpet) withCarpetFields++;

      const safeBarcode = (barcodeRaw || `STK-${urunId || i}`).slice(0, 40);
      const id = urunId ? `stk-${urunId}` : `stk-row-${i}`;
      const isShortPlu = /^\d{2,5}$/.test(safeBarcode) ? safeBarcode : undefined;

      products.push({
        id,
        barcode: safeBarcode,
        pluCode: isShortPlu,
        manufacturerCode,
        name: name.slice(0, 200),
        brand,
        category,
        sectorKey,
        unit,
        price,
        costPrice,
        vatRate,
        stock,
        minStockAlert,
        isWeighable: isWeighable || npluFlag === '1' || npluFlag === 'T',
        favorite: false,
        color: color || undefined,
        attributes: Object.keys(attrs).length > 0 ? attrs : undefined,
      });
    } else {
      // Standard TG POS CSV fallback (id, barcode, name, price, etc.)
      const name = getVal(cells, 'name') || getVal(cells, 'Ürün Adı') || getVal(cells, 'URUN_ADI');
      if (!name) {
        skippedEmptyNameCount++;
        continue;
      }
      const barcode =
        getVal(cells, 'barcode') ||
        getVal(cells, 'Barkod') ||
        getVal(cells, 'BARKOD_ID') ||
        `CSV-${i}`;
      const price = Math.max(
        0,
        parseTurkishNumber(getVal(cells, 'price') || getVal(cells, 'Satış Fiyatı'), 0)
      );
      const costPrice = Math.max(
        0,
        parseTurkishNumber(getVal(cells, 'costPrice') || getVal(cells, 'Maliyet'), 0)
      );
      const stock = parseTurkishNumber(getVal(cells, 'stock') || getVal(cells, 'Stok'), 0);
      const vatRate = normalizeVatRate(
        Math.round(parseTurkishNumber(getVal(cells, 'vatRate') || getVal(cells, 'KDV'), 10))
      );
      const { unit, isWeighable } = normalizeStockCardUnit(
        getVal(cells, 'unit') || getVal(cells, 'Birim')
      );
      if (price === 0) zeroPriceCount++;
      if (stock < 0) negativeStockCount++;

      products.push({
        id: getVal(cells, 'id') || `csv-${Date.now()}-${i}`,
        barcode: barcode.slice(0, 40),
        pluCode: getVal(cells, 'pluCode') || undefined,
        name: name.slice(0, 200),
        brand: getVal(cells, 'brand') || undefined,
        category: getVal(cells, 'category') || 'GENEL',
        sectorKey,
        unit,
        price,
        costPrice,
        vatRate,
        stock,
        minStockAlert: Math.max(0, parseTurkishNumber(getVal(cells, 'minStockAlert'), 5)),
        expiryDate: getVal(cells, 'expiryDate') || undefined,
        isWeighable: isWeighable || getVal(cells, 'isWeighable') === '1',
        favorite: true,
      });
    }
  }

  return {
    products,
    stats: {
      totalRows: lines.length - 1,
      validCount: products.length,
      skippedEmptyNameCount,
      zeroPriceCount,
      negativeStockCount,
      withJewelryFields,
      withCarpetFields,
      delimiter,
      encoding,
      format: legacy ? 'legacy_stock_card' : 'standard_csv',
      headers,
    },
  };
}
