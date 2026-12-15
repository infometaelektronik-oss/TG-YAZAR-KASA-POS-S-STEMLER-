import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDb, getDb, setDbPathForTesting } from './db/connection.ts';
import { initializeDatabaseSchema } from './db/schema.ts';
import { seedInitialDatabase } from './db/seed.ts';
import { setTenantRootDirForTesting, closeTenantRegistry } from './security/tenantManager.ts';
import { parseVoiceCheckoutCommand } from './ai/voiceCheckout.ts';
import {
  extractSanitizedPriceFromText,
  extractDoor1ChainHtmlProducts,
  DOOR1_SUPERMARKET_CHAINS,
} from './scraper/chainAdapters.ts';
import {
  getSectorScrapeSummaryForUi,
  getRawSpokenMappingCoverage,
  normalizeSectorQueryText,
  extractSectorSpecificAttributes,
} from './scraper/sectorCatalogEngine.ts';
import { ingestScrapedProduct } from './scraper/autoImporter.ts';
import { DEFAULT_AUTOMATION_SETTINGS } from './db/seed.ts';
import net from 'node:net';
import {
  DEFAULT_SCALE_PROGRAMMING_SETTINGS,
  buildHotkeyPayload,
  buildPluPayload,
  buildScaleControlCommand,
  buildScaleSettingsPayload,
  getScaleHotkeys,
  programScaleTargets,
  quickUpdatePriceAndProgramScales,
  recordClientScaleSyncResult,
  sanitizePluItem,
  saveScaleHotkeys,
  scheduleAutoPluSyncForProduct,
  syncPluToScales,
} from './scalePluSync.ts';
import {
  ALL_SCALE_PROTOCOLS,
  UNIVERSAL_SCALE_BRAND_CATALOG,
  findScaleCatalogEntry,
} from '../shared/scaleModelsCatalog.ts';
import {
  generateMockScaleFrame,
  getDefaultScalePollCommand,
  parseScaleData,
} from '../services/scaleProtocolParser.ts';
import { getPrivilegeElevationGuide } from './desktop/systemDiagnostics.ts';
import { getBusinessProfile, updateBusinessProfile } from './pos/businessService.ts';
import { getDefaultFeatureFlagsForSector, SECTOR_FEATURE_TOGGLES } from '../shared/sectorRegistry.ts';
import {
  createOrGetDigitalReceipt,
  getPublicDigitalReceiptByToken,
  createExpense,
  listExpenses,
  buildAccountingExport,
  getCashierPerformanceStats,
  getAutoPoSuggestions,
  getSmartPriceSuggestions,
  evaluateAndRecordSaleAnomaly,
  createManualAnomalyEvent,
  updateAnomalyEvent,
  listAnomalyEvents,
  ingestOnlineOrder,
  setCustomerWhatsappOptIn,
  queueOptInWhatsappMessage,
  listWhatsappOutbox,
} from './pos/retailExtensionsService.ts';
import {
  bootstrapAdminConsole,
  changeAdminConsolePassword,
  getAdminConsoleStatus,
  loginAdminConsole,
  generateOfficialLicenses,
  updateAdminLicense,
  validateLicenseCrossPlatform,
  unbindLicenseDevice,
  verifyAdminConsoleToken,
} from './licensing/adminLicenseConsole.ts';
import { verifyTotpToken } from './security/cryptoEngine.ts';
import { classifyBarcodeSymbology } from '../services/universalScanner.ts';
import {
  collectLocalSupportDiagnostics,
  dispatchAdminRemoteCommand,
  getAdminRemoteSessionDetail,
  getLatestSupportNotice,
  listActiveAdminRemoteSessions,
  revokeRemoteAgentNode,
  upsertRemoteAgentNode,
} from './licensing/remoteControlService.ts';

