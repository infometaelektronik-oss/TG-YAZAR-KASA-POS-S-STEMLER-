import { getDb } from '../db/connection.ts';

export type BarcodeFormat = 'EAN13' | 'EAN8' | 'UPCA' | 'GTIN14' | 'INTERNAL' | 'INVALID';

export interface BarcodeValidationResult {
  raw: string | null;
  cleaned: string | null;
  format: BarcodeFormat;
  isValid: boolean;
  reason?: string;
}

export function verifyGtinCheckDigit(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  const len = digits.length;
  if (len !== 8 && len !== 12 && len !== 13 && len !== 14) return false;

  const body = digits.slice(0, -1);
  const check = parseInt(digits[len - 1], 10);

  // Standard GS1 Mod-10 checksum from right to left (excluding check digit)
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const val = parseInt(body[body.length - 1 - i], 10);
    sum += i % 2 === 0 ? val * 3 : val;
  }
  const expected = (10 - (sum % 10)) % 10;
  return check === expected;
}

export function validateAndNormalizeBarcode(raw?: string | null): BarcodeValidationResult {
  if (!raw || !raw.trim()) {
    return {
      raw: raw ?? null,
      cleaned: null,
      format: 'INVALID',
      isValid: false,
      reason: 'Barkod bilgisi mevcut değil (sahte barkod üretilmedi).',
    };
  }

  const cleaned = raw.replace(/[^0-9]/g, '');
  if (cleaned.length === 0) {
    return {
      raw,
      cleaned: null,
      format: 'INVALID',
      isValid: false,
      reason: 'Barkod yalnızca geçersiz karakterler içeriyor.',
    };
  }

  // Reject obvious dummy/all-zero barcodes except known POS internal 27/28 scale templates
  if (/^0+$/.test(cleaned)) {
    return {
      raw,
      cleaned: null,
      format: 'INVALID',
      isValid: false,
      reason: 'Sıfırlardan oluşan geçersiz barkod.',
    };
  }

  let format: BarcodeFormat = 'INVALID';
  if (cleaned.length === 13) format = 'EAN13';
  else if (cleaned.length === 8) format = 'EAN8';
  else if (cleaned.length === 12) format = 'UPCA';
  else if (cleaned.length === 14) format = 'GTIN14';
  else {
    return {
      raw,
      cleaned: null,
      format: 'INVALID',
      isValid: false,
      reason: `Desteklenmeyen barkod uzunluğu (${cleaned.length} hane).`,
    };
  }

  // Allow POS scale prefix 27/28 templates if exact 13 digits even before weight substitution
  if (cleaned.length === 13 && (cleaned.startsWith('27') || cleaned.startsWith('28'))) {
    return { raw, cleaned, format: 'INTERNAL', isValid: true };
  }

  const valid = verifyGtinCheckDigit(cleaned);
  if (!valid) {
    return {
      raw,
      cleaned,
      format: 'INVALID',
      isValid: false,
      reason: `GTIN/EAN kontrol basamağı (Check Digit) doğrulanamadı: ${cleaned}`,
    };
  }

  return { raw, cleaned, format, isValid: true };
}

export function findProductByBarcode(
  barcode: string,
  businessId?: string
): {
  id: string;
  name: string;
  normalized_name: string;
  brand: string | null;
  weight_value: number | null;
  weight_unit: string | null;
  package_count: number | null;
  category_name: string;
  price: number;
  cost_price: number;
} | undefined {
  const db = getDb();
  if (businessId) {
    return db
      .prepare(
        `SELECT p.id, p.name, p.normalized_name, p.brand, p.weight_value, p.weight_unit,
                p.package_count, p.category_name, p.price, p.cost_price
         FROM product_barcodes pb
         JOIN products p ON p.id = pb.product_id
         WHERE pb.barcode = ? AND p.business_id = ?
         LIMIT 1`
      )
      .get(barcode, businessId) as any;
  }
  return db
    .prepare(
      `SELECT p.id, p.name, p.normalized_name, p.brand, p.weight_value, p.weight_unit,
              p.package_count, p.category_name, p.price, p.cost_price
       FROM product_barcodes pb
       JOIN products p ON p.id = pb.product_id
       WHERE pb.barcode = ?
       LIMIT 1`
    )
    .get(barcode) as any;
}
