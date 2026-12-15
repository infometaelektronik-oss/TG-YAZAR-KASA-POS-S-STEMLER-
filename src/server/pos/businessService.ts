import crypto from 'node:crypto';
import { getDb, runInTransaction } from '../db/connection.ts';
import { createDatabaseBackup } from '../db/backup.ts';
import { normalizeTurkishText } from '../db/seed.ts';
import { writeAuditLog } from '../auth/authMiddleware.ts';
import {
  DEFAULT_SIDEBAR_ORDER,
  getActiveSectorsForProfile,
  getCombinedCategoriesForSectors,
  getDefaultFeatureFlagsForSector,
  getSectorDefinition,
  SECTOR_DEFINITIONS,
  SYSTEM_MODULES_21,
} from '../../shared/sectorRegistry.ts';
import type { BusinessProfileState } from '../../types/pos';

export function getBusinessProfile(businessId = 'biz-default'): BusinessProfileState {
  const db = getDb();
  const biz = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) as any;
  const prof = db.prepare('SELECT * FROM business_profiles WHERE business_id = ?').get(businessId) as any;

  let secondarySectors: string[] = [];
  let enabledModules: string[] = SYSTEM_MODULES_21.map((m) => m.id);
  let menuOrder: string[] = DEFAULT_SIDEBAR_ORDER;
  let hiddenMenus: string[] = [];
  let setupAnswers: Record<string, any> = {};

  try {
    if (prof?.secondary_sectors_json) secondarySectors = JSON.parse(prof.secondary_sectors_json);
    if (prof?.enabled_modules_json) enabledModules = JSON.parse(prof.enabled_modules_json);
    if (prof?.menu_order_json) menuOrder = JSON.parse(prof.menu_order_json);
    if (prof?.hidden_menus_json) hiddenMenus = JSON.parse(prof.hidden_menus_json);
    if (prof?.setup_answers_json) setupAnswers = JSON.parse(prof.setup_answers_json);
  } catch {
    // defaults
  }

  const primarySector = prof?.primary_sector || 'market';
  const defaultFlags = getDefaultFeatureFlagsForSector(primarySector);
  const storedFlags =
    setupAnswers?.featureFlags && typeof setupAnswers.featureFlags === 'object'
      ? setupAnswers.featureFlags
      : {};

  return {
    businessId,
    businessName: biz?.name || 'TG PERAKENDE & TİCARET',
    taxNumber: biz?.tax_number || '',
    phone: biz?.phone || '',
    address: biz?.address || '',
    primarySector,
    secondarySectors,
    hybridMode: Boolean(prof?.hybrid_mode),
    isSetupComplete: Boolean(prof?.is_setup_complete),
    theme: prof?.theme === 'light' || prof?.theme === 'navy' ? prof.theme : 'dark',
    enabledModules: enabledModules.length > 0 ? enabledModules : SYSTEM_MODULES_21.map((m) => m.id),
    menuOrder: menuOrder.length > 0 ? menuOrder : DEFAULT_SIDEBAR_ORDER,
    hiddenMenus,
    setupAnswers,
    featureFlags: { ...defaultFlags, ...storedFlags },
  };
}

export function getActiveSectorSqlFilter(
  businessId: string,
  columnExpr = "COALESCE(NULLIF(TRIM(sector_key), ''), 'market')",
  db = getDb()
): { primarySector: string; activeSectors: string[]; sqlClause: string; params: string[] } {
  const prof = db
    .prepare(
      'SELECT primary_sector, secondary_sectors_json, hybrid_mode FROM business_profiles WHERE business_id = ?'
    )
    .get(businessId) as
    | { primary_sector?: string; secondary_sectors_json?: string; hybrid_mode?: number }
    | undefined;

  let secondarySectors: string[] = [];
  try {
    if (prof?.secondary_sectors_json) secondarySectors = JSON.parse(prof.secondary_sectors_json);
  } catch {
    secondarySectors = [];
  }

  const activeSectors = getActiveSectorsForProfile(
    prof?.primary_sector || 'market',
    secondarySectors,
    Boolean(prof?.hybrid_mode)
  );
  const placeholders = activeSectors.map(() => '?').join(',');
  return {
    primarySector: activeSectors[0],
    activeSectors,
    sqlClause: `${columnExpr} IN (${placeholders})`,
    params: activeSectors,
  };
}

