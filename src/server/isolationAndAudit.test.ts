import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDb, getDb, runWithTenantContext } from './db/connection.ts';
import { initializeDatabaseSchema } from './db/schema.ts';
import { getActiveSectorSqlFilter, updateBusinessProfile } from './pos/businessService.ts';
import { provisionIsolatedTenant } from './security/tenantManager.ts';
import { compareSemver, checkForUpdates } from './desktop/updateManager.ts';
import { executeRemoteRepairAction } from './licensing/remoteControlService.ts';

function setupTempDataDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-audit-'));
  process.env.TG_POS_DATA_DIR = dir;
  process.env.TG_POS_DB_PATH = path.join(dir, 'main.sqlite');
  closeDb();
  initializeDatabaseSchema();
  return dir;
}

test('SQLite integrity, multi-business & multi-sector isolation (market vs restaurant), remote actions, and update sanitization', async () => {
  const tmpDir = setupTempDataDir();
  try {
    const mainDb = getDb();
    const integrityRow = mainDb.prepare('PRAGMA integrity_check').get() as Record<string, any>;
    assert.equal(String(Object.values(integrityRow)[0]).toLowerCase(), 'ok', 'Ana SQLite bütünlüğü ok olmalı');

    // 1. Sector-level isolation inside default DB (market vs restaurant/food)
    const now = Date.now();
    const runTag = `${now}-${Math.random().toString(36).slice(2, 6)}`;
    const mktId = `p-mkt-${runTag}`;
    const foodId = `p-food-${runTag}`;
    mainDb.prepare(
      `INSERT INTO products (id, business_id, sector_key, barcode, name, normalized_name, category_name, unit, price, stock, status, created_at, updated_at)
       VALUES (?, 'biz-default', ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run(mktId, 'market', '8690000000011', 'Süt 1L', 'sut 1l', 'Süt Ürünleri', 'piece', 42.5, 50, now, now);

    mainDb.prepare(
      `INSERT INTO products (id, business_id, sector_key, barcode, name, normalized_name, category_name, unit, price, stock, status, created_at, updated_at)
       VALUES (?, 'biz-default', ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run(foodId, 'restaurant', '2000000000022', 'Adana Kebap', 'adana kebap', 'Izgaralar', 'piece', 320, 20, now, now);

    // When active sector is market: restaurant item MUST NOT appear
    updateBusinessProfile('biz-default', { primarySector: 'market', secondarySectors: [], hybridMode: false });
    const marketFilter = getActiveSectorSqlFilter('biz-default', "COALESCE(NULLIF(TRIM(sector_key), ''), 'market')", mainDb);
    const marketProducts = mainDb
      .prepare(`SELECT id, name, sector_key FROM products WHERE business_id = 'biz-default' AND status = 'active' AND ${marketFilter.sqlClause}`)
      .all(...marketFilter.params) as Array<{ id: string; name: string; sector_key: string }>;
    assert.ok(marketProducts.some((p) => p.id === mktId), 'Market sektöründe market ürünü görünmeli');
    assert.ok(!marketProducts.some((p) => p.id === foodId), 'Market sektöründe yemek ürünü ASLA görünmemeli');

    // When active sector is restaurant: market item MUST NOT appear
    updateBusinessProfile('biz-default', { primarySector: 'restaurant', secondarySectors: [], hybridMode: false });
    const foodFilter = getActiveSectorSqlFilter('biz-default', "COALESCE(NULLIF(TRIM(sector_key), ''), 'market')", mainDb);
    const foodProducts = mainDb
      .prepare(`SELECT id, name, sector_key FROM products WHERE business_id = 'biz-default' AND status = 'active' AND ${foodFilter.sqlClause}`)
      .all(...foodFilter.params) as Array<{ id: string; name: string; sector_key: string }>;
    assert.ok(foodProducts.some((p) => p.id === foodId), 'Restoran sektöründe yemek ürünü görünmeli');
    assert.ok(!foodProducts.some((p) => p.id === mktId), 'Restoran sektöründe market ürünü ASLA görünmemeli');

    // Clean up test products from mainDb immediately
    mainDb.prepare('DELETE FROM products WHERE id IN (?, ?)').run(mktId, foodId);

    // 2. Physical multi-business DB isolation (two separate SQLite files)
    const tenantMarket = provisionIsolatedTenant({
      businessName: 'Yılmaz Süpermarket',
      sectorKey: 'market',
      adminUsername: 'yilmaz_admin',
      adminFullName: 'Ahmet Yılmaz',
      passwordHash: 'hash_m',
      passwordSalt: 'salt_m',
    });
    const tenantFood = provisionIsolatedTenant({
      businessName: 'Lezzet Yemek Evi',
      sectorKey: 'restaurant',
      adminUsername: 'lezzet_admin',
      adminFullName: 'Mehmet Demir',
      passwordHash: 'hash_f',
      passwordSalt: 'salt_f',
    });
    assert.notEqual(tenantMarket.dbPath, tenantFood.dbPath, 'İki işletmenin veritabanı dosyaları fiziksel olarak ayrı olmalı');

    runWithTenantContext({ tenantId: tenantMarket.tenantId, dbPath: tenantMarket.dbPath }, () => {
      const mdb = getDb();
      mdb.prepare(
        `INSERT INTO products (id, business_id, sector_key, barcode, name, normalized_name, category_name, unit, price, stock, status, created_at, updated_at)
         VALUES (?, ?, 'market', ?, ?, ?, 'Temel Gıda', 'piece', 75, 40, 'active', ?, ?)`
      ).run('tm-p1', tenantMarket.tenantId, '8691111111111', 'Ayçiçek Yağı 1L', 'aycicek yagi 1l', now, now);
      mdb.prepare(
        `INSERT INTO sales (id, business_id, receipt_no, cashier, subtotal, vat_total, vat_breakdown_json, discount_total, grand_total, status, created_at)
         VALUES (?, ?, 'FIS-M-1', 'yilmaz_admin', 75, 7.5, '{}', 0, 75, 'completed', ?)`
      ).run('tm-s1', tenantMarket.tenantId, now);
    });

    runWithTenantContext({ tenantId: tenantFood.tenantId, dbPath: tenantFood.dbPath }, () => {
      const fdb = getDb();
      fdb.prepare(
        `INSERT INTO products (id, business_id, sector_key, barcode, name, normalized_name, category_name, unit, price, stock, status, created_at, updated_at)
         VALUES (?, ?, 'restaurant', ?, ?, ?, 'Çorbalar', 'piece', 90, 30, 'active', ?, ?)`
      ).run('tf-p1', tenantFood.tenantId, '2002222222222', 'Mercimek Çorbası', 'mercimek corbasi', now, now);
      const countMarketLeak = (fdb.prepare("SELECT COUNT(*) as c FROM products WHERE id = 'tm-p1'").get() as { c: number }).c;
      const countSaleLeak = (fdb.prepare("SELECT COUNT(*) as c FROM sales WHERE id = 'tm-s1'").get() as { c: number }).c;
      assert.equal(countMarketLeak, 0, 'Market ürünü yemek işletmesi veritabanına ASLA sızmamalı');
      assert.equal(countSaleLeak, 0, 'Market satışı yemek işletmesi veritabanına ASLA sızmamalı');
      const foodCheck = fdb.prepare('PRAGMA integrity_check').get() as Record<string, any>;
      assert.equal(String(Object.values(foodCheck)[0]).toLowerCase(), 'ok');
    });

    // 3. New full-control remote repair actions
    const hwRes = await executeRemoteRepairAction({
      businessId: 'biz-default',
      scope: 'full_assisted',
      commandType: 'diagnose_and_reset_hardware',
      issuedBy: 'test-admin',
      db: mainDb,
    });
    assert.equal(hwRes.ok, true);

    const sectorRes = await executeRemoteRepairAction({
      businessId: 'biz-default',
      scope: 'full_assisted',
      commandType: 'update_sector_config',
      payload: { primarySector: 'market', secondarySectors: ['restaurant'], hybridMode: true },
      issuedBy: 'test-admin',
      db: mainDb,
    });
    assert.equal(sectorRes.ok, true);
    if (sectorRes.ok) {
      assert.equal(sectorRes.result.primarySector, 'market');
      assert.equal(sectorRes.result.hybridMode, true);
    }

    const syncRes = await executeRemoteRepairAction({
      businessId: 'biz-default',
      scope: 'full_assisted',
      commandType: 'sync_catalog_and_prices',
      issuedBy: 'test-admin',
      db: mainDb,
    });
    assert.equal(syncRes.ok, true);

    // Scope guard: read_diagnostics MUST block write actions
    const deniedRes = await executeRemoteRepairAction({
      businessId: 'biz-default',
      scope: 'read_diagnostics',
      commandType: 'diagnose_and_reset_hardware',
      issuedBy: 'test-admin',
      db: mainDb,
    });
    assert.equal(deniedRes.ok, false);
    if (!deniedRes.ok) {
      assert.equal(deniedRes.status, 403);
    }

    // 4. Update semver + GitHub leak sanitization check
    assert.equal(compareSemver('1.0.1', '1.0.0'), 1);
    assert.equal(compareSemver('v1.2.0', '1.2.0'), 0);
    assert.equal(compareSemver('0.9.9', '1.0.0'), -1);

    const updState = await checkForUpdates({
      requireSignature: false,
      overrideManifest: {
        version: '9.9.9',
        channel: 'STABLE',
        publishedAt: new Date().toISOString(),
        releaseNotes: { features: ['Test'], fixes: [], security: [] },
        artifacts: [],
      },
    });
    assert.equal(updState.availableUpdate?.version, '9.9.9');
    assert.ok(!String(updState.lastError || '').toLowerCase().includes('github'), 'Müşteriye GitHub ifadesi sızmamalı');
  } finally {
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
