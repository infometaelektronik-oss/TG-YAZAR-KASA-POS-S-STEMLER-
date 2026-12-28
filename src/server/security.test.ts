import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {
  setDbPathForTesting,
  closeDb,
  getDb,
  runWithTenantContext,
} from './db/connection.ts';
import { initializeDatabaseSchema } from './db/schema.ts';
import { seedInitialDatabase } from './db/seed.ts';
import { issueSyntheticLicenseForTesting } from './licensing/licenseService.ts';
import {
  encryptForTenant,
  decryptForTenant,
  decryptBufferForTenant,
  findRawCardDataViolation,
  generateTotpSecret,
  computeTotpCode,
  verifyTotpToken,
  signHmacSha256,
  verifyWebhookHmac,
  redactSensitiveData,
} from './security/cryptoEngine.ts';
import {
  provisionIsolatedTenant,
  setTenantRootDirForTesting,
  closeTenantRegistry,
  resolveTenantInfo,
  getTenantKeySalt,
  deleteTenantForTesting,
} from './security/tenantManager.ts';
import {
  hashPassword,
  signSessionToken,
  verifySessionToken,
  revokeSessionToken,
  isTokenRevoked,
  writeAuditLog,
  verifyAuditHashChain,
} from './auth/authMiddleware.ts';
import {
  createEncryptedDatabaseBackup,
  verifyDatabaseBackup,
  restoreDatabaseBackup,
} from './db/backup.ts';
import { isBlockedHardwareAddress } from './hardwareBridge.ts';
import { isPrivateOrReservedIp, safeFetchNoSsrf } from './scraper/security.ts';
import { saveZReportToDb } from './pos/salesService.ts';
import { buildAccountingExport } from './pos/retailExtensionsService.ts';

let tempRoot: string;

test.before(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tgpos-security-test-'));
  setDbPathForTesting(path.join(tempRoot, 'main_tg_pos.db'));
  setTenantRootDirForTesting(tempRoot);
  initializeDatabaseSchema();
  seedInitialDatabase();
});

