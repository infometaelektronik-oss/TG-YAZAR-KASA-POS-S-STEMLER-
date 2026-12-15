import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SECTOR_DEFINITIONS,
  SYSTEM_MODULES_21,
  filterProductsForSectors,
  getCombinedCategoriesForSectors,
  getGalleryPhotosForSectors,
  getSectorDefinition,
  getStarterProductsForSector,
} from '../shared/sectorRegistry.ts';
import { setDbPathForTesting, getDb, closeDb } from './db/connection.ts';
import { initializeDatabaseSchema } from './db/schema.ts';
import { seedInitialDatabase } from './db/seed.ts';
import { createDatabaseBackup, verifyDatabaseBackup, restoreDatabaseBackup } from './db/backup.ts';
import {
  hashPassword,
  verifyPassword,
  signSessionToken,
  verifySessionToken,
  loadAuthUserById,
  hasAnyAdminUser,
} from './auth/authMiddleware.ts';
import { completeSaleTransaction } from './pos/salesService.ts';
import {
  getActiveSectorSqlFilter,
  getBusinessIntelligenceMetrics,
  getBusinessProfile,
  updateBusinessProfile,
} from './pos/businessService.ts';
import {
  getAutoPoSuggestions,
  getSmartPriceSuggestions,
} from './pos/retailExtensionsService.ts';
import { parseVoiceCheckoutCommand } from './ai/voiceCheckout.ts';
import { askBusinessAssistant } from './ai/businessAssistant.ts';
import { uploadManualProductImage, selectPrimaryProductImage } from './scraper/imageEngine.ts';

let tempDir: string;
let tempDbPath: string;
const createdUploadFiles: string[] = [];

test.before(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-platform-test-'));
  tempDbPath = path.join(tempDir, 'tg_pos_test.db');
  setDbPathForTesting(tempDbPath);
  initializeDatabaseSchema();
  seedInitialDatabase();
});

