import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { closeDb, getDb, setDbPathForTesting } from './db/connection.ts';
import { initializeDatabaseSchema } from './db/schema.ts';
import { seedInitialDatabase } from './db/seed.ts';
import {
  closeTenantRegistry,
  setTenantRootDirForTesting,
} from './security/tenantManager.ts';
import { OFFICIAL_LICENSE_CATALOG } from './licensing/licenseCatalog.ts';
import {
  hashLicenseKey,
  issueSyntheticLicenseForTesting,
  maskLicenseKey,
  normalizeLicenseKey,
  setLicenseStatus,
} from './licensing/licenseService.ts';

test('License & Zero-Bypass PoC Suite: registration, login, brute-force lock, revocation, and zero plaintext exposure', async () => {
  process.env.TG_POS_SKIP_LISTEN = '1';

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-license-test-'));
  const mainDbPath = path.join(tmpRoot, 'main-license.db');
  const tenantsRoot = path.join(tmpRoot, 'tenants');

  closeDb();
  setDbPathForTesting(mainDbPath);
  setTenantRootDirForTesting(tenantsRoot);
  initializeDatabaseSchema();
  seedInitialDatabase();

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
    const db = getDb();

    // 1. Catalog seeded with 25 hashed licenses (ZERO plaintext keys stored in DB or catalog source)
    assert.equal(OFFICIAL_LICENSE_CATALOG.length, 25);
    const catalogCount = (db.prepare("SELECT COUNT(*) as c FROM licenses WHERE id LIKE 'lic-%'").get() as any).c;
    assert.ok(catalogCount >= 25);
    const sampleRows = db.prepare('SELECT id, key_hash, key_hint FROM licenses LIMIT 10').all() as any[];
    for (const r of sampleRows) {
      assert.equal(r.key_hash.length, 64);
      assert.ok(String(r.key_hint).includes('****'));
    }

    // 2. Unauthenticated status exposes NO plaintext keys and marks authenticated=false
    const authStatus = await reqJson('GET', '/api/auth/status');
    assert.equal(authStatus.status, 200);
    assert.equal(authStatus.data.authenticated, false);
    assert.equal(authStatus.data.localAutoLoginAllowed, false);
    assert.equal(authStatus.data.requiresLicenseRegistration, true);

    const licStatus = await reqJson('GET', '/api/license/status');
    assert.equal(licStatus.status, 200);
    assert.equal(licStatus.data.licensed, false);
    assert.equal(licStatus.data.requiresRegistration, true);
    assert.ok(!JSON.stringify(licStatus.data).includes('TGPOS-') || String(licStatus.data.keyHint || '').includes('****'));

    // 3. Zero-bypass enforcement across ALL operational routes before registration/login
    const protectedGets = [
      '/api/products',
      '/api/business/profile',
      '/api/business/bi',
      '/api/sales',
      '/api/customers',
      '/api/shifts',
      '/api/warehouses',
      '/api/suppliers',
      '/api/z-reports',
      '/api/backups',
      '/api/security/overview',
      '/api/updates/status',
      '/api/hardware/catalog',
      '/api/hardware/devices',
      '/api/scraper/overview',
      '/api/scraper/categories',
    ];
    for (const ep of protectedGets) {
      const r = await reqJson('GET', ep);
      assert.equal(r.status, 401, `Expected 401 for unauthenticated GET ${ep}, got ${r.status}`);
    }

    const protectedPosts = [
      { route: '/api/sales/complete', body: { items: [] } },
      { route: '/api/products/upsert', body: {} },
      { route: '/api/system/diagnostics', body: {} },
      { route: '/api/assistant/chat', body: { question: 'Merhaba' } },
      { route: '/api/scraper/barcodes/validate', body: { barcode: '8690000000001' } },
      { route: '/api/hardware/scan', body: {} },
    ];
    for (const ep of protectedPosts) {
      const r = await reqJson('POST', ep.route, ep.body);
      assert.equal(r.status, 401, `Expected 401 for unauthenticated POST ${ep.route}, got ${r.status}`);
    }

    // Passwordless bypass permanently blocked (403)
    const localBypass = await reqJson('POST', '/api/auth/local-terminal-session');
    assert.equal(localBypass.status, 403);
    assert.equal(localBypass.data.licenseRequired, true);

    // 4. Invalid / forged license key must be rejected on registration and login
    const badReg = await reqJson('POST', '/api/license/register', {
      username: 'fakeuser',
      fullName: 'Fake User',
      password: 'Password123!',
      licenseKey: 'TGPOS-FAKE-0000-0000-0000',
    });
    assert.equal(badReg.status, 403);

    const badLogin = await reqJson('POST', '/api/license/login', {
      username: 'fakeuser',
      password: 'Password123!',
      licenseKey: 'TGPOS-FAKE-0000-0000-0000',
    });
    assert.equal(badLogin.status, 401);

    // 5. Issue synthetic test license and register first customer account cleanly
    const syn1 = issueSyntheticLicenseForTesting({ plan: 'ENTERPRISE_22' });
    assert.equal(normalizeLicenseKey(` ${syn1.rawKey.toLowerCase()} `), syn1.rawKey);
    assert.equal(maskLicenseKey(syn1.rawKey).includes('****'), true);
    assert.equal(hashLicenseKey(syn1.rawKey).length, 64);

    // Unused license cannot be used on login before registration
    const preRegLogin = await reqJson('POST', '/api/license/login', {
      username: 'musteri_one',
      password: 'CustomerPass123!',
      licenseKey: syn1.rawKey,
    });
    assert.equal(preRegLogin.status, 401);
    assert.equal(preRegLogin.data.needsRegistration, true);

    const regOk = await reqJson('POST', '/api/license/register', {
      username: 'musteri_one',
      fullName: 'Birinci Müşteri',
      password: 'CustomerPass123!',
      licenseKey: syn1.rawKey,
      businessName: 'Yıldız Teknoloji Market',
      primarySector: 'market',
    });
    assert.equal(regOk.status, 201);
    assert.equal(regOk.data.ok, true);
    assert.ok(regOk.data.token);
    assert.equal(regOk.data.license.licensed, true);
    assert.equal(regOk.data.license.boundUsername, 'musteri_one');
    assert.ok(!JSON.stringify(regOk.data).includes(syn1.rawKey));

    // 6. Duplicate registration with same license key by another user -> 409
    const dupReg = await reqJson('POST', '/api/license/register', {
      username: 'saldirgan',
      fullName: 'Yetkisiz Deneme',
      password: 'AttackPass123!',
      licenseKey: syn1.rawKey,
    });
    assert.equal(dupReg.status, 409);

    // 7. Authenticated requests work with token + active license
    const prodRes = await reqJson('GET', '/api/products', undefined, regOk.data.token);
    assert.equal(prodRes.status, 200);
    assert.ok(Array.isArray(prodRes.data));

    const secRes = await reqJson('GET', '/api/security/overview', undefined, regOk.data.token);
    assert.equal(secRes.status, 200);
    assert.equal(secRes.data.licenseEnforced, true);
    assert.equal(secRes.data.license.licensed, true);

    const auditRes = await reqJson('GET', '/api/license/audit', undefined, regOk.data.token);
    assert.equal(auditRes.status, 200);
    assert.ok(!JSON.stringify(auditRes.data).includes(syn1.rawKey));

    // 8. Wrong license key on login -> 403
    const syn2 = issueSyntheticLicenseForTesting({ plan: 'PRO' });
    const wrongLicLogin = await reqJson('POST', '/api/license/login', {
      username: 'musteri_one',
      password: 'CustomerPass123!',
      licenseKey: syn2.rawKey,
    });
    assert.equal(wrongLicLogin.status, 403);

    // 9. Valid licensed login succeeds
    const validLogin = await reqJson('POST', '/api/license/login', {
      username: 'musteri_one',
      password: 'CustomerPass123!',
      licenseKey: syn1.rawKey,
    });
    assert.equal(validLogin.status, 200);
    assert.ok(validLogin.data.token);

    // 10. Revoking the license mid-session immediately blocks existing token on ALL endpoints (403)
    const revoked = setLicenseStatus(syn1.licenseId, 'revoked', db);
    assert.equal(revoked, true);

    const blockedAfterRevoke = await reqJson('GET', '/api/products', undefined, validLogin.data.token);
    assert.equal(blockedAfterRevoke.status, 403);
    assert.equal(blockedAfterRevoke.data.licenseRequired, true);

    const blockedLoginAfterRevoke = await reqJson('POST', '/api/license/login', {
      username: 'musteri_one',
      password: 'CustomerPass123!',
      licenseKey: syn1.rawKey,
    });
    assert.equal(blockedLoginAfterRevoke.status, 403);

    // 11. Post-setup /api/license/register cannot silently create extra primary admins (409),
    // and brute-force 5 wrong passwords on a separate tenant account locks for 15 minutes (423)
    const syn3 = issueSyntheticLicenseForTesting({ plan: 'STANDARD' });
    const postSetupReg = await reqJson('POST', '/api/license/register', {
      username: 'rogue_second_admin',
      fullName: 'Rogue Attempt',
      password: 'RoguePassword999!',
      licenseKey: syn3.rawKey,
    });
    assert.equal(postSetupReg.status, 409);

    const regBrute = await reqJson('POST', '/api/tenants/register', {
      businessName: 'Brute Koruma Mağazası',
      primarySector: 'market',
      adminUsername: 'brute_victim',
      adminFullName: 'Brute Test',
      password: 'CorrectPass999!',
      licenseKey: syn3.rawKey,
    });
    assert.equal(regBrute.status, 201);

    let lastStatus = 0;
    for (let i = 0; i < 5; i++) {
      const r = await reqJson('POST', '/api/license/login', {
        username: 'brute_victim',
        password: `WrongPass${i}`,
        licenseKey: syn3.rawKey,
        tenantId: regBrute.data.tenantId,
      });
      lastStatus = r.status;
    }
    assert.equal(lastStatus, 423);

    // 12. Isolated tenant DB registration with a valid license key succeeds and works independently
    const syn4 = issueSyntheticLicenseForTesting({ plan: 'ENTERPRISE_22' });
    const tenantReg = await reqJson('POST', '/api/tenants/register', {
      businessName: 'İzole Oto Yedek Parça',
      primarySector: 'automotive',
      adminUsername: 'oto_admin',
      adminFullName: 'Oto Yönetici',
      password: 'OtoPassword123!',
      licenseKey: syn4.rawKey,
    });
    assert.equal(tenantReg.status, 201);
    assert.ok(tenantReg.data.tenantId.startsWith('ten_'));
    assert.ok(tenantReg.data.token);

    const tenantLogin = await reqJson('POST', '/api/license/login', {
      username: 'oto_admin',
      password: 'OtoPassword123!',
      licenseKey: syn4.rawKey,
      tenantId: tenantReg.data.tenantId,
    });
    assert.equal(tenantLogin.status, 200);
    assert.ok(tenantLogin.data.token);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((r) => server.close(() => r()));
    closeTenantRegistry();
    closeDb();
    setTenantRootDirForTesting(null);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
