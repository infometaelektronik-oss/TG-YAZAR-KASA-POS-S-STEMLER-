import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { setDbPathForTesting, getDb, runInTransaction, closeDb } from './db/connection.ts';
import { initializeDatabaseSchema } from './db/schema.ts';
import { DEFAULT_AUTOMATION_SETTINGS, seedInitialDatabase } from './db/seed.ts';
import { validateAndNormalizeBarcode } from './scraper/barcodeEngine.ts';
import { evaluateProductRecognition, parseMeasureAndPack } from './scraper/aiRecognition.ts';
import { validateScraperSourceUrl } from './scraper/security.ts';
import { scraperJobQueue } from './scraper/jobQueue.ts';
import { pollScaleOverTcp, sendEscPosOverTcp } from './hardwareBridge.ts';

test.before(() => {
  setDbPathForTesting(':memory:');
  initializeDatabaseSchema();
  seedInitialDatabase();
});

test.after(() => {
  closeDb();
});

test('SQLite schema, seeding & transaction rollback', () => {
  const db = getDb();
  const productCount = (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c;
  const sourceCount = (db.prepare('SELECT COUNT(*) as c FROM product_sources').get() as { c: number }).c;
  const categoryCount = (db.prepare('SELECT COUNT(*) as c FROM product_categories').get() as { c: number }).c;

  assert.ok(productCount >= 18, 'Seed products should exist');
  assert.ok(sourceCount >= 6, 'Seed modular sources should exist');
  assert.ok(categoryCount >= 8, 'Seed categories should exist');

  assert.throws(() => {
    runInTransaction((tx) => {
      tx.prepare(
        `INSERT INTO product_categories (id, name, slug, pos_category_key, synonyms_json, created_at)
         VALUES ('cat-rollback', 'ROLLBACK TEST', 'rollback-test', 'KARMA', '[]', 1)`
      ).run();
      throw new Error('Intentional rollback test');
    });
  }, /Intentional rollback test/);

  const rolledBack = db
    .prepare("SELECT id FROM product_categories WHERE id = 'cat-rollback'")
    .get();
  assert.equal(rolledBack, undefined);
});

test('Barcode GTIN/EAN validation never fabricates barcodes', () => {
  const empty = validateAndNormalizeBarcode('');
  assert.equal(empty.isValid, false);
  assert.equal(empty.cleaned, null);

  const zeros = validateAndNormalizeBarcode('0000000000000');
  assert.equal(zeros.isValid, false);
  assert.equal(zeros.cleaned, null);

  const validEan13 = validateAndNormalizeBarcode('8690504011231');
  assert.equal(validEan13.isValid, true);
  assert.equal(validEan13.format, 'EAN13');

  const badCheck = validateAndNormalizeBarcode('8690504011239');
  assert.equal(badCheck.isValid, false);
  assert.equal(badCheck.format, 'INVALID');

  const validEan8 = validateAndNormalizeBarcode('86901239');
  assert.equal(validEan8.isValid, true);
  assert.equal(validEan8.format, 'EAN8');
});

test('8-layer AI recognition: 1L === 1000ml equivalence & strict size/pack/variant/collision isolation', async () => {
  const m1 = parseMeasureAndPack('Coca-Cola 1 L');
  const m2 = parseMeasureAndPack('Coca-Cola Orijinal Tat 1000 ml');
  assert.equal(m1.weightGramsOrMl, 1000);
  assert.equal(m2.weightGramsOrMl, 1000);

  // Clean new item (Coca-Cola 1 L) auto-imports without manual approval
  const cola1L = await evaluateProductRecognition(
    {
      sourceProductId: 'test-cola-1l',
      sourceUrl: 'https://feeds.local-catalog/test',
      title: 'Coca-Cola 1 L',
      brand: 'Coca-Cola',
      barcode: '5449000000996',
      weightText: '1 L',
      webPrice: 38.5,
      categoryHint: 'İçecek',
    },
    DEFAULT_AUTOMATION_SETTINGS
  );
  assert.equal(cola1L.action, 'auto_import_new');
  assert.ok(cola1L.confidenceScore >= 85);

  // Insert Coca-Cola 1 L into DB for equivalence & divergence checks
  const db = getDb();
  const now = Date.now();
  db.prepare(
    `INSERT INTO products (
      id, barcode, name, normalized_name, brand, category_name, unit,
      weight_value, weight_unit, package_count, price, cost_price, vat_rate, stock,
      min_stock_alert, is_weighable, favorite, status, confidence_score, created_at, updated_at
    ) VALUES ('p-test-cola1l', '5449000000996', 'Coca-Cola 1 L', 'coca cola 1 l', 'Coca-Cola', 'TEMİZLİK', 'liter',
      1, 'l', 1, 38.5, 29.0, 10, 20, 5, 0, 1, 'active', 99, ?, ?)`
  ).run(now, now);
  db.prepare(
    `INSERT INTO product_barcodes (id, product_id, barcode, barcode_type, is_primary, is_verified, created_at)
     VALUES ('bc-test-cola1l', 'p-test-cola1l', '5449000000996', 'EAN13', 1, 1, ?)`
  ).run(now);

  // 1000 ml variant of same product without barcode matches existing 1 L item
  const cola1000ml = await evaluateProductRecognition(
    {
      sourceProductId: 'test-cola-1000ml',
      sourceUrl: 'https://feeds.local-catalog/test',
      title: 'Coca-Cola Orijinal Tat 1000 ml',
      brand: 'Coca-Cola',
      weightText: '1000 ml',
      webPrice: 39.0,
    },
    DEFAULT_AUTOMATION_SETTINGS
  );
  assert.equal(cola1000ml.action, 'auto_merge_existing');
  assert.equal(cola1000ml.matchedProductId, 'p-test-cola1l');

  // 2 L must NOT merge with 1 L
  const cola2L = await evaluateProductRecognition(
    {
      sourceProductId: 'test-cola-2l',
      sourceUrl: 'https://feeds.local-catalog/test',
      title: 'Coca-Cola 2 L',
      brand: 'Coca-Cola',
      weightText: '2 L',
      webPrice: 65.0,
    },
    DEFAULT_AUTOMATION_SETTINGS
  );
  assert.notEqual(cola2L.matchedProductId, 'p-test-cola1l');

  // Şekersiz (distinct variant) must NOT merge with normal Coca-Cola 1 L
  const colaZero = await evaluateProductRecognition(
    {
      sourceProductId: 'test-cola-zero',
      sourceUrl: 'https://feeds.local-catalog/test',
      title: 'Coca-Cola Şekersiz 1 L',
      brand: 'Coca-Cola',
      weightText: '1 L',
      webPrice: 38.5,
    },
    DEFAULT_AUTOMATION_SETTINGS
  );
  assert.notEqual(colaZero.matchedProductId, 'p-test-cola1l');

  // Pack divergence (6'lı vs single) must NOT merge
  const cola6Pack = await evaluateProductRecognition(
    {
      sourceProductId: 'test-cola-6x',
      sourceUrl: 'https://feeds.local-catalog/test',
      title: "Coca-Cola 1 L 6'lı Paket",
      brand: 'Coca-Cola',
      weightText: '1 L',
      packageText: "6'lı",
      webPrice: 220.0,
    },
    DEFAULT_AUTOMATION_SETTINGS
  );
  assert.notEqual(cola6Pack.matchedProductId, 'p-test-cola1l');

  // Barcode collision (existing barcode with unrelated/conflicting title) -> quarantine
  const collision = await evaluateProductRecognition(
    {
      sourceProductId: 'test-collision',
      sourceUrl: 'https://feeds.local-catalog/test',
      title: 'Tereyağı Tuzsuz 500 g',
      brand: 'Sütaş',
      barcode: '5449000000996',
      weightText: '500 g',
      webPrice: 185.0,
    },
    DEFAULT_AUTOMATION_SETTINGS
  );
  assert.equal(collision.action, 'quarantine');
  assert.equal(collision.conflictType, 'barcode_collision');
});

test('Job queue fault isolation & idempotent re-scan across modular adapters', async () => {
  const db = getDb();
  // Add an invalid failing source alongside built-in local-catalog feeds
  db.prepare(
    `INSERT OR IGNORE INTO product_sources (
      id, name, base_url, source_type, adapter_kind, rate_limit_rpm, timeout_ms,
      retry_limit, permission_status, is_active, robots_respected, created_at, updated_at
    ) VALUES ('src-broken-test', 'Bozuk Test Kaynak', 'http://localhost:9999/bad', 'feed_service', 'json_feed', 30, 1000, 1, 'permitted', 1, 1, 1, 1)`
  ).run();

  const firstRun = await scraperJobQueue.enqueueSourceScan({
    triggerType: 'manual',
    waitForCompletion: true,
  });
  assert.ok(firstRun.jobIds.length >= 2);

  const failedJob = db
    .prepare("SELECT status FROM scraper_jobs WHERE source_id = 'src-broken-test' ORDER BY created_at DESC LIMIT 1")
    .get() as { status: string } | undefined;
  assert.equal(failedJob?.status, 'failed');

  const completedCount = (
    db.prepare("SELECT COUNT(*) as c FROM scraper_jobs WHERE status = 'completed'").get() as { c: number }
  ).c;
  assert.ok(completedCount >= 1, 'Healthy sources must complete despite failing source');

  const countAfterFirst = (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c;

  // Idempotent second scan on built-in feed must not create duplicates
  const healthySource = db
    .prepare("SELECT id FROM product_sources WHERE base_url LIKE 'https://feeds.local-catalog/%' AND is_active = 1 LIMIT 1")
    .get() as { id: string } | undefined;
  if (healthySource) {
    await scraperJobQueue.enqueueSourceScan({
      sourceId: healthySource.id,
      triggerType: 'manual',
      waitForCompletion: true,
    });
    const countAfterSecond = (db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c;
    assert.equal(countAfterSecond, countAfterFirst);
  }
});

test('SSRF protection blocks HTTP, localhost, private IPs, and cloud metadata endpoints', async () => {
  const blockedUrls = [
    'http://example.com/feed.json',
    'https://localhost/feed.json',
    'https://127.0.0.1/feed.json',
    'https://169.254.169.254/latest/meta-data/',
    'https://192.168.1.50/catalog.xml',
    'https://10.0.0.5/api/products',
  ];

  for (const url of blockedUrls) {
    const res = await validateScraperSourceUrl(url);
    assert.equal(res.safe, false, `Expected ${url} to be blocked`);
  }

  const allowedBuiltin = await validateScraperSourceUrl('https://feeds.local-catalog/zincir-market.json');
  assert.equal(allowedBuiltin.safe, true);
  assert.equal(allowedBuiltin.isBuiltinFeed, true);
});

test('Ethernet/TCP hardware bridge polls scale frames & sends ESC/POS + RJ11 drawer commands', async () => {
  // 1. Mock TCP Scale Server on 127.0.0.1
  const scaleServer = net.createServer((socket) => {
    socket.on('data', () => {
      socket.write('ST,GS,+002.450kg\r\n');
    });
  });
  await new Promise<void>((resolve) => scaleServer.listen(0, '127.0.0.1', resolve));
  const scalePort = (scaleServer.address() as net.AddressInfo).port;

  try {
    const scaleRes = await pollScaleOverTcp({
      ipAddress: '127.0.0.1',
      tcpPort: scalePort,
      protocol: 'CAS',
      pollCommand: 'W\r\n',
    });
    assert.equal(scaleRes.success, true);
    assert.equal(scaleRes.parsedWeight, 2.45);
    assert.equal(scaleRes.isStable, true);
  } finally {
    scaleServer.close();
  }

  // 2. Mock TCP ESC/POS Thermal Printer Server on 127.0.0.1
  let receivedPrinterBuffer = Buffer.alloc(0);
  const printerServer = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      const chunkBuf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      receivedPrinterBuffer = Buffer.concat([receivedPrinterBuffer, chunkBuf]);
    });
  });
  await new Promise<void>((resolve) => printerServer.listen(0, '127.0.0.1', resolve));
  const printerPort = (printerServer.address() as net.AddressInfo).port;

  try {
    const printRes = await sendEscPosOverTcp({
      ipAddress: '127.0.0.1',
      tcpPort: printerPort,
      receiptText: 'TG YAZAR KASA POS TEST',
      openDrawer: true,
      cutPaper: true,
    });
    assert.equal(printRes.success, true);
    assert.ok(printRes.bytesSent > 20);
    // Allow socket data event to flush
    await new Promise((r) => setTimeout(r, 40));
    // Verify ESC @ init (0x1B 0x40) and ESC p drawer kick (0x1B 0x70 0x00)
    assert.ok(receivedPrinterBuffer.includes(Buffer.from([0x1b, 0x40])));
    assert.ok(receivedPrinterBuffer.includes(Buffer.from([0x1b, 0x70, 0x00])));
  } finally {
    printerServer.close();
  }
});