test.after(() => {
  closeDb();
  for (const f of createdUploadFiles) {
    if (fs.existsSync(f)) {
      try {
        fs.unlinkSync(f);
      } catch {
        // ignore
      }
    }
  }
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('22 sectors and 21 system modules registry integrity', () => {
  assert.equal(SECTOR_DEFINITIONS.length, 22, 'Must support all 22 retail/commercial sectors');
  assert.equal(SYSTEM_MODULES_21.length, 21, 'Must define all 21 system modules');

  const keys = new Set(SECTOR_DEFINITIONS.map((s) => s.key));
  assert.equal(keys.size, 22, 'Sector keys must be unique');

  for (const sec of SECTOR_DEFINITIONS) {
    assert.ok(sec.posCategories.includes('KARMA'), `${sec.key} must include KARMA category`);
    assert.ok(sec.starterCatalog.length >= 1, `${sec.key} must have at least 1 starter item`);
    for (const item of sec.starterCatalog) {
      assert.match(item.image, /\.(png|jpe?g)$/i, `${item.id} image must be .png or .jpg`);
    }
  }

  const pharmacy = getSectorDefinition('pharmacy_otc');
  assert.ok(pharmacy.complianceNotice && pharmacy.complianceNotice.includes('İTS'), 'Pharmacy OTC must carry compliance notice');

  const hybridCats = getCombinedCategoriesForSectors('perfumery', ['electronics']);
  assert.ok(hybridCats.includes('KADIN PARFÜM'));
  assert.ok(hybridCats.includes('TELEFON'));
});

test('Password hashing, signed session tokens, and RBAC permission loading', () => {
  assert.equal(hasAnyAdminUser(), false);

  const db = getDb();
  const { hash, salt } = hashPassword('Sifre1234!');
  assert.equal(verifyPassword('Sifre1234!', hash, salt), true);
  assert.equal(verifyPassword('YanlisSifre', hash, salt), false);

  const now = Date.now();
  db.prepare(
    `INSERT INTO users (id, business_id, branch_id, username, full_name, role, password_hash, password_salt, is_active, created_at, updated_at)
     VALUES ('usr-test-admin', 'biz-default', 'br-main', 'admin', 'Sistem Yöneticisi', 'admin', ?, ?, 1, ?, ?)`
  ).run(hash, salt, now, now);

  const cashierCred = hashPassword('1234');
  db.prepare(
    `INSERT INTO users (id, business_id, branch_id, username, full_name, role, password_hash, password_salt, is_active, created_at, updated_at)
     VALUES ('usr-test-cashier', 'biz-default', 'br-main', 'kasiyer1', 'Kasiyer Test', 'cashier', ?, ?, 1, ?, ?)`
  ).run(cashierCred.hash, cashierCred.salt, now, now);

  assert.equal(hasAnyAdminUser(), true);

  const adminUser = loadAuthUserById('usr-test-admin')!;
  const cashierUser = loadAuthUserById('usr-test-cashier')!;
  assert.equal(adminUser.permissions.canManageBackups, true);
  assert.equal(adminUser.permissions.canManageUsers, true);
  assert.equal(cashierUser.permissions.canManageBackups, false);
  assert.equal(cashierUser.permissions.canAccessSettings, false);

  const token = signSessionToken({
    userId: adminUser.id,
    businessId: adminUser.businessId,
    role: adminUser.role,
    exp: now + 60_000,
  });
  const verified = verifySessionToken(token);
  assert.equal(verified?.userId, 'usr-test-admin');
  assert.equal(verifySessionToken(`${token}tampered`), null);
});

test('Non-destructive sector switching preserves products and creates safety backup', () => {
  const db = getDb();
  const beforeCount = (db.prepare("SELECT COUNT(*) as c FROM products WHERE status = 'active'").get() as any).c;

  const updated = updateBusinessProfile(
    'biz-default',
    {
      businessName: 'TG Karma Ticaret',
      primarySector: 'perfumery',
      secondarySectors: ['electronics'],
      hybridMode: true,
      isSetupComplete: true,
      seedSectorStarterCatalog: true,
    },
    { userId: 'usr-test-admin', username: 'admin' }
  );

  assert.equal(updated.primarySector, 'perfumery');
  assert.equal(updated.hybridMode, true);

  const afterCount = (db.prepare("SELECT COUNT(*) as c FROM products WHERE status = 'active'").get() as any).c;
  assert.ok(afterCount > beforeCount, 'Starter catalog products should be merged non-destructively');

  // Original market product must still exist
  const ekmek = db.prepare("SELECT id FROM products WHERE id = 'p-ref-2'").get();
  assert.ok(ekmek, 'Existing products must never be deleted on sector switch');

  const prof = getBusinessProfile('biz-default');
  assert.equal(prof.businessName, 'TG Karma Ticaret');
  assert.deepEqual(prof.secondarySectors, ['electronics']);
});

test('Atomic sale transaction updates stock, warehouse, IMEI serial, customer balance, and deduplicates idempotently', () => {
  const db = getDb();
  const phone = db.prepare("SELECT id, stock, price FROM products WHERE id = 'p-el-1'").get() as any;
  assert.ok(phone, 'Electronics starter phone should exist');

  const now = Date.now();
  db.prepare(
    `INSERT INTO product_serials_imei (id, business_id, product_id, serial_or_imei, warranty_months, status, created_at)
     VALUES ('sn-test-1', 'biz-default', 'p-el-1', '359000111222333', 24, 'in_stock', ?)`
  ).run(now);

  const custBefore = (db.prepare("SELECT balance FROM customers WHERE id = 'c-1'").get() as any).balance;

  const saleInput = {
    businessId: 'biz-default',
    branchId: 'br-main',
    cashier: 'Sistem Yöneticisi',
    userId: 'usr-test-admin',
    customerId: 'c-1',
    idempotencyKey: 'idem-atomic-test-001',
    items: [
      {
        id: 'ci-1',
        productId: 'p-el-1',
        barcode: '8698300001018',
        serialOrImei: '359000111222333',
        name: 'Pro Max Akıllı Telefon 256 GB',
        unit: 'piece' as const,
        unitPrice: phone.price,
        quantity: 1,
        vatRate: 20 as const,
        discountPercent: 0,
        total: phone.price,
      },
    ],
    subtotal: phone.price,
    vatTotal: Number((phone.price * 0.2).toFixed(2)),
    vatBreakdown: [{ rate: 20, base: Number((phone.price / 1.2).toFixed(2)), tax: Number((phone.price - phone.price / 1.2).toFixed(2)) }],
    discountTotal: 0,
    grandTotal: phone.price,
    tendered: [{ method: 'credit' as const, amount: phone.price }],
    changeDue: 0,
  };

  const first = completeSaleTransaction(saleInput);
  assert.equal(first.deduplicated, false);

  const phoneAfter = db.prepare("SELECT stock FROM products WHERE id = 'p-el-1'").get() as any;
  assert.equal(phoneAfter.stock, Number((phone.stock - 1).toFixed(3)));

  const serialAfter = db.prepare("SELECT status, sale_id FROM product_serials_imei WHERE serial_or_imei = '359000111222333'").get() as any;
  assert.equal(serialAfter.status, 'sold');
  assert.equal(serialAfter.sale_id, first.sale.id);

  const custAfter = (db.prepare("SELECT balance FROM customers WHERE id = 'c-1'").get() as any).balance;
  assert.equal(custAfter, Number((custBefore + phone.price).toFixed(2)));

  // Second call with identical idempotencyKey must deduplicate without double-deducting stock
  const second = completeSaleTransaction(saleInput);
  assert.equal(second.deduplicated, true);
  assert.equal(second.sale.id, first.sale.id);

  const phoneAfterDup = db.prepare("SELECT stock FROM products WHERE id = 'p-el-1'").get() as any;
  assert.equal(phoneAfterDup.stock, phoneAfter.stock, 'Stock must not decrement twice on duplicate idempotencyKey');
});

test('Manual PNG magic-byte validation, primary selection locking & DB backup/restore', () => {
  // Valid 1x1 transparent PNG padded cleanly to > 64 bytes
  const validPngBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' +
    Buffer.alloc(16, 0).toString('base64');

  // Corrupt base64 pretending to be image/png (wrong magic bytes)
  const badBytesBase64 = Buffer.alloc(96, 0x41).toString('base64');
  assert.throws(
    () =>
      uploadManualProductImage({
        productId: 'p-ref-2',
        base64DataUrl: `data:image/png;base64,${badBytesBase64}`,
      }),
    /magic byte/i
  );

  const uploaded = uploadManualProductImage({
    productId: 'p-ref-2',
    base64DataUrl: `data:image/png;base64,${validPngBase64}`,
    setAsPrimary: true,
    approvedBy: 'admin',
  });
  assert.equal(uploaded.mimeType, 'image/png');
  assert.ok(uploaded.publicPath.startsWith('/assets/uploads/'));

  createdUploadFiles.push(path.resolve(process.cwd(), 'public', uploaded.publicPath.replace(/^\//, '')));

  const locked = selectPrimaryProductImage('p-ref-2', uploaded.id, 'admin');
  assert.equal(locked.ok, true);

  const imgRow = getDb()
    .prepare('SELECT user_selected_locked, is_primary FROM product_images WHERE id = ?')
    .get(uploaded.id) as any;
  assert.equal(imgRow.user_selected_locked, 1);
  assert.equal(imgRow.is_primary, 1);

  // Database backup, integrity verify, and restore
  const backup = createDatabaseBackup('platform_test');
  const verified = verifyDatabaseBackup(backup.filename);
  assert.equal(verified.valid, true);
  assert.equal(verified.integrityResult, 'ok');
  assert.ok(verified.tableCount >= 20);

  const restored = restoreDatabaseBackup(backup.filename);
  assert.equal(restored.restoredFrom, backup.filename);
});

test('SQLite-grounded AI business assistant returns real metrics without fabrication', async () => {
  const res = await askBusinessAssistant('Kritik stok ve ciro durumunu özetle', 'biz-default');
  assert.ok(res.answer.includes('TG Karma Ticaret'));
  assert.ok(res.highlights.length >= 3);
  assert.ok(res.aiEngineUsed === 'sqlite_analytics' || res.aiEngineUsed === 'gemini');
});

test('Strict sector photo isolation: non-market sectors must never expose bread, egg, or detergent market photos', () => {
  const forbiddenMarketOnlyPattern = /\/(ekmek|koy_ekmegi|pide|yumurta|deterjan|bakliyat|nohut|pirinc|mercimek|salca|sakiz|keloglan|gazoz)\./i;

  for (const sec of SECTOR_DEFINITIONS) {
    const gallery = getGalleryPhotosForSectors(sec.key);
    assert.ok(gallery.length >= 1, `${sec.key} must have at least 1 sector-specific gallery photo`);

    if (sec.key !== 'market') {
      for (const photo of gallery) {
        assert.equal(
          forbiddenMarketOnlyPattern.test(photo.url),
          false,
          `Sector ${sec.key} leaked market photo ${photo.url}`
        );
      }
      for (const item of sec.starterCatalog) {
        assert.equal(
          forbiddenMarketOnlyPattern.test(item.image),
          false,
          `Starter item ${item.id} in ${sec.key} leaked market photo ${item.image}`
        );
      }
    }
  }

  const greengrocer = getSectorDefinition('greengrocer');
  assert.equal(
    greengrocer.starterCatalog.some((item) => item.id === 'p-202' || /ekmek/i.test(item.name)),
    false,
    'Greengrocer starterCatalog must not contain bread'
  );

  const marketGallery = getGalleryPhotosForSectors('market');
  assert.ok(
    marketGallery.some((p) => p.url.includes('ekmek.png')),
    'Market sector must retain market photos'
  );
});

test('Strict sector product & category isolation across gifts and all non-food sectors', async () => {
  const nonFoodSectors = [
    'gifts',
    'electronics',
    'phone_computer',
    'clothing',
    'shoes_bags',
    'perfumery',
    'cosmetics',
    'home_living',
    'glassware',
    'hardware_diy',
    'automotive',
    'stationery',
    'furniture',
    'sports_outdoor',
    'other_retail',
  ];
  const forbiddenFoodPattern =
    /(ekmek|yumurta|turist\s*çayı|domates|salatalık|pide|peynir|zeytin|süt\s|makarna|mercimek|pirinç|bakliyat|şarküteri|besin|içecek)/i;

  for (const sectorKey of nonFoodSectors) {
    const starter = getStarterProductsForSector(sectorKey);
    assert.ok(starter.length >= 1, `${sectorKey} must have starter products`);
    for (const item of starter) {
      assert.equal(item.sectorKey, sectorKey, `Starter product ${item.id} must carry sectorKey=${sectorKey}`);
      assert.equal(
        forbiddenFoodPattern.test(`${item.name} ${item.category}`),
        false,
        `Non-food sector ${sectorKey} leaked food item/category: ${item.name} (${item.category})`
      );
    }

    const categories = getCombinedCategoriesForSectors(sectorKey, []);
    for (const cat of categories) {
      assert.equal(
        forbiddenFoodPattern.test(cat),
        false,
        `Non-food sector ${sectorKey} leaked food category: ${cat}`
      );
    }
  }

  // Switch biz-default to Hediyelik Eşya (gifts) in non-hybrid mode
  const giftsProfile = updateBusinessProfile(
    'biz-default',
    {
      businessName: 'TG Hediyelik Eşya',
      primarySector: 'gifts',
      secondarySectors: [],
      hybridMode: false,
      isSetupComplete: true,
      seedSectorStarterCatalog: true,
    },
    { userId: 'usr-test-admin', username: 'admin' }
  );
  assert.equal(giftsProfile.primarySector, 'gifts');
  assert.equal(giftsProfile.hybridMode, false);

  const db = getDb();
  // DB keeps legacy market product p-ref-2 intact (non-destructive), but active SQL filter hides it
  const rawEkmek = db.prepare("SELECT id FROM products WHERE id = 'p-ref-2'").get();
  assert.ok(rawEkmek, 'Legacy market product row remains non-destructively in DB');

  const filter = getActiveSectorSqlFilter('biz-default', 'sector_key', db);
  const visibleRows = db
    .prepare(`SELECT id, name, category_name, sector_key FROM products WHERE business_id = 'biz-default' AND status = 'active' AND ${filter.sqlClause}`)
    .all(...filter.params) as Array<{ id: string; name: string; category_name: string; sector_key: string }>;

  assert.ok(visibleRows.length >= 1, 'Gifts sector must return its own products');
  for (const row of visibleRows) {
    assert.equal(row.sector_key, 'gifts', `Unexpected sector ${row.sector_key} in gifts query`);
    assert.equal(forbiddenFoodPattern.test(`${row.name} ${row.category_name}`), false);
  }

  // Frontend strict filter must also drop untagged (undefined/empty sectorKey) legacy items in non-market mode
  const mixed = [
    { id: 'u1', name: 'Ekmek', category: 'BAKLİYAT', barcode: '1', unit: 'piece' as const, price: 10, costPrice: 7, vatRate: 1 as const, stock: 10, minStockAlert: 1, isWeighable: false },
    { id: 'm1', sectorKey: 'market', name: 'Rize Turist Çayı', category: 'BAKLİYAT', barcode: '2', unit: 'pack' as const, price: 175, costPrice: 130, vatRate: 10 as const, stock: 10, minStockAlert: 1, isWeighable: false },
    { id: 'g1', sectorKey: 'gifts', name: 'El Yapımı Seramik Vazo', category: 'DEKORATİF', barcode: '3', unit: 'piece' as const, price: 240, costPrice: 140, vatRate: 20 as const, stock: 10, minStockAlert: 1, isWeighable: false },
  ];
  const filteredForGifts = filterProductsForSectors(mixed, 'gifts', [], false);
  assert.deepEqual(filteredForGifts.map((p) => p.id), ['g1']);

  // Backend analytics, auto PO, smart pricing, and voice checkout must exclude market items when sector is gifts
  const bi = getBusinessIntelligenceMetrics('biz-default');
  assert.equal(
    bi.categoryBreakdown.some((c: any) => /^(BAKLİYAT|ŞARKÜTERİ|SEBZE|MEYVE)$/i.test(String(c.category))),
    false,
    'BI categoryBreakdown must not leak market categories in gifts sector'
  );

  const poSuggs = getAutoPoSuggestions('biz-default');
  assert.equal(
    poSuggs.some((s: any) => forbiddenFoodPattern.test(String(s.productName))),
    false,
    'Auto PO suggestions must not include food/market items in gifts sector'
  );

  const priceSuggs = getSmartPriceSuggestions('biz-default');
  assert.equal(
    priceSuggs.some((s: any) => forbiddenFoodPattern.test(String(s.productName))),
    false,
    'Smart price suggestions must not include food/market items in gifts sector'
  );

  const voiceEkmek = await parseVoiceCheckoutCommand({
    command: '2 adet ekmek ekle',
    businessId: 'biz-default',
    sectorKey: 'gifts',
  });
  assert.equal(voiceEkmek.matchedLines.length, 0, 'Voice checkout in gifts sector must not match market bread');
});