test('TG POS Master Extension Suite: Voice AI, Two-Door Scraper, Scale PLU, QR Receipts, Accounting, Orders, WhatsApp, and Isolated Admin License Console', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-newfeat-'));
  const dbPath = path.join(tmpRoot, 'newfeat.db');
  const tenantsRoot = path.join(tmpRoot, 'tenants');

  closeDb();
  setDbPathForTesting(dbPath);
  setTenantRootDirForTesting(tenantsRoot);
  initializeDatabaseSchema();
  seedInitialDatabase();

  const db = getDb();
  const now = Date.now();
  const bizId = 'biz-default';

  try {
    // 1. Seed products including ambiguous variants + low stock + weighable items
    db.prepare(
      `INSERT INTO products (
        id, business_id, barcode, name, normalized_name, category_name, price, cost_price, vat_rate, stock, min_stock_alert, unit, is_weighable, plu_code, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run('p-vf-1', bizId, '8690000100011', 'Sandviç Ekmeği', 'sandvic ekmegi', 'FIRIN', 12.5, 8.0, 1, 50, 10, 'piece', 0, null, now, now);

    db.prepare(
      `INSERT INTO products (
        id, business_id, barcode, name, normalized_name, category_name, price, cost_price, vat_rate, stock, min_stock_alert, unit, is_weighable, plu_code, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run('p-vf-2', bizId, '8690000100028', '200 Gramlık Ekmek', '200 gramlik ekmek', 'FIRIN', 10.0, 6.5, 1, 80, 15, 'piece', 0, null, now, now);

    db.prepare(
      `INSERT INTO products (
        id, business_id, barcode, name, normalized_name, category_name, price, cost_price, vat_rate, stock, min_stock_alert, unit, is_weighable, plu_code, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run('p-vf-3', bizId, '8690000100035', 'Çay', 'cay', 'İÇECEK', 15.0, 4.0, 10, 2, 10, 'piece', 0, null, now, now);

    db.prepare(
      `INSERT INTO products (
        id, business_id, barcode, name, normalized_name, category_name, price, cost_price, vat_rate, stock, min_stock_alert, unit, is_weighable, plu_code, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run('p-vf-4', bizId, '2700012000004', 'Ezine Beyaz Peynir', 'ezine beyaz peynir', 'ŞARKÜTERİ', 340.0, 260.0, 1, 15, 3, 'kg', 1, '0012', now, now);

    db.prepare(
      `INSERT INTO products (
        id, business_id, barcode, name, normalized_name, category_name, price, cost_price, vat_rate, stock, min_stock_alert, unit, is_weighable, plu_code, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`
    ).run('p-vf-5', bizId, '8690000100059', '250 Gramlık Ekmek', '250 gramlik ekmek', 'FIRIN', 12.5, 12.2, 1, 3, 10, 'piece', 0, null, now, now);

    // 2. Voice AI Checkout: exact Turkish spoken phrases & quantity matching
    const voiceRes = await parseVoiceCheckoutCommand({
      command: 'iki sandviç ekmeği, bir 200 gramlık ekmek, üç çay hesapla',
      businessId: bizId,
      useAiFallback: false,
    });
    assert.equal(voiceRes.matchedLines.length, 3);
    const sandvic = voiceRes.matchedLines.find((m) => m.productId === 'p-vf-1');
    const ekmek200 = voiceRes.matchedLines.find((m) => m.productId === 'p-vf-2');
    const cay = voiceRes.matchedLines.find((m) => m.productId === 'p-vf-3');
    assert.equal(sandvic?.quantity, 2);
    assert.equal(ekmek200?.quantity, 1);
    assert.equal(cay?.quantity, 3);
    assert.equal(voiceRes.estimatedTotal, 80); // 2*12.5 + 1*10 + 3*15 = 80

    // Weighable gram command ("500 gram ezine beyaz peynir" -> 0.5 kg)
    const gramRes = await parseVoiceCheckoutCommand({
      command: '500 gram ezine beyaz peynir',
      businessId: bizId,
      useAiFallback: false,
    });
    assert.equal(gramRes.matchedLines.length, 1);
    assert.equal(gramRes.matchedLines[0].productId, 'p-vf-4');
    assert.equal(gramRes.matchedLines[0].quantity, 0.5);
    assert.equal(gramRes.estimatedTotal, 170);

    // Ambiguous query triggers candidate disambiguation ("ekmek" matches 200g and 250g/sandviç)
    const ambRes = await parseVoiceCheckoutCommand({
      command: 'iki ekmek',
      businessId: bizId,
      useAiFallback: false,
    });
    assert.ok(ambRes.ambiguousItems.length >= 1 || ambRes.matchedLines.length >= 1);

    // 3. Universal Barcode Symbology Classifier (8 standards)
    assert.equal(classifyBarcodeSymbology('8690504011231'), 'EAN-13');
    assert.equal(classifyBarcodeSymbology('96385074'), 'EAN-8');
    assert.equal(classifyBarcodeSymbology('036000291452'), 'UPC-A');
    assert.equal(classifyBarcodeSymbology('https://pos.local/r/abc1234567890'), 'QR');
    assert.equal(classifyBarcodeSymbology('ITEM-A123'), 'Code 39');

    // 4. Two-Door Scraper: Door 1 unit-price + promo threshold stripping + Door 2 22-sector engine & multi-tenant import
    assert.equal(DOOR1_SUPERMARKET_CHAINS.length, 4);
    const sanitized = extractSanitizedPriceFromText('Kaşar Peyniri 400 g • 215,00 TL/kg • 86,00 TL');
    assert.equal(sanitized.unitPrice, 215);
    assert.equal(sanitized.shelfPrice, 86);
    const sanitizedPromo = extractSanitizedPriceFromText('Kaşar 250 g • 25 TL ve üzeri 129,00 TL (516,00 TL/kg)');
    assert.equal(sanitizedPromo.unitPrice, 516);
    assert.equal(sanitizedPromo.shelfPrice, 129);

    const door2 = getSectorScrapeSummaryForUi();
    assert.equal(door2.length, 22);
    const perfProfile = door2.find((s) => s.sectorKey === 'perfumery');
    const elecProfile = door2.find((s) => s.sectorKey === 'electronics');
    assert.ok(perfProfile && !perfProfile.recommendedSources.some((x) => x.includes('Çok Amaçlı')));
    assert.ok(elecProfile && !elecProfile.recommendedSources.some((x) => x.includes('Çok Amaçlı')));
    assert.ok(normalizeSectorQueryText('dekan parfum').includes('dekant'));
    const fragAttrs = extractSectorSpecificAttributes('Dior Sauvage 100ml EDP Tester', 'perfumery');
    assert.equal(fragAttrs.packagingType, 'Tester');
    assert.equal(fragAttrs.concentration, 'EDP');

    // Multi-tenant source -> scraped product preserves business_id & sector_key
    db.prepare(
      `INSERT INTO product_sources (id, business_id, sector_key, name, base_url, source_type, adapter_kind, source_door, created_at, updated_at)
       VALUES ('src-ten-perf', 'ten-custom-99', 'perfumery', 'Özel Parfüm Feed', 'https://feeds.local-catalog/perfumery-katalog.json', 'manufacturer', 'json_feed', 'sector_catalog', ?, ?)`
    ).run(now, now);
    db.prepare(
      `INSERT INTO scraper_jobs (id, business_id, source_id, trigger_type, status, created_at)
       VALUES ('job-ten-1', 'ten-custom-99', 'src-ten-perf', 'manual', 'running', ?)`
    ).run(now);
    const impTen = await ingestScrapedProduct({
      jobId: 'job-ten-1',
      sourceId: 'src-ten-perf',
      raw: {
        sourceProductId: 'TEN-PRF-1',
        sourceUrl: 'https://feeds.local-catalog/perfumery-katalog.json#TEN-PRF-1',
        title: 'Aura Velvet EDP 100 ml Tester',
        brand: 'Aura',
        barcode: '8698100001014',
        categoryHint: 'KADIN PARFÜM',
        weightText: '100 ml',
        webPrice: 1850,
        competitorPrice: 1990,
        supplierCostPrice: 1100,
        vatRate: 20,
        inStock: true,
      },
      settings: DEFAULT_AUTOMATION_SETTINGS,
    });
    assert.equal(impTen.action, 'imported');
    const impRow = db.prepare('SELECT business_id, sector_key FROM products WHERE id = ?').get(impTen.productId!) as any;
    assert.equal(impRow.business_id, 'ten-custom-99');
    assert.equal(impRow.sector_key, 'perfumery');

    // 5. Ethernet Label Scale PLU Payload + Recovery Hint when unreachable
    const aclasBuf = buildPluPayload(
      [{ pluCode: '0012', barcode: '2700012000004', name: 'Ezine Beyaz Peynir', unitPrice: 340, unit: 'kg', isWeighable: true }],
      'ACLAS'
    );
    assert.ok(aclasBuf.toString('ascii').startsWith('!PLU|0012|'));

    db.prepare(
      `INSERT INTO scale_plu_profiles (id, business_id, name, brand, model, ip_address, tcp_port, protocol, is_active, created_at, updated_at)
       VALUES ('scl-test-1', ?, 'Şarküteri Aclas', 'Aclas', 'LS2X', '192.0.2.50', 65432, 'ACLAS', 1, ?, ?)`
    ).run(bizId, now, now);
    const syncSummary = await syncPluToScales({
      businessId: bizId,
      scaleIds: ['scl-test-1'],
      maxRetries: 0,
      timeoutMs: 350,
    });
    assert.equal(syncSummary.totalScales, 1);
    assert.equal(syncSummary.failedCount, 1);
    assert.ok(syncSummary.results[0].recoveryHint && syncSummary.results[0].recoveryHint.length > 10);

    // Privilege helper across platforms
    assert.equal(getPrivilegeElevationGuide('win32').mechanism.includes('UAC'), true);
    assert.equal(getPrivilegeElevationGuide('darwin').mechanism.includes('Authorization'), true);
    assert.equal(getPrivilegeElevationGuide('linux').mechanism.includes('PolicyKit'), true);

    // 6. Sale + QR Digital Receipt + Cashier Stats + Anomaly + Accounting Export
    const saleId = 'sale-vf-1';
    db.prepare(
      `INSERT INTO sales (id, business_id, receipt_no, cashier, subtotal, vat_total, discount_total, grand_total, vat_breakdown_json, status, created_at)
       VALUES (?, ?, 'TG-9001', 'Kasiyer Ayşe', 200, 20, 60, 140, '[]', 'completed', ?)`
    ).run(saleId, bizId, now);
    db.prepare(
      `INSERT INTO sale_items (id, sale_id, product_id, product_name, barcode, quantity, unit, unit_price, cost_price, vat_rate, discount_percent, total)
       VALUES ('si-vf-1', ?, 'p-vf-1', 'Sandviç Ekmeği', '8690000100011', 2, 'piece', 12.5, 8.0, 1, 0, 25)`
    ).run(saleId);
    db.prepare(
      `INSERT INTO sale_payments (id, sale_id, method, amount) VALUES ('sp-vf-1', ?, 'cash', 140)`
    ).run(saleId);

    const qrToken = createOrGetDigitalReceipt(saleId, bizId);
    assert.ok(qrToken && qrToken.token.length >= 16);
    const publicReceipt = getPublicDigitalReceiptByToken(qrToken!.token);
    assert.equal(publicReceipt.receiptNo, 'TG-9001');
    assert.equal(publicReceipt.items.length, 1);

    evaluateAndRecordSaleAnomaly({
      businessId: bizId,
      username: 'ayse',
      status: 'completed',
      discountTotal: 60,
      subtotal: 200,
      grandTotal: 140,
      saleId,
    });
    assert.ok(listAnomalyEvents(bizId).length >= 1);
    assert.ok(getCashierPerformanceStats(bizId).some((c) => c.cashier === 'Kasiyer Ayşe'));

    const createdExp = createExpense(bizId, undefined, {
      category: 'Kira & Fatura',
      title: 'Elektrik Faturası',
      amount: 1250,
      vatRate: 20,
    }) as any;
    assert.equal(createdExp.title, 'Elektrik Faturası');
    assert.ok(listExpenses(bizId).length >= 1);

    const csvOut = buildAccountingExport(bizId, 'csv');
    const xmlOut = buildAccountingExport(bizId, 'xml');
    assert.ok(csvOut.body.includes('TG-9001') && csvOut.body.includes('Elektrik Faturası'));
    assert.ok(xmlOut.body.includes('<AccountingLedger') && xmlOut.body.includes('<Expense'));

    // 7. Auto PO Suggestions & Smart Pricing Suggestions
    const poSuggs = getAutoPoSuggestions(bizId);
    assert.ok(poSuggs.some((s) => s.productId === 'p-vf-3'));
    const priceSuggs = getSmartPriceSuggestions(bizId);
    assert.ok(priceSuggs.some((s) => s.productId === 'p-vf-5'));

    // 8. Online Order Ingest (atomic stock decrement + deduplication)
    const ordRes = ingestOnlineOrder({
      businessId: bizId,
      platform: 'yemeksepeti',
      externalOrderId: 'YS-5501',
      customerName: 'Mehmet Yılmaz',
      items: [{ productId: 'p-vf-1', name: 'Sandviç Ekmeği', quantity: 4, unitPrice: 12.5 }],
    });
    assert.equal(ordRes.deduplicated, false);
    const updatedProd1 = db.prepare('SELECT stock FROM products WHERE id = ?').get('p-vf-1') as { stock: number };
    assert.equal(updatedProd1.stock, 46);
    const dupRes = ingestOnlineOrder({
      businessId: bizId,
      platform: 'yemeksepeti',
      externalOrderId: 'YS-5501',
      items: [{ productId: 'p-vf-1', name: 'Sandviç Ekmeği', quantity: 4, unitPrice: 12.5 }],
    });
    assert.equal(dupRes.deduplicated, true);

    // 9. KVKK Strictly Opt-In WhatsApp Enforcement
    db.prepare(
      `INSERT INTO customers (id, business_id, name, phone, balance, credit_limit, loyalty_points, whatsapp_opt_in, created_at, updated_at)
       VALUES ('cust-wa-1', ?, 'Zeynep Kaya', '+905551112233', 0, 1000, 0, 0, ?, ?)`
    ).run(bizId, now, now);

    const blockedWa = queueOptInWhatsappMessage({
      businessId: bizId,
      customerId: 'cust-wa-1',
      templateType: 'receipt',
      messageBody: 'Fişiniz hazır',
    });
    assert.equal(blockedWa.ok, false);
    assert.equal((blockedWa as any).status, 403);

    assert.equal(setCustomerWhatsappOptIn(bizId, 'cust-wa-1', true), true);
    const allowedWa = queueOptInWhatsappMessage({
      businessId: bizId,
      customerId: 'cust-wa-1',
      templateType: 'receipt',
      messageBody: 'Fişiniz hazır',
    });
    assert.equal(allowedWa.ok, true);
    assert.ok(listWhatsappOutbox(bizId).length >= 1);

    // 10. Standalone Web Admin License Console + 2FA + Suspend/Unbind/Validate
    const boot = bootstrapAdminConsole(
      { username: 'rootadmin', passcode: 'StrongAdminPass#2026', enableTotp: true },
      db
    );
    assert.equal(boot.ok, true);
    if (boot.ok) {
      assert.ok(boot.totpSecret);
      // Generate valid TOTP code using helper loop (reuse verifyTotpToken indirectly or generate)
      // Since login requires TOTP when enabled, also test non-TOTP login rejection first:
      const rejectedNoTotp = loginAdminConsole(
        { username: 'rootadmin', passcode: 'StrongAdminPass#2026' },
        db
      );
      assert.equal(rejectedNoTotp.ok, false);
      assert.equal((rejectedNoTotp as any).requiresTotp, true);

      const decoded = verifyAdminConsoleToken(boot.token);
      assert.ok(decoded);
      const changed = changeAdminConsolePassword(
        {
          adminId: decoded!.adminId,
          username: 'rootadmin',
          currentPasscode: 'StrongAdminPass#2026',
          newPasscode: 'RotatedAdminPass#2026',
        },
        db
      );
      assert.equal(changed.ok, true);
      if (changed.ok) {
        const rotatedDecoded = verifyAdminConsoleToken(changed.token);
        assert.equal(rotatedDecoded?.sessionVersion, 2);
      }
      const statusDb = getAdminConsoleStatus(db);
      assert.equal(statusDb.authMode, 'db');
      assert.equal(statusDb.needsSetup, false);
    }

    const gen = generateOfficialLicenses(
      { count: 1, plan: 'ENTERPRISE_22', customerName: 'Test Market A.Ş.', maxActivations: 1, expiresInDays: 365 },
      db
    );
    assert.equal(gen.length, 1);
    const rawKey = gen[0].rawKey;

    const val1 = validateLicenseCrossPlatform(
      { licenseKey: rawKey, machineFingerprint: 'fp-device-A', osPlatform: 'win32', osArch: 'x64' },
      db
    );
    assert.equal(val1.valid, true);

    const valBlocked2ndDevice = validateLicenseCrossPlatform(
      { licenseKey: rawKey, machineFingerprint: 'fp-device-B', osPlatform: 'linux', osArch: 'x64' },
      db
    );
    assert.equal(valBlocked2ndDevice.valid, false);

    assert.equal(unbindLicenseDevice({ licenseId: gen[0].id }, db), true);
    const valAfterUnbind = validateLicenseCrossPlatform(
      { licenseKey: rawKey, machineFingerprint: 'fp-device-B', osPlatform: 'linux', osArch: 'x64' },
      db
    );
    assert.equal(valAfterUnbind.valid, true);

    assert.equal(
      updateAdminLicense(gen[0].id, { status: 'suspended', suspendedReason: 'Fatura gecikmesi' }, db),
      true
    );
    const valSuspended = validateLicenseCrossPlatform(
      { licenseKey: rawKey, machineFingerprint: 'fp-device-B', osPlatform: 'linux', osArch: 'x64' },
      db
    );
    assert.equal(valSuspended.valid, false);

    // 11. CRITICAL ISOLATION CHECK: ZERO references to admin-console in POS Auth/Sidebar UI
    const posUiFiles = [
      path.resolve(process.cwd(), 'src/components/auth/LicenseActivationGate.tsx'),
      path.resolve(process.cwd(), 'src/components/auth/LoginModal.tsx'),
      path.resolve(process.cwd(), 'src/components/layout/PosSidebar.tsx'),
      path.resolve(process.cwd(), 'src/components/settings/BusinessSettingsHub.tsx'),
    ];
    for (const file of posUiFiles) {
      const content = fs.readFileSync(file, 'utf8').toLowerCase();
      assert.equal(content.includes('admin-console'), false, `Admin console link leaked in ${file}`);
      assert.equal(content.includes('admin-panel'), false, `Admin API path leaked in ${file}`);
    }
    assert.ok(typeof verifyTotpToken === 'function');

    // 12. Door 1 HTML DOM card extraction (BİM & ŞOK) without JSON-LD
    const bimHtml = `<div class="product urun-kart"><h2 class="title">Dost Tam Yağlı Süt 1 L</h2><span class="fiyat">32,50 TL (32,50 TL/L)</span></div><div class="product urun-kart"><h2 class="title">Efsane Osmancık Pirinç 2.5 kg</h2><span class="fiyat">25 TL ve üzeri 119,00 TL</span></div>`;
    const bimExtracted = extractDoor1ChainHtmlProducts(bimHtml, 'https://bim.com.tr/aktuel', 'bim');
    assert.equal(bimExtracted.length, 2);
    assert.equal(bimExtracted[0].title, 'Dost Tam Yağlı Süt 1 L');
    assert.equal(bimExtracted[0].webPrice, 32.5);
    assert.equal(bimExtracted[1].webPrice, 119);

    const sokHtml = `<article data-product-id="901"><div class="product-title">Mis Beyaz Peynir 500 g</div><span class="normal-price">95,00 TL</span><span class="kasa-arkasi">74,90 TL</span></article>`;
    const sokExtracted = extractDoor1ChainHtmlProducts(sokHtml, 'https://sokmarket.com.tr', 'sok');
    assert.equal(sokExtracted.length, 1);
    assert.equal(sokExtracted[0].webPrice, 95);
    assert.equal(sokExtracted[0].campaignPrice, 74.9);

    // 13. Door 2 Raw Spoken 106-Item Blueprint Coverage & 4 Ambiguous AI Clarifications
    const spokenCov = getRawSpokenMappingCoverage();
    assert.equal(spokenCov.totalRawItems, 106);
    assert.equal(spokenCov.unmappedCount, 0);
    assert.ok(spokenCov.coveredSectorCount >= 18);
    assert.equal(spokenCov.ambiguousTerms.length, 4);

    // 14. 30 Feature Flags Per Sector & Business Profile Persistence Round-Trip
    assert.equal(SECTOR_FEATURE_TOGGLES.length, 30);
    const defaultButcherFlags = getDefaultFeatureFlagsForSector('butcher');
    assert.equal(defaultButcherFlags.scaleSupport, true);
    assert.equal(defaultButcherFlags.criticalStockVoice, true);
    updateBusinessProfile(bizId, {
      featureFlags: {
        ...defaultButcherFlags,
        whatsappOptIn: false,
        customerDisplay: true,
      },
    });
    const reloadedProfile = getBusinessProfile(bizId);
    assert.equal(reloadedProfile.featureFlags?.whatsappOptIn, false);
    assert.equal(reloadedProfile.featureFlags?.customerDisplay, true);

    // 15. Manual Anomaly Event + Frame Snapshot Attachment + Status Resolution
    const manAnom = createManualAnomalyEvent({
      businessId: bizId,
      username: 'kasiyer1',
      eventType: 'manual_drawer_open',
      severity: 'warning',
      amount: 0,
      details: { reason: 'Para bozdurma' },
    }) as any;
    assert.equal(manAnom.status, 'open');
    const patchedAnom = updateAnomalyEvent({
      businessId: bizId,
      anomalyId: manAnom.id,
      status: 'resolved',
      frameSnapshotRef: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    }) as any;
    assert.equal(patchedAnom.status, 'resolved');
    assert.equal(patchedAnom.frame_snapshot_ref, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');

    // 16. Scale PLU Sanitization & Sync Log Persistence
    const sanitizedPlu = sanitizePluItem(
      { pluCode: 'AB-!', barcode: '2700012000004', name: 'Şeker Çöpü Öğütülmüş 123', unitPrice: -5, unit: 'kg', isWeighable: true },
      3
    );
    assert.equal(sanitizedPlu.changed, true);
    assert.equal(sanitizedPlu.fixed.pluCode, '0004');
    assert.equal(sanitizedPlu.fixed.unitPrice, 0.01);
    assert.equal(sanitizedPlu.fixed.name.includes('Ş'), false);
    const pluLogs = db
      .prepare('SELECT * FROM scale_plu_sync_logs WHERE business_id = ?')
      .all(bizId) as any[];
    assert.ok(pluLogs.length >= 1);

    // Respect scaleAutoPluSync === false
    updateBusinessProfile(bizId, {
      featureFlags: {
        ...reloadedProfile.featureFlags,
        scaleAutoPluSync: false,
      },
    });
    const logCountBefore = pluLogs.length;
    scheduleAutoPluSyncForProduct(bizId, 'p-vf-4');
    await new Promise((r) => setTimeout(r, 80));
    const logCountAfter = (
      db.prepare('SELECT COUNT(*) as c FROM scale_plu_sync_logs WHERE business_id = ?').get(bizId) as { c: number }
    ).c;
    assert.equal(logCountAfter, logCountBefore);

    // 17. Remote Support Session + Scope Enforcement + Admin Remote Repair Commands
    db.prepare(
      `INSERT INTO remote_support_sessions (id, business_id, session_code, scope, granted_by, status, expires_at, created_at)
       VALUES ('sup-test-1', ?, 'TG-SUP-TEST01', 'read_diagnostics', 'admin', 'active', ?, ?)`
    ).run(bizId, now + 3_600_000, now);
    const activeSup = db
      .prepare(`SELECT * FROM remote_support_sessions WHERE id = 'sup-test-1' AND status = 'active'`)
      .get() as any;
    assert.equal(activeSup.session_code, 'TG-SUP-TEST01');

    // Read-only session rejects write repair commands with 403, allows DB integrity check
    const deniedWrite = await dispatchAdminRemoteCommand({
      sessionCode: 'TG-SUP-TEST01',
      commandType: 'clear_login_lockouts',
      issuedBy: 'rootadmin',
      db,
    });
    assert.equal(deniedWrite.ok, false);
    if (!deniedWrite.ok) assert.equal(deniedWrite.status, 403);

    const allowedIntegrity = await dispatchAdminRemoteCommand({
      sessionCode: 'TG-SUP-TEST01',
      commandType: 'run_db_integrity_check',
      issuedBy: 'rootadmin',
      db,
    });
    assert.equal(allowedIntegrity.ok, true);
    if (allowedIntegrity.ok) assert.equal(allowedIntegrity.result?.healthy, true);

    db.prepare(`UPDATE remote_support_sessions SET status = 'revoked', revoked_at = ? WHERE id = 'sup-test-1'`).run(now + 1000);
    const revokedSup = db.prepare(`SELECT status FROM remote_support_sessions WHERE id = 'sup-test-1'`).get() as any;
    assert.equal(revokedSup.status, 'revoked');

    // Full-assisted local session executes repairs & feature-flag updates + notices
    db.prepare(
      `INSERT INTO remote_support_sessions (id, business_id, session_code, scope, granted_by, status, expires_at, created_at)
       VALUES ('sup-test-2', ?, 'TG-SUP-FULL02', 'full_assisted', 'admin', 'active', ?, ?)`
    ).run(bizId, now + 3_600_000, now);

    const localDetail = await getAdminRemoteSessionDetail('TG-SUP-FULL02', db);
    assert.ok(localDetail && localDetail.diagnostics.health.scaleErrorsCount >= 1);

    const resetRes = await dispatchAdminRemoteCommand({
      sessionCode: 'TG-SUP-FULL02',
      commandType: 'reset_stuck_jobs_and_scales',
      issuedBy: 'rootadmin',
      db,
    });
    assert.equal(resetRes.ok, true);

    const noticeRes = await dispatchAdminRemoteCommand({
      sessionCode: 'TG-SUP-FULL02',
      commandType: 'send_support_notice',
      payload: { message: 'Terazi PLU hataları uzaktan temizlendi.' },
      issuedBy: 'rootadmin',
      db,
    });
    assert.equal(noticeRes.ok, true);
    const latestNotice = getLatestSupportNotice(bizId, db);
    assert.equal(latestNotice?.message, 'Terazi PLU hataları uzaktan temizlendi.');

    // 18. Cross-Machine Remote Agent Queue (Windows/macOS/Linux Distro Heartbeat -> Command -> Result)
    const sampleDiag = await collectLocalSupportDiagnostics(bizId, db);
    const sync1 = upsertRemoteAgentNode(
      {
        sessionCode: 'TG-SUP-LINUX1',
        businessId: 'biz-remote-arch',
        businessName: 'Pardus Market Kasa 1',
        osPlatform: 'linux',
        osArch: 'x64',
        distroName: 'Pardus GNU/Linux 23.2',
        appVersion: '1.0.0',
        runtimeStrategy: 'plan_c_portable_kiosk',
        scope: 'full_assisted',
        expiresAt: now + 3_600_000,
        diagnostics: sampleDiag,
      },
      db
    );
    assert.equal(sync1.ok, true);
    assert.ok(listActiveAdminRemoteSessions(db).some((s) => s.sessionCode === 'TG-SUP-LINUX1' && s.distroName.includes('Pardus')));

    const queuedCmd = await dispatchAdminRemoteCommand({
      sessionCode: 'TG-SUP-LINUX1',
      commandType: 'clear_login_lockouts',
      issuedBy: 'rootadmin',
      db,
    });
    assert.equal(queuedCmd.ok, true);
    if (queuedCmd.ok) assert.equal(queuedCmd.executedImmediately, false);

    const sync2 = upsertRemoteAgentNode(
      {
        sessionCode: 'TG-SUP-LINUX1',
        businessId: 'biz-remote-arch',
        scope: 'full_assisted',
        expiresAt: now + 3_600_000,
        diagnostics: sampleDiag,
      },
      db
    );
    assert.equal(sync2.pendingCommands.length, 1);
    assert.equal(sync2.pendingCommands[0].commandType, 'clear_login_lockouts');

    revokeRemoteAgentNode('TG-SUP-LINUX1', db);
    assert.equal(listActiveAdminRemoteSessions(db).some((s) => s.sessionCode === 'TG-SUP-LINUX1'), false);
  } finally {
    closeDb();
    closeTenantRegistry();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test('Multi-Transport Scale Programming: IP TCP real socket, USB/Bluetooth payloads, instant price push, settings, hotkeys & commands', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-scale-prog-'));
  setDbPathForTesting(path.join(tmpRoot, 'scale_test.db'));
  initializeDatabaseSchema();
  seedInitialDatabase();

  const receivedTcpChunks: string[] = [];
  const server = net.createServer((socket) => {
    socket.on('data', (chunk) => {
      receivedTcpChunks.push(chunk.toString('ascii'));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const tcpPort = typeof addr === 'object' && addr ? addr.port : 4001;

  try {
    const db = getDb();
    const bizId = 'biz-tg-default';
    const now = Date.now();

    // 1. Verify vendor payload builders across ACLAS, CAS, DIGI
    const settingsBuf = buildScaleSettingsPayload(
      { ...DEFAULT_SCALE_PROGRAMMING_SETTINGS, barcodeFormat: 'EAN13_28', departmentCode: '05', headerLine1: 'TG MARKET' },
      'ACLAS'
    );
    const settingsTxt = settingsBuf.toString('ascii');
    assert.ok(settingsTxt.includes('!CFG|DEPT=05|BARCODE_PREFIX=28'));
    assert.ok(settingsTxt.includes('!HDR|1|TG MARKET'));

    const casSettings = buildScaleSettingsPayload(DEFAULT_SCALE_PROGRAMMING_SETTINGS, 'CAS').toString('ascii');
    assert.ok(casSettings.includes('W01CFG,01,27'));

    const digiHotkeys = buildHotkeyPayload(
      [{ keyNumber: 1, productId: 'p-1', pluCode: '0012', labelOverride: 'DOMATES' }],
      'DIGI'
    ).toString('ascii');
    assert.ok(digiHotkeys.includes('@KEY=1;PLU=0012;LBL=DOMATES'));

    assert.equal(buildScaleControlCommand('ZERO', 'ACLAS').toString('ascii'), '!ZERO\r\n');
    assert.equal(buildScaleControlCommand('TARE', 'CAS').toString('ascii'), 'KT\r\n');
    assert.ok(buildScaleControlCommand('SYNC_CLOCK', 'DIGI').toString('ascii').startsWith('@CLK='));

    // 2. Insert weighable product + IP, USB, and Bluetooth BLE scale profiles
    db.prepare(
      `INSERT INTO products (id, business_id, sector_key, barcode, plu_code, name, normalized_name, category_name, price, cost_price, vat_rate, stock, min_stock_alert, unit, is_weighable, status, created_at, updated_at)
       VALUES ('prod-scl-1', ?, 'market', '2700015000008', '0015', 'Antep Peyniri', 'antep peyniri', 'Şarküteri', 280, 200, 1, 25, 3, 'kg', 1, 'active', ?, ?)`
    ).run(bizId, now, now);

    db.prepare(
      `INSERT INTO scale_plu_profiles (id, business_id, name, brand, model, connection_type, ip_address, tcp_port, protocol, settings_json, is_active, created_at, updated_at)
       VALUES ('scl-ip-1', ?, 'Şarküteri IP', 'Aclas', 'LS2X', 'ethernet_tcp', '127.0.0.1', ?, 'ACLAS', ?, 1, ?, ?)`
    ).run(bizId, tcpPort, JSON.stringify({ ...DEFAULT_SCALE_PROGRAMMING_SETTINGS, departmentCode: '03' }), now, now);

    db.prepare(
      `INSERT INTO scale_plu_profiles (id, business_id, name, brand, model, connection_type, ip_address, tcp_port, serial_port, baud_rate, protocol, is_active, created_at, updated_at)
       VALUES ('scl-usb-1', ?, 'Kasa USB Terazi', 'CAS', 'ER-Plus', 'usb_serial', '0.0.0.0', 4001, 'COM5', 19200, 'CAS', 1, ?, ?)`
    ).run(bizId, now, now);

    db.prepare(
      `INSERT INTO scale_plu_profiles (id, business_id, name, brand, model, connection_type, ip_address, tcp_port, bluetooth_address, protocol, is_active, created_at, updated_at)
       VALUES ('scl-bt-1', ?, 'Mobil Bluetooth Terazi', 'Digi', 'SM-BT', 'bluetooth_ble', '0.0.0.0', 4001, 'DIGI-BLE-01', 'DIGI', 1, ?, ?)`
    ).run(bizId, now, now);

    // 3. Hotkeys assignment saved and included in sync_all
    const savedKeys = saveScaleHotkeys(bizId, 'scl-ip-1', [
      { keyNumber: 3, productId: 'prod-scl-1', pluCode: '0015', labelOverride: 'ANTEP PEYNIR' },
    ]);
    assert.equal(savedKeys.length, 1);
    assert.equal(getScaleHotkeys(bizId, 'scl-ip-1')[0].keyNumber, 3);

    // 4. Instant customer/product price change + immediate programming across IP, USB, and Bluetooth scales
    const pricePush = await quickUpdatePriceAndProgramScales({
      businessId: bizId,
      userId: 'usr-admin',
      username: 'admin',
      updates: [{ productId: 'prod-scl-1', price: 325.5, tareGrams: 15, shelfLifeDays: 7, isWeighable: true }],
    });
    assert.equal(pricePush.updatedCount, 1);
    assert.equal(pricePush.syncSummary.totalScales, 3);
    assert.equal(pricePush.syncSummary.successCount, 1); // IP TCP delivered immediately
    assert.equal(pricePush.syncSummary.pendingClientCount, 2); // USB & Bluetooth require browser client transport

    const updatedProd = db.prepare('SELECT price, attributes_json FROM products WHERE id = ?').get('prod-scl-1') as any;
    assert.equal(Number(updatedProd.price), 325.5);
    assert.ok(JSON.parse(updatedProd.attributes_json).tareGrams === 15);

    await new Promise((r) => setTimeout(r, 40));
    const tcpCombined = receivedTcpChunks.join('');
    assert.ok(
      tcpCombined.includes('!PLU|0015|00008|Antep Peyniri|32550|K|7|15|03|3'),
      `Unexpected TCP frame: ${tcpCombined}`
    );

    const usbRes = pricePush.syncSummary.results.find((r) => r.scaleId === 'scl-usb-1')!;
    assert.equal(usbRes.clientTransportRequired, true);
    assert.ok(usbRes.payloadText?.includes('W01PLU0015'));
    assert.ok(Boolean(usbRes.base64Payload));

    const btRes = pricePush.syncSummary.results.find((r) => r.scaleId === 'scl-bt-1')!;
    assert.equal(btRes.clientTransportRequired, true);
    assert.ok(btRes.payloadText?.includes('@PLU=0015;BC=00008;NM=Antep Peyniri;PR=32550'));

    // 5. Client-side USB/Bluetooth sync report persists log & status cleanly
    recordClientScaleSyncResult({
      businessId: bizId,
      scaleId: 'scl-bt-1',
      transport: 'bluetooth_ble',
      actionType: 'push_price',
      itemCount: 1,
      bytesSent: btRes.bytesSent,
      success: true,
    });
    const btProfile = db.prepare('SELECT last_status, programmed_items_count FROM scale_plu_profiles WHERE id = ?').get('scl-bt-1') as any;
    assert.equal(btProfile.last_status, 'synced');
    assert.equal(btProfile.programmed_items_count, 1);

    // 6. Full sync_all over IP TCP includes settings + hotkeys + PLU
    receivedTcpChunks.length = 0;
    const allRes = await programScaleTargets({
      businessId: bizId,
      action: 'sync_all',
      scaleIds: ['scl-ip-1'],
    });
    assert.equal(allRes.successCount, 1);
    await new Promise((r) => setTimeout(r, 40));
    const fullFrame = receivedTcpChunks.join('');
    assert.ok(fullFrame.includes('!CFG|DEPT=03'), `Unexpected fullFrame: ${fullFrame}`);
    assert.ok(fullFrame.includes('!KEY|3|0015|ANTEP PEYNIR'));
    assert.ok(fullFrame.includes('!PLU|0015|'));

    // 7. Universal Multi-Brand Coverage: every single protocol in ALL_SCALE_PROTOCOLS has catalog, payload & parser support
    const sampleItem = {
      pluCode: '0025',
      barcode: '2700025000001',
      name: 'Kars Kaşarı',
      unitPrice: 390.5,
      unit: 'kg',
      isWeighable: true,
      tareGrams: 10,
      shelfLifeDays: 14,
    };

    for (const proto of ALL_SCALE_PROTOCOLS) {
      const catEntry = findScaleCatalogEntry(undefined, undefined, proto);
      assert.equal(catEntry.protocol, proto, `Catalog entry missing for ${proto}`);

      const pluAscii = buildPluPayload([sampleItem], proto).toString('ascii');
      assert.ok(pluAscii.includes('0025') && pluAscii.includes('Kars Kasari'), `Bad PLU payload for ${proto}: ${pluAscii}`);

      const cfgAscii = buildScaleSettingsPayload(DEFAULT_SCALE_PROGRAMMING_SETTINGS, proto).toString('ascii');
      assert.ok(cfgAscii.length > 20, `Empty settings payload for ${proto}`);

      const mockFrame = generateMockScaleFrame(proto, 1.45, true, false);
      const parsedFrame = parseScaleData(mockFrame, proto);
      assert.equal(parsedFrame.isValid, true, `Parser failed for ${proto} on "${mockFrame}"`);
      assert.equal(parsedFrame.weight, 1.45, `Wrong weight for ${proto}`);
    }

    assert.ok(UNIVERSAL_SCALE_BRAND_CATALOG.length >= 25);
    assert.equal(getDefaultScalePollCommand('OHAUS'), 'P\r\n');
    assert.equal(getDefaultScalePollCommand('BIZERBA'), 'S\r\n');
    assert.equal(parseScaleData('S1101250', 'DATALOGIC').weight, 1.25);
    assert.ok(buildPluPayload([sampleItem], 'DIBAL').toString('ascii').startsWith('L10025;'));
    assert.ok(buildPluPayload([sampleItem], 'ISHIDA').toString('ascii').startsWith('PLU,0025,'));
    assert.ok(buildPluPayload([sampleItem], 'RONGTA').toString('ascii').startsWith('!RTPLU|0025|'));
    assert.ok(buildPluPayload([sampleItem], 'EPELSA').toString('ascii').startsWith('#EPELSA|PLU=0025'));
    assert.ok(buildPluPayload([sampleItem], 'BAYKON').toString('ascii').startsWith('$IND,0025,'));
    assert.ok(buildPluPayload([sampleItem], 'SARTORIUS').toString('ascii').startsWith('MEM;PLU=0025'));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  }
});