test.after(() => {
  closeDb();
  closeTenantRegistry();
  setTenantRootDirForTesting(null);
  if (tempRoot && fs.existsSync(tempRoot)) {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('Physical multi-tenant DB isolation and HKDF/AES-256-GCM key separation', () => {
  const adminCredA = hashPassword('TenantASecret1!');
  const tenantA = provisionIsolatedTenant({
    businessName: 'Gizli Parfümeri A.Ş.',
    sectorKey: 'perfumery',
    adminUsername: 'admin_a',
    adminFullName: 'Yönetici A',
    passwordHash: adminCredA.hash,
    passwordSalt: adminCredA.salt,
  });

  const adminCredB = hashPassword('TenantBSecret2!');
  const tenantB = provisionIsolatedTenant({
    businessName: 'Teknoloji Market Ltd.',
    sectorKey: 'electronics',
    adminUsername: 'admin_b',
    adminFullName: 'Yönetici B',
    passwordHash: adminCredB.hash,
    passwordSalt: adminCredB.salt,
  });

  // Random non-PII tenant IDs & physically separate files
  assert.match(tenantA.tenantId, /^ten_[a-f0-9]{16}$/);
  assert.match(tenantB.tenantId, /^ten_[a-f0-9]{16}$/);
  assert.notEqual(tenantA.dbPath, tenantB.dbPath);
  assert.ok(!tenantA.dbPath.toLowerCase().includes('parfumeri'));
  assert.ok(fs.existsSync(tenantA.dbPath));
  assert.ok(fs.existsSync(tenantB.dbPath));

  // Tenant A cannot see Tenant B products or businesses
  runWithTenantContext({ tenantId: tenantA.tenantId, dbPath: tenantA.dbPath }, () => {
    const bizIds = getDb().prepare('SELECT id FROM businesses').all() as { id: string }[];
    assert.deepEqual(
      bizIds.map((b) => b.id),
      [tenantA.tenantId]
    );
    const foreign = getDb().prepare('SELECT COUNT(*) as c FROM products WHERE business_id = ?').get(tenantB.tenantId) as { c: number };
    assert.equal(foreign.c, 0);
  });

  // HKDF key derived for Tenant A cannot decrypt Tenant B payload
  const saltA = getTenantKeySalt(tenantA.tenantId);
  const saltB = getTenantKeySalt(tenantB.tenantId);
  const encryptedA = encryptForTenant('TOTP_SECRET_ONLY_A', tenantA.tenantId, saltA);
  assert.equal(decryptForTenant(encryptedA, tenantA.tenantId, saltA), 'TOTP_SECRET_ONLY_A');
  assert.throws(() => decryptForTenant(encryptedA, tenantB.tenantId, saltB));

  deleteTenantForTesting(tenantA.tenantId);
  deleteTenantForTesting(tenantB.tenantId);
  assert.equal(resolveTenantInfo(tenantA.tenantId), null);
});

test('PCI-DSS zero-card-storage guard blocks raw PAN/CVV/Track2 but permits EAN-13 and IMEI', () => {
  // Forbidden raw PAN / CVV / Track2
  assert.ok(findRawCardDataViolation({ note: 'Kart: 4111 1111 1111 1111' }));
  assert.ok(findRawCardDataViolation({ cvv: '123', amount: 100 }));
  assert.ok(findRawCardDataViolation({ rawSwipe: ';4111111111111111=271210100000000?' }));

  // Permitted POS payloads: Turkish EAN-13 barcode, GSM IMEI, tokenized PSP ref
  assert.equal(
    findRawCardDataViolation({
      barcode: '8690504011231',
      serialOrImei: '359123456789012',
      tendered: [{ method: 'card', amount: 499.9, reference: 'tok_psp_iyz_991234' }],
    }),
    null
  );

  // Sensitive key redaction for logs
  const redacted = redactSensitiveData({ password: 'secret', cvv: '999', safeField: 'ok' }) as any;
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.cvv, '[REDACTED]');
  assert.equal(redacted.safeField, 'ok');
});

test('Session token revocation and RFC 6238 TOTP MFA verification', () => {
  const secret = generateTotpSecret();
  const now = 1_760_000_000_000;
  const code = computeTotpCode(secret, now);
  assert.match(code, /^\d{6}$/);
  assert.equal(verifyTotpToken(secret, code, 1, now), true);
  assert.equal(verifyTotpToken(secret, '000000', 1, now + 90_000), false);

  const token = signSessionToken({
    userId: 'usr-admin-test',
    businessId: 'biz-default',
    tenantId: 'biz-default',
    role: 'admin',
    sessionVersion: 1,
    exp: Date.now() + 60_000,
  });
  const decoded = verifySessionToken(token);
  assert.ok(decoded?.jti);
  assert.equal(isTokenRevoked(decoded!.jti), false);
  revokeSessionToken(decoded!.jti!, decoded!.userId, decoded!.exp);
  assert.equal(isTokenRevoked(decoded!.jti), true);
});

test('HMAC webhook replay verification and SHA-256 tamper-evident audit hash chain', () => {
  const secret = 'super-strong-webhook-test-secret-key';
  const rawBody = JSON.stringify({ eventId: 'evt_1', status: 'paid', amount: 250 });
  const now = Date.now();
  const sig = signHmacSha256(`${now}.${rawBody}`, secret);

  assert.equal(
    verifyWebhookHmac({ rawBody, signature: `sha256=${sig}`, timestampMs: now, secret, nowMs: now }).ok,
    true
  );
  // Replay outside 5-min window fails
  assert.equal(
    verifyWebhookHmac({ rawBody, signature: sig, timestampMs: now - 400_000, secret, nowMs: now }).ok,
    false
  );
  // Tampered payload fails
  assert.equal(
    verifyWebhookHmac({ rawBody: `${rawBody} `, signature: sig, timestampMs: now, secret, nowMs: now }).ok,
    false
  );

  // Chained audit log integrity & tamper detection
  writeAuditLog({
    businessId: 'biz-default',
    username: 'admin',
    action: 'TEST_AUDIT_ONE',
    entityType: 'security',
    details: { step: 1 },
  });
  writeAuditLog({
    businessId: 'biz-default',
    username: 'admin',
    action: 'TEST_AUDIT_TWO',
    entityType: 'security',
    details: { step: 2 },
  });

  const intactBefore = verifyAuditHashChain('biz-default');
  assert.equal(intactBefore.intact, true);
  assert.ok(intactBefore.checkedCount >= 2);

  // Directly mutate an audit row to simulate DB tampering
  const firstRow = getDb()
    .prepare("SELECT id FROM audit_logs WHERE business_id = 'biz-default' ORDER BY created_at ASC LIMIT 1")
    .get() as { id: string };
  getDb().prepare("UPDATE audit_logs SET action = 'TAMPERED_ACTION' WHERE id = ?").run(firstRow.id);

  const afterTamper = verifyAuditHashChain('biz-default');
  assert.equal(afterTamper.intact, false);
  assert.equal(afterTamper.brokenEntryId, firstRow.id);
});

test('AES-256-GCM .tgbackup creation, verification, key isolation, and restore', () => {
  const cred = hashPassword('BackupTest1!');
  const tenant = provisionIsolatedTenant({
    businessName: 'Yedek Test Mağazası',
    sectorKey: 'market',
    adminUsername: 'admin_bk',
    adminFullName: 'Yedek Test',
    passwordHash: cred.hash,
    passwordSalt: cred.salt,
  });

  runWithTenantContext({ tenantId: tenant.tenantId, dbPath: tenant.dbPath }, () => {
    const backup = createEncryptedDatabaseBackup('unit', tenant.tenantId);
    assert.equal(backup.encrypted, true);
    assert.ok(backup.filename.endsWith('.tgbackup'));

    const verified = verifyDatabaseBackup(backup.filename, tenant.tenantId);
    assert.equal(verified.valid, true);
    assert.equal(verified.encrypted, true);
    assert.ok(verified.tableCount >= 10);

    // Cross-tenant decryption must throw GCM auth error
    const blob = fs.readFileSync(backup.path);
    assert.throws(() => decryptBufferForTenant(blob, 'ten_0000000000000000', 'wrong-salt'));

    const restored = restoreDatabaseBackup(backup.filename, tenant.tenantId);
    assert.equal(restored.restoredFrom, backup.filename);
    assert.ok(restored.safetyBackup.endsWith('.tgbackup'));
  });

  deleteTenantForTesting(tenant.tenantId);
});

test('Extended hardware target guard blocks IPv6-mapped and cloud metadata addresses while allowing POS LAN', () => {
  const blocked = [
    '0.0.0.0',
    '::',
    '::ffff:0.0.0.0',
    '169.254.169.254',
    '::ffff:169.254.169.254',
    '[fd00:ec2::254]',
    '100.100.100.200',
    'metadata.google.internal',
    'metadata.goog',
    'metadata.azure.com',
  ];
  for (const host of blocked) {
    assert.equal(isBlockedHardwareAddress(host), true, `Expected ${host} to be blocked`);
  }
  assert.equal(isBlockedHardwareAddress('192.168.1.25'), false);
  assert.equal(isBlockedHardwareAddress('127.0.0.1'), false);
});

test('Live HTTP PoC: sales price/tender tampering, scraper unauthenticated access, and cross-tenant write rejection', async () => {
  process.env.TG_POS_SKIP_LISTEN = '1';
  const { app } = await import('../../server.ts');

  const db = getDb();
  const now = Date.now();
  const adminCred = hashPassword('AdminPass123!');
  const cashierCred = hashPassword('CashierPass123!');

  db.prepare(
    `INSERT OR REPLACE INTO users (id, business_id, branch_id, username, full_name, role, password_hash, password_salt, is_active, session_version, created_at, updated_at)
     VALUES ('usr-sec-admin', 'biz-default', 'br-main', 'sec_admin', 'Güvenlik Admin', 'admin', ?, ?, 1, 1, ?, ?)`
  ).run(adminCred.hash, adminCred.salt, now, now);

  db.prepare(
    `INSERT OR REPLACE INTO users (id, business_id, branch_id, username, full_name, role, password_hash, password_salt, is_active, session_version, created_at, updated_at)
     VALUES ('usr-sec-cashier', 'biz-default', 'br-main', 'sec_cashier', 'Güvenlik Kasiyer', 'cashier', ?, ?, 1, 1, ?, ?)`
  ).run(cashierCred.hash, cashierCred.salt, now, now);

  // Create a foreign product owned by another businessId in products table to test cross-tenant conflict rejection
  db.prepare(
    `INSERT OR REPLACE INTO products (
      id, business_id, sector_key, barcode, name, normalized_name, category_name, unit,
      price, cost_price, vat_rate, stock, min_stock_alert, is_weighable, favorite, status, created_at, updated_at
    ) VALUES ('p-foreign-999', 'biz-other', 'market', '8699999999994', 'Yabancı Ürün', 'yabanci urun', 'KARMA', 'piece', 100, 50, 10, 10, 2, 0, 1, 'active', ?, ?)`
  ).run(now, now);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as { port: number }).port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated access to scraper operational endpoints must be rejected with 401
    const unauthScraper = await fetch(`${baseUrl}/api/scraper/overview`);
    assert.equal(unauthScraper.status, 401);
    const unauthSources = await fetch(`${baseUrl}/api/scraper/sources`);
    assert.equal(unauthSources.status, 401);
    const unauthRecognize = await fetch(`${baseUrl}/api/scraper/recognize-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Test' }),
    });
    assert.equal(unauthRecognize.status, 401);

    const unlicensedToken = signSessionToken({
      userId: 'usr-sec-admin',
      businessId: 'biz-default',
      tenantId: 'biz-default',
      role: 'admin',
      sessionVersion: 1,
      exp: now + 120_000,
    });

    // Without an active license, even a signed token is blocked (403 licenseRequired)
    const unlicCheck = await fetch(`${baseUrl}/api/scraper/overview`, {
      headers: { Authorization: `Bearer ${unlicensedToken}` },
    });
    assert.equal(unlicCheck.status, 403);

    const synLic = issueSyntheticLicenseForTesting({
      plan: 'ENTERPRISE_22',
      activateFor: {
        userId: 'usr-sec-admin',
        username: 'sec_admin',
        businessId: 'biz-default',
      },
    });
    db.prepare('UPDATE users SET license_id = ? WHERE id = ?').run(synLic.licenseId, 'usr-sec-cashier');

    const cashierToken = signSessionToken({
      userId: 'usr-sec-cashier',
      businessId: 'biz-default',
      tenantId: 'biz-default',
      licenseId: synLic.licenseId,
      role: 'cashier',
      sessionVersion: 1,
      exp: now + 120_000,
    });
    const adminToken = signSessionToken({
      userId: 'usr-sec-admin',
      businessId: 'biz-default',
      tenantId: 'biz-default',
      licenseId: synLic.licenseId,
      role: 'admin',
      sessionVersion: 1,
      exp: now + 120_000,
    });

    const prod = db
      .prepare("SELECT id, barcode, name, unit, price, vat_rate FROM products WHERE business_id = 'biz-default' LIMIT 1")
      .get() as any;
    assert.ok(prod);

    // 2. Cashier trying to override catalog unitPrice on /api/sales/complete -> 403
    const priceTamper = await fetch(`${baseUrl}/api/sales/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cashierToken}`,
      },
      body: JSON.stringify({
        items: [
          {
            id: 'ci-tamper',
            productId: prod.id,
            barcode: prod.barcode,
            name: prod.name,
            unit: prod.unit,
            unitPrice: 0.01,
            quantity: 1,
            vatRate: prod.vat_rate,
            discountPercent: 0,
            total: 0.01,
          },
        ],
        subtotal: 0.01,
        vatTotal: 0,
        vatBreakdown: [{ rate: prod.vat_rate, base: 0.01, tax: 0 }],
        discountTotal: 0,
        grandTotal: 0.01,
        tendered: [{ method: 'cash', amount: 0.01 }],
      }),
    });
    assert.equal(priceTamper.status, 403);

    // 3. Attempting to underpay tendered sum on /api/sync/push -> 400
    const tenderMismatch = await fetch(`${baseUrl}/api/sync/push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        queuedSales: [
          {
            items: [
              {
                id: 'ci-sync',
                productId: prod.id,
                barcode: prod.barcode,
                name: prod.name,
                unit: prod.unit,
                unitPrice: prod.price,
                quantity: 1,
                vatRate: prod.vat_rate,
                discountPercent: 0,
                total: prod.price,
              },
            ],
            subtotal: prod.price,
            vatTotal: 0,
            vatBreakdown: [{ rate: prod.vat_rate, base: prod.price, tax: 0 }],
            discountTotal: 0,
            grandTotal: prod.price,
            tendered: [{ method: 'cash', amount: 0.01 }],
          },
        ],
      }),
    });
    assert.equal(tenderMismatch.status, 400);

    // 4. Attempting to overwrite foreign tenant product via upsert -> 403
    const foreignUpsert = await fetch(`${baseUrl}/api/products/upsert`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        id: 'p-foreign-999',
        barcode: '8699999999994',
        name: 'Ele Geçirme Denemesi',
        category: 'KARMA',
        unit: 'piece',
        price: 1,
        costPrice: 1,
        vatRate: 10,
        stock: 99,
      }),
    });
    assert.equal(foreignUpsert.status, 403);

    // 5. Attempting to tokenize payment linked to non-owned sale -> 403
    const foreignPayment = await fetch(`${baseUrl}/api/payments/tokenize-record`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({
        saleId: 'sale-not-owned-by-tenant',
        provider: 'pos_terminal',
        externalTxId: 'tx_12345',
        paymentToken: 'tok_safe_ref_123',
        amount: 50,
      }),
    });
    assert.equal(foreignPayment.status, 403);

    // 6. Authenticated scraper overview succeeds and only counts biz-default
    const authScraper = await fetch(`${baseUrl}/api/scraper/overview`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(authScraper.status, 200);

    // 7. CORS headers must never emit wildcard '*' or echo untrusted third-party origins
    const evilCors = await fetch(`${baseUrl}/api/auth/status`, {
      headers: { Origin: 'https://evil.example' },
    });
    assert.equal(evilCors.headers.get('access-control-allow-origin'), null);

    const localCors = await fetch(`${baseUrl}/api/auth/status`, {
      headers: { Origin: 'http://localhost:3000' },
    });
    assert.equal(localCors.headers.get('access-control-allow-origin'), 'http://localhost:3000');

    // 8. Cashier RBAC blocks scale price overrides, hardware edits, control server changes, accounting exports, and anomaly dismissal
    const cashierQuickPrice = await fetch(`${baseUrl}/api/hardware/scales/quick-price`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({ updates: [{ productId: prod.id, price: 0.5 }] }),
    });
    assert.equal(cashierQuickPrice.status, 403);

    const cashierControlUrl = await fetch(`${baseUrl}/api/support/control-server`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({ controlServerUrl: 'https://support.example.com' }),
    });
    assert.equal(cashierControlUrl.status, 403);

    const cashierAccounting = await fetch(`${baseUrl}/api/reports/accounting-export?format=csv`, {
      headers: { Authorization: `Bearer ${cashierToken}` },
    });
    assert.equal(cashierAccounting.status, 403);

    db.prepare(
      `INSERT OR REPLACE INTO anomaly_events (id, business_id, event_type, severity, amount, status, created_at)
       VALUES ('anom-rbac-1', 'biz-default', 'void_burst', 'warning', 50, 'open', ?)`
    ).run(now);
    const cashierDismissAnom = await fetch(`${baseUrl}/api/security/anomalies/anom-rbac-1`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cashierToken}` },
      body: JSON.stringify({ status: 'dismissed' }),
    });
    assert.equal(cashierDismissAnom.status, 403);

    // 9. GET /api/license/audit must only return licenses bound to caller's business_id
    issueSyntheticLicenseForTesting({
      plan: 'STANDARD',
      activateFor: {
        userId: 'usr-other-biz',
        username: 'other_biz_user',
        businessId: 'biz-other',
      },
    });
    const licAuditRes = await fetch(`${baseUrl}/api/license/audit`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(licAuditRes.status, 200);
    const licAuditJson = (await licAuditRes.json()) as { licenses: Array<{ bound_business_id: string }> };
    assert.ok(licAuditJson.licenses.length >= 1);
    assert.equal(
      licAuditJson.licenses.some((l) => l.bound_business_id !== 'biz-default'),
      false
    );

    // 10. Foreign scale profile overwrite attempt rejected (403)
    db.prepare(
      `INSERT OR REPLACE INTO scale_plu_profiles (id, business_id, name, brand, model, connection_type, ip_address, tcp_port, protocol, is_active, created_at, updated_at)
       VALUES ('scl-foreign-999', 'biz-other', 'Yabancı Terazi', 'CAS', 'CL5000', 'ethernet_tcp', '192.168.1.90', 4001, 'CAS', 1, ?, ?)`
    ).run(now, now);
    const foreignScalePut = await fetch(`${baseUrl}/api/hardware/scales/scl-foreign-999`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        name: 'Ele Geçirilen Terazi',
        brand: 'CAS',
        model: 'CL5000',
        connectionType: 'ethernet_tcp',
        ipAddress: '192.168.1.91',
        tcpPort: 4001,
        protocol: 'CAS',
      }),
    });
    assert.equal(foreignScalePut.status, 403);

    // 11. Control server URL validation rejects non-HTTPS & metadata/internal targets
    const badControlHttp = await fetch(`${baseUrl}/api/support/control-server`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ controlServerUrl: 'http://support.example.com' }),
    });
    assert.equal(badControlHttp.status, 400);

    const badControlMetadata = await fetch(`${baseUrl}/api/support/control-server`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ controlServerUrl: 'https://169.254.169.254' }),
    });
    assert.equal(badControlMetadata.status, 400);

    // 12. Remote agent endpoints require per-session token and block cross-session hijack/revocation
    const unauthSync = await fetch(`${baseUrl}/api/remote-agent/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionCode: 'TG-SUP-NOAUTH', businessId: 'biz-default', expiresAt: now + 60_000, diagnostics: {} }),
    });
    assert.equal(unauthSync.status, 401);

    const unauthRevoke = await fetch(`${baseUrl}/api/remote-agent/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionCode: 'TG-SUP-NOAUTH' }),
    });
    assert.equal(unauthRevoke.status, 401);

    const createdSessRes = await fetch(`${baseUrl}/api/support/remote-session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ scope: 'read_diagnostics', durationMinutes: 30 }),
    });
    assert.equal(createdSessRes.status, 201);
    const createdSess = (await createdSessRes.json()) as Record<string, any>;
    assert.equal(createdSess.agent_token_hash, undefined);
    assert.equal(createdSess.agent_token_enc, undefined);

    const wrongToken = 'wrong-token-0123456789abcdef0123456789';
    const hijackLocalSess = await fetch(`${baseUrl}/api/remote-agent/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TG-Agent-Token': wrongToken },
      body: JSON.stringify({
        sessionCode: createdSess.session_code,
        businessId: 'biz-default',
        scope: 'read_diagnostics',
        expiresAt: now + 120_000,
        diagnostics: {},
      }),
    });
    assert.equal(hijackLocalSess.status, 403);

    const validRemoteToken = 'valid-agent-token-0123456789abcdef0123';
    const agentSyncOk = await fetch(`${baseUrl}/api/remote-agent/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TG-Agent-Token': validRemoteToken },
      body: JSON.stringify({
        sessionCode: 'TG-SUP-TOKTEST1',
        businessId: 'biz-default',
        scope: 'read_diagnostics',
        expiresAt: now + 120_000,
        diagnostics: { host: { platform: 'linux' } },
      }),
    });
    assert.equal(agentSyncOk.status, 200);

    const revokeWrongToken = await fetch(`${baseUrl}/api/remote-agent/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TG-Agent-Token': wrongToken },
      body: JSON.stringify({ sessionCode: 'TG-SUP-TOKTEST1' }),
    });
    assert.equal(revokeWrongToken.status, 403);

    const revokeRightToken = await fetch(`${baseUrl}/api/remote-agent/revoke`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TG-Agent-Token': validRemoteToken },
      body: JSON.stringify({ sessionCode: 'TG-SUP-TOKTEST1' }),
    });
    assert.equal(revokeRightToken.status, 200);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Outbound URL guard blocks hex IPv6-mapped IPs and redirects, Z-report foreign overwrite fails, and CSV export neutralizes formulas', async () => {
  for (const addr of ['::ffff:7f00:1', '::ffff:169.254.169.254', '[::ffff:a9fe:a9fe]', '100.100.100.200', '100.64.0.1']) {
    assert.equal(isPrivateOrReservedIp(addr), true, `Expected ${addr} to be blocked`);
  }
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);

  await assert.rejects(() => safeFetchNoSsrf('https://user:pass@8.8.8.8/feed.json'));

  const origFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = (async () => {
    fetchCount++;
    return new Response(null, {
      status: 302,
      headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
    });
  }) as typeof fetch;
  try {
    await assert.rejects(() => safeFetchNoSsrf('https://8.8.8.8/public-feed.json'));
    assert.equal(fetchCount, 1);
  } finally {
    globalThis.fetch = origFetch;
  }

  const db = getDb();
  const now = Date.now();
  db.prepare(
    `INSERT OR REPLACE INTO z_reports (id, business_id, report_number, start_time, end_time, payload_json, cashier, created_at)
     VALUES ('zr-foreign-1', 'biz-other', 'Z-999', ?, ?, '{}', 'other_admin', ?)`
  ).run(now - 3600_000, now, now);
  assert.throws(() =>
    saveZReportToDb('biz-default', {
      id: 'zr-foreign-1',
      reportNumber: 999,
      startTime: now - 3600_000,
      endTime: now,
      totalSalesCount: 2,
      grossSales: 200,
      discountTotal: 0,
      netSales: 200,
      vatBreakdown: [],
      cashTotal: 200,
      cardTotal: 0,
      creditTotal: 0,
      cancelledCount: 0,
      cancelledTotal: 0,
      cashInDrawerExpected: 200,
      cashier: 'attacker',
      createdAt: now,
    })
  );

  db.prepare(
    `INSERT OR REPLACE INTO expenses (id, business_id, title, category, amount, payment_method, expense_date, created_by, created_at)
     VALUES ('exp-csv-inj', 'biz-default', '=CMD("calc")', 'genel', 50, 'cash', '2026-12-16', 'usr-sec-admin', ?)`
  ).run(now);
  const csvOut = buildAccountingExport('biz-default', 'csv');
  assert.ok(csvOut.body.includes("'=CMD"));
  assert.equal(csvOut.body.includes('\nGIDER,exp-csv-inj,2026-12-16,=CMD'), false);
});
