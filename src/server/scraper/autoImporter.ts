import { getDb, runInTransaction } from '../db/connection.ts';
import { evaluateProductRecognition } from './aiRecognition.ts';
import { validateAndNormalizeBarcode } from './barcodeEngine.ts';
import { processAndStoreProductImage } from './imageEngine.ts';
import { extractSectorSpecificAttributes } from './sectorCatalogEngine.ts';
import { buildSeparatedPricing, recordSupplierPricesAndHistory } from './priceIntelligence.ts';
import { scheduleAutoPluSyncForProduct } from '../scalePluSync.ts';
import { classifyMarketProduct } from '../../shared/marketCategoryClassifier.ts';
import type { AutomationSettings, RecognitionDecision, ScrapedRawProduct } from './types.ts';

export function isUserPriorityProduct(productId: string, attributesJson?: string | null): boolean {
  if (productId && productId.startsWith('stk-')) return true;
  if (!attributesJson) return false;
  try {
    const attrs = JSON.parse(attributesJson) as Record<string, unknown>;
    const src = String(attrs?.source || attrs?.importSource || '').toLowerCase();
    return src === 'stock_card_import' || src === 'stock_card_csv' || src === 'stok_kart' || attrs?.priorityLocked === '1' || attrs?.priorityLocked === true;
  } catch {
    return false;
  }
}

export interface IngestOutcome {
  action: 'imported' | 'updated' | 'quarantined';
  productId?: string;
  quarantineId?: string;
  decision: RecognitionDecision;
}

