import { getDb } from './db/connection.ts';
import { validateAndNormalizeBarcode } from './scraper/barcodeEngine.ts';
import { safeFetchNoSsrf } from './scraper/security.ts';

export type BarcodeLookupSource =
  | 'local_db'
  | 'openfoodfacts'
  | 'openbeautyfacts'
  | 'openproductsfacts'
  | 'not_found';

export interface BarcodeLookupResult {
  found: boolean;
  barcode: string;
  validFormat: boolean;
  format: string;
  source: BarcodeLookupSource;
  sourceLabel: string;
  existingProductId?: string;
  name?: string;
  brand?: string;
  model?: string;
  category?: string;
  description?: string;
  quantityLabel?: string;
  unit?: string;
  price?: number;
  vatRate?: number;
  imageUrl?: string;
  message?: string;
}

const OPEN_CATALOG_ENDPOINTS: Array<{
  source: Exclude<BarcodeLookupSource, 'local_db' | 'not_found'>;
  label: string;
  buildUrl: (code: string) => string;
}> = [
  {
    source: 'openfoodfacts',
    label: 'Open Food Facts',
    buildUrl: (code) => `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json`,
  },
  {
    source: 'openbeautyfacts',
    label: 'Open Beauty Facts',
    buildUrl: (code) => `https://world.openbeautyfacts.org/api/v2/product/${encodeURIComponent(code)}.json`,
  },
  {
    source: 'openproductsfacts',
    label: 'Open Products Facts',
    buildUrl: (code) => `https://world.openproductsfacts.org/api/v2/product/${encodeURIComponent(code)}.json`,
  },
];

function cleanText(val: unknown, maxLen = 200): string | undefined {
  if (typeof val !== 'string') return undefined;
  const trimmed = val.replace(/\s+/g, ' ').trim();
  if (!trimmed) return undefined;
  return trimmed.slice(0, maxLen);
}

function cleanBrand(rawBrand: unknown): string | undefined {
  const txt = cleanText(rawBrand, 120);
  if (!txt) return undefined;
  return txt.split(',')[0].trim() || undefined;
}

function cleanCategory(product: Record<string, any>): string | undefined {
  const direct = cleanText(product.categories, 160);
  if (direct) {
    const parts = direct
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parts.length > 0) {
      return parts[parts.length - 1].replace(/^[a-z]{2}:/i, '').trim() || parts[0];
    }
  }
  if (Array.isArray(product.categories_tags) && product.categories_tags.length > 0) {
    const trTag = product.categories_tags.find((t: unknown) => typeof t === 'string' && t.startsWith('tr:'));
    const chosen = String(trTag || product.categories_tags[product.categories_tags.length - 1]);
    return chosen.replace(/^[a-z]{2}:/i, '').replace(/-/g, ' ').trim() || undefined;
  }
  return undefined;
}

function buildSafeHttpsImageUrl(raw: unknown): string | undefined {
  const txt = cleanText(raw, 400);
  if (!txt) return undefined;
  try {
    const parsed = new URL(txt);
    if (parsed.protocol === 'https:') return parsed.toString();
  } catch {
    return undefined;
  }
  return undefined;
}

