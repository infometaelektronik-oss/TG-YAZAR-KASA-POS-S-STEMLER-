import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseMusteriEkranIni,
  serializeMusteriEkranIni,
  getVisibleCustomerDisplayColumns,
} from '../shared/customerDisplayConfig.ts';
import {
  decodeStockCardBytes,
  parseStockCardCsv,
  parseTurkishNumber,
  STOCK_CARD_CSV_COLUMNS,
} from '../shared/stockCardCsvParser.ts';
import {
  MARKET_HARDWARE_CATALOG,
  buildDriverConfigForModel,
  matchHardwareByDescriptors,
} from '../shared/hardwareCatalog.ts';
import {
  MARKET_CATEGORIES,
  classifyMarketProduct,
  foldTurkishSearchText,
  matchBarcodeCandidates,
} from '../shared/marketCategoryClassifier.ts';
import { isUserPriorityProduct } from './scraper/autoImporter.ts';

test('MusteriEkran_bb1fe94d.ini parses all 11 DevExpress columns and round-trips cleanly', () => {
  const raw = fs.readFileSync('public/assets/aistudio/MusteriEkran_bb1fe94d.ini', 'utf8');
  const cfg = parseMusteriEkranIni(raw, 'MusteriEkran_bb1fe94d.ini');

  assert.equal(cfg.version, 2);
  assert.equal(cfg.sourceDpi, 96);
  assert.equal(cfg.bandCaption, 'ALIŞVERİŞ SEPETİ');
  assert.equal(cfg.columns.length, 11);

  const visible = getVisibleCustomerDisplayColumns(cfg);
  assert.equal(visible.length, 8);
  assert.deepEqual(
    visible.map((c) => c.key),
    ['cBARKOD', 'cURUNADI', 'cADET', 'cBRFIYAT', 'cINDIRIM', 'cINDTUTAR', 'cTUTAR', 'cNetTutar']
  );

  const barcodeCol = cfg.columns.find((c) => c.key === 'cBARKOD')!;
  assert.equal(barcodeCol.caption, 'BARKOD NO');
  assert.equal(barcodeCol.realWidth, 87);
  assert.equal(barcodeCol.visible, true);

  const vatCol = cfg.columns.find((c) => c.key === 'cKDVORAN')!;
  assert.equal(vatCol.visible, false);
  assert.equal(vatCol.caption, 'KDV %');

  // Round-trip serialization
  const exported = serializeMusteriEkranIni(cfg);
  const reparsed = parseMusteriEkranIni(exported, 'exported.ini');
  assert.equal(reparsed.bandCaption, cfg.bandCaption);
  assert.deepEqual(
    reparsed.columns.map((c) => ({ k: c.key, v: c.visible, w: c.realWidth, i: c.index })),
    cfg.columns.map((c) => ({ k: c.key, v: c.visible, w: c.realWidth, i: c.index }))
  );
});

test('stok_kart_ed8f9a59.csv decodes Windows-1254 Turkish text and parses all 49 columns accurately', () => {
  const buf = fs.readFileSync('public/assets/aistudio/stok_kart_ed8f9a59.csv');
  const { text, encoding } = decodeStockCardBytes(buf);
  assert.equal(encoding, 'windows-1254');
  assert.equal((text.match(/\uFFFD/g) || []).length, 0, 'No replacement chars allowed after decode');

  const parsed = parseStockCardCsv(text, 'market', encoding);
  assert.equal(parsed.stats.format, 'legacy_stock_card');
  assert.equal(parsed.stats.delimiter, '\t');
  assert.equal(parsed.stats.headers.length, STOCK_CARD_CSV_COLUMNS.length);
  assert.ok(parsed.products.length > 1400, `Expected >1400 rows, got ${parsed.products.length}`);

  const kinder = parsed.products.find((p) => p.barcode === '80177609');
  assert.ok(kinder, 'Expected KİNDER product');
  assert.equal(kinder!.name, 'KİNDER CHOCOLATE4X50G');
  assert.equal(kinder!.price, 75);
  assert.equal(kinder!.stock, -1);

  const arko = parsed.products.find((p) => p.barcode === '8690506525927');
  assert.ok(arko, 'Expected ARKO product');
  assert.equal(arko!.name, 'ARKO TIRAŞ KÖPÜĞÜ 200 ML KLASİK');

  assert.equal(parseTurkishNumber('47,5'), 47.5);
  assert.equal(parseTurkishNumber('1.234,56'), 1234.56);
});

test('USB 2nd screen graphic bridge adapters match accurately and build driver config', () => {
  const displayLink = matchHardwareByDescriptors({ usbVendorId: '17e9', productName: 'USB3 Display' });
  assert.equal(displayLink.vendorDescriptor?.vendorName, 'DisplayLink');
  assert.equal(displayLink.matchedModels[0]?.id, 'usb-display-displaylink');
  assert.ok(displayLink.confidence >= 65);

  const fl2000 = matchHardwareByDescriptors({ usbVendorId: '1d5c' });
  assert.equal(fl2000.matchedModels[0]?.id, 'usb-display-fresco-fl2000');

  const smi = matchHardwareByDescriptors({ usbVendorId: '090c' });
  assert.equal(smi.matchedModels[0]?.id, 'usb-display-silicon-motion');

  const ms = matchHardwareByDescriptors({ usbVendorId: '345f' });
  assert.equal(ms.matchedModels[0]?.id, 'usb-display-macrosilicon-ms912x');

  const mct = matchHardwareByDescriptors({ usbVendorId: '0711' });
  assert.equal(mct.matchedModels[0]?.id, 'usb-display-mct-trigger');

  const model = MARKET_HARDWARE_CATALOG.find((m) => m.id === 'usb-display-displaylink')!;
  const cfg = buildDriverConfigForModel(model);
  assert.equal(cfg.configKey, 'vfd');
  assert.equal(cfg.configPatch.displayMode, 'usb_display');
  assert.equal(cfg.configPatch.autoOpenOnSecondMonitor, true);
});