export async function ingestScrapedProduct(options: {
  jobId: string;
  sourceId: string;
  raw: ScrapedRawProduct;
  settings: AutomationSettings;
}): Promise<IngestOutcome> {
  const db = getDb();
  const { jobId, sourceId, raw, settings } = options;

  const srcMeta = db
    .prepare('SELECT sector_key, business_id FROM product_sources WHERE id = ?')
    .get(sourceId) as { sector_key?: string; business_id?: string } | undefined;
  const businessId = srcMeta?.business_id || 'biz-default';
  const detectedSectorKey = srcMeta?.sector_key || 'market';

  const decision = await evaluateProductRecognition(raw, settings, businessId);
  const processedImg = await processAndStoreProductImage({
    imageUrl: raw.imageUrl,
    licenseType: raw.imageLicense || 'permitted_feed',
    downloadRemote: false,
  });

  const now = Date.now();
  const barcodeCheck = validateAndNormalizeBarcode(raw.barcode);

  return runInTransaction(() => {
    if (decision.action === 'quarantine') {
      const qId = `quar-${now}-${Math.random().toString(36).slice(2, 7)}`;
      db.prepare(
        `INSERT INTO product_quarantine (
          id, job_id, source_id, source_product_id, source_url, raw_payload_json,
          raw_title, raw_barcode, conflict_reason, confidence_score, suggested_product_id,
          status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).run(
        qId,
        jobId,
        sourceId,
        raw.sourceProductId,
        raw.sourceUrl,
        JSON.stringify(raw),
        raw.title,
        raw.barcode || null,
        decision.reason,
        decision.confidenceScore,
        decision.matchedProductId,
        now
      );

      db.prepare(
        `INSERT INTO product_matches (
          id, job_id, source_id, source_product_id, raw_title, raw_barcode,
          matched_product_id, action, confidence_score, layer_scores_json, decision_reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'quarantined', ?, ?, ?, ?)`
      ).run(
        `pm-${now}-${Math.random().toString(36).slice(2, 7)}`,
        jobId,
        sourceId,
        raw.sourceProductId,
        raw.title,
        raw.barcode || null,
        decision.matchedProductId,
        decision.confidenceScore,
        JSON.stringify(decision.layerScores),
        decision.reason,
        now
      );

      return { action: 'quarantined', quarantineId: qId, decision };
    }

    if (decision.action === 'auto_merge_existing' && decision.matchedProductId) {
      const existing = db
        .prepare('SELECT id, price, cost_price, vat_rate, image, brand, description, stock, attributes_json FROM products WHERE id = ?')
        .get(decision.matchedProductId) as any;

      const userPriority = isUserPriorityProduct(existing.id, existing.attributes_json);

      const peerRows = db
        .prepare(
          'SELECT COALESCE(web_price, competitor_price, recommended_price) AS p FROM supplier_prices WHERE product_id = ? AND source_id != ?'
        )
        .all(existing.id, sourceId) as { p: number | null }[];
      const peerPrices = peerRows.map((r) => r.p).filter((n): n is number => typeof n === 'number' && n > 0);

      const snapshot = buildSeparatedPricing(raw, existing, peerPrices);
      // User-uploaded stock list products ALWAYS keep priority on sale/cost price during autonomous scans.
      // Scraped prices are still saved to supplier_prices/price_history for side-by-side comparison.
      const nextSalePrice =
        !userPriority &&
        settings.autoUpdatePosSalePrice &&
        snapshot.recommendedPrice &&
        snapshot.priceStatus === 'verified'
          ? snapshot.recommendedPrice
          : existing.price;
      const nextCostPrice = !userPriority
        ? (snapshot.supplierCostPrice ?? existing.cost_price)
        : existing.cost_price;

      const userLockedImg = db
        .prepare('SELECT id FROM product_images WHERE product_id = ? AND user_selected_locked = 1 LIMIT 1')
        .get(existing.id);

      db.prepare(
        `UPDATE products SET
          brand = COALESCE(brand, ?),
          description = COALESCE(description, ?),
          image = CASE WHEN ? = 1 THEN image ELSE COALESCE(image, ?) END,
          price = ?,
          cost_price = ?,
          confidence_score = ?,
          updated_at = ?
        WHERE id = ?`
      ).run(
        raw.brand || null,
        raw.description || null,
        userLockedImg ? 1 : 0,
        processedImg?.localPath || null,
        nextSalePrice,
        nextCostPrice,
        decision.confidenceScore,
        now,
        existing.id
      );

      if (processedImg) {
        const dupImg = db
          .prepare('SELECT id FROM product_images WHERE product_id = ? AND sha256_hash = ? LIMIT 1')
          .get(existing.id, processedImg.sha256Hash);
        if (!dupImg) {
          db.prepare(
            `INSERT INTO product_images
             (id, product_id, image_url, local_path, sha256_hash, mime_type, license_type, source_id, is_primary, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'active', ?)`
          ).run(
            `img-${now}-${Math.random().toString(36).slice(2, 7)}`,
            existing.id,
            processedImg.imageUrl,
            processedImg.localPath,
            processedImg.sha256Hash,
            processedImg.mimeType,
            processedImg.licenseType,
            sourceId,
            now
          );
        }
      }

      recordSupplierPricesAndHistory({ productId: existing.id, sourceId, sourceName: raw.sourceName, raw, snapshot });

      db.prepare(
        `INSERT INTO product_matches (
          id, job_id, source_id, source_product_id, raw_title, raw_barcode,
          matched_product_id, action, confidence_score, layer_scores_json, decision_reason, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'updated_existing', ?, ?, ?, ?)`
      ).run(
        `pm-${now}-${Math.random().toString(36).slice(2, 7)}`,
        jobId,
        sourceId,
        raw.sourceProductId,
        raw.title,
        raw.barcode || null,
        existing.id,
        decision.confidenceScore,
        JSON.stringify(decision.layerScores),
        decision.reason,
        now
      );

      if (nextSalePrice !== existing.price) {
        scheduleAutoPluSyncForProduct(businessId, existing.id);
      }

      return { action: 'updated', productId: existing.id, decision };
    }

    // Auto Import New Product
    const newProdId = `p-scr-${now}-${Math.random().toString(36).slice(2, 6)}`;
    const snapshot = buildSeparatedPricing(raw, null);
    const salePrice = snapshot.posSalePrice ?? 0;
    const costPrice = snapshot.posCostPrice ?? 0;
    const validBarcode = barcodeCheck.isValid && barcodeCheck.cleaned ? barcodeCheck.cleaned : `NO-BC-${newProdId.slice(-6)}`;

    const weightVal = decision.parsedMeasure.weightGramsOrMl;
    const weightUnit =
      decision.parsedMeasure.dimension === 'volume'
        ? 'ml'
        : decision.parsedMeasure.dimension === 'mass'
        ? 'g'
        : null;

    const extractedAttrs = {
      ...extractSectorSpecificAttributes(raw.title, detectedSectorKey),
      ...(raw.attributes || {}),
    };

    const resolvedNewCategory =
      detectedSectorKey === 'market'
        ? classifyMarketProduct(raw.title, raw.brand, decision.resolvedCategory)
        : decision.resolvedCategory;

    db.prepare(
      `INSERT INTO products (
        id, business_id, sector_key, barcode, plu_code, name, normalized_name, brand, model, description,
        category_name, unit, weight_value, weight_unit, package_count,
        price, cost_price, vat_rate, stock, min_stock_alert, is_weighable, attributes_json, favorite,
        emoji, image, status, confidence_score, created_at, updated_at
      ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 5, ?, ?, 1, NULL, ?, 'active', ?, ?, ?)`
    ).run(
      newProdId,
      businessId,
      detectedSectorKey,
      validBarcode,
      raw.title.trim(),
      decision.normalizedTitle,
      raw.brand || null,
      raw.model || null,
      raw.description || null,
      resolvedNewCategory,
      raw.unit || (raw.weightText?.toLowerCase().includes('kg') ? 'kg' : 'piece'),
      weightVal,
      weightUnit,
      decision.parsedMeasure.packageCount,
      salePrice,
      costPrice,
      snapshot.vatRate,
      raw.inStock === false ? 0 : 12,
      raw.unit === 'kg' ? 1 : 0,
      JSON.stringify(extractedAttrs),
      processedImg?.localPath || null,
      decision.confidenceScore,
      now,
      now
    );

    if (barcodeCheck.isValid && barcodeCheck.cleaned) {
      db.prepare(
        `INSERT OR IGNORE INTO product_barcodes
         (id, product_id, barcode, barcode_type, is_primary, is_verified, source_id, created_at)
         VALUES (?, ?, ?, ?, 1, 1, ?, ?)`
      ).run(`bc-${newProdId}`, newProdId, barcodeCheck.cleaned, barcodeCheck.format, sourceId, now);
    }

    if (processedImg) {
      db.prepare(
        `INSERT INTO product_images
         (id, product_id, image_url, local_path, sha256_hash, mime_type, license_type, source_id, is_primary, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'active', ?)`
      ).run(
        `img-${newProdId}`,
        newProdId,
        processedImg.imageUrl,
        processedImg.localPath,
        processedImg.sha256Hash,
        processedImg.mimeType,
        processedImg.licenseType,
        sourceId,
        now
      );
    }

    if (Object.keys(extractedAttrs).length > 0) {
      const insAttr = db.prepare(
        'INSERT INTO product_attributes (id, product_id, attr_key, attr_value, created_at) VALUES (?, ?, ?, ?, ?)'
      );
      for (const [k, v] of Object.entries(extractedAttrs)) {
        insAttr.run(`attr-${newProdId}-${k.slice(0, 16)}`, newProdId, k, String(v), now);
      }
    }

    recordSupplierPricesAndHistory({ productId: newProdId, sourceId, sourceName: raw.sourceName, raw, snapshot });

    db.prepare(
      `INSERT INTO product_matches (
        id, job_id, source_id, source_product_id, raw_title, raw_barcode,
        matched_product_id, action, confidence_score, layer_scores_json, decision_reason, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'auto_imported', ?, ?, ?, ?)`
    ).run(
      `pm-${now}-${Math.random().toString(36).slice(2, 7)}`,
      jobId,
      sourceId,
      raw.sourceProductId,
      raw.title,
      raw.barcode || null,
      newProdId,
      decision.confidenceScore,
      JSON.stringify(decision.layerScores),
      decision.reason,
      now
    );

    return { action: 'imported', productId: newProdId, decision };
  });
}
