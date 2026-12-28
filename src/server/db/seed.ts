import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, runInTransaction } from './connection.ts';
import {
  DEFAULT_SIDEBAR_ORDER,
  MARKET_CLASSIC_CATEGORIES,
  SECTOR_DEFINITIONS,
  SYSTEM_MODULES_21,
  getCombinedCategoriesForSectors,
  getSectorDefinition,
} from '../../shared/sectorRegistry.ts';
import { decodeStockCardBytes, parseStockCardCsv } from '../../shared/stockCardCsvParser.ts';
import { classifyMarketProduct } from '../../shared/marketCategoryClassifier.ts';
import { seedLicenseCatalogIntoDb } from '../licensing/licenseService.ts';

export function normalizeTurkishText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const DEFAULT_AUTOMATION_SETTINGS = {
  autoImportMinConfidence: 98,
  extraCheckMinConfidence: 85,
  autoPriceSyncEnabled: true,
  scheduledScanIntervalMin: 60,
  autoUpdateExistingStock: false,
  autoUpdatePosSalePrice: false,
  allowAutoCreateRootCategory: false,
  requireBarcodeValidation: true,
  enableGeminiAiVerification: true,
  maxConcurrentJobs: 2,
};

const ROLE_DEFAULTS = [
  {
    roleKey: 'admin',
    label: 'Sistem Yöneticisi',
    permissions: {
      canDiscountMax: 100,
      canEditPrice: true,
      canApproveRefundVoid: true,
      canManageUsers: true,
      canManageBackups: true,
      canRunScraper: true,
      canAccessSettings: true,
    },
  },
  {
    roleKey: 'branch_manager',
    label: 'Şube Müdürü',
    permissions: {
      canDiscountMax: 50,
      canEditPrice: true,
      canApproveRefundVoid: true,
      canManageUsers: false,
      canManageBackups: false,
      canRunScraper: true,
      canAccessSettings: true,
    },
  },
  {
    roleKey: 'cashier',
    label: 'Kasiyer',
    permissions: {
      canDiscountMax: 15,
      canEditPrice: false,
      canApproveRefundVoid: false,
      canManageUsers: false,
      canManageBackups: false,
      canRunScraper: false,
      canAccessSettings: false,
    },
  },
  {
    roleKey: 'warehouse',
    label: 'Depo Sorumlusu',
    permissions: {
      canDiscountMax: 0,
      canEditPrice: false,
      canApproveRefundVoid: false,
      canManageUsers: false,
      canManageBackups: false,
      canRunScraper: true,
      canAccessSettings: false,
    },
  },
  {
    roleKey: 'accounting',
    label: 'Muhasebe / Finans',
    permissions: {
      canDiscountMax: 0,
      canEditPrice: true,
      canApproveRefundVoid: true,
      canManageUsers: false,
      canManageBackups: true,
      canRunScraper: false,
      canAccessSettings: true,
    },
  },
];

export interface SeedOptions {
  businessId?: string;
  businessName?: string;
  taxNumber?: string;
  phone?: string;
  address?: string;
  primarySector?: string;
  secondarySectors?: string[];
  hybridMode?: boolean;
  theme?: 'dark' | 'light' | 'navy';
  isSetupComplete?: boolean;
  setupAnswers?: Record<string, unknown>;
  seedStarterCatalog?: boolean;
  seedSampleData?: boolean;
}