async function fetchOpenCatalogProduct(
  endpoint: (typeof OPEN_CATALOG_ENDPOINTS)[number],
  barcode: string,
  timeoutMs: number
): Promise<BarcodeLookupResult | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await safeFetchNoSsrf(endpoint.buildUrl(barcode), {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'TG-POS-Yazar-Kasa/1.0 (barcode-lookup)',
      },
    });
    if (!resp.ok) return null;

    const json = (await resp.json()) as { status?: number; product?: Record<string, any> };
    if (!json || json.status !== 1 || !json.product) return null;

    const p = json.product;
    const name =
      cleanText(p.product_name_tr, 180) ||
      cleanText(p.product_name, 180) ||
      cleanText(p.product_name_en, 180) ||
      cleanText(p.generic_name_tr, 180) ||
      cleanText(p.generic_name, 180);

    const brand = cleanBrand(p.brands || p.brand_owner);
    const category = cleanCategory(p);
    const quantityLabel = cleanText(p.quantity, 60);
    const description =
      cleanText(p.generic_name_tr, 240) ||
      cleanText(p.generic_name, 240) ||
      cleanText(p.product_quantity && p.product_quantity_unit ? `${p.product_quantity} ${p.product_quantity_unit}` : undefined, 120);
    const imageUrl =
      buildSafeHttpsImageUrl(p.image_front_small_url) ||
      buildSafeHttpsImageUrl(p.image_small_url) ||
      buildSafeHttpsImageUrl(p.image_front_url) ||
      buildSafeHttpsImageUrl(p.image_url);

    if (!name && !brand && !category) return null;

    const displayName =
      name && quantityLabel && !name.toLowerCase().includes(quantityLabel.toLowerCase())
        ? `${name} ${quantityLabel}`
        : name || `${brand || ''} ${category || ''}`.trim();

    return {
      found: true,
      barcode,
      validFormat: true,
      format: barcode.length === 13 ? 'EAN13' : barcode.length === 8 ? 'EAN8' : barcode.length === 12 ? 'UPCA' : 'GTIN14',
      source: endpoint.source,
      sourceLabel: endpoint.label,
      name: displayName || undefined,
      brand,
      category,
      description,
      quantityLabel,
      imageUrl,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupProductByBarcode(
  rawBarcode: string,
  businessId: string,
  options?: { allowExternal?: boolean; timeoutMs?: number }
): Promise<BarcodeLookupResult> {
  const digitsOnly = String(rawBarcode || '').replace(/[^0-9]/g, '');
  const validation = validateAndNormalizeBarcode(rawBarcode);
  const code = validation.cleaned || digitsOnly || String(rawBarcode || '').trim();

  if (!code) {
    return {
      found: false,
      barcode: '',
      validFormat: false,
      format: 'INVALID',
      source: 'not_found',
      sourceLabel: 'Geçersiz Barkod',
      message: 'Lütfen geçerli bir barkod okutun veya girin.',
    };
  }

  // Layer 1: Local tenant database (products & product_barcodes)
  try {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT p.id, p.name, p.brand, p.model, p.category_name, p.unit, p.price, p.vat_rate,
                p.weight_value, p.weight_unit, p.image, p.barcode
         FROM products p
         WHERE p.business_id = ? AND p.status = 'active' AND p.barcode = ?
         UNION ALL
         SELECT p.id, p.name, p.brand, p.model, p.category_name, p.unit, p.price, p.vat_rate,
                p.weight_value, p.weight_unit, p.image, pb.barcode
         FROM product_barcodes pb
         JOIN products p ON p.id = pb.product_id
         WHERE p.business_id = ? AND p.status = 'active' AND pb.barcode = ?
         LIMIT 1`
      )
      .get(businessId, code, businessId, code) as Record<string, any> | undefined;

    if (row) {
      const qtyLabel =
        row.weight_value && row.weight_unit ? `${row.weight_value} ${row.weight_unit}` : undefined;
      return {
        found: true,
        barcode: code,
        validFormat: validation.isValid,
        format: validation.format,
        source: 'local_db',
        sourceLabel: 'Yerel Ürün Kataloğu',
        existingProductId: row.id,
        name: cleanText(row.name, 180),
        brand: cleanText(row.brand, 120),
        model: cleanText(row.model, 120),
        category: cleanText(row.category_name, 120),
        description: cleanText(
          [row.brand, row.model, qtyLabel].filter(Boolean).join(' • '),
          200
        ),
        quantityLabel: qtyLabel,
        unit: cleanText(row.unit, 24),
        price: typeof row.price === 'number' ? row.price : undefined,
        vatRate: typeof row.vat_rate === 'number' ? row.vat_rate : undefined,
        imageUrl: cleanText(row.image, 400),
      };
    }
  } catch {
    // proceed cleanly to external lookup if allowed
  }

  // Layer 2: External open product databases (only valid numeric EAN/UPC/GTIN codes)
  const allowExternal = options?.allowExternal !== false;
  const canQueryExternal =
    allowExternal &&
    /^\d{8,14}$/.test(code) &&
    !(code.length === 13 && (code.startsWith('27') || code.startsWith('28')));

  if (canQueryExternal) {
    const timeoutMs = Math.min(Math.max(options?.timeoutMs ?? 4000, 1000), 8000);
    // Query Open Food Facts first (fastest and best coverage for TR 869 barcodes), then Beauty & Products in parallel
    const primary = await fetchOpenCatalogProduct(OPEN_CATALOG_ENDPOINTS[0], code, timeoutMs);
    if (primary) {
      return {
        ...primary,
        validFormat: validation.isValid,
        format: validation.format !== 'INVALID' ? validation.format : primary.format,
      };
    }

    const secondaryResults = await Promise.all(
      OPEN_CATALOG_ENDPOINTS.slice(1).map((ep) => fetchOpenCatalogProduct(ep, code, timeoutMs))
    );
    const hit = secondaryResults.find((r) => r !== null);
    if (hit) {
      return {
        ...hit,
        validFormat: validation.isValid,
        format: validation.format !== 'INVALID' ? validation.format : hit.format,
      };
    }
  }

  return {
    found: false,
    barcode: code,
    validFormat: validation.isValid,
    format: validation.format,
    source: 'not_found',
    sourceLabel: 'Katalogda Bulunamadı',
    message:
      code.length === 13 && (code.startsWith('27') || code.startsWith('28'))
        ? 'Bu barkod mağaza içi terazi barkodu (27/28 öneki). İlgili PLU ürününü yerel katalogda tanımlayın.'
        : 'Bu barkod için yerel veya çevrimiçi katalogda ürün adı/markası bulunamadı. Lütfen bilgileri manuel girin.',
  };
}