test('Turkish-safe search folding, barcode normalization, and market category classification', () => {
  // JS `.toLowerCase()` fails on Turkish İ combining dot; foldTurkishSearchText fixes it
  assert.equal(foldTurkishSearchText('KİNDER CHOCOLATE4X50G').includes('kinder'), true);
  assert.equal(foldTurkishSearchText('FAİRY PLATINUM').includes('fairy'), true);
  assert.equal(foldTurkishSearchText('SÜTAŞ ÇİLEKLİ').includes('sutas'), true);
  assert.equal(foldTurkishSearchText('PARLIAMENT NİGHT').includes('night'), true);

  // Barcode normalization (leading zeros, alpha prefix, PLU, pack/box codes)
  assert.equal(matchBarcodeCandidates('000001', '8690504000011', '000001'), true);
  assert.equal(matchBarcodeCandidates('1', '8690504000011', '000001'), true);
  assert.equal(matchBarcodeCandidates('A8690536845125', '8690536845125'), true);
  assert.equal(matchBarcodeCandidates('8690001112223', '8690001110001', undefined, undefined, { packBarcode: '8690001112223' }), true);
  assert.equal(matchBarcodeCandidates('9999999999999', '8690536845125'), false);

  // Category classification accuracy on tricky Turkish retail products
  assert.ok(MARKET_CATEGORIES.length >= 18);
  assert.equal(classifyMarketProduct('KİNDER CHOCOLATE4X50G'), 'ATIŞTIRMALIK');
  assert.equal(classifyMarketProduct('FAİRY PLATINUM 30 LU'), 'TEMİZLİK & DETERJAN');
  assert.equal(classifyMarketProduct('ARKO TIRAŞ KÖPÜĞÜ 200 ML KLASİK'), 'KİŞİSEL BAKIM');
  assert.equal(classifyMarketProduct('ASPİRİN'), 'KİŞİSEL BAKIM');
  assert.equal(classifyMarketProduct('Coca-Cola Orijinal Tat 1000 ml'), 'İÇECEK');
  assert.equal(classifyMarketProduct('LİPTON 330 ML ŞEFTALİ'), 'İÇECEK');
  assert.equal(classifyMarketProduct('LİPTON YELLOW LABEL 48Lİ DEMLİK SÜZEN POŞET ÇAY'), 'ÇAY & KAHVE');
  assert.equal(classifyMarketProduct('PARLIAMENT NİGHT BLUE KS RCB'), 'TÜTÜN & ÇAKMAK');
  assert.equal(classifyMarketProduct('ACK LED 15 W E27 6500K (BEYAZ) 880 LM'), 'EV & YAŞAM');
  assert.equal(classifyMarketProduct('PLASTİK TOP'), 'EV & YAŞAM');
  assert.equal(classifyMarketProduct('Köy Ekmeği Taş Fırın'), 'FIRIN & EKMEK');
  assert.equal(classifyMarketProduct('KEMAL KÜKRER ELMA SİRKESİ 500ML.'), 'TEMEL GIDA & BAKLİYAT');
  assert.equal(classifyMarketProduct('500ML ELMA PET VEFA'), 'TEMEL GIDA & BAKLİYAT');
  assert.equal(classifyMarketProduct('SÜPER BOY PAT.CİPS LAYS TUZ&SİRKE'), 'ATIŞTIRMALIK');
  assert.equal(classifyMarketProduct('LAYS FIRINDAN 92GR'), 'ATIŞTIRMALIK');
  assert.equal(classifyMarketProduct('FIRINDAN  HASAT'), 'ATIŞTIRMALIK');
  assert.equal(classifyMarketProduct('ETİ HOŞBEŞ HİNDİSTAN CEVİZİ GOFRET 142GR'), 'ATIŞTIRMALIK');
  assert.equal(classifyMarketProduct('ETİ BALIK KRAKER'), 'ATIŞTIRMALIK');
  assert.equal(classifyMarketProduct('Sütaş Tam Yağlı Süt 1 L'), 'SÜT & KAHVALTILIK');
  assert.equal(classifyMarketProduct('KARTON BARDAK'), 'KAĞIT ÜRÜNLERİ');

  // Uploaded stock list priority protection
  assert.equal(isUserPriorityProduct('stk-1541'), true);
  assert.equal(isUserPriorityProduct('custom-123', JSON.stringify({ source: 'stock_card_import' })), true);
  assert.equal(isUserPriorityProduct('custom-456', JSON.stringify({ priorityLocked: '1' })), true);
  assert.equal(isUserPriorityProduct('p-scr-1797688306816-k3cn'), false);
  assert.equal(isUserPriorityProduct('p-ref-7', JSON.stringify({ brand: 'Test' })), false);
});