export function seedInitialDatabase(options: SeedOptions = {}): void {
  const db = getDb();
  const now = Date.now();
  const businessId = options.businessId || 'biz-default';
  const primarySector = options.primarySector || 'market';
  const secondarySectors = options.secondarySectors || [];
  const hybridMode = Boolean(options.hybridMode && secondarySectors.length > 0);
  const sectorDef = getSectorDefinition(primarySector);
  const isDefaultStore = businessId === 'biz-default';

  runInTransaction(() => {
    // 1. Seed business, main branch, and warehouse
    db.prepare(
      `INSERT OR IGNORE INTO businesses (id, name, tax_number, phone, address, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      businessId,
      options.businessName || 'TG PERAKENDE & TİCARET',
      options.taxNumber ?? (isDefaultStore ? '9876543210' : ''),
      options.phone ?? (isDefaultStore ? '0216 444 02 02' : ''),
      options.address ?? (isDefaultStore ? 'Atatürk Cad. No:45/A Kadıköy, İstanbul' : ''),
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO business_profiles (
        business_id, primary_sector, secondary_sectors_json, hybrid_mode, is_setup_complete,
        theme, enabled_modules_json, menu_order_json, hidden_menus_json, setup_answers_json, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?)`
    ).run(
      businessId,
      primarySector,
      JSON.stringify(secondarySectors),
      hybridMode ? 1 : 0,
      options.isSetupComplete ? 1 : 0,
      options.theme || 'dark',
      JSON.stringify(SYSTEM_MODULES_21.map((m) => m.id)),
      JSON.stringify(DEFAULT_SIDEBAR_ORDER),
      JSON.stringify(options.setupAnswers || {}),
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO business_sectors (id, business_id, sector_key, is_primary, custom_config_json, created_at)
       VALUES (?, ?, ?, 1, '{}', ?)`
    ).run(`bs-${businessId}-${primarySector}`, businessId, primarySector, now);

    db.prepare(
      `INSERT OR IGNORE INTO branches (id, business_id, name, code, address, phone, is_main, is_active, created_at)
       VALUES ('br-main', ?, 'Merkez Şube', 'MRK-01', ?, ?, 1, 1, ?)`
    ).run(businessId, options.address || 'Merkez', options.phone || '', now);

    db.prepare(
      `INSERT OR IGNORE INTO warehouses (id, business_id, branch_id, name, code, is_default, created_at)
       VALUES ('wh-main', ?, 'br-main', 'Merkez Ana Depo', 'DEP-01', 1, ?)`
    ).run(businessId, now);

    // 2. Seed roles matrix
    const insRole = db.prepare(
      'INSERT OR IGNORE INTO roles_permissions (role_key, label, permissions_json) VALUES (?, ?, ?)'
    );
    for (const r of ROLE_DEFAULTS) {
      insRole.run(r.roleKey, r.label, JSON.stringify(r.permissions));
    }

    // 3. Seed sector categories
    const insertCat = db.prepare(`
      INSERT OR IGNORE INTO product_categories
      (id, business_id, sector_key, name, slug, parent_id, pos_category_key, synonyms_json, is_root, is_approved, created_at)
      VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 1, 1, ?)
    `);
    const categorySynonyms: Record<string, string[]> = {
      KARMA: ['genel', 'karma', 'muhtelif'],
      SEBZE: ['sebze', 'taze sebze', 'manav sebze', 'meyve & sebze'],
      MEYVE: ['meyve', 'taze meyve', 'narenciye'],
      'MEYVE-2': ['atistirmalik', 'kuruyemis', 'biskuvi', 'cikolata', 'sakiz'],
      'YEŞİLLİK': ['yesillik', 'otlar', 'firin', 'ekmek', 'unlu mamul'],
      'BAKLİYAT': ['bakliyat', 'temel gida', 'makarna', 'pirinc', 'mercimek', 'cay', 'yag', 'seker', 'un'],
      'ŞARKÜTERİ': ['sarkuteri', 'sut', 'peynir', 'yumurta', 'kahvaltilik', 'zeytin', 'yogurt', 'tereyagi'],
      'TEMİZLİK': ['temizlik', 'deterjan', 'kagit', 'icecek', 'su', 'kola', 'gazoz', 'eczane', 'saglik'],
    };

    const categoriesToSeed = isDefaultStore
      ? MARKET_CLASSIC_CATEGORIES
      : getCombinedCategoriesForSectors(primarySector, secondarySectors);

    for (const catKey of categoriesToSeed) {
      const slug = `${normalizeTurkishText(primarySector)}-${normalizeTurkishText(catKey).replace(/\s+/g, '-')}`;
      insertCat.run(
        isDefaultStore ? `cat-${normalizeTurkishText(catKey).replace(/\s+/g, '-')}` : `cat-${slug}`,
        businessId,
        primarySector,
        catKey,
        isDefaultStore ? normalizeTurkishText(catKey).replace(/\s+/g, '-') : slug,
        catKey,
        JSON.stringify(categorySynonyms[catKey] || []),
        now
      );
    }

    // 4. Seed starter products for selected sector(s) (transparent PNG)
    if (options.seedStarterCatalog !== false) {
      const insertProd = db.prepare(`
        INSERT OR IGNORE INTO products (
          id, business_id, sector_key, barcode, plu_code, name, normalized_name, brand, category_name, unit,
          package_count, price, cost_price, vat_rate, stock, min_stock_alert, is_weighable, has_serial_imei, has_lot_tracking,
          attributes_json, favorite, emoji, image, status, confidence_score, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, ?, 'active', 100, ?, ?)
      `);
      const insertBarcode = db.prepare(`
        INSERT OR IGNORE INTO product_barcodes
        (id, product_id, barcode, barcode_type, is_primary, is_verified, created_at)
        VALUES (?, ?, ?, 'EAN13', 1, 1, ?)
      `);
      const insertImg = db.prepare(`
        INSERT OR IGNORE INTO product_images
        (id, product_id, image_url, local_path, sha256_hash, mime_type, license_type, license_verified, match_confidence, verification_status, is_primary, status, created_at)
        VALUES (?, ?, ?, ?, ?, 'image/png', 'local_pos_asset', 1, 100, 'approved', 1, 'active', ?)
      `);
      const insertWhStock = db.prepare(`
        INSERT OR IGNORE INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at)
        VALUES ('wh-main', ?, ?, ?)
      `);

      const sectorsToSeed = isDefaultStore
        ? [SECTOR_DEFINITIONS[0].key]
        : [primarySector, ...secondarySectors];

      for (const sKey of sectorsToSeed) {
        const def = getSectorDefinition(sKey);
        for (const p of def.starterCatalog) {
          insertProd.run(
            p.id,
            businessId,
            sKey,
            p.barcode,
            p.pluCode || null,
            p.name,
            normalizeTurkishText(p.name),
            p.brand || null,
            p.category,
            p.unit,
            p.price,
            p.costPrice,
            p.vatRate,
            p.stock,
            p.minStockAlert,
            p.isWeighable ? 1 : 0,
            p.hasSerialImei ? 1 : 0,
            p.hasLotTracking ? 1 : 0,
            JSON.stringify(p.attributes || {}),
            p.image,
            now,
            now
          );
          insertBarcode.run(`bc-${p.id}`, p.id, p.barcode, now);
          const hash = crypto.createHash('sha256').update(p.image).digest('hex');
          insertImg.run(`img-${p.id}`, p.id, p.image, p.image, hash, now);
          insertWhStock.run(p.id, p.stock, now);
        }
      }
    }

    // 5. Migrate any legacy .svg or .jpg local product image paths to transparent .png photos
    if (isDefaultStore) {
      db.prepare(`
        UPDATE products
        SET image = REPLACE(REPLACE(image, '.svg', '.png'), '.jpg', '.png'), updated_at = ?
        WHERE image LIKE '/assets/products/%.svg' OR image LIKE '/assets/products/%.jpg'
      `).run(now);
      db.prepare(`
        UPDATE product_images
        SET image_url = REPLACE(REPLACE(image_url, '.svg', '.png'), '.jpg', '.png'),
            local_path = REPLACE(REPLACE(local_path, '.svg', '.png'), '.jpg', '.png'),
            mime_type = 'image/png'
        WHERE image_url LIKE '/assets/products/%.svg' OR image_url LIKE '/assets/products/%.jpg'
      `).run();

      for (const p of sectorDef.starterCatalog) {
        db.prepare(`UPDATE products SET image = ?, emoji = NULL WHERE id = ? AND (image IS NULL OR image = '')`).run(
          p.image,
          p.id
        );
      }
    }

    // 6. Seed default sample customers & suppliers only for default demo store
    if (options.seedSampleData !== false && isDefaultStore) {
      const custCnt = (db.prepare('SELECT COUNT(*) as c FROM customers').get() as { c: number }).c;
      if (custCnt === 0) {
        const insCust = db.prepare(`
          INSERT INTO customers (id, business_id, name, phone, address, balance, credit_limit, loyalty_points, notes, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insCust.run('c-1', businessId, 'Ahmet Yılmaz', '0532 111 22 33', 'Dumlupınar Mah. Barış Sok. No:4', 345.0, 2500.0, 140, 'Haftalık cari ödeme', now, now);
        insCust.run('c-2', businessId, 'Fatma Kaya', '0542 222 33 44', 'Atatürk Cad. Güneş Apt. No:12', 0.0, 1500.0, 85, 'Düzenli müşteri', now, now);
        insCust.run('c-3', businessId, 'Mehmet Demir - Demir İnşaat', '0555 444 55 66', 'Sanayi Sitesi B Blok No:8', 850.0, 5000.0, 320, 'Kurumsal cari hesap', now, now);
      }

      const supCnt = (db.prepare('SELECT COUNT(*) as c FROM suppliers').get() as { c: number }).c;
      if (supCnt === 0) {
        const insSup = db.prepare(`
          INSERT INTO suppliers (id, business_id, name, contact_name, phone, email, tax_number, balance, notes, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `);
        insSup.run('sup-1', businessId, 'Anadolu Toptan Gıda A.Ş.', 'Kemal Aydın', '0212 555 01 10', 'siparis@anadolutoptan.example', '1234567890', 12450, 'Salı-Cuma sevkiyat', now);
        insSup.run('sup-2', businessId, 'Marmara Kozmetik & Parfüm Dağıtım', 'Selin Öztürk', '0216 555 02 20', 'tedarik@marmarakozmetik.example', '2345678901', 0, 'Orijinal seri kataloğu', now);
        insSup.run('sup-3', 'biz-default', 'TeknoBilişim İthalat Ltd.', 'Murat Çelik', '0212 555 03 30', 'b2b@teknobilisim.example', '3456789012', 0, 'IMEI/Garantili dağıtım', now);
      }

      const campCnt = (db.prepare('SELECT COUNT(*) as c FROM campaigns').get() as { c: number }).c;
      if (campCnt === 0) {
        db.prepare(`
          INSERT INTO campaigns (id, business_id, name, campaign_type, target_category, discount_percent, min_margin_percent, is_active, created_at)
          VALUES ('cmp-1', ?, 'Temel Gıda Hafta Sonu %5 İndirim', 'category_discount', 'BAKLİYAT', 5, 12, 1, ?)
        `).run(businessId, now);
      }
    }

    // 7. Seed modular permitted product sources scoped to this business
    const insertSrc = db.prepare(`
      INSERT OR IGNORE INTO product_sources (
        id, business_id, sector_key, name, base_url, source_type, adapter_kind, source_door, rate_limit_rpm, timeout_ms,
        retry_limit, permission_status, is_active, robots_respected, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 2, ?, 1, 1, ?, ?)
    `);
    const srcCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM product_sources WHERE business_id = ?').get(businessId) as {
        cnt: number;
      }
    ).cnt;
    if (srcCount === 0) {
      const defaultSources: [string, string, string, string, string, string, string, number, number, string][] = [
        ['src-openfood-api', 'market', 'Open Food Facts Türkiye (Açık API)', 'https://world.openfoodfacts.org/api/v2/search?countries_tags_en=turkey&page_size=24', 'feed_service', 'rest_json', 'sector_catalog', 20, 9000, 'permitted'],
        ['src-toptan-xml', 'market', 'Anadolu Toptan Gıda XML Beslemesi', 'https://feeds.local-catalog/anadolu-toptan.xml', 'wholesaler', 'xml', 'sector_catalog', 60, 5000, 'partner_feed'],
        ['src-market-csv', 'market', 'Bölgesel Market Tedarik CSV Akışı', 'https://feeds.local-catalog/bolgesel-market.csv', 'local_market', 'csv', 'sector_catalog', 60, 5000, 'partner_feed'],
        ['src-ureti-json', 'market', 'Üretici & Distribütör JSON Katalogu', 'https://feeds.local-catalog/distributor-katalog.json', 'manufacturer', 'json_feed', 'sector_catalog', 45, 5000, 'partner_feed'],
        ['src-ecomm-schema', 'market', 'İzinli Süpermarket Web Vitrin (Schema.org)', 'https://feeds.local-catalog/supermarket-schema.html', 'supermarket_web', 'schema_html', 'sector_catalog', 25, 6000, 'permitted'],
        ['src-gql-hal', 'market', 'Hal & Manav Toptan GraphQL Servisi', 'https://feeds.local-catalog/manav-graphql', 'wholesaler', 'graphql', 'sector_catalog', 30, 5000, 'partner_feed'],
        ['src-parfum-json', 'perfumery', 'Parfüm & Kozmetik Distribütör JSON Katalogu', 'https://feeds.local-catalog/perfumery-katalog.json', 'manufacturer', 'json_feed', 'sector_catalog', 40, 5000, 'partner_feed'],
        ['src-elektronik-json', 'electronics', 'Elektronik & Teknoloji Yetkili Katalog', 'https://feeds.local-catalog/electronics-katalog.json', 'manufacturer', 'json_feed', 'sector_catalog', 40, 5000, 'partner_feed'],
        ['src-tekstil-csv', 'clothing', 'Giyim & Tekstil Sezon Beslemesi (CSV)', 'https://feeds.local-catalog/clothing-sezon.csv', 'wholesaler', 'csv', 'sector_catalog', 40, 5000, 'partner_feed'],
        ['src-pet-json', 'pet_shop', 'Pet Shop & Hırdavat Tedarik JSON', 'https://feeds.local-catalog/multisector-pet-diy.json', 'wholesaler', 'json_feed', 'sector_catalog', 40, 5000, 'partner_feed'],
      ];
      for (const s of defaultSources) {
        insertSrc.run(s[0], businessId, s[1], s[2], s[3], s[4], s[5], s[6], s[7], s[8], s[9], now, now);
      }
    }

    // Door 1 Dedicated Turkish Chain Market Adapters (idempotent for both new & existing DBs)
    const door1Chains: [string, string, string, string][] = [
      ['src-chain-bim', 'BİM Aktüel & Mağaza Kataloğu (Kapı 1)', 'https://feeds.local-catalog/chains/bim.json', 'json_feed'],
      ['src-chain-sok', 'ŞOK Marketler Adaptörü (Kapı 1)', 'https://feeds.local-catalog/chains/sok.json', 'json_feed'],
      ['src-chain-file', 'File Market Adaptörü (Kapı 1)', 'https://feeds.local-catalog/chains/file.json', 'json_feed'],
      ['src-chain-a101', 'A101 Kapıda & Ekstra Adaptörü (Kapı 1)', 'https://feeds.local-catalog/chains/a101.json', 'json_feed'],
    ];
    for (const c of door1Chains) {
      insertSrc.run(c[0], businessId, 'market', c[1], c[2], 'market_chain', c[3], 'chain_market', 30, 6000, 'partner_feed', now, now);
    }

    // 8. Seed automation & hardware defaults
    const autoRow = db.prepare("SELECT key FROM automation_settings WHERE key = 'global'").get();
    if (!autoRow) {
      db.prepare('INSERT INTO automation_settings (key, value_json, updated_at) VALUES (?, ?, ?)').run(
        'global',
        JSON.stringify(DEFAULT_AUTOMATION_SETTINGS),
        now
      );
    }

    const hwRow = db.prepare("SELECT key FROM hardware_configs WHERE key = 'scale'").get();
    if (!hwRow) {
      db.prepare('INSERT INTO hardware_configs (key, config_json, updated_at) VALUES (?, ?, ?)').run(
        'scale',
        JSON.stringify({
          connectionType: 'simulator',
          port: 'COM1',
          baudRate: 9600,
          dataBits: 8,
          stopBits: 1,
          parity: 'none',
          protocol: 'CAS',
          ipAddress: '192.168.1.50',
          tcpPort: 4001,
          pollIntervalMs: 700,
          unit: 'kg',
        }),
        now
      );
      db.prepare('INSERT INTO hardware_configs (key, config_json, updated_at) VALUES (?, ?, ?)').run(
        'printer',
        JSON.stringify({
          connectionType: 'browser_print',
          ipAddress: '192.168.1.100',
          tcpPort: 9100,
          usbVendorId: '',
          serialPort: 'COM3',
          baudRate: 9600,
          paperWidth: 80,
        }),
        now
      );
    }

    // 9. Seed official license key hash catalog & enforce login+license lock policy
    seedLicenseCatalogIntoDb(db);
    db.prepare(
      `INSERT OR IGNORE INTO automation_settings (key, value_json, updated_at)
       VALUES ('local_security', ?, ?)`
    ).run(JSON.stringify({ requireLoginOnStartup: true }), now);

    // 10. Idempotent auto-import of user-supplied market stock card CSV (1,440 products)
    // Protects against container/volume resets when data/ is ignored in git.
    if (isDefaultStore && options.seedStarterCatalog !== false && process.env.TG_SKIP_CSV_SEED !== '1') {
      const existingStk = (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM products WHERE business_id = ? AND sector_key = 'market' AND id LIKE 'stk-%'"
          )
          .get(businessId) as { c: number }
      ).c;

      if (existingStk === 0) {
        const appRoot = process.env.TG_POS_APP_ROOT;
        const candidatePaths = [
          ...(appRoot
            ? [
                path.resolve(appRoot, 'public/assets/aistudio/stok_kart_ed8f9a59.csv'),
                path.resolve(appRoot, 'dist/assets/aistudio/stok_kart_ed8f9a59.csv'),
              ]
            : []),
          path.resolve(process.cwd(), 'public/assets/aistudio/stok_kart_ed8f9a59.csv'),
          path.resolve(process.cwd(), 'dist/assets/aistudio/stok_kart_ed8f9a59.csv'),
        ];
        const csvPath = candidatePaths.find((p) => fs.existsSync(p));
        if (csvPath) {
          try {
            const rawBytes = fs.readFileSync(csvPath);
            const { text, encoding } = decodeStockCardBytes(rawBytes);
            const parsed = parseStockCardCsv(text, 'market', encoding);
            const insertStkProd = db.prepare(`
              INSERT OR IGNORE INTO products (
                id, business_id, sector_key, barcode, plu_code, manufacturer_code, name, normalized_name,
                brand, category_name, unit, package_count, price, cost_price, vat_rate, stock, min_stock_alert,
                is_weighable, has_serial_imei, has_lot_tracking, attributes_json, favorite, emoji, image,
                status, confidence_score, created_at, updated_at
              ) VALUES (?, ?, 'market', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, NULL, NULL, 'active', 100, ?, ?)
            `);
            const insertStkBc = db.prepare(`
              INSERT OR IGNORE INTO product_barcodes
              (id, product_id, barcode, barcode_type, is_primary, is_verified, created_at)
              VALUES (?, ?, ?, 'EAN13', 1, 1, ?)
            `);
            const insertStkWh = db.prepare(`
              INSERT OR IGNORE INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at)
              VALUES ('wh-main', ?, ?, ?)
            `);
            for (const p of parsed.products) {
              const catName =
                p.category && p.category.toUpperCase() !== 'GENEL'
                  ? p.category
                  : classifyMarketProduct(p.name, p.brand, p.category);
              const attrs = {
                ...(p.attributes || {}),
                source: 'stock_card_import',
                priorityLocked: '1',
              };
              const res = insertStkProd.run(
                p.id,
                businessId,
                p.barcode,
                p.pluCode || null,
                p.manufacturerCode || null,
                p.name,
                normalizeTurkishText(p.name),
                p.brand || null,
                catName,
                p.unit,
                p.price,
                p.costPrice,
                p.vatRate,
                p.stock,
                p.minStockAlert,
                p.isWeighable ? 1 : 0,
                JSON.stringify(attrs),
                now,
                now
              );
              if (res.changes > 0) {
                insertStkBc.run(`bc-${p.id}`, p.id, p.barcode, now);
                insertStkWh.run(p.id, p.stock, now);
              }
            }
          } catch (err) {
            console.warn('[seed] Stok kart CSV otomatik içe aktarma uyarısı:', err);
          }
        }
      }
    }

    // 11. Idempotent application of barcode-verified brands & original product photos
    // (from Open Food Facts / Open Beauty Facts / Open Products Facts ODbL catalogs)
    if (isDefaultStore && options.seedStarterCatalog !== false) {
      const appRoot = process.env.TG_POS_APP_ROOT;
      const enrichCandidates = [
        ...(appRoot
          ? [
              path.resolve(appRoot, 'public/assets/aistudio/product_enrichment.json'),
              path.resolve(appRoot, 'dist/assets/aistudio/product_enrichment.json'),
            ]
          : []),
        path.resolve(process.cwd(), 'public/assets/aistudio/product_enrichment.json'),
        path.resolve(process.cwd(), 'dist/assets/aistudio/product_enrichment.json'),
      ];
      const enrichPath = enrichCandidates.find((p) => fs.existsSync(p));
      if (enrichPath) {
        try {
          const enrichRaw = fs.readFileSync(enrichPath, 'utf8');
          const enrichMap = JSON.parse(enrichRaw) as Record<
            string,
            { brand?: string; image?: string; source?: string }
          >;
          const missingRows = db
            .prepare(
              `SELECT id, barcode, brand, image FROM products
               WHERE business_id = ? AND sector_key = 'market'
                 AND (image IS NULL OR image = '' OR brand IS NULL OR brand = '')`
            )
            .all(businessId) as { id: string; barcode: string | null; brand: string | null; image: string | null }[];

          const updBrand = db.prepare(
            `UPDATE products SET brand = ?, updated_at = ? WHERE id = ? AND (brand IS NULL OR brand = '')`
          );
          const updImage = db.prepare(
            `UPDATE products SET image = ?, emoji = NULL, updated_at = ? WHERE id = ? AND (image IS NULL OR image = '')`
          );
          const updBoth = db.prepare(
            `UPDATE products SET brand = COALESCE(NULLIF(brand, ''), ?), image = COALESCE(NULLIF(image, ''), ?), emoji = NULL, updated_at = ? WHERE id = ?`
          );
          const insEnrichImg = db.prepare(
            `INSERT OR IGNORE INTO product_images (
              id, product_id, image_url, local_path, sha256_hash, mime_type,
              license_type, source_domain, acquired_at, license_verified, match_confidence,
              verification_status, is_primary, status, created_at
            ) VALUES (?, ?, ?, NULL, ?, 'image/jpeg', ?, ?, ?, 1, 99, 'approved', 1, 'active', ?)`
          );
          const hasLockedImg = db.prepare(
            `SELECT 1 FROM product_images WHERE product_id = ? AND user_selected_locked = 1 LIMIT 1`
          );

          for (const row of missingRows) {
            const bc = String(row.barcode || '').trim();
            if (!bc) continue;
            const entry = enrichMap[bc];
            if (!entry) continue;

            const needBrand = !row.brand && Boolean(entry.brand);
            const needImage = !row.image && Boolean(entry.image) && !hasLockedImg.get(row.id);

            if (needBrand && needImage && entry.brand && entry.image) {
              updBoth.run(entry.brand, entry.image, now, row.id);
            } else if (needBrand && entry.brand) {
              updBrand.run(entry.brand, now, row.id);
            } else if (needImage && entry.image) {
              updImage.run(entry.image, now, row.id);
            }

            if (needImage && entry.image) {
              const hash = crypto.createHash('sha256').update(entry.image).digest('hex');
              const domain = entry.source === 'openbeautyfacts'
                ? 'world.openbeautyfacts.org'
                : entry.source === 'openproductsfacts'
                ? 'world.openproductsfacts.org'
                : 'world.openfoodfacts.org';
              const license = entry.source === 'openbeautyfacts'
                ? 'open_beauty_facts_odbl'
                : entry.source === 'openproductsfacts'
                ? 'open_products_facts_odbl'
                : 'open_food_facts_odbl';
              insEnrichImg.run(`img-enr-${row.id}`, row.id, entry.image, hash, license, domain, now, now);
            }
          }
        } catch (err) {
          console.warn('[seed] Ürün marka/fotoğraf zenginleştirme uyarısı:', err);
        }
      }
    }
  });
}