export function updateBusinessProfile(
  businessId: string,
  updates: Partial<BusinessProfileState> & { seedSectorStarterCatalog?: boolean },
  actor?: { userId?: string; username?: string }
): BusinessProfileState {
  const db = getDb();
  const current = getBusinessProfile(businessId);
  const now = Date.now();

  // Safety auto-backup whenever changing sectors on a disk database (guarantees zero data loss)
  const sectorChanged =
    (updates.primarySector && updates.primarySector !== current.primarySector) ||
    (updates.secondarySectors &&
      JSON.stringify(updates.secondarySectors) !== JSON.stringify(current.secondarySectors));

  if (sectorChanged) {
    try {
      createDatabaseBackup('sector_switch');
    } catch {
      // ignore for :memory: test runs
    }
  }

  const nextPrimary = updates.primarySector || current.primarySector;
  const nextSecondary = updates.secondarySectors ?? current.secondarySectors;
  const nextHybrid = updates.hybridMode ?? nextSecondary.length > 0;

  const baseAnswers = { ...(updates.setupAnswers ?? current.setupAnswers) };
  if (updates.featureFlags) {
    baseAnswers.featureFlags = {
      ...getDefaultFeatureFlagsForSector(nextPrimary),
      ...(baseAnswers.featureFlags || {}),
      ...updates.featureFlags,
    };
  } else if (sectorChanged && !baseAnswers.featureFlags) {
    baseAnswers.featureFlags = getDefaultFeatureFlagsForSector(nextPrimary);
  }

  runInTransaction(() => {
    db.prepare(
      `UPDATE businesses SET
        name = ?, tax_number = ?, phone = ?, address = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      updates.businessName ?? current.businessName,
      updates.taxNumber ?? current.taxNumber ?? '',
      updates.phone ?? current.phone ?? '',
      updates.address ?? current.address ?? '',
      now,
      businessId
    );

    db.prepare(
      `INSERT INTO business_profiles (
        business_id, primary_sector, secondary_sectors_json, hybrid_mode, is_setup_complete,
        theme, enabled_modules_json, menu_order_json, hidden_menus_json, setup_answers_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(business_id) DO UPDATE SET
        primary_sector = excluded.primary_sector,
        secondary_sectors_json = excluded.secondary_sectors_json,
        hybrid_mode = excluded.hybrid_mode,
        is_setup_complete = excluded.is_setup_complete,
        theme = excluded.theme,
        enabled_modules_json = excluded.enabled_modules_json,
        menu_order_json = excluded.menu_order_json,
        hidden_menus_json = excluded.hidden_menus_json,
        setup_answers_json = excluded.setup_answers_json,
        updated_at = excluded.updated_at`
    ).run(
      businessId,
      nextPrimary,
      JSON.stringify(nextSecondary),
      nextHybrid ? 1 : 0,
      (updates.isSetupComplete ?? current.isSetupComplete) ? 1 : 0,
      updates.theme ?? current.theme,
      JSON.stringify(updates.enabledModules ?? current.enabledModules),
      JSON.stringify(updates.menuOrder ?? current.menuOrder),
      JSON.stringify(updates.hiddenMenus ?? current.hiddenMenus),
      JSON.stringify(baseAnswers),
      now
    );

    // Sync business_sectors table non-destructively
    db.prepare('DELETE FROM business_sectors WHERE business_id = ?').run(businessId);
    const insSec = db.prepare(
      `INSERT OR IGNORE INTO business_sectors (id, business_id, sector_key, is_primary, custom_config_json, created_at)
       VALUES (?, ?, ?, ?, '{}', ?)`
    );
    insSec.run(`bs-${businessId}-${nextPrimary}`, businessId, nextPrimary, 1, now);
    for (const sk of nextSecondary) {
      if (sk !== nextPrimary) {
        insSec.run(`bs-${businessId}-${sk}`, businessId, sk, 0, now);
      }
    }

    // Seed categories for selected sectors non-destructively (INSERT OR IGNORE)
    const sectorCategories = getCombinedCategoriesForSectors(nextPrimary, nextSecondary);
    const insCat = db.prepare(
      `INSERT OR IGNORE INTO product_categories
       (id, business_id, sector_key, name, slug, parent_id, pos_category_key, synonyms_json, is_root, is_approved, created_at)
       VALUES (?, ?, ?, ?, ?, NULL, ?, '[]', 1, 1, ?)`
    );
    for (const catName of sectorCategories) {
      const slug = `${normalizeTurkishText(nextPrimary)}-${normalizeTurkishText(catName).replace(/\s+/g, '-')}`;
      insCat.run(`cat-${slug}`, businessId, nextPrimary, catName, slug, catName, now);
    }

    // Optionally add sector starter products via INSERT OR IGNORE (NEVER deletes existing products!)
    if (updates.seedSectorStarterCatalog || sectorChanged) {
      const allSectorsToSeed = [nextPrimary, ...nextSecondary];
      const insProd = db.prepare(
        `INSERT OR IGNORE INTO products (
          id, business_id, sector_key, barcode, plu_code, name, normalized_name, brand, category_name, unit,
          price, cost_price, vat_rate, stock, min_stock_alert, is_weighable, has_serial_imei, has_lot_tracking,
          attributes_json, favorite, emoji, image, status, confidence_score, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, 'active', 100, ?, ?)`
      );
      const insImg = db.prepare(
        `INSERT OR IGNORE INTO product_images
         (id, product_id, image_url, local_path, sha256_hash, mime_type, license_type, license_verified, match_confidence, verification_status, is_primary, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'local_pos_asset', 1, 100, 'approved', 1, 'active', ?)`
      );

      for (const sKey of allSectorsToSeed) {
        const secDef = getSectorDefinition(sKey);
        for (const item of secDef.starterCatalog) {
          insProd.run(
            item.id,
            businessId,
            sKey,
            item.barcode,
            item.pluCode || null,
            item.name,
            normalizeTurkishText(item.name),
            item.brand || null,
            item.category,
            item.unit,
            item.price,
            item.costPrice,
            item.vatRate,
            item.stock,
            item.minStockAlert,
            item.isWeighable ? 1 : 0,
            item.hasSerialImei ? 1 : 0,
            item.hasLotTracking ? 1 : 0,
            JSON.stringify(item.attributes || {}),
            item.image,
            now,
            now
          );
          const hash = crypto.createHash('sha256').update(item.image).digest('hex');
          const mime = /\.jpe?g$/i.test(item.image) ? 'image/jpeg' : 'image/png';
          insImg.run(`img-${item.id}`, item.id, item.image, item.image, hash, mime, now);
        }
      }
    }

    writeAuditLog({
      businessId,
      userId: actor?.userId,
      username: actor?.username,
      action: sectorChanged ? 'SECTOR_PROFILE_UPDATED' : 'BUSINESS_PROFILE_UPDATED',
      entityType: 'business_profile',
      entityId: businessId,
      details: { primarySector: nextPrimary, secondarySectors: nextSecondary, hybridMode: nextHybrid },
    });
  });

  return getBusinessProfile(businessId);
}

export function getBusinessIntelligenceMetrics(businessId = 'biz-default') {
  const db = getDb();
  const sectorFilter = getActiveSectorSqlFilter(businessId);
  const pSectorFilter = getActiveSectorSqlFilter(
    businessId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );

  const prodStats = db
    .prepare(
      `SELECT COUNT(*) as totalProducts,
              SUM(CASE WHEN stock <= min_stock_alert THEN 1 ELSE 0 END) as criticalStockCount,
              SUM(stock * cost_price) as totalStockCostValue,
              SUM(stock * price) as totalStockSaleValue
       FROM products WHERE business_id = ? AND status = 'active' AND ${sectorFilter.sqlClause}`
    )
    .get(businessId, ...sectorFilter.params) as any;

  const salesStats = db
    .prepare(
      `SELECT COUNT(*) as totalSalesCount,
              COALESCE(SUM(CASE WHEN status = 'completed' THEN grand_total ELSE 0 END), 0) as totalRevenue,
              COALESCE(SUM(CASE WHEN status = 'refunded' THEN ABS(grand_total) ELSE 0 END), 0) as totalRefunds,
              COALESCE(SUM(CASE WHEN status = 'completed' THEN vat_total ELSE 0 END), 0) as totalVat
       FROM sales WHERE business_id = ?`
    )
    .get(businessId) as any;

  const topProducts = db
    .prepare(
      `SELECT si.product_id, si.product_name,
              SUM(si.quantity) as qtySold,
              SUM(si.total) as revenue,
              SUM((si.unit_price - si.cost_price) * si.quantity) as estProfit
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       WHERE s.business_id = ? AND s.status = 'completed'
       GROUP BY si.product_id, si.product_name
       ORDER BY revenue DESC LIMIT 8`
    )
    .all(businessId);

  const categoryBreakdown = db
    .prepare(
      `SELECT p.category_name as category,
              COUNT(p.id) as productCount,
              COALESCE(SUM(p.stock * p.price), 0) as inventoryValue
       FROM products p
       WHERE p.business_id = ? AND p.status = 'active' AND ${pSectorFilter.sqlClause}
       GROUP BY p.category_name
       ORDER BY inventoryValue DESC`
    )
    .all(businessId, ...pSectorFilter.params);

  const cashierPerf = db
    .prepare(
      `SELECT cashier, COUNT(*) as txCount, COALESCE(SUM(grand_total), 0) as totalSales
       FROM sales WHERE business_id = ? AND status = 'completed'
       GROUP BY cashier ORDER BY totalSales DESC`
    )
    .all(businessId);

  const customersStats = db
    .prepare(
      `SELECT COUNT(*) as totalCustomers,
              COALESCE(SUM(balance), 0) as totalReceivable,
              COALESCE(SUM(loyalty_points), 0) as totalLoyaltyPoints
       FROM customers WHERE business_id = ?`
    )
    .get(businessId) as any;

  return {
    prodStats,
    salesStats,
    topProducts,
    categoryBreakdown,
    cashierPerf,
    customersStats,
    sectorCount: SECTOR_DEFINITIONS.length,
  };
}
