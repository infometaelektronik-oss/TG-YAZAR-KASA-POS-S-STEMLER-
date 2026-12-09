import { getDb } from '../db/connection.ts';
import type { ScrapedRawProduct } from './types.ts';

export interface SeparatedPriceSnapshot {
  competitorPrice: number | null;
  webPrice: number | null;
  supplierCostPrice: number | null;
  posCostPrice: number | null;
  posSalePrice: number | null;
  recommendedPrice: number | null;
  discountedPrice: number | null;
  campaignPrice: number | null;
  vatRate: number;
}

function cleanPrice(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Number(n.toFixed(2));
}

export function buildSeparatedPricing(
  raw: ScrapedRawProduct,
  existingPos?: { price: number; costPrice: number; vatRate: number } | null
): SeparatedPriceSnapshot {
  const competitorPrice = cleanPrice(raw.competitorPrice);
  const webPrice = cleanPrice(raw.webPrice);
  const supplierCostPrice = cleanPrice(raw.supplierCostPrice);
  const discountedPrice = cleanPrice(raw.discountedPrice);
  const campaignPrice = cleanPrice(raw.campaignPrice);
  const vatRate =
    raw.vatRate === 1 || raw.vatRate === 10 || raw.vatRate === 20
      ? raw.vatRate
      : existingPos?.vatRate ?? 10;

  let recommendedPrice = cleanPrice(raw.recommendedPrice);
  if (!recommendedPrice) {
    if (supplierCostPrice) {
      // Standard 25% market margin over supplier cost
      recommendedPrice = Number((supplierCostPrice * 1.25).toFixed(2));
    } else if (competitorPrice && webPrice) {
      recommendedPrice = Number(((competitorPrice + webPrice) / 2).toFixed(2));
    } else {
      recommendedPrice = competitorPrice ?? webPrice ?? null;
    }
  }

  const posCostPrice = existingPos?.costPrice ?? supplierCostPrice ?? (recommendedPrice ? Number((recommendedPrice * 0.72).toFixed(2)) : null);
  const posSalePrice = existingPos?.price ?? recommendedPrice ?? webPrice ?? competitorPrice ?? null;

  return {
    competitorPrice,
    webPrice,
    supplierCostPrice,
    posCostPrice,
    posSalePrice,
    recommendedPrice,
    discountedPrice,
    campaignPrice,
    vatRate,
  };
}

export function recordSupplierPricesAndHistory(options: {
  productId: string;
  sourceId: string;
  raw: ScrapedRawProduct;
  snapshot: SeparatedPriceSnapshot;
}): void {
  const db = getDb();
  const now = Date.now();
  const s = options.snapshot;

  const prev = db
    .prepare(
      `SELECT id, competitor_price, web_price, supplier_cost_price, recommended_price
       FROM supplier_prices
       WHERE source_id = ? AND source_product_id = ?`
    )
    .get(options.sourceId, options.raw.sourceProductId) as any;

  const rowId = prev?.id || `sp-${options.productId}-${options.sourceId}-${options.raw.sourceProductId}`.slice(0, 64);

  db.prepare(
    `INSERT INTO supplier_prices (
      id, product_id, source_id, source_product_id, source_url,
      competitor_price, web_price, supplier_cost_price, pos_cost_price, pos_sale_price,
      recommended_price, discounted_price, campaign_price, vat_rate, currency,
      in_stock, stock_label, last_checked_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source_id, source_product_id) DO UPDATE SET
      product_id = excluded.product_id,
      source_url = excluded.source_url,
      competitor_price = excluded.competitor_price,
      web_price = excluded.web_price,
      supplier_cost_price = excluded.supplier_cost_price,
      pos_cost_price = excluded.pos_cost_price,
      pos_sale_price = excluded.pos_sale_price,
      recommended_price = excluded.recommended_price,
      discounted_price = excluded.discounted_price,
      campaign_price = excluded.campaign_price,
      vat_rate = excluded.vat_rate,
      in_stock = excluded.in_stock,
      stock_label = excluded.stock_label,
      last_checked_at = excluded.last_checked_at`
  ).run(
    rowId,
    options.productId,
    options.sourceId,
    options.raw.sourceProductId,
    options.raw.sourceUrl,
    s.competitorPrice,
    s.webPrice,
    s.supplierCostPrice,
    s.posCostPrice,
    s.posSalePrice,
    s.recommendedPrice,
    s.discountedPrice,
    s.campaignPrice,
    s.vatRate,
    options.raw.currency || 'TRY',
    options.raw.inStock === false ? 0 : 1,
    options.raw.stockLabel || (options.raw.inStock === false ? 'Tükendi' : 'Stokta Var'),
    now,
    prev ? now : now
  );

  const insertHist = db.prepare(
    `INSERT INTO price_history (id, product_id, price_type, old_price, new_price, currency, source_id, recorded_at)
     VALUES (?, ?, ?, ?, ?, 'TRY', ?, ?)`
  );

  const trackField = (priceType: string, oldVal: number | null | undefined, newVal: number | null) => {
    if (newVal !== null && oldVal !== newVal) {
      insertHist.run(
        `ph-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        options.productId,
        priceType,
        oldVal ?? null,
        newVal,
        options.sourceId,
        now
      );
    }
  };

  trackField('competitor', prev?.competitor_price, s.competitorPrice);
  trackField('web', prev?.web_price, s.webPrice);
  trackField('supplier_cost', prev?.supplier_cost_price, s.supplierCostPrice);
  trackField('recommended', prev?.recommended_price, s.recommendedPrice);
}
