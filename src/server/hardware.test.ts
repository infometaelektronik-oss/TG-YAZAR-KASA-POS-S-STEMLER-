import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  HARDWARE_PROTOCOLS,
  MARKET_HARDWARE_CATALOG,
  buildDriverConfigForModel,
  matchHardwareByDescriptors,
  normalizeHexId,
} from '../shared/hardwareCatalog.ts';
import {
  isBlockedHardwareAddress,
  pollScaleOverTcp,
  probeLanHardwarePorts,
  scanHostSerialAndUsbPorts,
  testOkcGmp3TcpHandshake,
} from './hardwareBridge.ts';
import { planAiHardwareSetup } from './hardwareAiPlanner.ts';
import { closeDb, getDb, setDbPathForTesting } from './db/connection.ts';
import { initializeDatabaseSchema, SCHEMA_VERSION } from './db/schema.ts';

let tempDir: string;
let tempDbPath: string;

test.before(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-hardware-test-'));
  tempDbPath = path.join(tempDir, 'tg_pos_hw.db');
  setDbPathForTesting(tempDbPath);
  initializeDatabaseSchema();
});

test.after(() => {
  closeDb();
  if (tempDir && fs.existsSync(tempDir)) {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Universal hardware catalog covers all 16 protocols and major POS/ÖKC/Scale/Printer/Scanner/KDS/NFC brands', () => {
  assert.equal(HARDWARE_PROTOCOLS.length, 16);
  assert.ok(MARKET_HARDWARE_CATALOG.length >= 55, `Expected >=55 models, got ${MARKET_HARDWARE_CATALOG.length}`);
  const protocolIds = new Set(HARDWARE_PROTOCOLS.map((p) => p.id));
  for (const required of [
    'gib_gmp3_okc',
    'gib_earsiv_tsm',
    'ethernet_tcp',
    'rs232_serial',
    'usb_serial',
    'webusb_hid',
    'esc_pos',
    'zpl_tspl_cpcl',
    'opos_upos_javapos',
    'ipp_snmp_print',
    'webbluetooth_gatt',
    'nfc_rfid_msr',
    'kds_display',
    'bluetooth_spp',
    'keyboard_wedge',
    'browser_print',
  ]) {
    assert.ok(protocolIds.has(required as any), `Missing protocol ${required}`);
  }

  const brands = new Set(MARKET_HARDWARE_CATALOG.map((m) => m.brand));
  for (const expectedBrand of [
    'Beko',
    'Ingenico',
    'Hugin',
    'Profilo',
    'Vera',
    'Pavo',
    'Inpos',
    'Paygo',
    'VeriFone',
    'PAX',
    'Olivetti',
    'Datecs',
    'Sunmi',
    'CAS',
    'Aclas',
    'TEM',
    'Dikomsan',
    'Desis',
    'Mettler Toledo',
    'Bizerba',
    'Digi',
    'Ishida',
    'Dibal',
    'Baykon',
    'Epson',
    'Star Micronics',
    'Bixolon',
    'Xprinter',
    'HPRT',
    'Citizen',
    'Brother',
    'Zebra',
    'TSC',
    'Honeywell',
    'Datalogic',
    'ACS',
    'TG KDS / Evrensel',
  ]) {
    assert.ok(brands.has(expectedBrand), `Missing hardware brand ${expectedBrand}`);
  }
});

test('Descriptor matching accurately identifies Epson, Ingenico, Honeywell and FTDI devices', () => {
  assert.equal(normalizeHexId(0x04b8), '04b8');
  assert.equal(normalizeHexId('0x0B00'), '0b00');

  const epson = matchHardwareByDescriptors({ usbVendorId: '04b8', productName: 'TM-T20III' });
  assert.equal(epson.matchedModels[0]?.brand, 'Epson');
  assert.ok(epson.confidence >= 80);

  const ingenico = matchHardwareByDescriptors({ usbVendorId: '0b00', productName: 'Move/5000F' });
  assert.equal(ingenico.matchedModels[0]?.brand, 'Ingenico');
  assert.equal(ingenico.matchedModels[0]?.category, 'okc_pos');

  const honeywell = matchHardwareByDescriptors({ usbVendorId: '0c2e', manufacturer: 'Honeywell' });
  assert.equal(honeywell.matchedModels[0]?.category, 'scanner');
  assert.equal(honeywell.matchedModels[0]?.brand, 'Honeywell');

  const ftdi = matchHardwareByDescriptors({ usbVendorId: '0403' });
  assert.equal(ftdi.vendorDescriptor?.vendorName, 'FTDI');
  assert.ok(ftdi.matchedModels.length > 0);
});

test('buildDriverConfigForModel generates valid config patches across categories', () => {
  const beko = MARKET_HARDWARE_CATALOG.find((m) => m.id === 'okc-beko-220tr')!;
  const bekoCfg = buildDriverConfigForModel(beko, { portOrAddress: '192.168.1.155', tcpPort: 5000 });
  assert.equal(bekoCfg.configKey, 'okc');
  assert.equal(bekoCfg.configPatch.ipAddress, '192.168.1.155');
  assert.equal(bekoCfg.configPatch.tcpPort, 5000);

  const cas = MARKET_HARDWARE_CATALOG.find((m) => m.id === 'scale-cas-er-plus')!;
  const casCfg = buildDriverConfigForModel(cas, { portOrAddress: 'COM2', baudRate: 9600 });
  assert.equal(casCfg.configKey, 'scale');
  assert.equal(casCfg.configPatch.protocol, 'CAS');
  assert.equal(casCfg.configPatch.port, 'COM2');

  const aclas = MARKET_HARDWARE_CATALOG.find((m) => m.id === 'scale-aclas-ls2x')!;
  assert.ok(aclas, 'Aclas LS2X Ethernet scale must be in catalog');
  const aclasCfg = buildDriverConfigForModel(aclas, { portOrAddress: '192.168.1.55', tcpPort: 5002 });
  assert.equal(aclasCfg.configKey, 'scale');
  assert.equal(aclasCfg.configPatch.mode, 'ethernet');
  assert.equal(aclasCfg.configPatch.protocol, 'ACLAS');
  assert.equal(aclasCfg.configPatch.ipAddress, '192.168.1.55');
  assert.equal(aclasCfg.configPatch.tcpPort, 5002);
  assert.equal(aclasCfg.configPatch.pollCommand, 'W\r\n');
});

test('Host scanner, SSRF protection, and real local TCP probing work safely', async () => {
  const hostPorts = scanHostSerialAndUsbPorts();
  assert.ok(Array.isArray(hostPorts));

  assert.equal(isBlockedHardwareAddress('169.254.169.254'), true);
  assert.equal(isBlockedHardwareAddress('0.0.0.0'), true);
  assert.equal(isBlockedHardwareAddress('192.168.1.150'), false);

  const blockedProbe = await probeLanHardwarePorts([{ ipAddress: '169.254.169.254', tcpPort: 80 }]);
  assert.equal(blockedProbe.length, 0);

  // Spin up ephemeral local TCP listener simulating a real POS printer/OKC socket
  const server = net.createServer((socket) => {
    socket.end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as net.AddressInfo;

  try {
    const okcHandshake = await testOkcGmp3TcpHandshake({
      ipAddress: '127.0.0.1',
      tcpPort: addr.port,
      brand: 'Beko 220 TR',
    });
    assert.equal(okcHandshake.success, true);

    const lanHits = await probeLanHardwarePorts([{ ipAddress: '127.0.0.1', tcpPort: addr.port }]);
    assert.equal(lanHits.length, 1);
    assert.equal(lanHits[0].isLiveReachable, true);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // Spin up ephemeral local TCP listener simulating an Aclas Ethernet scale responding to 'W\r\n'
  const aclasServer = net.createServer((socket) => {
    socket.on('data', (buf) => {
      if (buf.toString('utf8').includes('W')) {
        socket.write('ST,GS,+003.250kg\r\n');
      }
    });
  });

  await new Promise<void>((resolve) => aclasServer.listen(0, '127.0.0.1', () => resolve()));
  const aclasAddr = aclasServer.address() as net.AddressInfo;

  try {
    const aclasRes = await pollScaleOverTcp({
      ipAddress: '127.0.0.1',
      tcpPort: aclasAddr.port,
      protocol: 'ACLAS',
      timeoutMs: 1500,
    });
    assert.equal(aclasRes.success, true);
    assert.equal(aclasRes.parsedWeight, 3.25);
    assert.equal(aclasRes.isStable, true);
  } finally {
    await new Promise<void>((resolve) => aclasServer.close(() => resolve()));
  }
});

test('SQLite schema v8 hardware_devices & hardware_configs persistence', () => {
  assert.ok(SCHEMA_VERSION >= 8);
  const db = getDb();
  const now = Date.now();
  db.prepare(
    `INSERT INTO hardware_devices (
       id, business_id, device_id, category, brand, model, protocol, connection_type,
       port_or_address, tcp_port, driver_package, driver_version, detection_source,
       connection_status, is_default, installed_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    'hw-test-1',
    'biz-default',
    'okc-ingenico-move5000f',
    'okc_pos',
    'Ingenico',
    'Move/5000F',
    'gib_gmp3_okc',
    'ethernet_tcp',
    '192.168.1.150',
    4100,
    'TG-OKC-Ingenico-GMP3',
    '5.0.4',
    'catalog_profile',
    'driver_ready',
    now,
    now
  );

  const row = db
    .prepare('SELECT brand, model, driver_package FROM hardware_devices WHERE id = ?')
    .get('hw-test-1') as any;
  assert.equal(row.brand, 'Ingenico');
  assert.equal(row.model, 'Move/5000F');
  assert.equal(row.driver_package, 'TG-OKC-Ingenico-GMP3');
});

test('AI hardware planner recommends sector baseline driver profiles cleanly when explicitly opted in', async () => {
  const prevKey = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const defaultPlan = await planAiHardwareSetup({
      scannedCandidates: [],
      businessSector: 'kafe',
    });
    assert.equal(defaultPlan.plannedInstalls.length, 0);

    const plan = await planAiHardwareSetup({
      scannedCandidates: [],
      businessSector: 'kafe',
      includeSectorBaselineIfEmpty: true,
    });
    assert.ok(plan.plannedInstalls.length >= 3);
    assert.ok(plan.plannedInstalls.some((i) => i.model.category === 'okc_pos'));
    assert.ok(plan.plannedInstalls.some((i) => i.model.category === 'kds'));
    assert.ok(plan.plannedInstalls.every((i) => i.connectionStatus === 'driver_ready'));
  } finally {
    if (prevKey) process.env.GEMINI_API_KEY = prevKey;
  }
});

test('Descriptor matcher rejects false positives on raw OS ports and generic USB-UART bridges', () => {
  const ttyS3 = matchHardwareByDescriptors({ portPath: '/dev/ttyS3' });
  assert.equal(ttyS3.matchedModels.length, 0, '/dev/ttyS3 must not match Desis S3 scale');
  assert.equal(ttyS3.confidence, 0);

  const ch340 = matchHardwareByDescriptors({
    usbVendorId: '1a86',
    usbProductId: '7523',
    productName: 'USB Serial',
  });
  assert.equal(ch340.vendorDescriptor?.vendorName, 'QinHeng Electronics');
  assert.ok(ch340.confidence < 55, 'Generic CH340 without brand text must stay below auto-install confidence');
});
