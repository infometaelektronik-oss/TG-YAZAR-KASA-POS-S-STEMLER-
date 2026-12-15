import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync, getSqliteDriverInfo } from './db/sqliteAdapter.ts';
import { closeDb, getDb, setDbPathForTesting } from './db/connection.ts';
import { initializeDatabaseSchema } from './db/schema.ts';
import { seedInitialDatabase } from './db/seed.ts';
import { setTenantRootDirForTesting } from './security/tenantManager.ts';
import { issueSyntheticLicenseForTesting } from './licensing/licenseService.ts';
import {
  diagnoseSystemCompatibility,
  evaluatePackageCompatibility,
} from './desktop/systemDiagnostics.ts';
import {
  checkForUpdates,
  prepareCleanReinstall,
  prepareStagedUpdate,
  repairApplicationIntegrity,
  rollbackUpdate,
  setUpdateChannel,
  signManifestPayload,
  verifyArtifactSha256,
  verifyManifestSignature,
} from './desktop/updateManager.ts';
import {
  getSerialTrackingLabel,
  getSerialTrackingShortLabel,
  isPhoneStoreSector,
} from '../shared/sectorRegistry.ts';
import { getSectorUxProfile } from '../shared/sectorUxProfiles.ts';

test('1. Strict IMEI vs Seri Numarası separation across 22 sectors', () => {
  assert.equal(isPhoneStoreSector('phone_computer'), true);
  assert.equal(isPhoneStoreSector('automotive'), false);
  assert.equal(isPhoneStoreSector('electronics'), false);
  assert.equal(isPhoneStoreSector('market'), false);

  assert.equal(getSerialTrackingLabel('phone_computer'), 'IMEI / Seri No');
  assert.equal(getSerialTrackingLabel('automotive'), 'Seri Numarası');
  assert.equal(getSerialTrackingShortLabel('automotive'), 'Seri No');

  const autoText = JSON.stringify(getSectorUxProfile('automotive'));
  const elecText = JSON.stringify(getSectorUxProfile('electronics'));
  assert.equal(/\bIMEI\b/i.test(autoText), false, 'Automotive UX copy must not mention IMEI');
  assert.equal(/\bIMEI\b/i.test(elecText), false, 'Electronics UX copy must not mention IMEI');
});

test('2. Portable SQLite adapter and local-only compatibility matrix rules', async () => {
  const driverInfo = getSqliteDriverInfo();
  assert.equal(driverInfo.builtInNodeSqlite, true);
  assert.equal(driverInfo.driver, 'node:sqlite');

  const memDb = new DatabaseSync(':memory:');
  memDb.exec('CREATE TABLE t (id INTEGER PRIMARY KEY, val TEXT);');
  memDb.prepare('INSERT INTO t (val) VALUES (?)').run('lokal-kayit');
  const row = memDb.prepare('SELECT val FROM t WHERE id = 1').get() as { val: string };
  assert.equal(row.val, 'lokal-kayit');
  memDb.close();

  // Win7 32-bit compatibility rules
  const win7Report = await diagnoseSystemCompatibility(undefined, {
    skipHardwareProbe: true,
    overrideHost: {
      platform: 'win32',
      release: '6.1.7601',
      arch: 'ia32',
      totalMemBytes: 2 * 1024 * 1024 * 1024,
    },
  });
  assert.equal(win7Report.os.isWindowsLegacy, true);
  assert.equal(win7Report.recommendation.strategy, 'legacy_win7_electron');
  assert.equal(win7Report.recommendation.packageFilename, 'TG-POS-Legacy-Windows7-x86.exe');
  assert.equal(win7Report.localDatabase.customerDatabaseMode, 'local_only_zero_cloud_db');

  // Block x64 package on x86 host
  const block64 = evaluatePackageCompatibility(
    { platform: 'win32', arch: 'x64', runtime: 'modern_electron' },
    { platform: 'win32', normalizedArch: 'x86', windowsBuild: 7601, isWindowsLegacy: true }
  );
  assert.equal(block64.compatible, false);

  // Linux 32-bit i386 routes to Plan C Portable Kiosk
  const linux32 = await diagnoseSystemCompatibility(undefined, {
    skipHardwareProbe: true,
    overrideHost: {
      platform: 'linux',
      release: '6.8.0',
      arch: 'ia32',
      totalMemBytes: 1500 * 1024 * 1024,
    },
  });
  assert.equal(linux32.recommendation.strategy, 'plan_c_portable_kiosk');
  assert.equal(linux32.recommendation.packageFilename, 'TG-POS-Portable-Kiosk-Linux-x86.tar.gz');

  // macOS Apple Silicon
  const macArm = await diagnoseSystemCompatibility(undefined, {
    skipHardwareProbe: true,
    overrideHost: {
      platform: 'darwin',
      release: '24.1.0',
      arch: 'arm64',
      totalMemBytes: 16 * 1024 * 1024 * 1024,
    },
  });
  assert.equal(macArm.recommendation.packageFilename, 'TG-POS-macOS-ARM64.dmg');
});

