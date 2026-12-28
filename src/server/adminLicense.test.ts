import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { closeDb, setDbPathForTesting } from './db/connection.ts';
import { initializeDatabaseSchema } from './db/schema.ts';
import { seedInitialDatabase } from './db/seed.ts';
import { closeTenantRegistry, setTenantRootDirForTesting } from './security/tenantManager.ts';
import { issueSyntheticLicenseForTesting } from './licensing/licenseService.ts';

test('Admin License Console & Cross-Platform CORS/Tenant Login Suite', async () => {
  process.env.TG_POS_SKIP_LISTEN = '1';

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-adminlic-test-'));
  const mainDbPath = path.join(tmpRoot, 'main-adminlic.db');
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

  const req = (
    method: string,
    route: string,
    options: { body?: unknown; token?: string; headers?: Record<string, string> } = {}
  ) =>
    new Promise<{ status: number; headers: http.IncomingHttpHeaders; data: any }>((resolve, reject) => {
      const payload = options.body !== undefined ? JSON.stringify(options.body) : undefined;
      const r = http.request(
        `${baseUrl}${route}`,
        {
          method,
          headers: {
            'Content-Type': 'application/json',
            ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
            ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
            ...(options.headers || {}),
          },
        },
        (res) => {
          let raw = '';
          res.on('data', (c) => (raw += c));
          res.on('end', () => {
            try {
              resolve({ status: res.statusCode || 500, headers: res.headers, data: raw ? JSON.parse(raw) : {} });
            } catch {
              resolve({ status: res.statusCode || 500, headers: res.headers, data: raw });
            }
          });
        }
      );
      r.on('error', reject);
      if (payload) r.write(payload);
      r.end();
    });

  try {
    // 1. CORS allows exact Capacitor/Ionic origins on /api/* and blocks arbitrary evil origins
    const capPreflight = await req('OPTIONS', '/api/tenants/register', {
      headers: { Origin: 'capacitor://localhost' },
    });
    assert.equal(capPreflight.status, 204);
    assert.equal(capPreflight.headers['access-control-allow-origin'], 'capacitor://localhost');

    const ionicPreflight = await req('OPTIONS', '/api/license/login', {
      headers: { Origin: 'ionic://localhost' },
    });
    assert.equal(ionicPreflight.status, 204);
    assert.equal(ionicPreflight.headers['access-control-allow-origin'], 'ionic://localhost');

    const healthCap = await req('GET', '/api/health', {
      headers: { Origin: 'capacitor://localhost' },
    });
    assert.equal(healthCap.status, 200);
    assert.equal(healthCap.headers['access-control-allow-origin'], 'capacitor://localhost');

    const evilPreflight = await req('OPTIONS', '/api/license/login', {
      headers: { Origin: 'https://evil-attacker.example' },
    });
    assert.equal(evilPreflight.status, 403);
    assert.equal(evilPreflight.headers['access-control-allow-origin'], undefined);

    // 2. Bootstrap admin console account
    const boot = await req('POST', '/api/admin-panel/bootstrap', {
      body: { username: 'console_admin', passcode: 'AdminStrongPass123!' },
    });
    assert.equal(boot.status, 201);
    const adminToken = boot.data.token;
    assert.ok(adminToken);

    // 3. Generate license + ready-to-use customer account in one step
    const genRes = await req('POST', '/api/admin-panel/licenses/generate', {
      token: adminToken,
      body: {
        count: 1,
        plan: 'ENTERPRISE_22',
        customerName: 'Deniz Market',
        contactPhone: '05551112233',
        contactEmail: 'deniz@market.test',
        maxActivations: 3,
        expiresInDays: 365,
        account: {
          username: 'deniz_admin',
          fullName: 'Deniz Yılmaz',
          password: 'InitialPass123!',
          role: 'admin',
        },
      },
    });
    assert.equal(genRes.status, 201);
    const genLic = genRes.data.licenses[0];
    assert.ok(genLic.rawKey);
    assert.equal(genLic.username, 'deniz_admin');
    assert.equal(genLic.status, 'active');
    assert.ok(!JSON.stringify(genRes.data).includes('InitialPass123!'));

    // Customer immediately logs in via /api/license/login
    const login1 = await req('POST', '/api/license/login', {
      body: {
        username: 'deniz_admin',
        password: 'InitialPass123!',
        licenseKey: genLic.rawKey,
      },
    });
    assert.equal(login1.status, 200);
    const oldCustomerToken = login1.data.token;
    assert.ok(oldCustomerToken);

    // Verify license directory returns enriched account & contact info (and NO hashes/passwords)
    const list1 = await req('GET', '/api/admin-panel/licenses?search=05551112233', {
      token: adminToken,
    });
    assert.equal(list1.status, 200);
    assert.equal(list1.data.length, 1);
    assert.equal(list1.data[0].boundUsername, 'deniz_admin');
    assert.equal(list1.data[0].boundUserFullName, 'Deniz Yılmaz');
    assert.equal(list1.data[0].contactPhone, '05551112233');
    assert.equal(list1.data[0].contactEmail, 'deniz@market.test');
    assert.ok(!JSON.stringify(list1.data[0]).includes('password_hash'));
    assert.ok(!JSON.stringify(list1.data[0]).includes('key_hash'));

    // 4. Admin edits license + renames username + resets password + updates contact info
    const patchRes = await req('PATCH', `/api/admin-panel/licenses/${genLic.id}`, {
      token: adminToken,
      body: {
        customerName: 'Deniz Süpermarket A.Ş.',
        contactPhone: '05559998877',
        account: {
          username: 'deniz_yeni',
          fullName: 'Deniz Yeni Yetkili',
          password: 'ResetPass456!',
          role: 'admin',
          isActive: true,
        },
      },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.data.username, 'deniz_yeni');

    // Old token must be invalidated by session_version bump
    const oldTokenCheck = await req('GET', '/api/products', { token: oldCustomerToken });
    assert.equal(oldTokenCheck.status, 401);

    // Old password fails
    const badOldPw = await req('POST', '/api/license/login', {
      body: { username: 'deniz_yeni', password: 'InitialPass123!', licenseKey: genLic.rawKey },
    });
    assert.equal(badOldPw.status, 401);

    // New username + new password succeeds
    const login2 = await req('POST', '/api/license/login', {
      body: { username: 'deniz_yeni', password: 'ResetPass456!', licenseKey: genLic.rawKey },
    });
    assert.equal(login2.status, 200);
    assert.ok(login2.data.token);

    // 5. Isolated tenant registration + login WITHOUT specifying tenantId + admin sync & suspension
    const synIso = issueSyntheticLicenseForTesting({ plan: 'PRO_MULTI' });
    const isoReg = await req('POST', '/api/tenants/register', {
      body: {
        businessName: 'Android Test Market',
        primarySector: 'market',
        adminUsername: 'android_user',
        adminFullName: 'Android Müşteri',
        password: 'AndroidPass123!',
        licenseKey: synIso.rawKey,
      },
    });
    assert.equal(isoReg.status, 201);
    assert.ok(isoReg.data.license?.licensed);

    // Login WITHOUT tenantId auto-resolves isolated tenant by licenseKey!
    const isoLoginNoTenant = await req('POST', '/api/license/login', {
      body: {
        username: 'android_user',
        password: 'AndroidPass123!',
        licenseKey: synIso.rawKey,
      },
    });
    assert.equal(isoLoginNoTenant.status, 200);
    assert.equal(isoLoginNoTenant.data.tenantId, isoReg.data.tenantId);

    // Admin resets isolated tenant user password & updates business name
    const isoPatch = await req('PATCH', `/api/admin-panel/licenses/${synIso.licenseId}`, {
      token: adminToken,
      body: {
        customerName: 'Android Güncel Market',
        account: {
          businessName: 'Android Güncel Market',
          password: 'NewAndroidPass789!',
        },
      },
    });
    assert.equal(isoPatch.status, 200);

    // Login with new password without tenantId succeeds
    const isoLoginNewPw = await req('POST', '/api/license/login', {
      body: {
        username: 'android_user',
        password: 'NewAndroidPass789!',
        licenseKey: synIso.rawKey,
      },
    });
    assert.equal(isoLoginNewPw.status, 200);

    // Admin suspends license -> immediately blocks isolated tenant login
    const isoSuspend = await req('PATCH', `/api/admin-panel/licenses/${synIso.licenseId}`, {
      token: adminToken,
      body: { status: 'suspended', suspendedReason: 'Ödeme bekleniyor' },
    });
    assert.equal(isoSuspend.status, 200);

    const isoBlocked = await req('POST', '/api/license/login', {
      body: {
        username: 'android_user',
        password: 'NewAndroidPass789!',
        licenseKey: synIso.rawKey,
      },
    });
    assert.equal(isoBlocked.status, 403);
  } finally {
    server.closeAllConnections?.();
    await new Promise<void>((r) => server.close(() => r()));
    closeTenantRegistry();
    closeDb();
    setTenantRootDirForTesting(null);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
