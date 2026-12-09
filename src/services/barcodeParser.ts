export interface ParsedScaleBarcode {
  isScaleBarcode: boolean;
  prefix: string; // '27', '28', '29', etc.
  pluCode: string; // e.g. "105" or "00105"
  type: 'weight' | 'price';
  value: number; // e.g. 1.450 (kg) if weight, or 45.50 (TL) if price
  rawBarcode: string;
}

export interface BarcodeParseResult {
  raw: string;
  isScaleBarcode: boolean;
  scaleData?: ParsedScaleBarcode;
  lookupCode: string; // Code to match against product database (barcode or PLU)
}

/**
 * Standard EAN-13 Check Digit Calculation (Modulo 10)
 */
export function calculateEan13CheckDigit(twelveDigits: string): number {
  if (twelveDigits.length !== 12) return -1;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = parseInt(twelveDigits[i], 10);
    if (isNaN(digit)) return -1;
    sum += i % 2 === 0 ? digit * 1 : digit * 3;
  }
  const mod = sum % 10;
  return mod === 0 ? 0 : 10 - mod;
}

/**
 * Verifies if a 13-digit string has a valid EAN-13 check digit
 */
export function isValidEan13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) return false;
  const calculated = calculateEan13CheckDigit(code.substring(0, 12));
  return calculated === parseInt(code[12], 10);
}

/**
 * Parses scale barcodes (EAN-13 with prefix 27, 28, 29).
 * Format:
 * [27] [5 digits PLU] [5 digits Weight in grams] [1 check digit]
 * e.g., 2700105014503 -> Prefix 27, PLU 105, Weight 1.450 kg
 *
 * [28] [5 digits PLU] [5 digits Price in kurus/cents] [1 check digit]
 * e.g., 2800105004505 -> Prefix 28, PLU 105, Price 45.00
 */
export function parseScaleBarcode(code: string): ParsedScaleBarcode | null {
  const clean = code.trim();
  if (clean.length !== 13 || !/^\d{13}$/.test(clean)) {
    return null;
  }

  const prefix = clean.substring(0, 2);
  // Scale prefixes standard in retail markets: 27 (weight), 28 (price), 29 (weight/store internal)
  if (prefix !== '27' && prefix !== '28' && prefix !== '29') {
    return null;
  }

  const rawPlu = clean.substring(2, 7);
  const pluCode = parseInt(rawPlu, 10).toString(); // trim leading zeros e.g. "00105" -> "105"
  const rawValue = clean.substring(7, 12);
  const intVal = parseInt(rawValue, 10);

  if (prefix === '27' || prefix === '29') {
    // 5 digits weight in grams (e.g. 01450 = 1450g = 1.450kg)
    const weightInKg = Number((intVal / 1000).toFixed(3));
    return {
      isScaleBarcode: true,
      prefix,
      pluCode,
      type: 'weight',
      value: weightInKg,
      rawBarcode: clean,
    };
  } else {
    // prefix === '28': 5 digits price (e.g. 04550 = 45.50)
    const price = Number((intVal / 100).toFixed(2));
    return {
      isScaleBarcode: true,
      prefix,
      pluCode,
      type: 'price',
      value: price,
      rawBarcode: clean,
    };
  }
}

/**
 * Universal Barcode Scanner Input Parser
 */
export function parseBarcodeInput(rawInput: string): BarcodeParseResult {
  const clean = rawInput.trim();
  const scaleData = parseScaleBarcode(clean);

  if (scaleData) {
    return {
      raw: clean,
      isScaleBarcode: true,
      scaleData,
      lookupCode: scaleData.pluCode,
    };
  }

  return {
    raw: clean,
    isScaleBarcode: false,
    lookupCode: clean,
  };
}