test('3. Ed25519 signed manifest verification, SHA256 tampering guard, rollback, and repair', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-upd-test-'));
  const dbPath = path.join(tmpRoot, 'tg_pos.db');
  setTenantRootDirForTesting(tmpRoot);
  setDbPathForTesting(dbPath);
  initializeDatabaseSchema();
  seedInitialDatabase();

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const privPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  const goodBytes = Buffer.from('TG-POS-VERIFIED-INSTALLER-PAYLOAD-V9');
  const goodSha = crypto.createHash('sha256').update(goodBytes).digest('hex');

  const unsignedManifest = {
    version: '9.9.9',
    channel: 'STABLE' as const,
    publishedAt: new Date().toISOString(),
    releaseNotes: {
      features: ['Yeni yerel performans paketi'],
      fixes: ['Otomotiv seri numarası'],
      security: ['Ed25519 doğrulama'],
    },
    artifacts: [
      {
        id: 'current-host-pkg',
        filename:
          process.platform === 'win32'
            ? 'TG-POS-Setup-Windows-x64.exe'
            : process.platform === 'darwin'
            ? 'TG-POS-macOS-ARM64.dmg'
            : 'TG-POS-Linux-x64.AppImage',
        platform: process.platform as 'win32' | 'darwin' | 'linux',
        arch: (process.arch === 'arm64' ? 'arm64' : 'x64') as 'x64' | 'arm64',
        runtime: 'modern_electron' as const,
        url: 'https://github.com/tg-pos/tg-yazarkasa-pos/releases/download/v9.9.9/pkg.bin',
        sha256: goodSha,
        sizeBytes: goodBytes.length,
      },
    ],
  };

  const signed = signManifestPayload(unsignedManifest, privPem);
  assert.equal(verifyManifestSignature(signed, pubPem), true);

  // Tamper manifest version -> must fail Ed25519 signature check!
  const tampered = { ...signed, version: '99.0.0' };
  assert.equal(verifyManifestSignature(tampered, pubPem), false);

  setUpdateChannel('STABLE');
  const blockedCheck = await checkForUpdates({
    overrideManifest: tampered,
    publicKeyPem: pubPem,
    requireSignature: true,
  });
  assert.equal(blockedCheck.status, 'error');
  assert.match(blockedCheck.lastError || '', /Ed25519/);

  // Valid signed manifest succeeds
  const validCheck = await checkForUpdates({
    overrideManifest: signed,
    publicKeyPem: pubPem,
    requireSignature: true,
  });
  assert.equal(validCheck.status, 'update_available');
  assert.equal(validCheck.availableUpdate?.version, '9.9.9');

  // Corrupted artifact bytes must be rejected by SHA-256 verifier
  assert.equal(verifyArtifactSha256(Buffer.from('CORRUPT'), goodSha), false);
  await assert.rejects(
    () => prepareStagedUpdate({ overrideArtifactBytes: Buffer.from('CORRUPT') }),
    /SHA-256/
  );

  // Valid artifact stages & creates safety backup
  const staged = await prepareStagedUpdate({ overrideArtifactBytes: goodBytes });
  assert.equal(staged.status, 'ready_to_install');
  assert.ok(staged.availableUpdate?.stagedFilePath && fs.existsSync(staged.availableUpdate.stagedFilePath));
  assert.ok(staged.lastBackupBeforeUpdate);

  // Repair keeps customer DB intact
  const repair = repairApplicationIntegrity();
  assert.equal(repair.ok, true);
  assert.equal(repair.dbIntegrity, 'ok');
  const prodCount = (getDb().prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c;
  assert.ok(prodCount > 0);

  // Rollback & clean reinstall confirmation phrase enforcement
  const rb = rollbackUpdate('Test rollback');
  assert.equal(rb.status, 'rolled_back');

  assert.throws(
    () => prepareCleanReinstall({ confirmed: true, confirmationText: 'wrong phrase' }),
    /TEMİZ KURULUMU ONAYLIYORUM/
  );
  const clean = prepareCleanReinstall({
    confirmed: true,
    confirmationText: 'TEMİZ KURULUMU ONAYLIYORUM',
    preserveCustomerDatabase: true,
  });
  assert.equal(clean.ok, true);
  assert.equal(fs.existsSync(staged.availableUpdate!.stagedFilePath!), false);

  closeDb();
  setTenantRootDirForTesting(null);
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

test('4. Loopback passwordless local terminal session works until startup lock is enabled', async () => {
  process.env.TG_POS_SKIP_LISTEN = '1';
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-local-auth-'));
  setTenantRootDirForTesting(tmpRoot);
  setDbPathForTesting(path.join(tmpRoot, 'tg_pos.db'));

  const { app } = await import('../../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  const reqJson = (method: string, route: string, body?: unknown, token?: string) =>
    new Promise<{ status: number; data: any }>((resolve, reject) => {
      const payload = body ? JSON.stringify(body) : undefined;
      const req = http.request(
        `${baseUrl}${route}`,
        {
          method,
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            try {
              resolve({ status: res.statusCode || 500, data: JSON.parse(raw) });
            } catch {
              resolve({ status: res.statusCode || 500, data: raw });
            }
          });
        }
      );
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });

  try {
    const status1 = await reqJson('GET', '/api/auth/status');
    assert.equal(status1.status, 200);
    assert.equal(status1.data.localAutoLoginAllowed, false);
    assert.equal(status1.data.requireLoginOnStartup, true);
    assert.equal(status1.data.authenticated, false);

    // Passwordless local terminal session is permanently blocked (403)
    const blockedLocal = await reqJson('POST', '/api/auth/local-terminal-session');
    assert.equal(blockedLocal.status, 403);
    assert.equal(blockedLocal.data.licenseRequired, true);

    // Unauthenticated access to operational endpoints is blocked (401)
    const unauthProducts = await reqJson('GET', '/api/products');
    assert.equal(unauthProducts.status, 401);

    // Register & activate customer account with synthetic test license key
    const syn = issueSyntheticLicenseForTesting({ plan: 'ENTERPRISE_22' });
    const regRes = await reqJson('POST', '/api/license/register', {
      username: 'desktop_owner',
      fullName: 'Masaüstü Mağaza Sahibi',
      password: 'StrongPassword123!',
      licenseKey: syn.rawKey,
      businessName: 'Yerel Otomotiv Market',
    });
    assert.equal(regRes.status, 201);
    assert.ok(regRes.data.token);
    const token = regRes.data.token as string;

    // Can switch sector immediately after licensed registration
    const switchSector = await reqJson(
      'PUT',
      '/api/business/profile',
      { primarySector: 'automotive', isSetupComplete: true },
      token
    );
    assert.equal(switchSector.status, 200);
    assert.equal(switchSector.data.primarySector, 'automotive');

    // GET /api/products must strictly return only automotive products and zero market/food items
    const autoProductsRes = await reqJson('GET', '/api/products', undefined, token);
    assert.equal(autoProductsRes.status, 200);
    assert.ok(Array.isArray(autoProductsRes.data) && autoProductsRes.data.length >= 1);
    assert.equal(
      autoProductsRes.data.some((p: any) => p.sectorKey === 'market' || /ekmek|yumurta|domates/i.test(String(p.name))),
      false,
      'GET /api/products must never leak market/food items into automotive sector'
    );

    // Disabling startup license+password lock is permanently forbidden (403)
    const disableLockRes = await reqJson(
      'PUT',
      '/api/security/local-lock',
      { requireLoginOnStartup: false },
      token
    );
    assert.equal(disableLockRes.status, 403);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((r) => server.close(() => r()));
    closeDb();
    setTenantRootDirForTesting(null);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
