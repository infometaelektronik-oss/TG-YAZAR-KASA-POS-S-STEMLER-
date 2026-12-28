import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { z } from 'zod';
import { closeDb, getActiveTenantId, getDb, getDbPath, runInTransaction, runWithTenantContext } from './src/server/db/connection.ts';
import { initializeDatabaseSchema } from './src/server/db/schema.ts';
import {
  DEFAULT_AUTOMATION_SETTINGS,
  normalizeTurkishText,
  seedInitialDatabase,
} from './src/server/db/seed.ts';
import {
  createDatabaseBackup,
  createEncryptedDatabaseBackup,
  listDatabaseBackups,
  restoreDatabaseBackup,
  verifyDatabaseBackup,
} from './src/server/db/backup.ts';
import {
  attachAuthUser,
  type AuthenticatedRequest,
  hasAnyAdminUser,
  hashPassword,
  loadAuthUserById,
  requireActiveLicense,
  requireAuth,
  requirePermission,
  revokeSessionToken,
  signSessionToken,
  verifyAuditHashChain,
  verifyPassword,
  writeAuditLog,
} from './src/server/auth/authMiddleware.ts';
import {
  activateLicenseForUser,
  findLicenseById,
  findLicenseByRawKey,
  getLicenseOverview,
  getMachineFingerprint,
  hashLicenseKey,
  maskLicenseKey,
  seedLicenseCatalogIntoDb,
  validateLicenseForRegistration,
  validateLicenseForUserLogin,
} from './src/server/licensing/licenseService.ts';
import {
  buildOtpAuthUri,
  decryptForTenant,
  encryptForTenant,
  findRawCardDataViolation,
  generateTotpSecret,
  redactSensitiveData,
  verifyTotpToken,
  verifyWebhookHmac,
} from './src/server/security/cryptoEngine.ts';
import {
  getTenantKeySalt,
  isValidIsolatedTenantId,
  listRegisteredTenants,
  provisionIsolatedTenant,
  resolveTenantInfo,
} from './src/server/security/tenantManager.ts';
import {
  isBlockedHardwareAddress,
  pollScaleOverTcp,
  probeLanHardwarePorts,
  scanHostSerialAndUsbPorts,
  sendEscPosOverTcp,
  testOkcGmp3TcpHandshake,
} from './src/server/hardwareBridge.ts';
import {
  HARDWARE_PROTOCOLS,
  MARKET_HARDWARE_CATALOG,
  USB_VENDOR_MAP,
  buildDriverConfigForModel,
  matchHardwareByDescriptors,
  normalizeHexId,
} from './src/shared/hardwareCatalog.ts';
import { validateAndNormalizeBarcode } from './src/server/scraper/barcodeEngine.ts';
import { lookupProductByBarcode } from './src/server/barcodeLookup.ts';
import { evaluateProductRecognition } from './src/server/scraper/aiRecognition.ts';
import { safeFetchNoSsrf, validateScraperSourceUrl } from './src/server/scraper/security.ts';
import { scraperJobQueue } from './src/server/scraper/jobQueue.ts';
import { isUserPriorityProduct } from './src/server/scraper/autoImporter.ts';
import { resolveCategoryForProduct } from './src/server/scraper/categoryEngine.ts';
import {
  selectPrimaryProductImage,
  uploadManualProductImage,
} from './src/server/scraper/imageEngine.ts';
import {
  completeSaleTransaction,
  listSalesFromDb,
  listZReportsFromDb,
  saveZReportToDb,
} from './src/server/pos/salesService.ts';
import {
  getActiveSectorSqlFilter,
  getBusinessIntelligenceMetrics,
  getBusinessProfile,
  updateBusinessProfile,
} from './src/server/pos/businessService.ts';
import { askBusinessAssistant } from './src/server/ai/businessAssistant.ts';
import {
  askPosAssistantChat,
  prewarmCoreAssistantVoices,
  PUBLIC_HELPER_PHRASES,
  synthesizeAssistantVoice,
  type PublicHelperPhraseKey,
} from './src/server/ai/voiceAssistant.ts';
import { parseVoiceCheckoutCommand } from './src/server/ai/voiceCheckout.ts';
import { planAiHardwareSetup } from './src/server/hardwareAiPlanner.ts';
import {
  diagnoseSystemCompatibility,
  getPrivilegeElevationGuide,
} from './src/server/desktop/systemDiagnostics.ts';
import {
  checkForUpdates,
  getInstalledAppVersion,
  getUpdateHistory,
  getUpdateStatus,
  prepareCleanReinstall,
  prepareStagedUpdate,
  repairApplicationIntegrity,
  rollbackUpdate,
  setUpdateChannel,
} from './src/server/desktop/updateManager.ts';
import { SECTOR_DEFINITIONS } from './src/shared/sectorRegistry.ts';
import { DOOR1_SUPERMARKET_CHAINS } from './src/server/scraper/chainAdapters.ts';
import {
  getRawSpokenMappingCoverage,
  getSectorScrapeSummaryForUi,
} from './src/server/scraper/sectorCatalogEngine.ts';
import {
  DEFAULT_SCALE_PROGRAMMING_SETTINGS,
  type ScalePluProfileRow,
  type ScaleProgramAction,
  getScaleHotkeys,
  getScalePluCatalog,
  mapScaleProfileRow,
  parseScaleSettings,
  programScaleTargets,
  quickUpdatePriceAndProgramScales,
  recordClientScaleSyncResult,
  saveScaleHotkeys,
  scheduleAutoPluSyncForProduct,
  syncPluToScales,
} from './src/server/scalePluSync.ts';
import {
  bootstrapAdminConsole,
  changeAdminConsolePassword,
  enableAdminConsoleTotp,
  generateOfficialLicenses,
  getAdminConsoleStatus,
  listAdminLicenses,
  loginAdminConsole,
  resolveTenantIdByLicenseKey,
  setupAdminConsoleTotp,
  unbindLicenseDevice,
  updateAdminLicenseFull,
  validateLicenseCrossPlatform,
  verifyAdminConsoleToken,
} from './src/server/licensing/adminLicenseConsole.ts';
import {
  dispatchAdminRemoteCommand,
  getAdminRemoteSessionDetail,
  getControlServerUrlSetting,
  getLatestSupportNotice,
  hashRemoteAgentToken,
  listActiveAdminRemoteSessions,
  revokeRemoteAgentNode,
  runCustomerSupportOutboundSyncOnce,
  startRemoteSupportAgentPoller,
  upsertRemoteAgentNode,
  validateAndSetControlServerUrlSetting,
  verifyRemoteAgentToken,
} from './src/server/licensing/remoteControlService.ts';
import {
  buildAccountingExport,
  createExpense,
  createManualAnomalyEvent,
  createOrGetDigitalReceipt,
  deleteExpense,
  evaluateAndRecordSaleAnomaly,
  getAutoPoSuggestions,
  getCashierPerformanceStats,
  getPublicDigitalReceiptByToken,
  getSmartPriceSuggestions,
  ingestOnlineOrder,
  listAnomalyEvents,
  listExpenses,
  listWhatsappOutbox,
  queueOptInWhatsappMessage,
  setCustomerWhatsappOptIn,
  updateAnomalyEvent,
} from './src/server/pos/retailExtensionsService.ts';

const PORT = Number(process.env.PORT || 3000);
const NODE_ENV = process.env.NODE_ENV || 'development';

// Initialize SQLite V6 relational database & seed initial POS/Scraper catalog
initializeDatabaseSchema();
seedInitialDatabase();
const bootAutomationSettings = scraperJobQueue.getAutomationSettings();
scraperJobQueue.startScheduler(Math.max(5, Number(bootAutomationSettings.scheduledScanIntervalMin || 60)) * 60 * 1000);

export const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '6mb' }));

function isAllowedCorsOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  forwardedHostHeader?: string | undefined
): string | null {
  if (!originHeader) return null;
  try {
    // Allow exact Capacitor / Ionic native WebView origins for Android & iOS builds
    if (originHeader === 'capacitor://localhost' || originHeader === 'ionic://localhost') {
      return originHeader;
    }
    const parsed = new URL(originHeader);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const hostname = (parsed.hostname || '').toLowerCase();
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]') {
      return parsed.origin;
    }
    if (hostHeader && parsed.host.toLowerCase() === hostHeader.toLowerCase()) {
      return parsed.origin;
    }
    if (forwardedHostHeader) {
      const firstFwd = forwardedHostHeader.split(',')[0].trim().toLowerCase();
      if (firstFwd && parsed.host.toLowerCase() === firstFwd) {
        return parsed.origin;
      }
    }
    const extraOrigins = [
      process.env.APP_URL,
      ...(process.env.ALLOWED_ORIGINS || '').split(','),
    ]
      .map((s) => String(s || '').trim())
      .filter(Boolean);
    for (const candidate of extraOrigins) {
      try {
        if (new URL(candidate).origin === parsed.origin) return parsed.origin;
      } catch {
        // ignore invalid allowlist entry
      }
    }
  } catch {
    return null;
  }
  return null;
}

// Security headers middleware (preserves AI Studio iframe embedding while locking browser surfaces)
app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=(), payment=()');

  if (req.path.startsWith('/api/')) {
    res.setHeader('Vary', 'Origin');
    const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin : undefined;
    const hostHeader = typeof req.headers.host === 'string' ? req.headers.host : undefined;
    const fwdHostHeader =
      typeof req.headers['x-forwarded-host'] === 'string' ? req.headers['x-forwarded-host'] : undefined;
    const allowedOrigin = isAllowedCorsOrigin(originHeader, hostHeader, fwdHostHeader);
    if (allowedOrigin) {
      res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-TG-Agent-Token, X-TG-Agent-Key');
    }
    if (req.method === 'OPTIONS') {
      return res.status(allowedOrigin ? 204 : 403).end();
    }
  }
  next();
});

// Rate limiter on /api with bounded bucket cleanup
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const authRateBuckets = new Map<string, { count: number; resetAt: number }>();
const aiRateBuckets = new Map<string, { count: number; resetAt: number }>();
const paymentRateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkSlidingBucket(
  map: Map<string, { count: number; resetAt: number }>,
  key: string,
  limit: number,
  windowMs: number,
  now: number
): boolean {
  if (map.size > 1500) {
    for (const [k, v] of map.entries()) {
      if (now > v.resetAt) map.delete(k);
    }
  }
  const bucket = map.get(key);
  if (!bucket || now > bucket.resetAt) {
    map.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count++;
  return bucket.count <= limit;
}

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  const ip = req.ip || 'local';
  const now = Date.now();
  if (!checkSlidingBucket(rateBuckets, ip, 600, 60_000, now)) {
    return res.status(429).json({ error: 'Çok fazla istek gönderildi. Lütfen kısa süre sonra tekrar deneyin.' });
  }

  if (
    req.path.startsWith('/auth/login') ||
    req.path.startsWith('/auth/setup-admin') ||
    req.path.startsWith('/auth/mfa') ||
    req.path.startsWith('/tenants/register') ||
    req.path.startsWith('/license/register') ||
    req.path.startsWith('/license/login') ||
    req.path.startsWith('/admin-panel/login') ||
    req.path.startsWith('/admin-panel/bootstrap') ||
    req.path.startsWith('/admin-panel/change-password') ||
    req.path.startsWith('/admin-panel/mfa') ||
    req.path.startsWith('/licenses/validate') ||
    req.path.startsWith('/remote-agent/')
  ) {
    if (!checkSlidingBucket(authRateBuckets, ip, 35, 60_000, now)) {
      return res.status(429).json({ error: 'Güvenlik nedeniyle giriş/kayıt/doğrulama hızı sınırlandı. Lütfen 1 dakika bekleyin.' });
    }
  }

  if (
    req.path.startsWith('/assistant/') ||
    req.path.startsWith('/ai/')
  ) {
    if (!checkSlidingBucket(aiRateBuckets, ip, 35, 60_000, now)) {
      return res.status(429).json({ error: 'Asistan istek hızı sınırlandı. Lütfen kısa süre sonra tekrar deneyin.' });
    }
  }

  if (req.path.startsWith('/payments/')) {
    if (!checkSlidingBucket(paymentRateBuckets, ip, 60, 60_000, now)) {
      return res.status(429).json({ error: 'Ödeme servisi istek hızı sınırlandı. Lütfen tekrar deneyin.' });
    }
  }
  return next();
});

app.use('/api', attachAuthUser);

// Zero-Card-Storage PCI-DSS Guard across payment/sales/customer endpoints
function rejectRawCardPayload(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const violation = findRawCardDataViolation(req.body);
  if (violation) {
    writeAuditLog({
      businessId: req.authUser?.businessId || getActiveTenantId(),
      userId: req.authUser?.id || null,
      username: req.authUser?.username || 'anonymous',
      action: 'PCI_RAW_CARD_BLOCKED',
      entityType: 'security',
      severity: 'critical',
      details: { path: req.path, reason: violation },
      ipAddress: req.ip,
    });
    return res.status(400).json({ error: violation });
  }
  return next();
}

function isBlockedInternalHardwareHost(rawHost: string): boolean {
  return isBlockedHardwareAddress(rawHost);
}

// ============================================================================
// 0. HEALTH, AUTH, MFA, MULTI-TENANT & RBAC USER MANAGEMENT
// ============================================================================
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'TG-POS-UltraSmart-Platform',
    sectorsSupported: SECTOR_DEFINITIONS.length,
    securityEngine: 'v6-isolated-hkdf',
    timestamp: Date.now(),
  });
});

function isLoopbackRequest(req: Request): boolean {
  const ip = (req.ip || req.socket?.remoteAddress || '').trim();
  return (
    ip === '127.0.0.1' ||
    ip === '::1' ||
    ip === '::ffff:127.0.0.1' ||
    ip === 'localhost' ||
    process.env.TG_POS_DESKTOP === '1'
  );
}

function getLocalSecurityPolicy(): { requireLoginOnStartup: boolean } {
  return { requireLoginOnStartup: true };
}

function setLocalSecurityPolicy(_requireLoginOnStartup: boolean): { requireLoginOnStartup: boolean } {
  const value = { requireLoginOnStartup: true };
  getDb()
    .prepare(
      `INSERT INTO automation_settings (key, value_json, updated_at) VALUES ('local_security', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .run(JSON.stringify(value), Date.now());
  return value;
}

app.get('/api/license/status', (req: AuthenticatedRequest, res) => {
  seedLicenseCatalogIntoDb(getDb());
  const overview = getLicenseOverview(
    req.authUser
      ? {
          userId: req.authUser.id,
          businessId: req.authUser.businessId,
          licenseId: req.authUser.licenseId || req.authTokenPayload?.licenseId,
        }
      : {}
  );
  res.json(overview);
});

app.post('/api/license/register', (req, res) => {
  const schema = z.object({
    username: z
      .string()
      .min(3, 'Kullanıcı adı en az 3 karakter olmalıdır.')
      .max(40)
      .regex(/^[a-zA-Z0-9._-]+$/, 'Kullanıcı adı yalnızca harf, rakam ve . _ - içerebilir.'),
    fullName: z.string().min(2).max(80).optional(),
    password: z.string().min(6, 'Şifre güvenlik gereği en az 6 karakter olmalıdır.').max(120),
    licenseKey: z.string().min(8, 'Geçerli bir lisans anahtarı giriniz.').max(80),
    businessName: z.string().min(2).max(120).optional(),
    primarySector: z.string().min(1).max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message || 'Geçersiz kayıt veya lisans verisi.';
    return res.status(400).json({ error: firstMsg });
  }

  const db = getDb();
  seedLicenseCatalogIntoDb(db);
  const uname = parsed.data.username.trim().toLowerCase();

  if (hasAnyAdminUser()) {
    writeAuditLog({
      businessId: 'biz-default',
      username: uname,
      action: 'LICENSE_POST_SETUP_REGISTER_BLOCKED',
      entityType: 'license',
      severity: 'warning',
      details: { reason: 'primary_admin_already_configured' },
      ipAddress: req.ip,
    });
    return res.status(409).json({
      error: 'Ana işletme kurulumu zaten tamamlanmış. Mevcut yönetici hesabınızla giriş yapın veya yeni işletme kaydı açın.',
    });
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(uname);
  if (existingUser) {
    return res.status(409).json({
      error: 'Bu kullanıcı adı zaten kayıtlı. Mevcut hesabınız ve lisansınız ile giriş yapın.',
    });
  }

  const licCheck = validateLicenseForRegistration(parsed.data.licenseKey, uname, db);
  if (!licCheck.ok) {
    writeAuditLog({
      businessId: 'biz-default',
      username: uname,
      action: 'LICENSE_REGISTRATION_REJECTED',
      entityType: 'license',
      severity: 'warning',
      details: { reason: licCheck.error, keyHint: maskLicenseKey(parsed.data.licenseKey) },
      ipAddress: req.ip,
    });
    return res.status(licCheck.status).json({ error: licCheck.error });
  }

  const { hash, salt } = hashPassword(parsed.data.password);
  const now = Date.now();
  const userId = `usr-lic-${now}-${crypto.randomBytes(2).toString('hex')}`;
  const fullName = parsed.data.fullName?.trim() || parsed.data.businessName?.trim() || uname;

  let activeLicense: ReturnType<typeof activateLicenseForUser> | null = null;
  runInTransaction(() => {
    db.prepare(
      `INSERT INTO users (
        id, business_id, branch_id, username, full_name, role,
        password_hash, password_salt, license_id, is_active, session_version, created_at, updated_at
      ) VALUES (?, 'biz-default', 'br-main', ?, ?, 'admin', ?, ?, ?, 1, 1, ?, ?)`
    ).run(userId, uname, fullName, hash, salt, licCheck.license.id, now, now);

    activeLicense = activateLicenseForUser(
      {
        licenseId: licCheck.license.id,
        userId,
        username: uname,
        businessId: 'biz-default',
      },
      db
    );

    if (parsed.data.businessName?.trim()) {
      db.prepare('UPDATE businesses SET name = ?, updated_at = ? WHERE id = ?').run(
        parsed.data.businessName.trim(),
        now,
        'biz-default'
      );
    }
    if (parsed.data.primarySector?.trim()) {
      db.prepare('UPDATE business_profiles SET primary_sector = ?, updated_at = ? WHERE business_id = ?').run(
        parsed.data.primarySector.trim(),
        now,
        'biz-default'
      );
    }

    db.prepare(
      `INSERT INTO automation_settings (key, value_json, updated_at) VALUES ('local_security', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    ).run(JSON.stringify({ requireLoginOnStartup: true }), now);
  });

  const authUser = loadAuthUserById(userId)!;
  const token = signSessionToken({
    userId: authUser.id,
    businessId: authUser.businessId,
    tenantId: authUser.businessId,
    licenseId: licCheck.license.id,
    role: authUser.role,
    sessionVersion: authUser.sessionVersion,
    exp: now + 1000 * 60 * 60 * 24 * 7,
  });

  writeAuditLog({
    businessId: authUser.businessId,
    userId: authUser.id,
    username: authUser.username,
    action: 'LICENSE_REGISTERED_AND_ACTIVATED',
    entityType: 'license',
    entityId: licCheck.license.id,
    details: { plan: activeLicense!.plan, keyHint: activeLicense!.keyHint },
    ipAddress: req.ip,
  });

  return res.status(201).json({
    ok: true,
    token,
    user: authUser,
    tenantId: authUser.businessId,
    license: getLicenseOverview({ userId: authUser.id, businessId: authUser.businessId, licenseId: licCheck.license.id }, db),
  });
});

app.post('/api/license/login', (req, res) => {
  const schema = z.object({
    username: z.string().min(1).max(60),
    password: z.string().min(1).max(120),
    licenseKey: z.string().min(6).max(80),
    tenantId: z.string().max(60).optional(),
    totpCode: z.string().max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Kullanıcı adı, şifre ve geçerli lisans anahtarı zorunludur.' });
  }

  const explicitInput = parsed.data.tenantId?.trim() || '';
  const mainDb = getDb();
  seedLicenseCatalogIntoDb(mainDb);
  let targetTenantId = 'biz-default';
  if (explicitInput && (explicitInput.startsWith('ten_') || explicitInput === 'biz-default')) {
    targetTenantId = explicitInput;
  } else {
    const unameCheck = parsed.data.username.trim().toLowerCase();
    const userInDefault = mainDb
      .prepare('SELECT id FROM users WHERE username = ? AND is_active = 1 LIMIT 1')
      .get(unameCheck);
    if (!userInDefault) {
      const resolvedTenant = resolveTenantIdByLicenseKey(parsed.data.licenseKey, mainDb);
      if (resolvedTenant) {
        targetTenantId = resolvedTenant;
      } else if (explicitInput) {
        try {
          const matchedTenant = mainDb
            .prepare("SELECT id FROM tenants WHERE LOWER(name) = LOWER(?) AND status = 'active' LIMIT 1")
            .get(explicitInput) as { id: string } | undefined;
          if (matchedTenant?.id) {
            targetTenantId = matchedTenant.id;
          }
        } catch {
          // fallback to default db cleanly
        }
      }
    }
  }
  const tenantInfo = resolveTenantInfo(targetTenantId);
  if (!tenantInfo) {
    return res.status(401).json({ error: 'Belirtilen işletme bulunamadı veya aktif değil.' });
  }

  return runWithTenantContext({ tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath }, () => {
    const db = getDb();
    seedLicenseCatalogIntoDb(db);
    const uname = parsed.data.username.trim().toLowerCase();
    const now = Date.now();
    const row = db
      .prepare('SELECT * FROM users WHERE username = ? AND is_active = 1')
      .get(uname) as any;

    if (row?.locked_until && Number(row.locked_until) > now) {
      const remainMin = Math.max(1, Math.ceil((Number(row.locked_until) - now) / 60_000));
      return res.status(423).json({
        error: `Çok fazla hatalı deneme nedeniyle hesap geçici olarak kilitlendi (${remainMin} dakika kaldı).`,
        lockedUntil: row.locked_until,
      });
    }

    if (!row || !verifyPassword(parsed.data.password, row.password_hash, row.password_salt)) {
      if (row) {
        const nextFails = Number(row.failed_attempts || 0) + 1;
        const lockUntil = nextFails >= 5 ? now + 15 * 60_000 : null;
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
          nextFails,
          lockUntil,
          row.id
        );
        if (lockUntil) {
          writeAuditLog({
            businessId: tenantInfo.tenantId,
            userId: row.id,
            username: uname,
            action: 'ACCOUNT_LOCKED_BRUTE_FORCE',
            entityType: 'auth',
            severity: 'critical',
            details: { failedAttempts: nextFails },
            ipAddress: req.ip,
          });
          return res.status(423).json({
            error: '5 kez hatalı şifre girildi. Güvenlik amacıyla hesap 15 dakika kilitlendi.',
            lockedUntil: lockUntil,
          });
        }
      }
      writeAuditLog({
        businessId: tenantInfo.tenantId,
        username: uname,
        action: 'LICENSE_LOGIN_FAILED_CREDENTIALS',
        entityType: 'auth',
        severity: 'warning',
        ipAddress: req.ip,
      });
      if (!row) {
        const activeUserCount = Number(
          (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_active = 1').get() as any)?.c || 0
        );
        if (activeUserCount === 0) {
          return res.status(401).json({
            error:
              'Sistemde henüz kayıtlı kullanıcı hesabı bulunmuyor. Lütfen önce "İlk Kayıt & Aktivasyon" sekmesinden kendi kullanıcı adınızı, şifrenizi ve lisans anahtarınızı girerek ilk hesabınızı oluşturun.',
            needsRegistration: true,
          });
        }
      }
      return res.status(401).json({ error: 'Kullanıcı adı veya şifre hatalı.' });
    }

    const licCheck = validateLicenseForUserLogin(
      {
        rawKey: parsed.data.licenseKey,
        userId: row.id,
        username: uname,
        businessId: row.business_id,
        userLicenseId: row.license_id,
        userRole: row.role,
      },
      db
    );
    if (!licCheck.ok) {
      writeAuditLog({
        businessId: tenantInfo.tenantId,
        userId: row.id,
        username: uname,
        action: 'LICENSE_LOGIN_FAILED_KEY',
        entityType: 'license',
        severity: 'warning',
        details: { reason: licCheck.error, keyHint: maskLicenseKey(parsed.data.licenseKey) },
        ipAddress: req.ip,
      });
      return res.status(licCheck.status).json({ error: licCheck.error, licenseRequired: true });
    }

    if (Number(row.mfa_enabled || 0) === 1 && row.totp_secret_enc) {
      const providedCode = (parsed.data.totpCode || '').trim();
      if (!providedCode) {
        return res.status(200).json({
          mfaRequired: true,
          tenantId: tenantInfo.tenantId,
          message: '2 adımlı doğrulama (6 haneli TOTP) kodu gereklidir.',
        });
      }
      const decryptedSecret = decryptForTenant(
        row.totp_secret_enc,
        row.business_id,
        getTenantKeySalt(row.business_id)
      );
      if (!verifyTotpToken(decryptedSecret, providedCode)) {
        const nextFails = Number(row.failed_attempts || 0) + 1;
        const lockUntil = nextFails >= 5 ? now + 15 * 60_000 : null;
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
          nextFails,
          lockUntil,
          row.id
        );
        writeAuditLog({
          businessId: tenantInfo.tenantId,
          userId: row.id,
          username: uname,
          action: 'LOGIN_MFA_FAILED',
          entityType: 'auth',
          severity: 'warning',
          ipAddress: req.ip,
        });
        return res.status(401).json({ error: '6 haneli doğrulama (2FA) kodu geçersiz veya süresi dolmuş.' });
      }
    }

    db.prepare('UPDATE users SET last_login_at = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(
      now,
      row.id
    );
    const authUser = loadAuthUserById(row.id)!;
    const token = signSessionToken({
      userId: authUser.id,
      businessId: authUser.businessId,
      tenantId: authUser.businessId,
      licenseId: licCheck.license.id,
      role: authUser.role,
      sessionVersion: authUser.sessionVersion,
      exp: now + 1000 * 60 * 60 * 24 * 7,
    });

    writeAuditLog({
      businessId: authUser.businessId,
      userId: authUser.id,
      username: authUser.username,
      action: 'LICENSE_LOGIN_SUCCESS',
      entityType: 'license',
      entityId: licCheck.license.id,
      ipAddress: req.ip,
    });

    return res.json({
      ok: true,
      token,
      user: authUser,
      tenantId: authUser.businessId,
      license: getLicenseOverview({ userId: authUser.id, businessId: authUser.businessId, licenseId: licCheck.license.id }, db),
    });
  });
});

app.post('/api/license/verify', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json({
    ok: true,
    license: getLicenseOverview({
      userId: req.authUser!.id,
      businessId: req.authUser!.businessId,
      licenseId: req.activeLicense?.id,
    }),
  });
});

app.get('/api/license/audit', requireAuth, requireActiveLicense, requirePermission((u) => u.role === 'admin'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const licenses = db
    .prepare(
      `SELECT id, key_hint, plan, status, bound_username, bound_business_id, activation_count, activated_at, expires_at, last_verified_at
       FROM licenses
       WHERE bound_business_id = ?
       ORDER BY activated_at DESC`
    )
    .all(req.authUser!.businessId);
  const events = db
    .prepare(
      `SELECT id, username, action, entity_id, severity, details_json, created_at
       FROM audit_logs
       WHERE business_id = ? AND entity_type = 'license'
       ORDER BY created_at DESC LIMIT 60`
    )
    .all(req.authUser!.businessId);
  res.json({ licenses, events });
});

app.get('/api/auth/status', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  seedLicenseCatalogIntoDb(db);
  const businessId = req.authUser?.businessId || 'biz-default';
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_active = 1').get() as any).c;
  const prof = req.authUser ? getBusinessProfile(businessId) : null;
  const license = getLicenseOverview(
    req.authUser
      ? {
          userId: req.authUser.id,
          businessId: req.authUser.businessId,
          licenseId: req.authUser.licenseId || req.authTokenPayload?.licenseId,
        }
      : {}
  );

  res.json({
    requiresSetup: !hasAnyAdminUser(),
    localAutoLoginAllowed: false,
    requireLoginOnStartup: true,
    hasActivatedLicense: license.licensed,
    requiresLicenseRegistration: license.requiresRegistration,
    license,
    isBusinessSetupComplete: prof ? prof.isSetupComplete : false,
    authenticated: Boolean(req.authUser && license.licensed),
    user: req.authUser || null,
    tenantId: req.authUser ? businessId : null,
    isolatedTenant: req.authUser ? isValidIsolatedTenantId(businessId) : false,
    mfaEnabled: Boolean(req.authUser?.mfaEnabled),
    usersCount,
  });
});

app.post('/api/auth/local-terminal-session', (req: Request, res: Response) => {
  writeAuditLog({
    businessId: 'biz-default',
    action: 'BYPASS_LOCAL_TERMINAL_BLOCKED',
    entityType: 'license',
    severity: 'warning',
    ipAddress: req.ip,
  });
  return res.status(403).json({
    error: 'Şifresiz yerel terminal oturumu devre dışı bırakılmıştır. Kullanıcı adı, şifre ve geçerli lisans anahtarı ile kayıt veya giriş yapmalısınız.',
    licenseRequired: true,
  });
});

app.post('/api/auth/setup-admin', (req, res) => {
  if (hasAnyAdminUser()) {
    return res.status(409).json({ error: 'Yönetici hesabı zaten oluşturulmuş. Giriş yapın.' });
  }
  const schema = z.object({
    username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
    fullName: z.string().min(2).max(80),
    password: z.string().min(6).max(120),
    licenseKey: z.string().min(8).max(80),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: 'Geçersiz yönetici bilgileri (kullanıcı adı, en az 6 karakter şifre ve geçerli lisans anahtarı zorunludur).',
    });
  }

  const db = getDb();
  seedLicenseCatalogIntoDb(db);
  const uname = parsed.data.username.toLowerCase();
  const licCheck = validateLicenseForRegistration(parsed.data.licenseKey, uname, db);
  if (!licCheck.ok) {
    return res.status(licCheck.status).json({ error: licCheck.error, licenseRequired: true });
  }

  const { hash, salt } = hashPassword(parsed.data.password);
  const now = Date.now();
  const userId = `usr-admin-${now}`;

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO users (
        id, business_id, branch_id, username, full_name, role,
        password_hash, password_salt, license_id, is_active, session_version, created_at, updated_at
      ) VALUES (?, 'biz-default', 'br-main', ?, ?, 'admin', ?, ?, ?, 1, 1, ?, ?)`
    ).run(userId, uname, parsed.data.fullName.trim(), hash, salt, licCheck.license.id, now, now);

    activateLicenseForUser(
      {
        licenseId: licCheck.license.id,
        userId,
        username: uname,
        businessId: 'biz-default',
      },
      db
    );
  });

  const authUser = loadAuthUserById(userId)!;
  const token = signSessionToken({
    userId: authUser.id,
    businessId: authUser.businessId,
    tenantId: authUser.businessId,
    licenseId: licCheck.license.id,
    role: authUser.role,
    sessionVersion: authUser.sessionVersion,
    exp: now + 1000 * 60 * 60 * 24 * 7,
  });

  writeAuditLog({
    businessId: authUser.businessId,
    userId: authUser.id,
    username: authUser.username,
    action: 'INITIAL_ADMIN_CREATED',
    entityType: 'user',
    entityId: authUser.id,
    ipAddress: req.ip,
  });

  res.status(201).json({
    token,
    user: authUser,
    license: getLicenseOverview({ userId: authUser.id, businessId: authUser.businessId, licenseId: licCheck.license.id }, db),
  });
});

app.post('/api/tenants/register', (req, res) => {
  const schema = z.object({
    businessName: z.string().min(2).max(120),
    primarySector: z.string().min(1).max(60).default('market'),
    secondarySectors: z.array(z.string().max(60)).max(21).default([]),
    hybridMode: z.boolean().default(false),
    theme: z.enum(['dark', 'light', 'navy']).default('dark'),
    taxNumber: z.string().max(40).optional(),
    phone: z.string().max(40).optional(),
    address: z.string().max(240).optional(),
    setupAnswers: z
      .record(z.string().max(80), z.unknown())
      .refine((v) => JSON.stringify(v).length <= 32_000, 'Kurulum yanıtları çok büyük')
      .default({}),
    seedStarterCatalog: z.boolean().default(true),
    adminUsername: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
    adminFullName: z.string().min(2).max(80),
    password: z.string().min(6).max(120),
    licenseKey: z.string().min(8).max(80),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz izole işletme/müşteri veya lisans kayıt verisi.' });
  }

  const mainDb = getDb();
  seedLicenseCatalogIntoDb(mainDb);
  const licCheck = validateLicenseForRegistration(parsed.data.licenseKey, parsed.data.adminUsername, mainDb);
  if (!licCheck.ok) {
    return res.status(licCheck.status).json({ error: licCheck.error, licenseRequired: true });
  }

  const fp = getMachineFingerprint();
  const { hash, salt } = hashPassword(parsed.data.password);
  const provisioned = provisionIsolatedTenant({
    businessName: parsed.data.businessName.trim(),
    sectorKey: parsed.data.primarySector,
    secondarySectors: parsed.data.secondarySectors,
    hybridMode: parsed.data.hybridMode,
    theme: parsed.data.theme,
    taxNumber: parsed.data.taxNumber,
    phone: parsed.data.phone,
    address: parsed.data.address,
    setupAnswers: parsed.data.setupAnswers,
    seedStarterCatalog: parsed.data.seedStarterCatalog,
    adminUsername: parsed.data.adminUsername,
    adminFullName: parsed.data.adminFullName,
    passwordHash: hash,
    passwordSalt: salt,
    officialLicense: {
      id: licCheck.license.id,
      keyHash: hashLicenseKey(parsed.data.licenseKey),
      keyHint: licCheck.license.keyHint,
      plan: licCheck.license.plan,
      machineFingerprint: fp,
    },
  });

  activateLicenseForUser(
    {
      licenseId: licCheck.license.id,
      userId: provisioned.userId,
      username: parsed.data.adminUsername,
      businessId: provisioned.tenantId,
    },
    mainDb
  );

  const result = runWithTenantContext({ tenantId: provisioned.tenantId, dbPath: provisioned.dbPath }, () => {
    const authUser = loadAuthUserById(provisioned.userId)!;
    const now = Date.now();
    const token = signSessionToken({
      userId: authUser.id,
      businessId: provisioned.tenantId,
      tenantId: provisioned.tenantId,
      licenseId: licCheck.license.id,
      role: authUser.role,
      sessionVersion: authUser.sessionVersion,
      exp: now + 1000 * 60 * 60 * 24 * 7,
    });
    writeAuditLog({
      businessId: provisioned.tenantId,
      userId: authUser.id,
      username: authUser.username,
      action: 'ISOLATED_TENANT_PROVISIONED',
      entityType: 'tenant',
      entityId: provisioned.tenantId,
      details: { sector: parsed.data.primarySector, licenseId: licCheck.license.id },
      ipAddress: req.ip,
    });
    return {
      tenantId: provisioned.tenantId,
      licenseKey: licCheck.license.keyHint,
      token,
      user: authUser,
      profile: getBusinessProfile(provisioned.tenantId),
      license: getLicenseOverview({ userId: authUser.id, businessId: provisioned.tenantId, licenseId: licCheck.license.id }),
    };
  });

  res.status(201).json(result);
});

app.post('/api/auth/login', (req, res) => {
  const schema = z.object({
    username: z.string().min(1).max(60),
    password: z.string().min(1).max(120),
    licenseKey: z.string().min(6).max(80),
    tenantId: z.string().max(60).optional(),
    totpCode: z.string().max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Kullanıcı adı, şifre ve lisans anahtarı zorunludur.' });
  }

  const explicitInput = parsed.data.tenantId?.trim() || '';
  const mainDb = getDb();
  seedLicenseCatalogIntoDb(mainDb);
  let targetTenantId = 'biz-default';
  if (explicitInput && (explicitInput.startsWith('ten_') || explicitInput === 'biz-default')) {
    targetTenantId = explicitInput;
  } else {
    const unameCheck = parsed.data.username.trim().toLowerCase();
    const userInDefault = mainDb
      .prepare('SELECT id FROM users WHERE username = ? AND is_active = 1 LIMIT 1')
      .get(unameCheck);
    if (!userInDefault) {
      const resolvedTenant = resolveTenantIdByLicenseKey(parsed.data.licenseKey, mainDb);
      if (resolvedTenant) {
        targetTenantId = resolvedTenant;
      } else if (explicitInput) {
        try {
          const matchedTenant = mainDb
            .prepare("SELECT id FROM tenants WHERE LOWER(name) = LOWER(?) AND status = 'active' LIMIT 1")
            .get(explicitInput) as { id: string } | undefined;
          if (matchedTenant?.id) {
            targetTenantId = matchedTenant.id;
          }
        } catch {
          // fallback to default db cleanly
        }
      }
    }
  }
  const tenantInfo = resolveTenantInfo(targetTenantId);
  if (!tenantInfo) {
    return res.status(401).json({ error: 'Belirtilen işletme bulunamadı veya aktif değil.' });
  }

  return runWithTenantContext({ tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath }, () => {
    const db = getDb();
    seedLicenseCatalogIntoDb(db);
    const uname = parsed.data.username.trim().toLowerCase();
    const now = Date.now();
    const row = db
      .prepare('SELECT * FROM users WHERE username = ? AND is_active = 1')
      .get(uname) as any;

    if (row?.locked_until && Number(row.locked_until) > now) {
      const remainMin = Math.max(1, Math.ceil((Number(row.locked_until) - now) / 60_000));
      return res.status(423).json({
        error: `Çok fazla hatalı deneme nedeniyle hesap geçici olarak kilitlendi (${remainMin} dakika kaldı).`,
        lockedUntil: row.locked_until,
      });
    }

    if (!row || !verifyPassword(parsed.data.password, row.password_hash, row.password_salt)) {
      if (row) {
        const nextFails = Number(row.failed_attempts || 0) + 1;
        const lockUntil = nextFails >= 5 ? now + 15 * 60_000 : null;
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
          nextFails,
          lockUntil,
          row.id
        );
        if (lockUntil) {
          writeAuditLog({
            businessId: tenantInfo.tenantId,
            userId: row.id,
            username: uname,
            action: 'ACCOUNT_LOCKED_BRUTE_FORCE',
            entityType: 'auth',
            severity: 'critical',
            details: { failedAttempts: nextFails },
            ipAddress: req.ip,
          });
          return res.status(423).json({
            error: '5 kez hatalı şifre girildi. Güvenlik amacıyla hesap 15 dakika kilitlendi.',
            lockedUntil: lockUntil,
          });
        }
      }
      writeAuditLog({
        businessId: tenantInfo.tenantId,
        username: uname,
        action: 'LOGIN_FAILED',
        entityType: 'auth',
        severity: 'warning',
        ipAddress: req.ip,
      });
      if (!row) {
        const activeUserCount = Number(
          (db.prepare('SELECT COUNT(*) as c FROM users WHERE is_active = 1').get() as any)?.c || 0
        );
        if (activeUserCount === 0) {
          return res.status(401).json({
            error:
              'Sistemde henüz kayıtlı kullanıcı hesabı bulunmuyor. Lütfen önce "İlk Kayıt & Aktivasyon" sekmesinden ilk yönetici hesabınızı oluşturun.',
            needsRegistration: true,
          });
        }
      }
      return res.status(401).json({ error: 'Kullanıcı adı veya şifre/PIN hatalı.' });
    }

    const licCheck = validateLicenseForUserLogin(
      {
        rawKey: parsed.data.licenseKey,
        userId: row.id,
        username: uname,
        businessId: row.business_id,
        userLicenseId: row.license_id,
        userRole: row.role,
      },
      db
    );
    if (!licCheck.ok) {
      return res.status(licCheck.status).json({ error: licCheck.error, licenseRequired: true });
    }

    // 2FA TOTP verification if enabled
    if (Number(row.mfa_enabled || 0) === 1 && row.totp_secret_enc) {
      const providedCode = (parsed.data.totpCode || '').trim();
      if (!providedCode) {
        return res.status(200).json({
          mfaRequired: true,
          tenantId: tenantInfo.tenantId,
          message: '2 adımlı doğrulama (6 haneli TOTP) kodu gereklidir.',
        });
      }
      const decryptedSecret = decryptForTenant(
        row.totp_secret_enc,
        row.business_id,
        getTenantKeySalt(row.business_id)
      );
      if (!verifyTotpToken(decryptedSecret, providedCode)) {
        const nextFails = Number(row.failed_attempts || 0) + 1;
        const lockUntil = nextFails >= 5 ? now + 15 * 60_000 : null;
        db.prepare('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?').run(
          nextFails,
          lockUntil,
          row.id
        );
        writeAuditLog({
          businessId: tenantInfo.tenantId,
          userId: row.id,
          username: uname,
          action: 'LOGIN_MFA_FAILED',
          entityType: 'auth',
          severity: 'warning',
          ipAddress: req.ip,
        });
        return res.status(401).json({ error: '6 haneli doğrulama (2FA) kodu geçersiz veya süresi dolmuş.' });
      }
    }

    db.prepare('UPDATE users SET last_login_at = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?').run(
      now,
      row.id
    );
    const authUser = loadAuthUserById(row.id)!;
    const token = signSessionToken({
      userId: authUser.id,
      businessId: authUser.businessId,
      tenantId: authUser.businessId,
      licenseId: licCheck.license.id,
      role: authUser.role,
      sessionVersion: authUser.sessionVersion,
      exp: now + 1000 * 60 * 60 * 24 * 7,
    });

    writeAuditLog({
      businessId: authUser.businessId,
      userId: authUser.id,
      username: authUser.username,
      action: 'LOGIN_SUCCESS',
      entityType: 'auth',
      ipAddress: req.ip,
    });

    return res.json({
      token,
      user: authUser,
      tenantId: authUser.businessId,
      license: getLicenseOverview({ userId: authUser.id, businessId: authUser.businessId, licenseId: licCheck.license.id }, db),
    });
  });
});

app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  const payload = req.authTokenPayload;
  if (payload?.jti) {
    revokeSessionToken(payload.jti, req.authUser!.id, payload.exp);
  }
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'LOGOUT_SINGLE_SESSION',
    entityType: 'auth',
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

app.post('/api/auth/logout-all', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare('UPDATE users SET session_version = COALESCE(session_version, 1) + 1, updated_at = ? WHERE id = ?').run(
    Date.now(),
    req.authUser!.id
  );
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'LOGOUT_ALL_DEVICES',
    entityType: 'auth',
    severity: 'warning',
    ipAddress: req.ip,
  });
  res.json({ ok: true });
});

app.post('/api/auth/mfa/setup', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const secret = generateTotpSecret();
  const salt = getTenantKeySalt(req.authUser!.businessId);
  const enc = encryptForTenant(secret, req.authUser!.businessId, salt);
  getDb()
    .prepare('UPDATE users SET totp_secret_enc = ?, mfa_enabled = 0, updated_at = ? WHERE id = ?')
    .run(enc, Date.now(), req.authUser!.id);

  const otpAuthUri = buildOtpAuthUri({
    issuer: 'TG-YazarKasa-POS',
    accountName: `${req.authUser!.username}@${req.authUser!.businessId}`,
    secret,
  });
  res.json({ secret, otpAuthUri });
});

app.post('/api/auth/mfa/enable', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ code: z.string().regex(/^\d{6}$/) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: '6 haneli doğrulama kodu giriniz.' });

  const db = getDb();
  const row = db
    .prepare('SELECT totp_secret_enc FROM users WHERE id = ? AND business_id = ?')
    .get(req.authUser!.id, req.authUser!.businessId) as { totp_secret_enc?: string } | undefined;
  if (!row?.totp_secret_enc) {
    return res.status(400).json({ error: 'Önce 2FA kurulumunu başlatın.' });
  }

  const secret = decryptForTenant(row.totp_secret_enc, req.authUser!.businessId, getTenantKeySalt(req.authUser!.businessId));
  if (!verifyTotpToken(secret, parsed.data.code)) {
    return res.status(400).json({ error: 'Girilen 6 haneli TOTP kodu hatalı.' });
  }

  db.prepare('UPDATE users SET mfa_enabled = 1, updated_at = ? WHERE id = ?').run(Date.now(), req.authUser!.id);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'MFA_TOTP_ENABLED',
    entityType: 'auth',
    ipAddress: req.ip,
  });
  res.json({ ok: true, mfaEnabled: true });
});

app.post('/api/auth/mfa/disable', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ password: z.string().min(1), code: z.string().regex(/^\d{6}$/) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Mevcut şifre ve 6 haneli TOTP kodu gereklidir.' });

  const db = getDb();
  const row = db
    .prepare('SELECT password_hash, password_salt, totp_secret_enc FROM users WHERE id = ? AND business_id = ?')
    .get(req.authUser!.id, req.authUser!.businessId) as any;
  if (!row || !verifyPassword(parsed.data.password, row.password_hash, row.password_salt)) {
    return res.status(401).json({ error: 'Mevcut şifre hatalı.' });
  }
  if (row.totp_secret_enc) {
    const secret = decryptForTenant(row.totp_secret_enc, req.authUser!.businessId, getTenantKeySalt(req.authUser!.businessId));
    if (!verifyTotpToken(secret, parsed.data.code)) {
      return res.status(401).json({ error: 'TOTP doğrulama kodu geçersiz.' });
    }
  }

  db.prepare('UPDATE users SET mfa_enabled = 0, totp_secret_enc = NULL, updated_at = ? WHERE id = ?').run(
    Date.now(),
    req.authUser!.id
  );
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'MFA_TOTP_DISABLED',
    entityType: 'auth',
    severity: 'warning',
    ipAddress: req.ip,
  });
  res.json({ ok: true, mfaEnabled: false });
});

app.get('/api/users', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const users = db
    .prepare(
      `SELECT id, business_id, branch_id, username, full_name, role, is_active, last_login_at, failed_attempts, created_at
       FROM users WHERE business_id = ? ORDER BY created_at ASC`
    )
    .all(req.authUser!.businessId);
  const roles = db.prepare('SELECT * FROM roles_permissions').all();
  res.json({ users, roles });
});

app.post('/api/users', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    username: z.string().min(2).max(40).regex(/^[a-zA-Z0-9._-]+$/),
    fullName: z.string().min(2).max(80),
    role: z.enum(['admin', 'branch_manager', 'cashier', 'warehouse', 'accounting']),
    password: z.string().min(4).max(120),
    branchId: z.string().default('br-main'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kullanıcı verisi' });

  const db = getDb();
  const uname = parsed.data.username.toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE username = ?').get(uname);
  if (exists) return res.status(409).json({ error: 'Bu kullanıcı adı zaten kayıtlı.' });

  const { hash, salt } = hashPassword(parsed.data.password);
  const now = Date.now();
  const id = `usr-${now}-${Math.random().toString(36).slice(2, 6)}`;
  const inheritedLicenseId = req.activeLicense?.id || req.authUser!.licenseId || null;
  db.prepare(
    `INSERT INTO users (id, business_id, branch_id, username, full_name, role, password_hash, password_salt, license_id, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).run(
    id,
    req.authUser!.businessId,
    parsed.data.branchId,
    uname,
    parsed.data.fullName.trim(),
    parsed.data.role,
    hash,
    salt,
    inheritedLicenseId,
    now,
    now
  );

  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'USER_CREATED',
    entityType: 'user',
    entityId: id,
    details: { username: uname, role: parsed.data.role },
  });

  res.status(201).json({ ok: true, id });
});

app.patch('/api/users/:id/toggle', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  if (req.params.id === req.authUser!.id) {
    return res.status(400).json({ error: 'Aktif kendi yönetici hesabınızı pasifleştiremezsiniz.' });
  }
  const db = getDb();
  const row = db
    .prepare('SELECT id, is_active FROM users WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId) as any;
  if (!row) return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
  const next = row.is_active ? 0 : 1;
  db.prepare('UPDATE users SET is_active = ?, updated_at = ? WHERE id = ?').run(next, Date.now(), row.id);
  res.json({ ok: true, isActive: Boolean(next) });
});

// ============================================================================
// 1. BUSINESS PROFILE & 22-SECTOR CONFIGURATION API
// ============================================================================
app.get('/api/business/profile', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getBusinessProfile(req.authUser!.businessId));
});

app.put('/api/business/profile', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    businessName: z.string().min(1).max(120).optional(),
    taxNumber: z.string().max(40).optional(),
    phone: z.string().max(40).optional(),
    address: z.string().max(240).optional(),
    primarySector: z.string().min(1).max(60).optional(),
    secondarySectors: z.array(z.string().max(60)).max(21).optional(),
    hybridMode: z.boolean().optional(),
    isSetupComplete: z.boolean().optional(),
    theme: z.enum(['dark', 'light', 'navy']).optional(),
    enabledModules: z.array(z.string().max(64)).max(40).optional(),
    menuOrder: z.array(z.string().max(64)).max(40).optional(),
    hiddenMenus: z.array(z.string().max(64)).max(40).optional(),
    setupAnswers: z
      .record(z.string().max(80), z.unknown())
      .refine((v) => JSON.stringify(v).length <= 32_000, 'Kurulum yanıtları çok büyük')
      .optional(),
    featureFlags: z.record(z.string().max(64), z.boolean()).optional(),
    seedSectorStarterCatalog: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz işletme profili verisi' });

  const updated = updateBusinessProfile(
    req.authUser!.businessId,
    parsed.data as any,
    { userId: req.authUser!.id, username: req.authUser!.username }
  );
  res.json(updated);
});

app.get('/api/business/bi', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getBusinessIntelligenceMetrics(req.authUser!.businessId));
});

// ============================================================================
// 2. POS PRODUCTS, SERIAL/IMEI, BATCHES & MULTI-IMAGE API
// ============================================================================
function normalizeTimestampMs(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim()) {
    const asNum = Number(val);
    if (Number.isFinite(asNum) && asNum > 1_000_000_000) return asNum;
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function classifyProductSource(id: string, attributesJson?: string | null): {
  productSource: 'stock_card' | 'scraped' | 'manual';
  priorityRank: number;
} {
  if (isUserPriorityProduct(id, attributesJson)) {
    return { productSource: 'stock_card', priorityRank: 1 };
  }
  if (id.startsWith('p-scr-')) {
    return { productSource: 'scraped', priorityRank: 3 };
  }
  return { productSource: 'manual', priorityRank: 2 };
}

interface ScrapedPriceAgg {
  price: number;
  costPrice: number | null;
  sourceName: string;
  lastCheckedAt: number;
  sourceKeys: Set<string>;
}

function buildScrapedPriceMaps(db: ReturnType<typeof getDb>, businessId: string): {
  byProductId: Map<string, ScrapedPriceAgg>;
  byBarcode: Map<string, ScrapedPriceAgg>;
} {
  const byProductId = new Map<string, ScrapedPriceAgg>();
  const byBarcode = new Map<string, ScrapedPriceAgg>();
  const rows = db
    .prepare(
      `SELECT sp.product_id, sp.source_id, COALESCE(sp.source_name, ps.name, 'Otonom Kaynak') as source_name,
              COALESCE(NULLIF(sp.campaign_price, 0), NULLIF(sp.discounted_price, 0), NULLIF(sp.web_price, 0), NULLIF(sp.competitor_price, 0), NULLIF(sp.recommended_price, 0)) as ref_price,
              NULLIF(sp.supplier_cost_price, 0) as ref_cost,
              sp.last_checked_at,
              p.barcode
       FROM supplier_prices sp
       JOIN products p ON p.id = sp.product_id
       LEFT JOIN product_sources ps ON ps.id = sp.source_id
       WHERE p.business_id = ? AND p.status = 'active'
       ORDER BY sp.last_checked_at DESC`
    )
    .all(businessId) as Array<{
    product_id: string;
    source_id: string;
    source_name: string;
    ref_price: number | null;
    ref_cost: number | null;
    last_checked_at: number | null;
    barcode: string | null;
  }>;

  const mergeInto = (map: Map<string, ScrapedPriceAgg>, key: string, row: typeof rows[number]) => {
    const price = Number(row.ref_price || 0);
    if (!Number.isFinite(price) || price <= 0) return;
    const ts = normalizeTimestampMs(row.last_checked_at);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        price,
        costPrice: row.ref_cost && Number(row.ref_cost) > 0 ? Number(row.ref_cost) : null,
        sourceName: row.source_name || 'Otonom Kaynak',
        lastCheckedAt: ts,
        sourceKeys: new Set([row.source_id || row.source_name || 'src']),
      });
      return;
    }
    existing.sourceKeys.add(row.source_id || row.source_name || 'src');
    if (ts > existing.lastCheckedAt) {
      existing.lastCheckedAt = ts;
      existing.price = price;
      existing.sourceName = row.source_name || existing.sourceName;
      if (row.ref_cost && Number(row.ref_cost) > 0) {
        existing.costPrice = Number(row.ref_cost);
      }
    } else if (!existing.costPrice && row.ref_cost && Number(row.ref_cost) > 0) {
      existing.costPrice = Number(row.ref_cost);
    }
  };

  for (const r of rows) {
    mergeInto(byProductId, r.product_id, r);
    const bc = (r.barcode || '').trim();
    if (bc && !bc.startsWith('NO-BC-')) {
      mergeInto(byBarcode, bc, r);
    }
  }
  return { byProductId, byBarcode };
}

app.get('/api/products', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const businessId = req.authUser!.businessId;
  const sectorFilter = getActiveSectorSqlFilter(businessId);
  const rows = db
    .prepare(
      `SELECT id, business_id as businessId, COALESCE(NULLIF(TRIM(sector_key), ''), 'market') as sectorKey,
              barcode, plu_code as pluCode,
              manufacturer_code as manufacturerCode, name, brand, model, category_name as category,
              unit, price, cost_price as costPrice, vat_rate as vatRate, stock,
              min_stock_alert as minStockAlert, expiry_date as expiryDate,
              is_weighable as isWeighable, has_serial_imei as hasSerialImei, has_lot_tracking as hasLotTracking,
              attributes_json, unit_conversions_json, favorite, emoji, image,
              confidence_score as confidenceScore, updated_at as updatedAt
       FROM products
       WHERE business_id = ? AND status = 'active' AND ${sectorFilter.sqlClause}
       ORDER BY created_at ASC`
    )
    .all(businessId, ...sectorFilter.params) as any[];

  const { byProductId, byBarcode } = buildScrapedPriceMaps(db, businessId);

  const enriched = rows.map((r) => {
    let attributes = {};
    let unitConversions = {};
    try {
      attributes = JSON.parse(r.attributes_json || '{}');
    } catch {
      attributes = {};
    }
    try {
      unitConversions = JSON.parse(r.unit_conversions_json || '{}');
    } catch {
      unitConversions = {};
    }
    const { productSource, priorityRank } = classifyProductSource(r.id, r.attributes_json);
    const bc = String(r.barcode || '').trim();
    const sp = byProductId.get(r.id) || (bc && !bc.startsWith('NO-BC-') ? byBarcode.get(bc) : undefined);

    return {
      ...r,
      sectorKey: r.sectorKey || 'market',
      isWeighable: Boolean(r.isWeighable),
      hasSerialImei: Boolean(r.hasSerialImei),
      hasLotTracking: Boolean(r.hasLotTracking),
      favorite: Boolean(r.favorite),
      attributes,
      unitConversions,
      vatRate: r.vatRate === 1 || r.vatRate === 20 ? r.vatRate : 10,
      updatedAt: normalizeTimestampMs(r.updatedAt),
      productSource,
      priorityRank,
      scrapedPrice: sp ? Number(sp.price) : null,
      scrapedCostPrice: sp?.costPrice ?? null,
      scrapedSourceName: sp?.sourceName ?? null,
      scrapedSourceCount: sp ? sp.sourceKeys.size : 0,
      scrapedLastCheckedAt: sp ? sp.lastCheckedAt : null,
    };
  });

  // Always return user's uploaded stock list first, then manual/starter, then autonomously scraped products
  enriched.sort((a, b) => {
    if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
    return String(a.name || '').localeCompare(String(b.name || ''), 'tr-TR');
  });

  res.json(enriched);
});

app.get('/api/inventory/sync-status', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const businessId = req.authUser!.businessId;
  const sectorFilter = getActiveSectorSqlFilter(businessId);
  const rows = db
    .prepare(
      `SELECT id, barcode, price, stock, attributes_json, updated_at
       FROM products
       WHERE business_id = ? AND status = 'active' AND ${sectorFilter.sqlClause}`
    )
    .all(businessId, ...sectorFilter.params) as Array<{
    id: string;
    barcode: string;
    price: number;
    stock: number;
    attributes_json: string | null;
    updated_at: unknown;
  }>;

  const { byProductId, byBarcode } = buildScrapedPriceMaps(db, businessId);
  let lastProductUpdatedAt = 0;
  let stockCardCount = 0;
  let scrapedCount = 0;
  let manualCount = 0;
  let zeroPrice = 0;
  let negativeStock = 0;
  let zeroStock = 0;
  let outlierPrice = 0;
  let scrapedPriceMatchCount = 0;
  let priceDiffCount = 0;

  for (const r of rows) {
    const ts = normalizeTimestampMs(r.updated_at);
    if (ts > lastProductUpdatedAt) lastProductUpdatedAt = ts;
    const { productSource } = classifyProductSource(r.id, r.attributes_json);
    if (productSource === 'stock_card') stockCardCount++;
    else if (productSource === 'scraped') scrapedCount++;
    else manualCount++;

    const p = Number(r.price || 0);
    const s = Number(r.stock || 0);
    if (p <= 0) zeroPrice++;
    if (p > 5000) outlierPrice++;
    if (s < 0) negativeStock++;
    if (s === 0) zeroStock++;

    const bc = String(r.barcode || '').trim();
    const sp = byProductId.get(r.id) || (bc && !bc.startsWith('NO-BC-') ? byBarcode.get(bc) : undefined);
    if (sp) {
      scrapedPriceMatchCount++;
      if (p > 0 && Math.abs(p - sp.price) >= 0.5) priceDiffCount++;
    }
  }

  const runningJobs = (
    db
      .prepare("SELECT COUNT(*) as c FROM scraper_jobs WHERE business_id = ? AND status IN ('queued','running')")
      .get(businessId) as { c: number }
  ).c;
  const lastScanRow = db
    .prepare('SELECT MAX(last_scan_at) as ts, SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END) as active_cnt FROM product_sources WHERE business_id = ?')
    .get(businessId) as { ts: number | null; active_cnt: number | null };
  const settings = scraperJobQueue.getAutomationSettings();

  res.json({
    totalProducts: rows.length,
    stockCardCount,
    scrapedCount,
    manualCount,
    scrapedPriceMatchCount,
    lastProductUpdatedAt,
    lastScanAt: Number(lastScanRow?.ts || 0),
    activeSourcesCount: Number(lastScanRow?.active_cnt || 0),
    runningJobs,
    autoPriceSyncEnabled: Boolean(settings.autoPriceSyncEnabled),
    scheduledScanIntervalMin: Number(settings.scheduledScanIntervalMin || 60),
    anomalyCounts: {
      zeroPrice,
      negativeStock,
      zeroStock,
      outlierPrice,
      priceDiff: priceDiffCount,
    },
  });
});

app.post(
  '/api/products/apply-scraped-price',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.role === 'admin' || u.role === 'branch_manager' || u.role === 'warehouse' || u.permissions.canEditPrice),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      productId: z.string().min(1),
      newPrice: z.number().positive(),
      newCostPrice: z.number().nonnegative().optional(),
      sourceName: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Geçersiz fiyat güncelleme isteği.' });
    }
    const db = getDb();
    const businessId = req.authUser!.businessId;
    const row = db
      .prepare('SELECT id, name, price, cost_price FROM products WHERE id = ? AND business_id = ? AND status = \'active\'')
      .get(parsed.data.productId, businessId) as { id: string; name: string; price: number; cost_price: number } | undefined;
    if (!row) {
      return res.status(404).json({ error: 'Ürün bulunamadı.' });
    }

    const now = Date.now();
    const nextPrice = Number(parsed.data.newPrice.toFixed(2));
    const nextCost =
      typeof parsed.data.newCostPrice === 'number' && parsed.data.newCostPrice > 0
        ? Number(parsed.data.newCostPrice.toFixed(2))
        : row.cost_price;

    runInTransaction(() => {
      db.prepare('UPDATE products SET price = ?, cost_price = ?, updated_at = ? WHERE id = ? AND business_id = ?').run(
        nextPrice,
        nextCost,
        now,
        row.id,
        businessId
      );
      if (row.price !== nextPrice) {
        db.prepare(
          `INSERT INTO price_history (id, product_id, price_type, old_price, new_price, recorded_at)
           VALUES (?, ?, 'pos_sale', ?, ?, ?)`
        ).run(`ph-${now}-${Math.random().toString(36).slice(2, 7)}`, row.id, row.price, nextPrice, now);
      }
      writeAuditLog({
        businessId,
        userId: req.authUser!.id,
        username: req.authUser!.username,
        action: 'PRODUCT_SCRAPED_PRICE_APPLIED',
        entityType: 'product',
        entityId: row.id,
        details: {
          name: row.name,
          oldPrice: row.price,
          newPrice: nextPrice,
          sourceName: parsed.data.sourceName || 'Otonom Piyasa Fiyatı',
        },
      });
    });

    res.json({ ok: true, productId: row.id, oldPrice: row.price, newPrice: nextPrice, costPrice: nextCost, updatedAt: now });
  }
);

app.get('/api/products/barcode-lookup/:barcode', requireAuth, requireActiveLicense, async (req: AuthenticatedRequest, res) => {
  try {
    const rawBarcode = String(req.params.barcode || '').trim();
    if (!rawBarcode || rawBarcode.length > 64) {
      return res.status(400).json({ error: 'Geçersiz barkod parametresi.' });
    }
    const allowExternal = req.query.external !== '0' && req.query.external !== 'false';
    const result = await lookupProductByBarcode(rawBarcode, req.authUser!.businessId, {
      allowExternal,
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Barkod ürün bilgisi sorgulanamadı.' });
  }
});

const PosProductSchema = z.object({
  id: z.string().min(1).max(80),
  barcode: z.string().min(1).max(40),
  pluCode: z.string().max(16).optional(),
  manufacturerCode: z.string().max(40).optional(),
  name: z.string().min(1).max(200),
  brand: z.string().max(80).optional(),
  model: z.string().max(80).optional(),
  category: z.string().min(1).max(80),
  sectorKey: z.string().max(60).optional(),
  unit: z.string().min(1).max(24),
  price: z.number().nonnegative(),
  costPrice: z.number().nonnegative().default(0),
  vatRate: z.number().int().default(10),
  stock: z.number(),
  minStockAlert: z.number().default(5),
  expiryDate: z.string().optional(),
  isWeighable: z.boolean().default(false),
  hasSerialImei: z.boolean().optional(),
  hasLotTracking: z.boolean().optional(),
  attributes: z.record(z.string(), z.string()).optional(),
  unitConversions: z.record(z.string(), z.unknown()).optional(),
  favorite: z.boolean().default(true),
  emoji: z.string().max(16).optional(),
  image: z.string().max(400000).optional(),
});

app.post('/api/products/upsert', requireAuth, requireActiveLicense, requirePermission((u) => u.role === 'admin' || u.role === 'branch_manager' || u.role === 'warehouse' || u.permissions.canEditPrice), (req: AuthenticatedRequest, res) => {
  const parsed = PosProductSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz ürün verisi', details: parsed.error.flatten() });
  }
  const p = parsed.data;
  const now = Date.now();
  const db = getDb();
  const businessId = req.authUser!.businessId;

  const conflictOwner = db
    .prepare('SELECT business_id FROM products WHERE id = ?')
    .get(p.id) as { business_id: string } | undefined;
  if (conflictOwner && conflictOwner.business_id !== businessId) {
    return res.status(403).json({ error: 'Bu ürün kimliği başka bir işletmeye ait.' });
  }

  // Check if price changed for audit trail
  const existing = db
    .prepare('SELECT price FROM products WHERE id = ? AND business_id = ?')
    .get(p.id, businessId) as { price: number } | undefined;

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO products (
        id, business_id, sector_key, barcode, plu_code, manufacturer_code, name, normalized_name,
        brand, model, category_name, unit, price, cost_price, vat_rate, stock, min_stock_alert, expiry_date,
        is_weighable, has_serial_imei, has_lot_tracking, attributes_json, unit_conversions_json,
        favorite, emoji, image, status, confidence_score, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 100, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        sector_key = excluded.sector_key,
        barcode = excluded.barcode,
        plu_code = excluded.plu_code,
        manufacturer_code = excluded.manufacturer_code,
        name = excluded.name,
        normalized_name = excluded.normalized_name,
        brand = excluded.brand,
        model = excluded.model,
        category_name = excluded.category_name,
        unit = excluded.unit,
        price = excluded.price,
        cost_price = excluded.cost_price,
        vat_rate = excluded.vat_rate,
        stock = excluded.stock,
        min_stock_alert = excluded.min_stock_alert,
        expiry_date = excluded.expiry_date,
        is_weighable = excluded.is_weighable,
        has_serial_imei = excluded.has_serial_imei,
        has_lot_tracking = excluded.has_lot_tracking,
        attributes_json = excluded.attributes_json,
        unit_conversions_json = excluded.unit_conversions_json,
        favorite = excluded.favorite,
        emoji = excluded.emoji,
        image = excluded.image,
        updated_at = excluded.updated_at`
    ).run(
      p.id,
      businessId,
      p.sectorKey || getBusinessProfile(businessId).primarySector || 'market',
      p.barcode,
      p.pluCode || null,
      p.manufacturerCode || null,
      p.name,
      normalizeTurkishText(p.name),
      p.brand || null,
      p.model || null,
      p.category,
      p.unit,
      p.price,
      p.costPrice,
      p.vatRate,
      p.stock,
      p.minStockAlert,
      p.expiryDate || null,
      p.isWeighable ? 1 : 0,
      p.hasSerialImei ? 1 : 0,
      p.hasLotTracking ? 1 : 0,
      JSON.stringify(p.attributes || {}),
      JSON.stringify(p.unitConversions || {}),
      p.favorite ? 1 : 0,
      p.emoji || null,
      p.image || null,
      now,
      now
    );

    db.prepare(
      `INSERT OR IGNORE INTO product_barcodes (id, product_id, barcode, barcode_type, is_primary, is_verified, created_at)
       VALUES (?, ?, ?, 'EAN13', 1, 1, ?)`
    ).run(`bc-${p.id}`, p.id, p.barcode, now);

    db.prepare(
      `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at)
       VALUES ('wh-main', ?, ?, ?)
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at`
    ).run(p.id, p.stock, now);

    if (existing && existing.price !== p.price) {
      db.prepare(
        `INSERT INTO price_history (id, product_id, price_type, old_price, new_price, recorded_at)
         VALUES (?, ?, 'pos_sale', ?, ?, ?)`
      ).run(`ph-${now}`, p.id, existing.price, p.price, now);
    }

    writeAuditLog({
      businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: existing ? 'PRODUCT_UPDATED' : 'PRODUCT_CREATED',
      entityType: 'product',
      entityId: p.id,
      details: { name: p.name, price: p.price, stock: p.stock },
    });
  });

  if (existing && existing.price !== p.price) {
    scheduleAutoPluSyncForProduct(businessId, p.id);
  }

  res.json({ ok: true, id: p.id });
});

const BulkProductsSchema = z.object({
  products: z.array(PosProductSchema).min(1).max(2500),
});

app.post('/api/products/bulk-upsert', requireAuth, requireActiveLicense, requirePermission((u) => u.role === 'admin' || u.role === 'branch_manager' || u.role === 'warehouse' || u.permissions.canEditPrice), (req: AuthenticatedRequest, res) => {
  const parsed = BulkProductsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz toplu ürün verisi', details: parsed.error.flatten() });
  }
  const now = Date.now();
  const db = getDb();
  const businessId = req.authUser!.businessId;
  const defaultSector = getBusinessProfile(businessId).primarySector || 'market';

  let createdCount = 0;
  let updatedCount = 0;
  let skippedForeignCount = 0;

  runInTransaction(() => {
    const checkOwnerStmt = db.prepare('SELECT business_id FROM products WHERE id = ?');
    const upsertStmt = db.prepare(
      `INSERT INTO products (
        id, business_id, sector_key, barcode, plu_code, manufacturer_code, name, normalized_name,
        brand, model, category_name, unit, price, cost_price, vat_rate, stock, min_stock_alert, expiry_date,
        is_weighable, has_serial_imei, has_lot_tracking, attributes_json, unit_conversions_json,
        favorite, emoji, image, status, confidence_score, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 100, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        sector_key = excluded.sector_key,
        barcode = excluded.barcode,
        plu_code = excluded.plu_code,
        manufacturer_code = excluded.manufacturer_code,
        name = excluded.name,
        normalized_name = excluded.normalized_name,
        brand = excluded.brand,
        model = excluded.model,
        category_name = excluded.category_name,
        unit = excluded.unit,
        price = excluded.price,
        cost_price = excluded.cost_price,
        vat_rate = excluded.vat_rate,
        stock = excluded.stock,
        min_stock_alert = excluded.min_stock_alert,
        expiry_date = excluded.expiry_date,
        is_weighable = excluded.is_weighable,
        has_serial_imei = excluded.has_serial_imei,
        has_lot_tracking = excluded.has_lot_tracking,
        attributes_json = excluded.attributes_json,
        unit_conversions_json = excluded.unit_conversions_json,
        favorite = excluded.favorite,
        emoji = excluded.emoji,
        image = excluded.image,
        updated_at = excluded.updated_at`
    );
    const barcodeStmt = db.prepare(
      `INSERT OR IGNORE INTO product_barcodes (id, product_id, barcode, barcode_type, is_primary, is_verified, created_at)
       VALUES (?, ?, ?, 'EAN13', 1, 1, ?)`
    );
    const stockStmt = db.prepare(
      `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at)
       VALUES ('wh-main', ?, ?, ?)
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = excluded.quantity, updated_at = excluded.updated_at`
    );

    for (const p of parsed.data.products) {
      const owner = checkOwnerStmt.get(p.id) as { business_id: string } | undefined;
      if (owner && owner.business_id !== businessId) {
        skippedForeignCount++;
        continue;
      }

      upsertStmt.run(
        p.id,
        businessId,
        p.sectorKey || defaultSector,
        p.barcode,
        p.pluCode || null,
        p.manufacturerCode || null,
        p.name,
        normalizeTurkishText(p.name),
        p.brand || null,
        p.model || null,
        p.category,
        p.unit,
        p.price,
        p.costPrice,
        p.vatRate,
        p.stock,
        p.minStockAlert,
        p.expiryDate || null,
        p.isWeighable ? 1 : 0,
        p.hasSerialImei ? 1 : 0,
        p.hasLotTracking ? 1 : 0,
        JSON.stringify({ ...(p.attributes || {}), source: 'stock_card_import', priorityLocked: '1' }),
        JSON.stringify(p.unitConversions || {}),
        p.favorite ? 1 : 0,
        p.emoji || null,
        p.image || null,
        now,
        now
      );

      barcodeStmt.run(`bc-${p.id}`, p.id, p.barcode, now);
      stockStmt.run(p.id, p.stock, now);

      if (owner) updatedCount++;
      else createdCount++;
    }

    writeAuditLog({
      businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'PRODUCTS_BULK_IMPORTED',
      entityType: 'product',
      entityId: `bulk-${now}`,
      details: { createdCount, updatedCount, skippedForeignCount },
    });
  });

  res.json({
    ok: true,
    createdCount,
    updatedCount,
    skippedForeignCount,
    totalProcessed: createdCount + updatedCount,
  });
});

app.delete('/api/products/:id', requireAuth, requireActiveLicense, requirePermission((u) => u.role === 'admin' || u.role === 'branch_manager'), (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id || '');
  if (!id || id.length > 80) return res.status(400).json({ error: 'Geçersiz ürün kimliği' });
  const db = getDb();
  const result = db
    .prepare("UPDATE products SET status = 'archived', updated_at = ? WHERE id = ? AND business_id = ?")
    .run(Date.now(), id, req.authUser!.businessId);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'PRODUCT_ARCHIVED',
    entityType: 'product',
    entityId: id,
  });
  res.json({ ok: true, archived: result.changes > 0 });
});

app.get('/api/products/:id/serials', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM product_serials_imei WHERE product_id = ? AND business_id = ? ORDER BY created_at DESC')
    .all(req.params.id, req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/products/:id/serials', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    serialOrImei: z.string().min(4).max(60),
    warrantyMonths: z.number().int().min(0).max(120).default(24),
    notes: z.string().max(200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz seri numarası / cihaz kodu' });

  const ownedProd = getDb()
    .prepare('SELECT id FROM products WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId);
  if (!ownedProd) {
    return res.status(404).json({ error: 'Ürün bu işletmede bulunamadı.' });
  }

  const now = Date.now();
  const id = `sn-${now}-${Math.random().toString(36).slice(2, 6)}`;
  const warrantyEnd = parsed.data.warrantyMonths > 0
    ? now + parsed.data.warrantyMonths * 30 * 24 * 60 * 60 * 1000
    : null;
  try {
    getDb()
      .prepare(
        `INSERT INTO product_serials_imei (id, business_id, product_id, serial_or_imei, warranty_months, warranty_end_at, status, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'in_stock', ?, ?)`
      )
      .run(id, req.authUser!.businessId, req.params.id, parsed.data.serialOrImei.trim(), parsed.data.warrantyMonths, warrantyEnd, parsed.data.notes || null, now);
    res.status(201).json({ ok: true, id });
  } catch {
    res.status(409).json({ error: 'Bu seri numarası zaten sistemde kayıtlı.' });
  }
});

// ============================================================================
// 3. ATOMIC SALES, SHIFTS, Z-REPORTS, CUSTOMERS & OFFLINE SYNC
// ============================================================================
app.get('/api/sales', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(listSalesFromDb(req.authUser!.businessId));
});

const CompleteSaleSchema = z.object({
  receiptNo: z.string().max(40).nullish().transform((v) => v ?? undefined),
  items: z.array(
    z.object({
      id: z.string().min(1).max(80),
      productId: z.string().min(1).max(80),
      barcode: z.string().max(40).nullish().transform((v) => v ?? ''),
      pluCode: z.string().max(16).nullish().transform((v) => v ?? undefined),
      serialOrImei: z.string().max(60).nullish().transform((v) => v ?? undefined),
      variantLabel: z.string().max(80).nullish().transform((v) => v ?? undefined),
      name: z.string().min(1).max(200),
      unit: z.string().min(1).max(24),
      unitPrice: z.number().finite(),
      quantity: z.number().finite().positive().max(100_000),
      vatRate: z.number().finite().min(0).max(100),
      discountPercent: z.number().finite().min(0).max(100).nullish().transform((v) => v ?? 0),
      total: z.number().finite(),
    })
  ).min(1).max(500),
  subtotal: z.number().finite(),
  vatTotal: z.number().finite(),
  vatBreakdown: z.array(z.object({ rate: z.number().finite(), base: z.number().finite(), tax: z.number().finite() })).max(10),
  discountTotal: z.number().finite().nullish().transform((v) => v ?? 0),
  grandTotal: z.number().finite(),
  tendered: z.array(z.object({ method: z.enum(['cash', 'card', 'credit']), amount: z.number().finite(), reference: z.string().max(160).nullish().transform((v) => v ?? undefined) })).min(1).max(12),
  cashTendered: z.number().finite().nullish().transform((v) => v ?? undefined),
  changeDue: z.number().finite().nullish().transform((v) => v ?? undefined),
  customerId: z.string().max(80).nullish().transform((v) => v ?? undefined),
  originalSaleId: z.string().max(80).nullish().transform((v) => v ?? undefined),
  status: z.enum(['completed', 'refunded', 'void']).default('completed'),
  idempotencyKey: z.string().max(100).nullish().transform((v) => v ?? undefined),
});

type ValidatedSalePayload = z.infer<typeof CompleteSaleSchema>;

function validateSaleBusinessRules(
  saleData: ValidatedSalePayload,
  authUser: NonNullable<AuthenticatedRequest['authUser']>
): { ok: true } | { ok: false; status: number; error: string } {
  const db = getDb();
  const businessId = authUser.businessId;
  const isRefund = saleData.status === 'refunded';

  if (isRefund && !authUser.permissions.canApproveRefundVoid && authUser.role !== 'admin') {
    return { ok: false, status: 403, error: 'İade işlemi için yönetici/yetkili onayı gerekir.' };
  }

  if (isRefund && saleData.originalSaleId) {
    const orig = db
      .prepare('SELECT id, grand_total FROM sales WHERE id = ? AND business_id = ?')
      .get(saleData.originalSaleId, businessId) as { id: string; grand_total: number } | undefined;
    if (!orig) {
      return { ok: false, status: 404, error: 'İade referans alınan satış kaydı bu işletmede bulunamadı.' };
    }
    if (Math.abs(saleData.grandTotal) > Math.abs(orig.grand_total) + 0.05) {
      return { ok: false, status: 400, error: 'İade tutarı orijinal satış toplamını aşamaz.' };
    }
  }

  const maxDiscountAllowed = authUser.permissions.canDiscountMax;
  if (saleData.items.some((i) => i.discountPercent > maxDiscountAllowed)) {
    return {
      ok: false,
      status: 403,
      error: `Rolünüz için izin verilen maksimum indirim %${maxDiscountAllowed}.`,
    };
  }

  if (saleData.customerId) {
    const cust = db
      .prepare('SELECT id FROM customers WHERE id = ? AND business_id = ?')
      .get(saleData.customerId, businessId);
    if (!cust) {
      return { ok: false, status: 404, error: 'Seçilen cari müşteri bu işletmeye ait değil.' };
    }
  }

  if (!isRefund) {
    if (saleData.grandTotal < 0) {
      return { ok: false, status: 400, error: 'Satış genel toplamı negatif olamaz.' };
    }
    if (saleData.items.some((i) => i.unitPrice < 0 || i.total < 0)) {
      return { ok: false, status: 400, error: 'Satış satırında negatif birim fiyat veya tutar olamaz.' };
    }
    if (saleData.tendered.some((t) => t.amount <= 0)) {
      return { ok: false, status: 400, error: 'Ödeme kalemi tutarı sıfırdan büyük olmalıdır.' };
    }
    const tenderedSum = saleData.tendered.reduce((acc, t) => acc + t.amount, 0);
    if (tenderedSum + 0.05 < saleData.grandTotal) {
      return { ok: false, status: 400, error: 'Tahsil edilen toplam tutar fiş genel toplamından az olamaz.' };
    }
  } else {
    if (saleData.grandTotal > 0) {
      return { ok: false, status: 400, error: 'İade genel toplamı pozitif olamaz.' };
    }
    if (saleData.items.some((i) => i.unitPrice > 0 || i.total > 0)) {
      return { ok: false, status: 400, error: 'İade satırında pozitif fiyat olamaz.' };
    }
    const absTendered = saleData.tendered.reduce((acc, t) => acc + Math.abs(t.amount), 0);
    if (absTendered + 0.05 < Math.abs(saleData.grandTotal)) {
      return { ok: false, status: 400, error: 'İade ödeme toplamı fiş toplamıyla uyuşmuyor.' };
    }
  }

  let computedSum = 0;
  for (const item of saleData.items) {
    const expectedLineTotal = Number(
      (item.unitPrice * item.quantity * (1 - item.discountPercent / 100)).toFixed(2)
    );
    if (Math.abs(item.total - expectedLineTotal) > 0.25) {
      return { ok: false, status: 400, error: `Satır toplamı tutarsız: ${item.name}` };
    }
    computedSum += item.total;

    const prod = db
      .prepare('SELECT id, price FROM products WHERE id = ? AND business_id = ?')
      .get(item.productId, businessId) as { id: string; price: number } | undefined;
    if (prod && Math.abs(Math.abs(item.unitPrice) - prod.price) > 0.05) {
      if (!authUser.permissions.canEditPrice && authUser.role !== 'admin') {
        return {
          ok: false,
          status: 403,
          error: `Kasiyer yetkisiyle ürün fiyatı değiştirilemez (${item.name}).`,
        };
      }
      writeAuditLog({
        businessId,
        userId: authUser.id,
        username: authUser.username,
        action: 'SALE_PRICE_OVERRIDE',
        entityType: 'product',
        entityId: prod.id,
        severity: 'warning',
        details: { catalogPrice: prod.price, appliedUnitPrice: item.unitPrice, receiptNo: saleData.receiptNo },
      });
    }
  }

  if (Math.abs(saleData.grandTotal - Number(computedSum.toFixed(2))) > 0.25) {
    return { ok: false, status: 400, error: 'Fiş genel toplamı satır toplamlarıyla uyuşmuyor.' };
  }

  return { ok: true };
}

app.post('/api/sales/complete', requireAuth, requireActiveLicense, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const parsed = CompleteSaleSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz satış verisi', details: parsed.error.flatten() });

  const validation = validateSaleBusinessRules(parsed.data, req.authUser!);
  if (!validation.ok) {
    return res.status(validation.status).json({ error: validation.error });
  }

  const result = completeSaleTransaction({
    ...(parsed.data as any),
    businessId: req.authUser!.businessId,
    branchId: req.authUser!.branchId,
    cashier: req.authUser!.fullName,
    userId: req.authUser!.id,
  });

  if (!result.deduplicated) {
    evaluateAndRecordSaleAnomaly({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      status: result.sale.status,
      discountTotal: result.sale.discountTotal,
      subtotal: result.sale.subtotal,
      grandTotal: result.sale.grandTotal,
      saleId: result.sale.id,
    });
  }
  const digitalReceipt = createOrGetDigitalReceipt(result.sale.id, req.authUser!.businessId);

  res.status(result.deduplicated ? 200 : 201).json({
    ...result,
    digitalReceiptToken: digitalReceipt?.token || null,
  });
});

app.post('/api/sync/push', requireAuth, requireActiveLicense, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    queuedSales: z.array(CompleteSaleSchema).min(1).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz senkronizasyon paketi' });

  for (const s of parsed.data.queuedSales) {
    const validation = validateSaleBusinessRules(s, req.authUser!);
    if (!validation.ok) {
      return res.status(validation.status).json({ error: validation.error });
    }
  }

  const db = getDb();
  const syncedIds: string[] = [];
  let deduplicatedCount = 0;

  for (const s of parsed.data.queuedSales) {
    const r = completeSaleTransaction({
      ...(s as any),
      businessId: req.authUser!.businessId,
      branchId: req.authUser!.branchId,
      cashier: req.authUser!.fullName,
      userId: req.authUser!.id,
    });
    if (r.deduplicated) deduplicatedCount++;
    syncedIds.push(r.sale.id);
    if (s.idempotencyKey) {
      db.prepare(
        `INSERT OR IGNORE INTO offline_sync_log (id, business_id, idempotency_key, entity_type, status, detail, synced_at)
         VALUES (?, ?, ?, 'sale', 'synced', ?, ?)`
      ).run(`sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, req.authUser!.businessId, s.idempotencyKey, r.sale.receiptNo, Date.now());
    }
  }
  res.json({ ok: true, syncedCount: syncedIds.length, deduplicatedCount, syncedIds });
});

app.get('/api/sync/logs', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const logs = getDb()
    .prepare('SELECT * FROM offline_sync_log WHERE business_id = ? ORDER BY synced_at DESC LIMIT 100')
    .all(req.authUser!.businessId);
  res.json(logs);
});

// Tokenized Payment Records & Verified Webhooks (PCI-DSS Safe)
app.get('/api/payments/transactions', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM payment_transactions WHERE business_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/payments/tokenize-record', requireAuth, requireActiveLicense, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    saleId: z.string().max(80).optional(),
    provider: z.enum(['iyzico', 'paytr', 'pos_terminal', 'other']),
    externalTxId: z.string().min(3).max(120),
    paymentToken: z.string().min(6).max(160),
    maskedCard: z.string().regex(/^[0-9*X -]{6,25}$/).optional(),
    amount: z.number().finite().positive(),
    currency: z.string().max(8).default('TRY'),
    status: z.enum(['authorized', 'captured', 'refunded', 'void']).default('captured'),
    idempotencyKey: z.string().max(100).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz tokenize ödeme verisi' });

  const db = getDb();
  if (parsed.data.saleId) {
    const ownedSale = db
      .prepare('SELECT id FROM sales WHERE id = ? AND business_id = ?')
      .get(parsed.data.saleId, req.authUser!.businessId);
    if (!ownedSale) {
      return res.status(403).json({ error: 'Belirtilen satış kaydı bu işletmeye ait değil.' });
    }
  }
  if (parsed.data.idempotencyKey) {
    const existing = db
      .prepare('SELECT * FROM payment_transactions WHERE idempotency_key = ? AND business_id = ?')
      .get(parsed.data.idempotencyKey, req.authUser!.businessId);
    if (existing) return res.json({ ok: true, deduplicated: true, transaction: existing });
  }

  const now = Date.now();
  const id = `ptx-${now}-${crypto.randomBytes(3).toString('hex')}`;
  db.prepare(
    `INSERT INTO payment_transactions (
      id, business_id, sale_id, provider, external_tx_id, payment_token,
      masked_card, amount, currency, status, idempotency_key, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    req.authUser!.businessId,
    parsed.data.saleId || null,
    parsed.data.provider,
    parsed.data.externalTxId,
    parsed.data.paymentToken,
    parsed.data.maskedCard || null,
    parsed.data.amount,
    parsed.data.currency,
    parsed.data.status,
    parsed.data.idempotencyKey || null,
    now
  );

  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'PAYMENT_TOKEN_RECORDED',
    entityType: 'payment',
    entityId: id,
    details: { provider: parsed.data.provider, amount: parsed.data.amount, maskedCard: parsed.data.maskedCard || null },
  });

  res.status(201).json({ ok: true, id });
});

app.post('/api/payments/webhook/:provider', (req, res) => {
  const secret = process.env.WEBHOOK_SIGNING_SECRET;
  if (!secret || secret.length < 16) {
    return res.status(503).json({ error: 'Ödeme webhook gizli anahtarı (WEBHOOK_SIGNING_SECRET) sunucuda yapılandırılmamış.' });
  }

  const signature = String(req.headers['x-webhook-signature'] || '');
  const tsHeader = Number(req.headers['x-webhook-timestamp'] || 0);
  const rawBody = JSON.stringify(req.body || {});
  const sigCheck = verifyWebhookHmac({
    rawBody,
    signature,
    timestampMs: tsHeader,
    secret,
  });
  if (!sigCheck.ok) {
    return res.status(401).json({ error: sigCheck.reason || 'Webhook imzası doğrulanamadı.' });
  }

  const schema = z.object({
    eventId: z.string().min(4).max(120),
    eventType: z.string().min(2).max(80),
    tenantId: z.string().max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz webhook olay yükü' });

  const targetTenant = parsed.data.tenantId?.trim() || 'biz-default';
  const tenantInfo = resolveTenantInfo(targetTenant);
  if (!tenantInfo) return res.status(404).json({ error: 'Kiracı bulunamadı' });

  return runWithTenantContext({ tenantId: tenantInfo.tenantId, dbPath: tenantInfo.dbPath }, () => {
    const db = getDb();
    const seen = db.prepare('SELECT event_id FROM webhook_events WHERE event_id = ?').get(parsed.data.eventId);
    if (seen) {
      return res.json({ ok: true, deduplicated: true });
    }
    db.prepare(
      'INSERT INTO webhook_events (event_id, business_id, provider, event_type, signature_valid, received_at) VALUES (?, ?, ?, ?, 1, ?)'
    ).run(parsed.data.eventId, tenantInfo.tenantId, req.params.provider, parsed.data.eventType, Date.now());
    writeAuditLog({
      businessId: tenantInfo.tenantId,
      action: 'WEBHOOK_VERIFIED',
      entityType: 'webhook',
      entityId: parsed.data.eventId,
      details: { provider: req.params.provider, eventType: parsed.data.eventType },
    });
    return res.status(201).json({ ok: true, deduplicated: false });
  });
});

app.get('/api/z-reports', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(listZReportsFromDb(req.authUser!.businessId));
});

app.post('/api/z-reports', requireAuth, requireActiveLicense, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const zSchema = z.object({
    id: z.string().min(1).max(80),
    reportNumber: z.number().int().positive(),
    startTime: z.number(),
    endTime: z.number(),
    totalSalesCount: z.number().int().nonnegative(),
    grossSales: z.number(),
    discountTotal: z.number(),
    netSales: z.number(),
    vatBreakdown: z.array(z.object({ rate: z.number(), base: z.number(), tax: z.number() })),
    cashTotal: z.number(),
    cardTotal: z.number(),
    creditTotal: z.number(),
    cancelledCount: z.number().int().nonnegative(),
    cancelledTotal: z.number(),
    cashInDrawerExpected: z.number(),
    cashInDrawerCounted: z.number().optional(),
    discrepancy: z.number().optional(),
    startingFloat: z.number().optional(),
    cashInTotal: z.number().optional(),
    cashOutTotal: z.number().optional(),
    cashier: z.string().min(1).max(100),
    createdAt: z.number(),
  });
  const parsed = zSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz Z raporu verisi' });
  saveZReportToDb(req.authUser!.businessId, parsed.data);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'Z_REPORT_CLOSED',
    entityType: 'z_report',
    entityId: parsed.data.id,
  });
  res.status(201).json({ ok: true });
});

app.get('/api/customers', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM customers WHERE business_id = ? ORDER BY name ASC')
    .all(req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/customers', requireAuth, requireActiveLicense, rejectRawCardPayload, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    id: z.string().optional(),
    name: z.string().min(2).max(120),
    phone: z.string().max(40).default(''),
    address: z.string().max(200).optional(),
    creditLimit: z.number().nonnegative().default(1500),
    notes: z.string().max(240).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz müşteri bilgisi' });
  const now = Date.now();
  const id = parsed.data.id || `c-${now}-${crypto.randomBytes(2).toString('hex')}`;
  const db = getDb();
  const existingCustomerOwner = db
    .prepare('SELECT business_id FROM customers WHERE id = ?')
    .get(id) as { business_id: string } | undefined;
  if (existingCustomerOwner && existingCustomerOwner.business_id !== req.authUser!.businessId) {
    return res.status(403).json({ error: 'Bu müşteri kimliği başka bir işletmeye ait.' });
  }
  db.prepare(
      `INSERT INTO customers (id, business_id, name, phone, address, balance, credit_limit, loyalty_points, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, phone = excluded.phone, address = excluded.address, credit_limit = excluded.credit_limit, notes = excluded.notes, updated_at = excluded.updated_at`
    )
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.phone, parsed.data.address || '', parsed.data.creditLimit, parsed.data.notes || '', now, now);
  res.status(201).json({ ok: true, id });
});

app.post('/api/customers/:id/payment', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ amount: z.number().finite().positive(), note: z.string().max(160).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçerli tahsilat tutarı girin' });

  const db = getDb();
  const cust = db
    .prepare('SELECT id, balance FROM customers WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId) as { id: string; balance: number } | undefined;
  if (!cust) return res.status(404).json({ error: 'Müşteri bulunamadı' });

  const now = Date.now();
  const nextBalance = Number((cust.balance - parsed.data.amount).toFixed(2));
  runInTransaction(() => {
    db.prepare('UPDATE customers SET balance = ?, updated_at = ? WHERE id = ?').run(nextBalance, now, cust.id);
    db.prepare(
      `INSERT INTO customer_transactions (id, business_id, customer_id, tx_type, amount, balance_after, note, created_at)
       VALUES (?, ?, ?, 'payment', ?, ?, ?, ?)`
    ).run(`ctx-${now}-${crypto.randomBytes(3).toString('hex')}`, req.authUser!.businessId, cust.id, -parsed.data.amount, nextBalance, parsed.data.note || 'Cari Tahsilat', now);
  });
  res.json({ ok: true, nextBalance });
});

app.get('/api/cash-movements', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM cash_movements WHERE business_id = ? ORDER BY created_at DESC LIMIT 200')
    .all(req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/cash-movements', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    type: z.enum(['cash_in', 'cash_out']),
    amount: z.number().finite().positive(),
    reason: z.string().min(1).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kasa hareketi' });

  const now = Date.now();
  const id = `cm-${now}-${crypto.randomBytes(3).toString('hex')}`;
  getDb()
    .prepare(
      `INSERT INTO cash_movements (id, business_id, type, amount, reason, cashier, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, req.authUser!.businessId, parsed.data.type, parsed.data.amount, parsed.data.reason, req.authUser!.fullName, now);
  res.status(201).json({ ok: true, id });
});

app.get('/api/shifts', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const shifts = getDb()
    .prepare('SELECT * FROM cash_shifts WHERE business_id = ? ORDER BY opened_at DESC LIMIT 30')
    .all(req.authUser!.businessId);
  res.json(shifts);
});

app.post('/api/shifts/open', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ openingFloat: z.number().nonnegative().default(0) });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kasa açılış tutarı' });

  const db = getDb();
  const openShift = db
    .prepare("SELECT id FROM cash_shifts WHERE business_id = ? AND status = 'open'")
    .get(req.authUser!.businessId);
  if (openShift) return res.status(409).json({ error: 'Zaten açık bir vardiya bulunuyor.' });

  const now = Date.now();
  const id = `sh-${now}`;
  db.prepare(
    `INSERT INTO cash_shifts (id, business_id, branch_id, cashier_id, cashier_name, opening_float, status, opened_at)
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`
  ).run(id, req.authUser!.businessId, req.authUser!.branchId || 'br-main', req.authUser!.id, req.authUser!.fullName, parsed.data.openingFloat, now);
  res.status(201).json({ ok: true, id });
});

app.post('/api/shifts/close', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ closingCounted: z.number().nonnegative() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kasa sayım tutarı' });

  const db = getDb();
  const active = db
    .prepare("SELECT * FROM cash_shifts WHERE business_id = ? AND status = 'open' ORDER BY opened_at DESC LIMIT 1")
    .get(req.authUser!.businessId) as any;
  if (!active) return res.status(404).json({ error: 'Açık vardiya bulunamadı.' });

  const cashSales = db
    .prepare(
      `SELECT COALESCE(SUM(sp.amount), 0) as total
       FROM sale_payments sp
       JOIN sales s ON s.id = sp.sale_id
       WHERE s.shift_id = ? AND sp.method = 'cash'`
    )
    .get(active.id) as { total: number };
  const expected = Number((active.opening_float + (cashSales?.total || 0)).toFixed(2));
  const discrepancy = Number((parsed.data.closingCounted - expected).toFixed(2));

  db.prepare(
    `UPDATE cash_shifts SET status = 'closed', closing_counted = ?, expected_cash = ?, discrepancy = ?, closed_at = ? WHERE id = ?`
  ).run(parsed.data.closingCounted, expected, discrepancy, Date.now(), active.id);
  res.json({ ok: true, expected, discrepancy });
});

// ============================================================================
// 4. WAREHOUSES, SUPPLIERS, PURCHASE ORDERS, CAMPAIGNS, BRANCHES, E-INVOICE, WEBHOOKS
// ============================================================================
app.get('/api/warehouses', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const pSectorFilter = getActiveSectorSqlFilter(
    bizId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );
  const warehouses = db
    .prepare('SELECT * FROM warehouses WHERE business_id = ? ORDER BY is_default DESC, name ASC')
    .all(bizId);
  const stocks = db
    .prepare(
      `SELECT ws.*, w.name as warehouse_name, p.name as product_name, p.barcode
       FROM warehouse_stocks ws
       JOIN warehouses w ON w.id = ws.warehouse_id
       JOIN products p ON p.id = ws.product_id
       WHERE w.business_id = ? AND p.status = 'active' AND ${pSectorFilter.sqlClause}`
    )
    .all(bizId, ...pSectorFilter.params);
  const movements = db
    .prepare(
      `SELECT sm.*, p.name as product_name
       FROM stock_movements sm
       JOIN products p ON p.id = sm.product_id
       WHERE sm.business_id = ? AND ${pSectorFilter.sqlClause} ORDER BY sm.created_at DESC LIMIT 80`
    )
    .all(bizId, ...pSectorFilter.params);
  res.json({ warehouses, stocks, movements });
});

app.post('/api/warehouses', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ name: z.string().min(2).max(80), code: z.string().min(2).max(20) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz depo bilgisi' });
  const id = `wh-${Date.now()}`;
  getDb()
    .prepare('INSERT INTO warehouses (id, business_id, branch_id, name, code, is_default, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)')
    .run(id, req.authUser!.businessId, req.authUser!.branchId || 'br-main', parsed.data.name, parsed.data.code, Date.now());
  res.status(201).json({ ok: true, id });
});

app.post('/api/warehouses/transfer', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    fromWarehouseId: z.string().min(1),
    toWarehouseId: z.string().min(1),
    productId: z.string().min(1),
    quantity: z.number().positive(),
    note: z.string().max(200).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || parsed.data.fromWarehouseId === parsed.data.toWarehouseId) {
    return res.status(400).json({ error: 'Geçersiz depo transfer parametresi' });
  }
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const fromWh = db.prepare('SELECT id FROM warehouses WHERE id = ? AND business_id = ?').get(parsed.data.fromWarehouseId, bizId);
  const toWh = db.prepare('SELECT id FROM warehouses WHERE id = ? AND business_id = ?').get(parsed.data.toWarehouseId, bizId);
  const ownedProd = db.prepare('SELECT id FROM products WHERE id = ? AND business_id = ?').get(parsed.data.productId, bizId);
  if (!fromWh || !toWh || !ownedProd) {
    return res.status(403).json({ error: 'Kaynak depo, hedef depo veya ürün bu işletmeye ait değil.' });
  }
  const now = Date.now();
  runInTransaction(() => {
    const src = db
      .prepare('SELECT quantity FROM warehouse_stocks WHERE warehouse_id = ? AND product_id = ?')
      .get(parsed.data.fromWarehouseId, parsed.data.productId) as { quantity: number } | undefined;
    if (!src || src.quantity < parsed.data.quantity) {
      throw new Error('Kaynak depoda yeterli stok bulunmuyor.');
    }
    db.prepare('UPDATE warehouse_stocks SET quantity = ROUND(quantity - ?, 3), updated_at = ? WHERE warehouse_id = ? AND product_id = ?').run(
      parsed.data.quantity,
      now,
      parsed.data.fromWarehouseId,
      parsed.data.productId
    );
    db.prepare(
      `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = ROUND(quantity + ?, 3), updated_at = excluded.updated_at`
    ).run(parsed.data.toWarehouseId, parsed.data.productId, parsed.data.quantity, now, parsed.data.quantity);
    db.prepare(
      `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, note, user_id, created_at)
       VALUES (?, ?, ?, ?, 'transfer_out', ?, ?, ?, ?)`
    ).run(`mov-${now}-1`, req.authUser!.businessId, parsed.data.fromWarehouseId, parsed.data.productId, -parsed.data.quantity, parsed.data.note || 'Depo Transferi', req.authUser!.id, now);
    db.prepare(
      `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, note, user_id, created_at)
       VALUES (?, ?, ?, ?, 'transfer_in', ?, ?, ?, ?)`
    ).run(`mov-${now}-2`, req.authUser!.businessId, parsed.data.toWarehouseId, parsed.data.productId, parsed.data.quantity, parsed.data.note || 'Depo Transferi', req.authUser!.id, now);
  });
  res.json({ ok: true });
});

app.post('/api/warehouses/adjust', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    productId: z.string().min(1),
    type: z.enum(['count_adjust', 'waste']),
    quantityDelta: z.number(),
    note: z.string().min(2).max(200),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz sayım/fire kaydı' });

  const db = getDb();
  const ownedProd = db
    .prepare('SELECT id FROM products WHERE id = ? AND business_id = ?')
    .get(parsed.data.productId, req.authUser!.businessId);
  if (!ownedProd) {
    return res.status(404).json({ error: 'Ürün bu işletmede bulunamadı.' });
  }
  const now = Date.now();
  const delta = parsed.data.type === 'waste' ? -Math.abs(parsed.data.quantityDelta) : parsed.data.quantityDelta;
  runInTransaction(() => {
    db.prepare('UPDATE products SET stock = ROUND(stock + ?, 3), updated_at = ? WHERE id = ? AND business_id = ?').run(
      delta,
      now,
      parsed.data.productId,
      req.authUser!.businessId
    );
    db.prepare(
      `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, note, user_id, created_at)
       VALUES (?, ?, 'wh-main', ?, ?, ?, ?, ?, ?)`
    ).run(`mov-${now}-${crypto.randomBytes(2).toString('hex')}`, req.authUser!.businessId, parsed.data.productId, parsed.data.type, delta, parsed.data.note, req.authUser!.id, now);
  });
  res.json({ ok: true });
});

app.get('/api/suppliers', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const suppliers = db.prepare('SELECT * FROM suppliers WHERE business_id = ? ORDER BY name ASC').all(req.authUser!.businessId);
  const purchaseOrders = db
    .prepare(
      `SELECT po.*, s.name as supplier_name
       FROM purchase_orders po
       JOIN suppliers s ON s.id = po.supplier_id
       WHERE po.business_id = ? ORDER BY po.created_at DESC LIMIT 50`
    )
    .all(req.authUser!.businessId);
  res.json({ suppliers, purchaseOrders });
});

app.post('/api/suppliers', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    contactName: z.string().max(80).optional(),
    phone: z.string().max(40).optional(),
    taxNumber: z.string().max(30).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz tedarikçi' });
  const id = `sup-${Date.now()}`;
  getDb()
    .prepare('INSERT INTO suppliers (id, business_id, name, contact_name, phone, tax_number, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.contactName || '', parsed.data.phone || '', parsed.data.taxNumber || '', Date.now());
  res.status(201).json({ ok: true, id });
});

app.post('/api/purchase-orders', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    supplierId: z.string().min(1),
    items: z.array(z.object({ productId: z.string(), quantity: z.number().positive(), unitCost: z.number().nonnegative() })).min(1),
    notes: z.string().max(240).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz satın alma siparişi' });
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const supOwned = db.prepare('SELECT id FROM suppliers WHERE id = ? AND business_id = ?').get(parsed.data.supplierId, bizId);
  if (!supOwned) {
    return res.status(403).json({ error: 'Seçilen tedarikçi bu işletmeye ait değil.' });
  }
  for (const item of parsed.data.items) {
    const prodOwned = db.prepare('SELECT id FROM products WHERE id = ? AND business_id = ?').get(item.productId, bizId);
    if (!prodOwned) {
      return res.status(403).json({ error: 'Sipariş kalemlerinden biri bu işletmeye ait değil.' });
    }
  }
  const now = Date.now();
  const id = `po-${now}`;
  const orderNo = `PO-${String(now).slice(-6)}`;
  const totalAmount = Number(parsed.data.items.reduce((acc, i) => acc + i.quantity * i.unitCost, 0).toFixed(2));

  runInTransaction(() => {
    db.prepare(
      `INSERT INTO purchase_orders (id, business_id, supplier_id, order_no, status, total_amount, notes, created_at)
       VALUES (?, ?, ?, ?, 'ordered', ?, ?, ?)`
    ).run(id, req.authUser!.businessId, parsed.data.supplierId, orderNo, totalAmount, parsed.data.notes || '', now);
    const insItem = db.prepare(
      'INSERT INTO purchase_order_items (id, po_id, product_id, quantity, unit_cost, line_total) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const item of parsed.data.items) {
      insItem.run(`poi-${now}-${Math.random().toString(36).slice(2, 6)}`, id, item.productId, item.quantity, item.unitCost, item.quantity * item.unitCost);
    }
  });
  res.status(201).json({ ok: true, id, orderNo });
});

app.post('/api/purchase-orders/:id/receive', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const po = db
    .prepare('SELECT * FROM purchase_orders WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId) as any;
  if (!po) return res.status(404).json({ error: 'Sipariş bulunamadı' });
  if (po.status === 'received') return res.status(409).json({ error: 'Bu sipariş zaten mal kabul yapılmış.' });

  const items = db.prepare('SELECT * FROM purchase_order_items WHERE po_id = ?').all(po.id) as any[];
  const now = Date.now();

  runInTransaction(() => {
    db.prepare("UPDATE purchase_orders SET status = 'received', received_at = ? WHERE id = ?").run(now, po.id);
    for (const it of items) {
      db.prepare('UPDATE products SET stock = ROUND(stock + ?, 3), cost_price = ?, updated_at = ? WHERE id = ? AND business_id = ?').run(
        it.quantity,
        it.unit_cost,
        now,
        it.product_id,
        req.authUser!.businessId
      );
      db.prepare(
        `INSERT INTO warehouse_stocks (warehouse_id, product_id, quantity, updated_at) VALUES ('wh-main', ?, ?, ?)
         ON CONFLICT(warehouse_id, product_id) DO UPDATE SET quantity = ROUND(quantity + ?, 3), updated_at = excluded.updated_at`
      ).run(it.product_id, it.quantity, now, it.quantity);
      db.prepare(
        `INSERT INTO stock_movements (id, business_id, warehouse_id, product_id, movement_type, quantity_delta, reference_id, note, user_id, created_at)
         VALUES (?, ?, 'wh-main', ?, 'purchase', ?, ?, ?, ?, ?)`
      ).run(`mov-${now}-${Math.random().toString(36).slice(2, 6)}`, req.authUser!.businessId, it.product_id, it.quantity, po.id, `Mal Kabul ${po.order_no}`, req.authUser!.id, now);
    }
  });
  res.json({ ok: true });
});

app.get('/api/campaigns', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM campaigns WHERE business_id = ? ORDER BY created_at DESC').all(req.authUser!.businessId));
});

app.post('/api/campaigns', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canEditPrice || u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    campaignType: z.enum(['percent_discount', 'buy_x_pay_y', 'category_discount', 'fixed_bundle']),
    targetCategory: z.string().max(80).optional(),
    discountPercent: z.number().min(0).max(90).default(10),
    minMarginPercent: z.number().min(0).max(80).default(10),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kampanya bilgisi' });
  const id = `cmp-${Date.now()}`;
  getDb()
    .prepare(
      `INSERT INTO campaigns (id, business_id, name, campaign_type, target_category, discount_percent, min_margin_percent, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
    )
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.campaignType, parsed.data.targetCategory || 'KARMA', parsed.data.discountPercent, parsed.data.minMarginPercent, Date.now());
  res.status(201).json({ ok: true, id });
});

app.get('/api/branches', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM branches WHERE business_id = ? ORDER BY is_main DESC, name ASC').all(req.authUser!.businessId));
});

app.post('/api/branches', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ name: z.string().min(2).max(100), code: z.string().min(2).max(20), address: z.string().max(200).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz şube bilgisi' });
  const id = `br-${Date.now()}`;
  getDb()
    .prepare('INSERT INTO branches (id, business_id, name, code, address, is_main, is_active, created_at) VALUES (?, ?, ?, ?, ?, 0, 1, ?)')
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.code, parsed.data.address || '', Date.now());
  res.status(201).json({ ok: true, id });
});

app.get('/api/einvoice/queue', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM einvoice_queue WHERE business_id = ? ORDER BY created_at DESC LIMIT 80').all(req.authUser!.businessId));
});

app.post('/api/einvoice/queue', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    saleId: z.string().optional(),
    docType: z.enum(['e_fatura', 'e_arsiv']).default('e_arsiv'),
    recipientTitle: z.string().min(2).max(120),
    recipientVkn: z.string().max(20).optional(),
    grandTotal: z.number().nonnegative(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz belge taslağı' });
  if (parsed.data.saleId) {
    const ownedSale = getDb()
      .prepare('SELECT id FROM sales WHERE id = ? AND business_id = ?')
      .get(parsed.data.saleId, req.authUser!.businessId);
    if (!ownedSale) {
      return res.status(403).json({ error: 'Belirtilen satış kaydı bu işletmeye ait değil.' });
    }
  }
  const id = `einv-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  getDb()
    .prepare(
      `INSERT INTO einvoice_queue (id, business_id, sale_id, doc_type, recipient_title, recipient_vkn, grand_total, status, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft_pending_integrator', 'Entegratör API bağlantısı yapılandırılana kadar taslak kuyruğunda tutulur (GİB onayı simüle edilmez).', ?)`
    )
    .run(id, req.authUser!.businessId, parsed.data.saleId || null, parsed.data.docType, parsed.data.recipientTitle, parsed.data.recipientVkn || null, parsed.data.grandTotal, Date.now());
  res.status(201).json({ ok: true, id });
});

app.get('/api/webhooks', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM webhooks WHERE business_id = ? ORDER BY created_at DESC').all(req.authUser!.businessId));
});

app.post('/api/webhooks', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ name: z.string().min(2).max(80), targetUrl: z.string().url(), eventType: z.string().min(2).max(60) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz webhook verisi' });
  const sec = await validateScraperSourceUrl(parsed.data.targetUrl);
  if (!sec.safe || sec.isBuiltinFeed) return res.status(400).json({ error: 'Güvenli HTTPS webhook URL gereklidir.' });
  const id = `whk-${Date.now()}`;
  getDb()
    .prepare('INSERT INTO webhooks (id, business_id, name, target_url, event_type, is_active, created_at) VALUES (?, ?, ?, ?, ?, 1, ?)')
    .run(id, req.authUser!.businessId, parsed.data.name, parsed.data.targetUrl, parsed.data.eventType, Date.now());
  res.status(201).json({ ok: true, id });
});

app.get('/api/notifications', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM notifications WHERE business_id = ? ORDER BY created_at DESC LIMIT 60').all(req.authUser!.businessId));
});

app.post('/api/notifications/:id/read', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  getDb().prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND business_id = ?').run(req.params.id, req.authUser!.businessId);
  res.json({ ok: true });
});

app.get('/api/audit-logs', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canApproveRefundVoid), (req: AuthenticatedRequest, res) => {
  res.json(getDb().prepare('SELECT * FROM audit_logs WHERE business_id = ? ORDER BY created_at DESC LIMIT 200').all(req.authUser!.businessId));
});

// ============================================================================
// 5. AI BUSINESS ASSISTANT & IMAGE UPLOAD / SELECTION API
// ============================================================================
app.post('/api/ai/assistant', requireAuth, requireActiveLicense, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({ question: z.string().min(2).max(600) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçerli bir soru girin.' });
  const result = await askBusinessAssistant(parsed.data.question, req.authUser!.businessId);
  res.json(result);
});

app.post('/api/assistant/chat', requireAuth, requireActiveLicense, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    question: z.string().min(1).max(600),
    currentScreen: z.string().max(80).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Lütfen sorunuzu yazın.' });
  const result = await askPosAssistantChat({
    question: parsed.data.question,
    businessId: req.authUser!.businessId,
    currentScreen: parsed.data.currentScreen,
    isAuthenticated: true,
  });
  res.json(result);
});

app.post('/api/assistant/tts', requireAuth, requireActiveLicense, async (req, res) => {
  const schema = z.object({
    text: z.string().min(1).max(320),
    voiceName: z.string().max(32).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Seslendirilecek metin geçersiz.' });
  const audioRes = await synthesizeAssistantVoice(parsed.data.text, parsed.data.voiceName || 'Kore');
  if (!audioRes.ok) {
    const { statusCode, ...payload } = audioRes;
    return res.status(statusCode || 502).json(payload);
  }
  res.json(audioRes);
});

const publicTtsRateMap = new Map<string, { count: number; resetAt: number }>();
app.post('/api/assistant/public-tts', async (req, res) => {
  const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
  const now = Date.now();
  const bucket = publicTtsRateMap.get(clientIp);
  if (!bucket || now > bucket.resetAt) {
    publicTtsRateMap.set(clientIp, { count: 1, resetAt: now + 60_000 });
  } else {
    if (bucket.count >= 20) {
      return res.status(429).json({ error: 'Çok fazla ses isteği gönderildi, lütfen kısa süre bekleyin.' });
    }
    bucket.count += 1;
  }

  const schema = z.object({
    phraseKey: z.string().min(1).max(64),
    voiceName: z.string().max(32).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz ses anahtarı.' });
  }
  if (!Object.prototype.hasOwnProperty.call(PUBLIC_HELPER_PHRASES, parsed.data.phraseKey)) {
    return res.status(400).json({ error: 'İzin verilmeyen ses anahtarı.' });
  }
  const safeKey = parsed.data.phraseKey as PublicHelperPhraseKey;
  const audioRes = await synthesizeAssistantVoice(
    PUBLIC_HELPER_PHRASES[safeKey],
    parsed.data.voiceName || 'Kore'
  );
  if (!audioRes.ok) {
    const { statusCode, ...payload } = audioRes;
    return res.status(statusCode || 502).json(payload);
  }
  res.json(audioRes);
});

app.get('/api/images/product/:productId', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare(
      `SELECT pi.* FROM product_images pi
       JOIN products p ON p.id = pi.product_id
       WHERE pi.product_id = ? AND p.business_id = ?
       ORDER BY pi.is_primary DESC, pi.sort_order ASC, pi.created_at DESC`
    )
    .all(req.params.productId, req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/images/upload', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    productId: z.string().min(1).max(80),
    base64DataUrl: z.string().min(30).max(5_500_000),
    setAsPrimary: z.boolean().default(true),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz görsel yükleme isteği' });
  try {
    const out = uploadManualProductImage({
      productId: parsed.data.productId,
      base64DataUrl: parsed.data.base64DataUrl,
      setAsPrimary: parsed.data.setAsPrimary,
      approvedBy: req.authUser!.username,
      businessId: req.authUser!.businessId,
    });
    res.status(201).json({ ok: true, ...out });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Görsel yüklenemedi' });
  }
});

app.post('/api/images/select-primary', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ productId: z.string().min(1), imageId: z.string().min(1) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz görsel seçimi' });
  const r = selectPrimaryProductImage(
    parsed.data.productId,
    parsed.data.imageId,
    req.authUser!.username,
    req.authUser!.businessId
  );
  if (!r.ok) return res.status(404).json({ error: 'Görsel veya ürün bulunamadı' });
  res.json(r);
});

// ============================================================================
// 6. DATABASE BACKUPS, ENCRYPTED ARCHIVES, SECURITY OVERVIEW & KVKK
// ============================================================================
app.get('/api/backups', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  res.json(listDatabaseBackups(req.authUser!.businessId));
});

app.post('/api/backups/create', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  try {
    const backup = createDatabaseBackup('manual', req.authUser!.businessId);
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'DB_BACKUP_CREATED',
      entityType: 'database',
      details: { filename: backup.filename, sizeBytes: backup.sizeBytes },
    });
    res.json({ ok: true, backup });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Yedekleme hatası' });
  }
});

app.post('/api/backups/create-encrypted', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  try {
    const backup = createEncryptedDatabaseBackup('secure', req.authUser!.businessId);
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'DB_ENCRYPTED_BACKUP_CREATED',
      entityType: 'database',
      details: { filename: backup.filename, sizeBytes: backup.sizeBytes, sha256: backup.sha256 },
    });
    res.json({ ok: true, backup });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Şifreli yedekleme hatası' });
  }
});

app.post('/api/backups/verify', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ filename: z.string().min(3).max(120) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz dosya adı' });
  try {
    res.json(verifyDatabaseBackup(parsed.data.filename, req.authUser!.businessId));
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Doğrulama başarısız' });
  }
});

app.post('/api/backups/restore', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ filename: z.string().min(3).max(120) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz dosya adı' });
  try {
    const result = restoreDatabaseBackup(parsed.data.filename, req.authUser!.businessId);
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'DB_BACKUP_RESTORED',
      entityType: 'database',
      severity: 'warning',
      details: result,
    });
    res.json({ ok: true, ...result });
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Geri yükleme başarısız' });
  }
});

app.get('/api/security/overview', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const tenantId = req.authUser!.businessId;
  const backups = listDatabaseBackups(tenantId);
  const encryptedCount = backups.filter((b) => b.encrypted).length;
  const auditChain = verifyAuditHashChain(tenantId);
  const localPolicy = getLocalSecurityPolicy();
  const license = getLicenseOverview({
    userId: req.authUser!.id,
    businessId: tenantId,
    licenseId: req.activeLicense?.id || req.authUser!.licenseId,
  });
  res.json({
    tenantId,
    isolatedDatabase: isValidIsolatedTenantId(tenantId),
    localDatabasePath: getDbPath(),
    zeroCloudCustomerDb: true,
    requireLoginOnStartup: localPolicy.requireLoginOnStartup,
    licenseEnforced: true,
    license,
    registeredTenantsCount: listRegisteredTenants().length,
    mfaEnabled: Boolean(req.authUser!.mfaEnabled),
    sessionVersion: req.authUser!.sessionVersion || 1,
    auditChain,
    totalBackupsCount: backups.length,
    encryptedBackupsCount: encryptedCount,
    webhookSecretConfigured: Boolean(process.env.WEBHOOK_SIGNING_SECRET && process.env.WEBHOOK_SIGNING_SECRET.length >= 16),
    encryptionKeyConfigured: Boolean(process.env.MASTER_ENCRYPTION_KEY && process.env.MASTER_ENCRYPTION_KEY.length >= 16),
    pciZeroCardStorage: true,
    operationalNotices: [
      'Sisteme erişim yalnızca kullanıcı adı, şifre ve aktif lisans anahtarı doğrulamasıyla mümkündür.',
      'Tüm müşteri, ürün, satış ve stok kayıtları yalnızca kullanıcının bilgisayarındaki yerel SQLite veritabanında tutulur; buluta müşteri kaydı yazılmaz.',
      'Ödeme entegrasyonlarında yalnızca ödeme sağlayıcı tokenizasyonu ve HMAC webhook doğrulaması desteklenir; ham kart verisi reddedilir.',
    ],
  });
});

app.put('/api/security/local-lock', requireAuth, requireActiveLicense, requirePermission((u) => u.role === 'admin' || u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  const schema = z.object({ requireLoginOnStartup: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kilit ayarı.' });
  if (!parsed.data.requireLoginOnStartup) {
    return res.status(403).json({
      error: 'Lisans ve kullanıcı şifre kilidi güvenlik gereği kapatılamaz.',
    });
  }
  const saved = setLocalSecurityPolicy(true);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'LOCAL_PASSWORD_LOCK_UPDATED',
    entityType: 'security',
    details: saved,
    ipAddress: req.ip,
  });
  res.json({ ok: true, ...saved });
});

app.post('/api/security/audit-verify', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canApproveRefundVoid), (req: AuthenticatedRequest, res) => {
  const result = verifyAuditHashChain(req.authUser!.businessId);
  res.json(result);
});

app.get('/api/security/kvkk/export/:customerId', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const customer = db
    .prepare('SELECT id, name, phone, address, balance, credit_limit, loyalty_points, notes, created_at FROM customers WHERE id = ? AND business_id = ?')
    .get(req.params.customerId, req.authUser!.businessId) as any;
  if (!customer) return res.status(404).json({ error: 'Müşteri kaydı bulunamadı.' });
  const transactions = db
    .prepare('SELECT id, tx_type, amount, balance_after, note, sale_id, created_at FROM customer_transactions WHERE customer_id = ? AND business_id = ? ORDER BY created_at DESC')
    .all(customer.id, req.authUser!.businessId);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'KVKK_DATA_EXPORTED',
    entityType: 'customer',
    entityId: customer.id,
  });
  res.json({ exportedAt: Date.now(), customer, transactions });
});

app.post('/api/security/kvkk/anonymize/:customerId', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canManageUsers), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const customer = db
    .prepare('SELECT id, name FROM customers WHERE id = ? AND business_id = ?')
    .get(req.params.customerId, req.authUser!.businessId) as any;
  if (!customer) return res.status(404).json({ error: 'Müşteri kaydı bulunamadı.' });
  const anonName = `Anonim Müşteri #${customer.id.slice(-4).toUpperCase()}`;
  db.prepare(
    `UPDATE customers SET name = ?, phone = NULL, address = NULL, notes = 'KVKK kapsamında anonimleştirildi', updated_at = ? WHERE id = ? AND business_id = ?`
  ).run(anonName, Date.now(), customer.id, req.authUser!.businessId);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'KVKK_CUSTOMER_ANONYMIZED',
    entityType: 'customer',
    entityId: customer.id,
    severity: 'warning',
  });
  res.json({ ok: true, anonymizedName: anonName });
});

// ============================================================================
// 6B. SYSTEM COMPATIBILITY DIAGNOSTICS & CENTRAL GITHUB AUTO-UPDATER API
// ============================================================================
app.post('/api/system/diagnostics', requireAuth, requireActiveLicense, async (req: Request, res: Response) => {
  try {
    const schema = z.object({
      screenWidth: z.number().int().positive().max(16384).optional(),
      screenHeight: z.number().int().positive().max(16384).optional(),
      devicePixelRatio: z.number().positive().max(8).optional(),
      skipHardwareProbe: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    const hint = parsed.success ? parsed.data : undefined;
    const report = await diagnoseSystemCompatibility(hint, {
      skipHardwareProbe: Boolean(hint?.skipHardwareProbe),
    });
    res.json(report);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Sistem donanım taraması başarısız.' });
  }
});

app.get('/api/updates/status', requireAuth, requireActiveLicense, (_req: AuthenticatedRequest, res: Response) => {
  res.json(getUpdateStatus());
});

app.get('/api/updates/history', requireAuth, requireActiveLicense, (_req: AuthenticatedRequest, res: Response) => {
  res.json(getUpdateHistory());
});

app.post('/api/updates/check', requireAuth, requireActiveLicense, async (_req: AuthenticatedRequest, res: Response) => {
  try {
    const status = await checkForUpdates();
    res.json(status);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Güncelleme denetimi başarısız.' });
  }
});

app.put('/api/updates/channel', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({ channel: z.enum(['STABLE', 'BETA', 'DEVELOPER']) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz güncelleme kanalı.' });
  const updated = setUpdateChannel(parsed.data.channel);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'UPDATE_CHANNEL_CHANGED',
    entityType: 'updater',
    details: { channel: parsed.data.channel },
    ipAddress: req.ip,
  });
  res.json(updated);
});

app.post('/api/updates/prepare', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const status = await prepareStagedUpdate();
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'UPDATE_PACKAGE_PREPARED',
      entityType: 'updater',
      details: { version: status.availableUpdate?.version, backup: status.lastBackupBeforeUpdate },
      ipAddress: req.ip,
    });
    res.json(status);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Güncelleme paketi hazırlanamadı.' });
  }
});

app.post('/api/updates/repair', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = repairApplicationIntegrity();
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'APP_REPAIR_EXECUTED',
      entityType: 'updater',
      details: result,
      ipAddress: req.ip,
    });
    res.json(result);
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Uygulama onarımı başarısız.' });
  }
});

app.post('/api/updates/rollback', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({ reason: z.string().max(240).optional() });
  const parsed = schema.safeParse(req.body || {});
  const next = rollbackUpdate(parsed.success ? parsed.data.reason : undefined);
  writeAuditLog({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'UPDATE_ROLLBACK_TRIGGERED',
    entityType: 'updater',
    details: { previousVersion: next.previousVersion },
    ipAddress: req.ip,
  });
  res.json(next);
});

app.post('/api/updates/clean-reinstall', requireAuth, requireActiveLicense, requirePermission((u) => u.role === 'admin'), (req: AuthenticatedRequest, res: Response) => {
  const schema = z.object({
    confirmed: z.boolean(),
    confirmationText: z.string().min(4).max(80),
    preserveCustomerDatabase: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Temiz kurulum onayı geçersiz.' });
  }
  try {
    const out = prepareCleanReinstall(parsed.data);
    writeAuditLog({
      businessId: req.authUser!.businessId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'CLEAN_REINSTALL_PREPARED',
      entityType: 'updater',
      details: out,
      severity: 'warning',
      ipAddress: req.ip,
    });
    res.json(out);
  } catch (err: any) {
    res.status(400).json({ error: err?.message || 'Temiz kurulum hazırlanamadı.' });
  }
});

// ============================================================================
// 7. UNIVERSAL HARDWARE BRIDGE, AUTO-SCAN & DRIVER INSTALLER API
// ============================================================================
function hardwareConfigStorageKey(businessId: string, logicalKey: string): string {
  return businessId === 'biz-default' ? logicalKey : `${businessId}:${logicalKey}`;
}

function getHardwareConfigsForBusiness(businessId: string): Record<string, Record<string, unknown>> {
  const rows = getDb()
    .prepare('SELECT key, config_json FROM hardware_configs WHERE business_id = ?')
    .all(businessId) as { key: string; config_json: string }[];
  const result: Record<string, Record<string, unknown>> = {};
  const prefix = `${businessId}:`;
  for (const r of rows) {
    const logicalKey = r.key.startsWith(prefix) ? r.key.slice(prefix.length) : r.key;
    try {
      result[logicalKey] = JSON.parse(r.config_json);
    } catch {
      // ignore
    }
  }
  return result;
}

function listInstalledHardwareDevices(businessId: string) {
  const rows = getDb()
    .prepare(
      `SELECT id, business_id, device_id, category, brand, model, protocol, connection_type,
              port_or_address, tcp_port, baud_rate, usb_vid, usb_pid, driver_package,
              driver_version, detection_source, connection_status, is_default, installed_at, updated_at
       FROM hardware_devices
       WHERE business_id = ?
       ORDER BY updated_at DESC`
    )
    .all(businessId) as any[];

  return rows.map((r) => ({
    id: r.id,
    businessId: r.business_id,
    deviceId: r.device_id,
    category: r.category,
    brand: r.brand,
    model: r.model,
    protocol: r.protocol,
    connectionType: r.connection_type,
    portOrAddress: r.port_or_address,
    tcpPort: r.tcp_port,
    baudRate: r.baud_rate,
    usbVid: r.usb_vid,
    usbPid: r.usb_pid,
    driverPackage: r.driver_package,
    driverVersion: r.driver_version,
    detectionSource: r.detection_source,
    connectionStatus: r.connection_status,
    isDefault: Boolean(r.is_default),
    installedAt: r.installed_at,
    updatedAt: r.updated_at,
  }));
}

app.get('/api/hardware/catalog', requireAuth, requireActiveLicense, (_req, res) => {
  res.json({
    protocols: HARDWARE_PROTOCOLS,
    usbVendors: USB_VENDOR_MAP,
    models: MARKET_HARDWARE_CATALOG,
  });
});

app.get('/api/hardware/devices', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const businessId = req.authUser!.businessId;
  res.json({
    devices: listInstalledHardwareDevices(businessId),
  });
});

app.delete('/api/hardware/devices/:id', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const businessId = req.authUser!.businessId;
  const info = getDb()
    .prepare('DELETE FROM hardware_devices WHERE id = ? AND business_id = ?')
    .run(String(req.params.id), businessId);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Donanım kaydı bulunamadı.' });
  }
  writeAuditLog({
    businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'HARDWARE_DEVICE_REMOVED',
    entityType: 'hardware',
    entityId: String(req.params.id),
  });
  res.json({ ok: true });
});

app.get('/api/hardware/config', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const businessId = req.authUser!.businessId;
  res.json(getHardwareConfigsForBusiness(businessId));
});

app.post('/api/hardware/config', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    key: z.enum(['scale', 'printer', 'okc', 'scanner', 'drawer', 'vfd']),
    config: z.record(z.string(), z.unknown()),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz donanım yapılandırması' });

  const businessId = req.authUser!.businessId;
  const storageKey = hardwareConfigStorageKey(businessId, parsed.data.key);
  getDb()
    .prepare(
      `INSERT INTO hardware_configs (key, business_id, config_json, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET business_id = excluded.business_id, config_json = excluded.config_json, updated_at = excluded.updated_at`
    )
    .run(storageKey, businessId, JSON.stringify(parsed.data.config), Date.now());
  res.json({ ok: true });
});

app.post('/api/hardware/scan', requireAuth, requireActiveLicense, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    browserDevices: z
      .array(
        z.object({
          source: z.enum(['browser_serial', 'browser_usb', 'browser_hid']),
          portPath: z.string().max(120).optional(),
          usbVendorId: z.string().max(16).optional(),
          usbProductId: z.string().max(16).optional(),
          manufacturer: z.string().max(120).optional(),
          productName: z.string().max(120).optional(),
        })
      )
      .max(32)
      .optional(),
    lanTargets: z
      .array(
        z.object({
          ipAddress: z.string().min(1).max(120),
          tcpPort: z.number().int().min(1).max(65535),
        })
      )
      .max(24)
      .optional(),
  });

  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz donanım tarama parametreleri' });
  }

  const hostEntries = scanHostSerialAndUsbPorts();

  const browserEntries = (parsed.data.browserDevices || []).map((dev, idx) => {
    const vid = normalizeHexId(dev.usbVendorId);
    const pid = normalizeHexId(dev.usbProductId);
    const match = matchHardwareByDescriptors({
      usbVendorId: vid,
      usbProductId: pid,
      manufacturer: dev.manufacturer,
      productName: dev.productName,
      portPath: dev.portPath,
    });
    const recommended = match.confidence >= 55 ? match.matchedModels[0] : undefined;
    return {
      id: `${dev.source}:${vid || '0000'}:${pid || '0000'}:${idx}`,
      detectionSource: (dev.source === 'browser_serial' ? 'browser_serial' : 'browser_usb') as
        | 'browser_serial'
        | 'browser_usb',
      connectionType: dev.source === 'browser_hid' ? 'webusb_hid' : 'usb_serial',
      portOrAddress: dev.portPath || (vid ? `USB ${vid}:${pid || '0000'}` : 'Tarayıcı USB/HID'),
      baudRate:
        match.vendorDescriptor?.suggestedBaudRate || recommended?.defaultBaudRate || 9600,
      usbVendorId: vid,
      usbProductId: pid,
      manufacturer: dev.manufacturer || match.vendorDescriptor?.vendorName,
      productName: dev.productName || match.vendorDescriptor?.chipsetOrBrand,
      chipsetLabel: match.vendorDescriptor?.chipsetOrBrand,
      confidence: match.confidence,
      reason: match.reason,
      recommendedModel: recommended,
      candidateModels: match.matchedModels,
      isLiveReachable: true,
    };
  });

  const lanEntries =
    parsed.data.lanTargets && parsed.data.lanTargets.length > 0
      ? await probeLanHardwarePorts(parsed.data.lanTargets)
      : [];

  const merged = [...browserEntries, ...hostEntries, ...lanEntries];

  res.json({
    ok: true,
    scannedAt: Date.now(),
    osPlatform: process.platform,
    hostPortsCount: hostEntries.length,
    browserDevicesCount: browserEntries.length,
    lanTargetsProbed: parsed.data.lanTargets?.length || 0,
    candidates: merged,
  });
});

const HardwareInstallItemSchema = z.object({
  modelId: z.string().max(120).optional(),
  category: z.enum(['okc_pos', 'scale', 'printer', 'scanner', 'drawer', 'vfd', 'kds', 'rfid_msr']),
  brand: z.string().min(1).max(80),
  model: z.string().min(1).max(120),
  protocol: z.string().min(1).max(60),
  connectionType: z.string().min(1).max(60),
  portOrAddress: z.string().min(1).max(120),
  tcpPort: z.number().int().min(1).max(65535).optional(),
  baudRate: z.number().int().min(300).max(921600).optional(),
  usbVid: z.string().max(16).optional(),
  usbPid: z.string().max(16).optional(),
  driverPackage: z.string().max(120).optional(),
  driverVersion: z.string().max(32).optional(),
  detectionSource: z
    .enum(['auto_scan', 'browser_usb', 'browser_serial', 'lan_probe', 'catalog_profile'])
    .optional(),
  connectionStatus: z.enum(['live_verified', 'driver_ready', 'offline']).optional(),
});

function persistHardwareInstallBatch(
  businessId: string,
  items: z.infer<typeof HardwareInstallItemSchema>[],
  auditMeta: { userId: string; username: string; action: string }
) {
  const db = getDb();
  const now = Date.now();

  runInTransaction(() => {
    const existingConfigs = getHardwareConfigsForBusiness(businessId);

    for (const item of items) {
      if (item.connectionType === 'ethernet_tcp' && isBlockedInternalHardwareHost(item.portOrAddress)) {
        throw new Error('Engellenmiş ağ adresi için donanım kurulumu yapılamaz.');
      }

      const catalogModel =
        (item.modelId && MARKET_HARDWARE_CATALOG.find((m) => m.id === item.modelId)) ||
        MARKET_HARDWARE_CATALOG.find(
          (m) =>
            m.category === item.category &&
            m.brand.toLowerCase() === item.brand.toLowerCase()
        );

      const driverPackage =
        item.driverPackage ||
        catalogModel?.driverPackageName ||
        `TG-Driver-${item.brand.replace(/[^a-zA-Z0-9]/g, '')}`;
      const driverVersion = item.driverVersion || catalogModel?.driverVersion || '1.0.0';
      const stableDeviceId =
        item.modelId ||
        `${item.category}-${item.brand}-${item.model}`.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
      const status =
        item.connectionStatus ||
        (item.detectionSource && item.detectionSource !== 'catalog_profile'
          ? 'live_verified'
          : 'driver_ready');

      const driverConfig = catalogModel
        ? buildDriverConfigForModel(catalogModel, {
            portOrAddress: item.portOrAddress,
            tcpPort: item.tcpPort,
            baudRate: item.baudRate,
            protocol: item.protocol as any,
          })
        : null;

      db.prepare('UPDATE hardware_devices SET is_default = 0 WHERE business_id = ? AND category = ?').run(
        businessId,
        item.category
      );

      const existingRow = db
        .prepare('SELECT id FROM hardware_devices WHERE business_id = ? AND device_id = ? AND port_or_address = ?')
        .get(businessId, stableDeviceId, item.portOrAddress) as { id: string } | undefined;

      const rowId = existingRow?.id || `hw-${crypto.randomUUID().slice(0, 10)}`;

      if (existingRow) {
        db.prepare(
          `UPDATE hardware_devices SET
             brand = ?, model = ?, protocol = ?, connection_type = ?, tcp_port = ?, baud_rate = ?,
             usb_vid = ?, usb_pid = ?, driver_package = ?, driver_version = ?, driver_profile_json = ?,
             detection_source = ?, connection_status = ?, is_default = 1, updated_at = ?
           WHERE id = ?`
        ).run(
          item.brand,
          item.model,
          item.protocol,
          item.connectionType,
          item.tcpPort || null,
          item.baudRate || null,
          normalizeHexId(item.usbVid) || null,
          normalizeHexId(item.usbPid) || null,
          driverPackage,
          driverVersion,
          JSON.stringify(driverConfig?.configPatch || {}),
          item.detectionSource || 'catalog_profile',
          status,
          now,
          rowId
        );
      } else {
        db.prepare(
          `INSERT INTO hardware_devices (
             id, business_id, device_id, category, brand, model, protocol, connection_type,
             port_or_address, tcp_port, baud_rate, usb_vid, usb_pid, driver_package,
             driver_version, driver_profile_json, detection_source, connection_status,
             is_default, installed_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        ).run(
          rowId,
          businessId,
          stableDeviceId,
          item.category,
          item.brand,
          item.model,
          item.protocol,
          item.connectionType,
          item.portOrAddress,
          item.tcpPort || null,
          item.baudRate || null,
          normalizeHexId(item.usbVid) || null,
          normalizeHexId(item.usbPid) || null,
          driverPackage,
          driverVersion,
          JSON.stringify(driverConfig?.configPatch || {}),
          item.detectionSource || 'catalog_profile',
          status,
          now,
          now
        );
      }

      if (driverConfig) {
        const mergedCfg = {
          ...(existingConfigs[driverConfig.configKey] || {}),
          ...driverConfig.configPatch,
        };
        existingConfigs[driverConfig.configKey] = mergedCfg;
        const storageKey = hardwareConfigStorageKey(businessId, driverConfig.configKey);
        db.prepare(
          `INSERT INTO hardware_configs (key, business_id, config_json, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET business_id = excluded.business_id, config_json = excluded.config_json, updated_at = excluded.updated_at`
        ).run(storageKey, businessId, JSON.stringify(mergedCfg), now);
      }
    }
  });

  writeAuditLog({
    businessId,
    userId: auditMeta.userId,
    username: auditMeta.username,
    action: auditMeta.action,
    entityType: 'hardware',
    details: {
      count: items.length,
      models: items.map((d) => `${d.brand} ${d.model} (${d.connectionType})`),
    },
  });

  return {
    installedCount: items.length,
    devices: listInstalledHardwareDevices(businessId),
    configs: getHardwareConfigsForBusiness(businessId),
  };
}

app.post('/api/hardware/auto-install', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const payloadSchema = z.object({
    devices: z.array(HardwareInstallItemSchema).min(1).max(20),
  });

  const parsed = payloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz sürücü kurulum verisi' });
  }

  const persisted = persistHardwareInstallBatch(req.authUser!.businessId, parsed.data.devices, {
    userId: req.authUser!.id,
    username: req.authUser!.username,
    action: 'HARDWARE_AUTO_INSTALLED',
  });

  res.json({ ok: true, ...persisted });
});

app.post('/api/hardware/ai-auto-setup', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    browserDevices: z
      .array(
        z.object({
          source: z.enum(['browser_serial', 'browser_usb', 'browser_hid']),
          portPath: z.string().max(120).optional(),
          usbVendorId: z.string().max(16).optional(),
          usbProductId: z.string().max(16).optional(),
          manufacturer: z.string().max(120).optional(),
          productName: z.string().max(120).optional(),
        })
      )
      .max(32)
      .optional(),
    lanTargets: z
      .array(
        z.object({
          ipAddress: z.string().min(1).max(120),
          tcpPort: z.number().int().min(1).max(65535),
        })
      )
      .max(24)
      .optional(),
    includeSectorBaselineIfEmpty: z.boolean().default(false),
  });

  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz AI donanım kurulum parametreleri' });
  }

  const businessId = req.authUser!.businessId;
  const profile = getBusinessProfile(businessId);
  const hostEntries = scanHostSerialAndUsbPorts();
  const browserEntries = (parsed.data.browserDevices || []).map((dev, idx) => {
    const vid = normalizeHexId(dev.usbVendorId);
    const pid = normalizeHexId(dev.usbProductId);
    const match = matchHardwareByDescriptors({
      usbVendorId: vid,
      usbProductId: pid,
      manufacturer: dev.manufacturer,
      productName: dev.productName,
      portPath: dev.portPath,
    });
    const recommended = match.confidence >= 55 ? match.matchedModels[0] : undefined;
    return {
      id: `${dev.source}:${vid || '0000'}:${pid || '0000'}:${idx}`,
      detectionSource: (dev.source === 'browser_serial' ? 'browser_serial' : 'browser_usb') as
        | 'browser_serial'
        | 'browser_usb',
      connectionType: dev.source === 'browser_hid' ? 'webusb_hid' : 'usb_serial',
      portOrAddress: dev.portPath || (vid ? `USB ${vid}:${pid || '0000'}` : 'Tarayıcı USB/HID'),
      baudRate:
        match.vendorDescriptor?.suggestedBaudRate || recommended?.defaultBaudRate || 9600,
      usbVendorId: vid,
      usbProductId: pid,
      manufacturer: dev.manufacturer || match.vendorDescriptor?.vendorName,
      productName: dev.productName || match.vendorDescriptor?.chipsetOrBrand,
      chipsetLabel: match.vendorDescriptor?.chipsetOrBrand,
      confidence: match.confidence,
      reason: match.reason,
      recommendedModel: recommended,
      candidateModels: match.matchedModels,
      isLiveReachable: true,
    };
  });

  const lanEntries =
    parsed.data.lanTargets && parsed.data.lanTargets.length > 0
      ? await probeLanHardwarePorts(parsed.data.lanTargets)
      : [];

  const allCandidates = [...browserEntries, ...hostEntries, ...lanEntries];
  const aiPlan = await planAiHardwareSetup({
    scannedCandidates: allCandidates,
    businessSector: profile.primarySector || 'market',
    existingConfigs: getHardwareConfigsForBusiness(businessId),
    includeSectorBaselineIfEmpty: parsed.data.includeSectorBaselineIfEmpty,
  });

  const installItems = aiPlan.plannedInstalls.map((p) => ({
    modelId: p.model.id,
    category: p.model.category,
    brand: p.model.brand,
    model: p.model.model,
    protocol: p.model.defaultProtocol,
    connectionType: p.connectionType,
    portOrAddress: p.portOrAddress,
    tcpPort: p.tcpPort,
    baudRate: p.baudRate,
    usbVid: p.usbVendorId,
    usbPid: p.usbProductId,
    driverPackage: p.model.driverPackageName,
    driverVersion: p.model.driverVersion,
    detectionSource: p.detectionSource,
    connectionStatus: p.connectionStatus,
  }));

  const persisted =
    installItems.length > 0
      ? persistHardwareInstallBatch(businessId, installItems, {
          userId: req.authUser!.id,
          username: req.authUser!.username,
          action: 'HARDWARE_AI_AUTO_SETUP',
        })
      : {
          installedCount: 0,
          devices: listInstalledHardwareDevices(businessId),
          configs: getHardwareConfigsForBusiness(businessId),
        };

  res.json({
    ok: true,
    aiEngineUsed: aiPlan.aiEngineUsed,
    aiModelUsed: aiPlan.aiModelUsed,
    aiWarning: aiPlan.aiWarning,
    summary: aiPlan.summary,
    osPlatform: process.platform,
    hostPortsCount: hostEntries.length,
    browserDevicesCount: browserEntries.length,
    lanTargetsProbed: parsed.data.lanTargets?.length || 0,
    candidates: allCandidates,
    ...persisted,
  });
});

app.post('/api/hardware/okc/test-tcp', requireAuth, requireActiveLicense, async (req, res) => {
  const schema = z.object({
    ipAddress: z.string().min(1).max(120),
    tcpPort: z.number().int().min(1).max(65535).default(5000),
    brand: z.string().max(60).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || isBlockedInternalHardwareHost(parsed.data.ipAddress)) {
    return res.status(400).json({ success: false, error: 'Geçersiz veya engellenmiş ÖKC ağ adresi' });
  }
  const result = await testOkcGmp3TcpHandshake(parsed.data);
  res.json(result);
});

const SCALE_PROTOCOL_ENUM = z.enum([
  'CAS',
  'ACLAS',
  'DIGI',
  'BIZERBA',
  'DIBAL',
  'ISHIDA',
  'RONGTA',
  'METTLER_TOLEDO',
  'AVERY_BERKEL',
  'DIKOMSAN',
  'TEM',
  'DESIS',
  'BAYKON',
  'ESIT',
  'EPELSA',
  'MARQUES',
  'T_SCALE',
  'JADEVER',
  'OHAUS',
  'SARTORIUS',
  'KERN',
  'DATALOGIC',
  'HONEYWELL',
  'ZEBRA_SCALE',
  'CUSTOM',
]);

app.post('/api/hardware/scale/test-tcp', requireAuth, requireActiveLicense, async (req, res) => {
  const schema = z.object({
    ipAddress: z.string().min(1).max(120),
    tcpPort: z.number().int().min(1).max(65535),
    protocol: SCALE_PROTOCOL_ENUM.default('CAS'),
    pollCommand: z.string().max(32).optional(),
    customRegex: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || isBlockedInternalHardwareHost(parsed.data.ipAddress)) {
    return res.status(400).json({ success: false, error: 'Geçersiz veya engellenmiş TCP terazi adresi' });
  }
  const result = await pollScaleOverTcp(parsed.data);
  res.json(result);
});

app.post('/api/hardware/printer/send-tcp', requireAuth, requireActiveLicense, async (req, res) => {
  const schema = z.object({
    ipAddress: z.string().min(1).max(120),
    tcpPort: z.number().int().min(1).max(65535).default(9100),
    receiptText: z.string().max(12000).optional(),
    openDrawer: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success || isBlockedInternalHardwareHost(parsed.data.ipAddress)) {
    return res.status(400).json({ success: false, error: 'Geçersiz veya engellenmiş yazıcı adresi' });
  }
  const result = await sendEscPosOverTcp(parsed.data);
  res.json(result);
});

const scaleSettingsSchema = z
  .object({
    barcodeFormat: z.enum(['EAN13_27', 'EAN13_28', 'EAN13_29', 'EAN13_20']).optional(),
    departmentCode: z.string().min(1).max(4).optional(),
    currencySymbol: z.enum(['TL', 'TRY', 'USD', 'EUR']).optional(),
    priceDecimals: z.union([z.literal(2), z.literal(3)]).optional(),
    weightDecimals: z.union([z.literal(2), z.literal(3)]).optional(),
    defaultTareGrams: z.number().int().min(0).max(9999).optional(),
    defaultShelfLifeDays: z.number().int().min(0).max(3650).optional(),
    labelFormatId: z.number().int().min(1).max(99).optional(),
    headerLine1: z.string().max(48).optional(),
    headerLine2: z.string().max(48).optional(),
    footerMessage: z.string().max(64).optional(),
    autoPrintLabel: z.boolean().optional(),
    autoZeroOnPowerOn: z.boolean().optional(),
    beepOnKey: z.boolean().optional(),
    autoPriceSync: z.boolean().optional(),
    hotkeyPresetCount: z.number().int().min(14).max(224).optional(),
    dateDisplayFormat: z.enum(['DD.MM.YYYY', 'YYYY-MM-DD', 'DD/MM/YY']).optional(),
  })
  .optional();

const scaleProfileUpsertSchema = z.object({
  id: z.string().max(80).optional(),
  name: z.string().min(2).max(100),
  brand: z.string().min(2).max(60),
  model: z.string().min(1).max(60),
  connectionType: z
    .enum(['ethernet_tcp', 'usb_serial', 'rs232_serial', 'bluetooth_spp', 'bluetooth_ble'])
    .default('ethernet_tcp'),
  ipAddress: z.string().max(120).optional().default('192.168.1.50'),
  tcpPort: z.number().int().min(1).max(65535).optional().default(4001),
  serialPort: z.string().max(80).optional().default('COM3'),
  baudRate: z.number().int().min(1200).max(230400).optional().default(9600),
  bluetoothAddress: z.string().max(120).optional().default(''),
  protocol: SCALE_PROTOCOL_ENUM.default('CAS'),
  isActive: z.boolean().optional().default(true),
  settings: scaleSettingsSchema,
});

function upsertScaleProfileHandler(req: AuthenticatedRequest, res: Response, forcedId?: string) {
  const parsed = scaleProfileUpsertSchema.safeParse({
    ...(req.body || {}),
    ...(forcedId ? { id: forcedId } : {}),
  });
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz terazi profili verisi' });
  }
  const d = parsed.data;
  if (d.connectionType === 'ethernet_tcp') {
    const cleanIp = (d.ipAddress || '').trim();
    if (cleanIp.length < 3 || isBlockedInternalHardwareHost(cleanIp)) {
      return res.status(400).json({ error: 'Geçersiz veya engellenmiş Ethernet terazi IP adresi' });
    }
  }

  const bizId = req.authUser!.businessId;
  let businessName: string | undefined;
  try {
    businessName = getBusinessProfile(bizId).businessName;
  } catch {
    businessName = undefined;
  }

  const now = Date.now();
  const id = d.id || `scl-${now}-${crypto.randomBytes(2).toString('hex')}`;
  const existingOwner = getDb()
    .prepare('SELECT business_id FROM scale_plu_profiles WHERE id = ?')
    .get(id) as { business_id: string } | undefined;
  if (existingOwner && existingOwner.business_id !== bizId) {
    return res.status(403).json({ error: 'Başka işletmeye ait terazi profiline müdahale engellendi.' });
  }
  const existing = getDb()
    .prepare('SELECT * FROM scale_plu_profiles WHERE id = ? AND business_id = ?')
    .get(id, bizId) as ScalePluProfileRow | undefined;

  const mergedSettings = {
    ...parseScaleSettings(existing?.settings_json, businessName),
    ...(d.settings || {}),
  };

  getDb()
    .prepare(
      `INSERT INTO scale_plu_profiles (
         id, business_id, name, brand, model, connection_type, ip_address, tcp_port, serial_port, baud_rate, bluetooth_address, protocol, settings_json, is_active, created_at, updated_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         brand = excluded.brand,
         model = excluded.model,
         connection_type = excluded.connection_type,
         ip_address = excluded.ip_address,
         tcp_port = excluded.tcp_port,
         serial_port = excluded.serial_port,
         baud_rate = excluded.baud_rate,
         bluetooth_address = excluded.bluetooth_address,
         protocol = excluded.protocol,
         settings_json = excluded.settings_json,
         is_active = excluded.is_active,
         updated_at = excluded.updated_at
       WHERE scale_plu_profiles.business_id = excluded.business_id`
    )
    .run(
      id,
      bizId,
      d.name.trim(),
      d.brand.trim(),
      d.model.trim(),
      d.connectionType,
      d.connectionType === 'ethernet_tcp' ? d.ipAddress.trim() : (d.ipAddress || '0.0.0.0').trim(),
      d.tcpPort,
      (d.serialPort || 'COM3').trim(),
      d.baudRate,
      (d.bluetoothAddress || '').trim(),
      d.protocol,
      JSON.stringify(mergedSettings),
      d.isActive ? 1 : 0,
      now,
      now
    );

  const savedRow = getDb()
    .prepare('SELECT * FROM scale_plu_profiles WHERE id = ? AND business_id = ?')
    .get(id, bizId) as ScalePluProfileRow;
  const scale = mapScaleProfileRow(savedRow, businessName);
  return res.status(forcedId ? 200 : 201).json({ ok: true, id, scale });
}

// Multi-Scale Universal Programming Routes (IP TCP, USB Serial, RS-232, Bluetooth)
app.get('/api/hardware/scales', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const bizId = req.authUser!.businessId;
  let businessName: string | undefined;
  try {
    businessName = getBusinessProfile(bizId).businessName;
  } catch {
    businessName = undefined;
  }
  const rows = getDb()
    .prepare('SELECT * FROM scale_plu_profiles WHERE business_id = ? ORDER BY created_at DESC')
    .all(bizId) as ScalePluProfileRow[];
  res.json(rows.map((r) => mapScaleProfileRow(r, businessName)));
});

app.post('/api/hardware/scales', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  upsertScaleProfileHandler(req, res);
});

app.put('/api/hardware/scales/:id', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  upsertScaleProfileHandler(req, res, String(req.params.id));
});

app.delete('/api/hardware/scales/:id', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const resDel = getDb()
    .prepare('DELETE FROM scale_plu_profiles WHERE id = ? AND business_id = ?')
    .run(req.params.id, req.authUser!.businessId);
  res.json({ ok: true, deleted: resDel.changes > 0 });
});

app.get('/api/hardware/scales/plu-catalog', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const items = getScalePluCatalog(req.authUser!.businessId);
  res.json({ items, defaultSettings: DEFAULT_SCALE_PROGRAMMING_SETTINGS });
});

app.get('/api/hardware/scales/:id/hotkeys', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const hotkeys = getScaleHotkeys(req.authUser!.businessId, String(req.params.id));
  res.json({ scaleId: req.params.id, hotkeys });
});

app.put('/api/hardware/scales/:id/hotkeys', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings), (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    assignments: z
      .array(
        z.object({
          keyNumber: z.number().int().min(1).max(224),
          productId: z.string().min(1).max(80),
          pluCode: z.string().min(1).max(16),
          labelOverride: z.string().max(40).optional(),
        })
      )
      .max(224),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz hızlı tuş atama listesi' });
  }
  const scaleExists = getDb()
    .prepare('SELECT id FROM scale_plu_profiles WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId);
  if (!scaleExists) {
    return res.status(404).json({ error: 'Terazi profili bulunamadı' });
  }
  const hotkeys = saveScaleHotkeys(req.authUser!.businessId, String(req.params.id), parsed.data.assignments);
  res.json({ ok: true, hotkeys });
});

app.post('/api/hardware/scales/sync-plu', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canEditPrice), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    scaleIds: z.array(z.string().max(80)).optional(),
    productIds: z.array(z.string().max(80)).optional(),
    weighableOnly: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz PLU senkronizasyon isteği' });

  const summary = await syncPluToScales({
    businessId: req.authUser!.businessId,
    scaleIds: parsed.data.scaleIds,
    productIds: parsed.data.productIds,
    weighableOnly: parsed.data.weighableOnly,
  });
  res.json(summary);
});

app.post('/api/hardware/scales/program', requireAuth, requireActiveLicense, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    action: z
      .enum([
        'sync_plu',
        'push_price',
        'sync_settings',
        'sync_hotkeys',
        'sync_all',
        'clear_plu',
        'sync_clock',
        'test_label',
        'zero',
        'tare',
      ])
      .default('sync_plu'),
    scaleIds: z.array(z.string().max(80)).optional(),
    productIds: z.array(z.string().max(80)).optional(),
    weighableOnly: z.boolean().optional(),
    priceOverrides: z.record(z.string(), z.number().positive()).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz terazi programlama komutu' });
  }
  const user = req.authUser!;
  if (parsed.data.action === 'clear_plu' || parsed.data.action === 'sync_settings') {
    if (!user.permissions.canAccessSettings) {
      return res.status(403).json({ error: 'Terazi ayarlarını veya hafızasını değiştirme yetkiniz yok.' });
    }
  } else if (parsed.data.action !== 'zero' && parsed.data.action !== 'tare' && parsed.data.action !== 'test_label') {
    if (!user.permissions.canAccessSettings && !user.permissions.canEditPrice) {
      return res.status(403).json({ error: 'Terazi programlama işlemi için yetkiniz yok.' });
    }
  }
  const summary = await programScaleTargets({
    businessId: req.authUser!.businessId,
    action: parsed.data.action as ScaleProgramAction,
    scaleIds: parsed.data.scaleIds,
    productIds: parsed.data.productIds,
    weighableOnly: parsed.data.weighableOnly,
    priceOverrides: parsed.data.priceOverrides,
  });
  res.json(summary);
});

app.post('/api/hardware/scales/quick-price', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canEditPrice || u.permissions.canAccessSettings), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    updates: z
      .array(
        z.object({
          productId: z.string().min(1).max(80),
          price: z.number().positive().max(1000000),
          pluCode: z.string().max(16).optional(),
          tareGrams: z.number().int().min(0).max(9999).optional(),
          shelfLifeDays: z.number().int().min(0).max(3650).optional(),
          isWeighable: z.boolean().optional(),
        })
      )
      .min(1)
      .max(200),
    scaleIds: z.array(z.string().max(80)).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz terazi fiyat güncelleme verisi' });
  }
  const result = await quickUpdatePriceAndProgramScales({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    updates: parsed.data.updates,
    scaleIds: parsed.data.scaleIds,
  });
  res.json(result);
});

app.post('/api/hardware/scales/:id/client-sync-report', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    transport: z.enum(['ethernet_tcp', 'usb_serial', 'rs232_serial', 'bluetooth_spp', 'bluetooth_ble']),
    actionType: z.enum([
      'sync_plu',
      'push_price',
      'sync_settings',
      'sync_hotkeys',
      'sync_all',
      'clear_plu',
      'sync_clock',
      'test_label',
      'zero',
      'tare',
    ]),
    itemCount: z.number().int().min(0).max(5000).default(0),
    bytesSent: z.number().int().min(0).max(10_000_000).default(0),
    success: z.boolean(),
    errorMessage: z.string().max(500).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Geçersiz istemci aktarım raporu' });
  }
  const ownedScale = getDb()
    .prepare('SELECT id FROM scale_plu_profiles WHERE id = ? AND business_id = ?')
    .get(String(req.params.id), req.authUser!.businessId);
  if (!ownedScale) {
    return res.status(404).json({ error: 'Terazi profili bulunamadı' });
  }
  recordClientScaleSyncResult({
    businessId: req.authUser!.businessId,
    scaleId: String(req.params.id),
    ...parsed.data,
  });
  res.json({ ok: true });
});

app.get('/api/hardware/scales/logs', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const logs = getDb()
    .prepare('SELECT * FROM scale_plu_sync_logs WHERE business_id = ? ORDER BY created_at DESC LIMIT 80')
    .all(req.authUser!.businessId);
  res.json(logs);
});

app.get('/api/system/privilege-helper', requireAuth, requireActiveLicense, (req, res) => {
  const platform = typeof req.query.platform === 'string' ? req.query.platform : process.platform;
  res.json(getPrivilegeElevationGuide(platform));
});

// ============================================================================
// 8. TG SMART SCRAPER MANAGEMENT API (Authenticated + Tenant-Scoped)
// ============================================================================
app.get('/api/scraper/overview', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const sectorFilter = getActiveSectorSqlFilter(bizId);
  const pSectorFilter = getActiveSectorSqlFilter(
    bizId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );
  const totalProducts = (
    db
      .prepare(`SELECT COUNT(*) as c FROM products WHERE status = 'active' AND business_id = ? AND ${sectorFilter.sqlClause}`)
      .get(bizId, ...sectorFilter.params) as any
  ).c;
  const scrapedProducts = (
    db
      .prepare(`SELECT COUNT(*) as c FROM products WHERE id LIKE 'p-scr-%' AND business_id = ? AND ${sectorFilter.sqlClause}`)
      .get(bizId, ...sectorFilter.params) as any
  ).c;
  const totalSources = (db.prepare('SELECT COUNT(*) as c FROM product_sources WHERE business_id = ?').get(bizId) as any).c;
  const activeSources = (db.prepare('SELECT COUNT(*) as c FROM product_sources WHERE is_active = 1 AND business_id = ?').get(bizId) as any).c;
  const quarantinePending = (
    db.prepare(
      `SELECT COUNT(*) as c FROM product_quarantine pq
       LEFT JOIN product_sources ps ON ps.id = pq.source_id
       LEFT JOIN scraper_jobs j ON j.id = pq.job_id
       WHERE pq.status = 'pending' AND (ps.business_id = ? OR j.business_id = ?)`
    ).get(bizId, bizId) as any
  ).c;
  const totalMatches = (
    db.prepare(
      `SELECT COUNT(*) as c FROM product_matches pm
       LEFT JOIN product_sources ps ON ps.id = pm.source_id
       LEFT JOIN scraper_jobs j ON j.id = pm.job_id
       WHERE ps.business_id = ? OR j.business_id = ?`
    ).get(bizId, bizId) as any
  ).c;
  const totalImages = (
    db.prepare(
      `SELECT COUNT(*) as c FROM product_images pi
       JOIN products p ON p.id = pi.product_id
       WHERE p.business_id = ? AND ${pSectorFilter.sqlClause}`
    ).get(bizId, ...pSectorFilter.params) as any
  ).c;
  const totalPrices = (
    db.prepare(
      `SELECT COUNT(*) as c FROM supplier_prices sp
       JOIN products p ON p.id = sp.product_id
       WHERE p.business_id = ? AND ${pSectorFilter.sqlClause}`
    ).get(bizId, ...pSectorFilter.params) as any
  ).c;
  const jobs = db.prepare('SELECT * FROM scraper_jobs WHERE business_id = ? ORDER BY created_at DESC LIMIT 8').all(bizId);
  const logs = db
    .prepare(
      `SELECT l.* FROM scraper_logs l
       LEFT JOIN product_sources ps ON ps.id = l.source_id
       LEFT JOIN scraper_jobs j ON j.id = l.job_id
       WHERE ps.business_id = ? OR j.business_id = ?
       ORDER BY l.created_at DESC LIMIT 15`
    )
    .all(bizId, bizId);

  const recentMatches = db
    .prepare(
      `SELECT pm.*, ps.name as source_name
       FROM product_matches pm
       LEFT JOIN product_sources ps ON ps.id = pm.source_id
       LEFT JOIN scraper_jobs j ON j.id = pm.job_id
       WHERE ps.business_id = ? OR j.business_id = ?
       ORDER BY pm.created_at DESC LIMIT 30`
    )
    .all(bizId, bizId);

  res.json({
    metrics: {
      totalProducts,
      scrapedProducts,
      totalSources,
      activeSources,
      quarantinePending,
      totalMatches,
      totalImages,
      totalPrices,
    },
    jobs,
    logs,
    recentMatches,
    settings: scraperJobQueue.getAutomationSettings(),
  });
});

app.get('/api/scraper/sources', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(
    getDb()
      .prepare('SELECT * FROM product_sources WHERE business_id = ? ORDER BY created_at ASC')
      .all(req.authUser!.businessId)
  );
});

app.post('/api/scraper/sources', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canRunScraper), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    baseUrl: z.string().url().max(400),
    sectorKey: z.string().max(60).default('market'),
    sourceType: z.enum([
      'market_chain',
      'local_market',
      'supermarket_web',
      'ecommerce',
      'wholesaler',
      'manufacturer',
      'feed_service',
    ]),
    adapterKind: z.enum(['rest_json', 'graphql', 'xml', 'csv', 'json_feed', 'schema_html']),
    sourceDoor: z.enum(['chain_market', 'sector_catalog', 'sector_web']).default('sector_catalog'),
    rateLimitRpm: z.number().int().min(1).max(300).default(30),
    timeoutMs: z.number().int().min(1000).max(30000).default(8000),
    permissionStatus: z.enum(['permitted', 'partner_feed', 'pending_review', 'blocked']).default('permitted'),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kaynak bilgisi' });

  const urlSec = await validateScraperSourceUrl(parsed.data.baseUrl);
  if (!urlSec.safe) return res.status(400).json({ error: urlSec.error || 'Güvensiz kaynak URL reddedildi' });

  const id = `src-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
  const now = Date.now();
  getDb()
    .prepare(
      `INSERT INTO product_sources (
        id, business_id, sector_key, name, base_url, source_type, adapter_kind, source_door, rate_limit_rpm, timeout_ms,
        retry_limit, permission_status, is_active, robots_respected, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 2, ?, 1, 1, ?, ?)`
    )
    .run(
      id,
      req.authUser!.businessId,
      parsed.data.sectorKey,
      parsed.data.name,
      parsed.data.baseUrl,
      parsed.data.sourceType,
      parsed.data.adapterKind,
      parsed.data.sourceDoor,
      parsed.data.rateLimitRpm,
      parsed.data.timeoutMs,
      parsed.data.permissionStatus,
      now,
      now
    );

  res.status(201).json({ ok: true, id });
});

app.patch('/api/scraper/sources/:id/toggle', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canRunScraper), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const row = db
    .prepare('SELECT id, is_active FROM product_sources WHERE id = ? AND business_id = ?')
    .get(req.params.id, req.authUser!.businessId) as any;
  if (!row) return res.status(404).json({ error: 'Kaynak bulunamadı' });
  const next = row.is_active ? 0 : 1;
  db.prepare('UPDATE product_sources SET is_active = ?, updated_at = ? WHERE id = ?').run(next, Date.now(), row.id);
  res.json({ ok: true, isActive: Boolean(next) });
});

app.post('/api/scraper/scan', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canRunScraper), async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    sourceId: z.string().optional(),
    triggerType: z.enum(['manual', 'scheduled', 'price_sync']).default('manual'),
    waitForCompletion: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz tarama isteği' });

  if (parsed.data.sourceId) {
    const ownedSource = getDb()
      .prepare('SELECT id FROM product_sources WHERE id = ? AND business_id = ?')
      .get(parsed.data.sourceId, req.authUser!.businessId);
    if (!ownedSource) {
      return res.status(404).json({ error: 'Tarama kaynağı bu işletmede bulunamadı.' });
    }
  }

  const result = await scraperJobQueue.enqueueSourceScan({
    ...parsed.data,
    businessId: req.authUser!.businessId,
  });
  res.json({ ok: true, jobIds: result.jobIds });
});

app.get('/api/scraper/jobs', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const jobs = getDb()
    .prepare(
      `SELECT j.*, s.name as source_name, s.adapter_kind
       FROM scraper_jobs j
       LEFT JOIN product_sources s ON s.id = j.source_id
       WHERE j.business_id = ?
       ORDER BY j.created_at DESC LIMIT 50`
    )
    .all(req.authUser!.businessId);
  res.json(jobs);
});

app.post('/api/scraper/jobs/:id/:action', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canRunScraper), (req: AuthenticatedRequest, res) => {
  const id = String(req.params.id || '');
  const action = String(req.params.action || '');
  const ownedJob = getDb()
    .prepare('SELECT id, source_id FROM scraper_jobs WHERE id = ? AND business_id = ?')
    .get(id, req.authUser!.businessId) as { id: string; source_id: string | null } | undefined;
  if (!ownedJob) return res.status(404).json({ error: 'İş bulunamadı' });

  if (action === 'pause') return res.json({ ok: scraperJobQueue.pauseJob(id) });
  if (action === 'resume') return res.json({ ok: scraperJobQueue.resumeJob(id) });
  if (action === 'cancel') return res.json({ ok: scraperJobQueue.cancelJob(id) });
  if (action === 'retry') {
    if (!ownedJob.source_id) return res.status(404).json({ error: 'Kaynak bulunamadı' });
    scraperJobQueue.enqueueSourceScan({
      sourceId: ownedJob.source_id,
      businessId: req.authUser!.businessId,
      triggerType: 'manual',
    }).then((r) => {
      res.json({ ok: true, jobIds: r.jobIds });
    });
    return;
  }
  return res.status(400).json({ error: 'Geçersiz işlem' });
});

app.post('/api/scraper/recognize-test', requireAuth, requireActiveLicense, async (req, res) => {
  const schema = z.object({
    title: z.string().min(2).max(200),
    brand: z.string().max(80).optional(),
    barcode: z.string().max(40).optional(),
    weightText: z.string().max(40).optional(),
    categoryHint: z.string().max(80).optional(),
    webPrice: z.number().finite().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz test verisi' });

  const decision = await evaluateProductRecognition(
    {
      sourceProductId: `test-${Date.now()}`,
      sourceUrl: 'https://feeds.local-catalog/test',
      title: parsed.data.title,
      brand: parsed.data.brand,
      barcode: parsed.data.barcode,
      weightText: parsed.data.weightText,
      categoryHint: parsed.data.categoryHint,
      webPrice: parsed.data.webPrice ?? 25,
    },
    scraperJobQueue.getAutomationSettings()
  );
  res.json(decision);
});

app.get('/api/scraper/barcodes', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const pSectorFilter = getActiveSectorSqlFilter(
    bizId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );
  const rows = db
    .prepare(
      `SELECT pb.*, p.name as product_name, p.category_name, p.price
       FROM product_barcodes pb
       JOIN products p ON p.id = pb.product_id
       WHERE p.business_id = ? AND p.status = 'active' AND ${pSectorFilter.sqlClause}
       ORDER BY pb.created_at DESC LIMIT 200`
    )
    .all(bizId, ...pSectorFilter.params);
  res.json(rows);
});

app.post('/api/scraper/barcodes/validate', requireAuth, requireActiveLicense, (req, res) => {
  const schema = z.object({ barcode: z.string().max(40) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Barkod gerekli' });
  res.json(validateAndNormalizeBarcode(parsed.data.barcode));
});

app.get('/api/scraper/categories', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const cSectorFilter = getActiveSectorSqlFilter(
    bizId,
    "COALESCE(NULLIF(TRIM(c.sector_key), ''), 'market')",
    db
  );
  const pSectorFilter = getActiveSectorSqlFilter(
    bizId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );
  const rows = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_name = c.pos_category_key AND p.business_id = ? AND p.status = 'active' AND ${pSectorFilter.sqlClause}) as product_count
       FROM product_categories c
       WHERE c.business_id = ? AND ${cSectorFilter.sqlClause}
       ORDER BY c.name ASC`
    )
    .all(bizId, ...pSectorFilter.params, bizId, ...cSectorFilter.params);
  res.json(rows);
});

app.post('/api/scraper/categories/resolve', requireAuth, requireActiveLicense, (req, res) => {
  const schema = z.object({ title: z.string().min(1).max(200), categoryHint: z.string().max(80).optional() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Ürün başlığı gerekli' });
  res.json(resolveCategoryForProduct(parsed.data));
});

app.get('/api/scraper/prices', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const pSectorFilter = getActiveSectorSqlFilter(
    bizId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );
  const prices = db
    .prepare(
      `SELECT sp.*, p.name as product_name, p.barcode, p.price as current_pos_price,
              p.cost_price as current_pos_cost, ps.name as source_name
       FROM supplier_prices sp
       JOIN products p ON p.id = sp.product_id
       LEFT JOIN product_sources ps ON ps.id = sp.source_id
       WHERE p.business_id = ? AND p.status = 'active' AND ${pSectorFilter.sqlClause}
       ORDER BY sp.last_checked_at DESC LIMIT 150`
    )
    .all(bizId, ...pSectorFilter.params);

  const history = db
    .prepare(
      `SELECT ph.*, p.name as product_name
       FROM price_history ph
       JOIN products p ON p.id = ph.product_id
       WHERE p.business_id = ? AND p.status = 'active' AND ${pSectorFilter.sqlClause}
       ORDER BY ph.recorded_at DESC LIMIT 80`
    )
    .all(bizId, ...pSectorFilter.params);

  res.json({ prices, history });
});

app.get('/api/scraper/images', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const pSectorFilter = getActiveSectorSqlFilter(
    bizId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );
  const images = db
    .prepare(
      `SELECT pi.*, p.name as product_name, p.barcode
       FROM product_images pi
       JOIN products p ON p.id = pi.product_id
       WHERE p.business_id = ? AND p.status = 'active' AND ${pSectorFilter.sqlClause}
       ORDER BY pi.is_primary DESC, pi.created_at DESC LIMIT 200`
    )
    .all(bizId, ...pSectorFilter.params);
  res.json(images);
});

app.get('/api/scraper/imports', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const pSectorFilter = getActiveSectorSqlFilter(
    bizId,
    "COALESCE(NULLIF(TRIM(p.sector_key), ''), 'market')",
    db
  );
  const rows = db
    .prepare(
      `SELECT pm.*, ps.name as source_name, p.name as pos_product_name, p.price as pos_price, p.category_name
       FROM product_matches pm
       LEFT JOIN product_sources ps ON ps.id = pm.source_id
       LEFT JOIN scraper_jobs j ON j.id = pm.job_id
       LEFT JOIN products p ON p.id = pm.matched_product_id
       WHERE (ps.business_id = ? OR j.business_id = ? OR p.business_id = ?)
         AND (p.id IS NULL OR ${pSectorFilter.sqlClause})
       ORDER BY pm.created_at DESC LIMIT 150`
    )
    .all(bizId, bizId, bizId, ...pSectorFilter.params);
  res.json(rows);
});

app.get('/api/scraper/quarantine', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const rows = db
    .prepare(
      `SELECT pq.*, ps.name as source_name, sp.name as suggested_product_name
       FROM product_quarantine pq
       LEFT JOIN product_sources ps ON ps.id = pq.source_id
       LEFT JOIN scraper_jobs j ON j.id = pq.job_id
       LEFT JOIN products sp ON sp.id = pq.suggested_product_id
       WHERE ps.business_id = ? OR j.business_id = ? OR sp.business_id = ?
       ORDER BY CASE WHEN pq.status = 'pending' THEN 0 ELSE 1 END, pq.created_at DESC LIMIT 100`
    )
    .all(bizId, bizId, bizId);
  res.json(rows);
});

app.post('/api/scraper/quarantine/:id/:decision', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canRunScraper), (req: AuthenticatedRequest, res) => {
  const { id, decision } = req.params;
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const q = db
    .prepare(
      `SELECT pq.* FROM product_quarantine pq
       LEFT JOIN product_sources ps ON ps.id = pq.source_id
       LEFT JOIN scraper_jobs j ON j.id = pq.job_id
       WHERE pq.id = ? AND (ps.business_id = ? OR j.business_id = ?)`
    )
    .get(id, bizId, bizId) as any;
  if (!q) return res.status(404).json({ error: 'Karantina kaydı bulunamadı' });

  const now = Date.now();
  if (decision === 'reject') {
    db.prepare("UPDATE product_quarantine SET status = 'rejected', resolved_at = ? WHERE id = ?").run(now, id);
    return res.json({ ok: true, status: 'rejected' });
  }

  if (decision === 'approve') {
    const raw = JSON.parse(q.raw_payload_json || '{}');
    const newId = `p-scr-man-${now}`;
    const cat = resolveCategoryForProduct({ title: raw.title || q.raw_title, categoryHint: raw.categoryHint });
    const salePrice = Number(raw.recommendedPrice || raw.webPrice || raw.competitorPrice || 10);

    runInTransaction(() => {
      db.prepare(
        `INSERT INTO products (
          id, business_id, barcode, name, normalized_name, brand, category_name, unit,
          price, cost_price, vat_rate, stock, min_stock_alert, is_weighable, favorite,
          emoji, image, status, confidence_score, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'piece', ?, ?, ?, 10, 5, 0, 1, NULL, ?, 'active', ?, ?, ?)`
      ).run(
        newId,
        bizId,
        q.raw_barcode || `MAN-${newId.slice(-6)}`,
        raw.title || q.raw_title,
        normalizeTurkishText(raw.title || q.raw_title),
        raw.brand || null,
        cat.posCategoryName,
        salePrice,
        Number(raw.supplierCostPrice || salePrice * 0.72),
        raw.vatRate || 10,
        raw.imageUrl || null,
        q.confidence_score,
        now,
        now
      );

      db.prepare("UPDATE product_quarantine SET status = 'approved', resolved_at = ? WHERE id = ?").run(now, id);
    });

    return res.json({ ok: true, status: 'approved', productId: newId });
  }

  return res.status(400).json({ error: 'Geçersiz karantina kararı' });
});

app.get('/api/scraper/logs', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const bizId = req.authUser!.businessId;
  const logs = getDb()
    .prepare(
      `SELECT l.*, ps.name as source_name
       FROM scraper_logs l
       LEFT JOIN product_sources ps ON ps.id = l.source_id
       LEFT JOIN scraper_jobs j ON j.id = l.job_id
       WHERE ps.business_id = ? OR j.business_id = ?
       ORDER BY l.created_at DESC LIMIT 200`
    )
    .all(bizId, bizId);
  res.json(logs);
});

app.get('/api/scraper/performance', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const sourceStats = db
    .prepare(
      `SELECT id, name, sector_key, adapter_kind, is_active, success_count, error_count, last_scan_at
       FROM product_sources WHERE business_id = ?`
    )
    .all(bizId);
  const jobStats = db
    .prepare(
      `SELECT status, COUNT(*) as count, SUM(imported_count) as imported, SUM(updated_count) as updated, SUM(quarantined_count) as quarantined
       FROM scraper_jobs WHERE business_id = ? GROUP BY status`
    )
    .all(bizId);

  res.json({
    sourceStats,
    jobStats,
    backups: listDatabaseBackups(bizId),
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    memoryMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
    uptimeSec: Math.round(process.uptime()),
  });
});

app.post('/api/scraper/backup', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canManageBackups), (req: AuthenticatedRequest, res) => {
  try {
    const backup = createDatabaseBackup('scraper', req.authUser!.businessId);
    res.json({ ok: true, backup });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Yedekleme hatası' });
  }
});

app.get('/api/scraper/settings', requireAuth, requireActiveLicense, (_req, res) => {
  res.json(scraperJobQueue.getAutomationSettings());
});

app.put('/api/scraper/settings', requireAuth, requireActiveLicense, requirePermission((u) => u.permissions.canRunScraper), (req, res) => {
  const schema = z.object({
    autoImportMinConfidence: z.number().min(80).max(100),
    extraCheckMinConfidence: z.number().min(60).max(97),
    autoPriceSyncEnabled: z.boolean(),
    scheduledScanIntervalMin: z.number().int().min(5).max(1440),
    autoUpdateExistingStock: z.boolean(),
    autoUpdatePosSalePrice: z.boolean(),
    allowAutoCreateRootCategory: z.boolean(),
    requireBarcodeValidation: z.boolean(),
    enableGeminiAiVerification: z.boolean(),
    maxConcurrentJobs: z.number().int().min(1).max(6),
  });
  const parsed = schema.safeParse({ ...DEFAULT_AUTOMATION_SETTINGS, ...req.body });
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz otomasyon ayarları' });

  getDb()
    .prepare(
      `INSERT INTO automation_settings (key, value_json, updated_at) VALUES ('global', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .run(JSON.stringify(parsed.data), Date.now());

  scraperJobQueue.startScheduler(parsed.data.scheduledScanIntervalMin * 60 * 1000);
  res.json({ ok: true, settings: parsed.data });
});

// ============================================================================
// 8.5 VOICE AI CHECKOUT & TWO-DOOR SCRAPER BLUEPRINT
// ============================================================================
app.post('/api/ai/voice-checkout', requireAuth, requireActiveLicense, async (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    command: z.string().min(1).max(600),
    sectorKey: z.string().max(60).optional(),
    useAiFallback: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Sesli komut metni gerekli' });

  const result = await parseVoiceCheckoutCommand({
    command: parsed.data.command,
    businessId: req.authUser!.businessId,
    sectorKey: parsed.data.sectorKey,
    useAiFallback: parsed.data.useAiFallback ?? true,
  });
  res.json(result);
});

app.get('/api/scraper/sectors-blueprint', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const prof = getBusinessProfile(req.authUser!.businessId);
  const approval = (prof.setupAnswers as any)?.scraperBlueprintApproval || null;
  res.json({
    door1Chains: DOOR1_SUPERMARKET_CHAINS,
    door2Sectors: getSectorScrapeSummaryForUi(),
    coverage: getRawSpokenMappingCoverage(),
    approval,
  });
});

app.post('/api/scraper/sectors-blueprint/approve', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    approved: z.boolean().default(true),
    ambiguousResolutions: z.record(z.string().max(40), z.string().max(120)).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz onay verisi' });
  const current = getBusinessProfile(req.authUser!.businessId);
  const approval = {
    approved: parsed.data.approved,
    approvedAt: Date.now(),
    approvedBy: req.authUser!.username,
    ambiguousResolutions: parsed.data.ambiguousResolutions || {},
  };
  updateBusinessProfile(
    req.authUser!.businessId,
    {
      setupAnswers: {
        ...(current.setupAnswers || {}),
        scraperBlueprintApproval: approval,
      },
    },
    { userId: req.authUser!.id, username: req.authUser!.username }
  );
  res.json({ ok: true, approval });
});

// ============================================================================
// 8.6 DIGITAL QR RECEIPTS, EXPENSES, ACCOUNTING, PO, PRICING, ORDERS, WHATSAPP
// ============================================================================
app.post('/api/receipts/:saleId/share', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const created = createOrGetDigitalReceipt(String(req.params.saleId || ''), req.authUser!.businessId);
  if (!created) return res.status(404).json({ error: 'Satış fişi bulunamadı' });
  res.json({ ok: true, token: created.token, createdAt: created.createdAt });
});

app.get('/api/receipts/public/:token', (req, res) => {
  const token = String(req.params.token || '').trim();
  if (!token || token.length < 12) return res.status(400).json({ error: 'Geçersiz fiş bağlantısı' });
  const receipt = getPublicDigitalReceiptByToken(token);
  if (!receipt) return res.status(404).json({ error: 'Dijital fiş bulunamadı veya süresi doldu' });
  res.json(receipt);
});

app.get('/api/expenses', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(listExpenses(req.authUser!.businessId));
});

app.post('/api/expenses', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    category: z.string().min(1).max(80).default('Genel Gider'),
    title: z.string().min(2).max(160),
    amount: z.number().finite().positive(),
    vatRate: z.number().int().min(0).max(20).optional(),
    paymentMethod: z.enum(['cash', 'bank', 'card']).optional(),
    supplierName: z.string().max(120).optional(),
    invoiceNo: z.string().max(80).optional(),
    expenseDate: z.string().max(24).optional(),
    notes: z.string().max(400).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz gider kaydı' });
  const created = createExpense(req.authUser!.businessId, req.authUser!.id, parsed.data);
  res.status(201).json(created);
});

app.delete(
  '/api/expenses/:id',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canManageBackups || u.role === 'accounting' || u.role === 'branch_manager'),
  (req: AuthenticatedRequest, res) => {
    const deleted = deleteExpense(req.authUser!.businessId, String(req.params.id || ''));
    res.json({ ok: true, deleted });
  }
);

app.get(
  '/api/reports/accounting-export',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canManageBackups || u.role === 'accounting' || u.role === 'branch_manager'),
  (req: AuthenticatedRequest, res) => {
    const format = req.query.format === 'xml' ? 'xml' : 'csv';
    const exported = buildAccountingExport(req.authUser!.businessId, format);
    res.setHeader('Content-Type', exported.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    res.send(exported.body);
  }
);

app.get('/api/reports/cashier-performance', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getCashierPerformanceStats(req.authUser!.businessId));
});

app.get(
  '/api/reports/remote-summary',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.permissions.canAccessSettings || u.permissions.canManageBackups || u.role === 'accounting' || u.role === 'branch_manager'),
  (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const bizId = req.authUser!.businessId;
  const salesRow = db
    .prepare("SELECT COUNT(*) as count, COALESCE(SUM(grand_total),0) as total FROM sales WHERE business_id = ? AND status = 'completed'")
    .get(bizId) as any;
  const expRow = db
    .prepare('SELECT COALESCE(SUM(amount),0) as total FROM expenses WHERE business_id = ?')
    .get(bizId) as any;
  const sectorFilter = getActiveSectorSqlFilter(bizId);
  const lowStockCount = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM products WHERE business_id = ? AND status = 'active' AND stock <= min_stock_alert AND ${sectorFilter.sqlClause}`
      )
      .get(bizId, ...sectorFilter.params) as any
  ).c;
  const anomalyCount = (
    db.prepare("SELECT COUNT(*) as c FROM anomaly_events WHERE business_id = ? AND status = 'open'").get(bizId) as any
  ).c;

  res.json({
    businessId: bizId,
    generatedAt: Date.now(),
    totalCompletedSales: Number(salesRow?.count || 0),
    totalRevenue: Number((salesRow?.total || 0).toFixed(2)),
    totalExpenses: Number((expRow?.total || 0).toFixed(2)),
    netOperatingCashflow: Number(((salesRow?.total || 0) - (expRow?.total || 0)).toFixed(2)),
    lowStockProductsCount: Number(lowStockCount || 0),
    openAnomaliesCount: Number(anomalyCount || 0),
  });
});

app.get('/api/inventory/po-suggestions', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getAutoPoSuggestions(req.authUser!.businessId));
});

app.get('/api/pricing/suggestions', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(getSmartPriceSuggestions(req.authUser!.businessId));
});

app.get('/api/security/anomalies', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(listAnomalyEvents(req.authUser!.businessId));
});

app.post('/api/security/anomalies', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    eventType: z.string().min(2).max(60),
    severity: z.enum(['warning', 'critical']).default('warning'),
    amount: z.number().finite().default(0),
    referenceId: z.string().max(80).optional(),
    frameSnapshotRef: z.string().max(250000).nullable().optional(),
    details: z.record(z.string(), z.unknown()).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz anomali kaydı' });
  const created = createManualAnomalyEvent({
    businessId: req.authUser!.businessId,
    userId: req.authUser!.id,
    username: req.authUser!.username,
    eventType: parsed.data.eventType,
    severity: parsed.data.severity,
    amount: parsed.data.amount,
    referenceId: parsed.data.referenceId,
    frameSnapshotRef: parsed.data.frameSnapshotRef ?? null,
    details: parsed.data.details,
  });
  res.status(201).json(created);
});

app.patch(
  '/api/security/anomalies/:id',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.permissions.canApproveRefundVoid || u.permissions.canAccessSettings),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      status: z.enum(['open', 'resolved', 'dismissed']).optional(),
      frameSnapshotRef: z.string().max(250000).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Geçersiz güncelleme' });
    const updated = updateAnomalyEvent({
      businessId: req.authUser!.businessId,
      anomalyId: String(req.params.id || ''),
      status: parsed.data.status,
      frameSnapshotRef: parsed.data.frameSnapshotRef,
    });
    if (!updated) return res.status(404).json({ error: 'Anomali kaydı bulunamadı' });
    res.json(updated);
  }
);

app.get(
  '/api/support/remote-session',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.permissions.canAccessSettings),
  (req: AuthenticatedRequest, res) => {
    const now = Date.now();
    const active = getDb()
      .prepare(
        `SELECT id, business_id, session_code, scope, granted_by, status, expires_at, revoked_at, created_at
         FROM remote_support_sessions
         WHERE business_id = ? AND status = 'active' AND expires_at > ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(req.authUser!.businessId, now);
    res.json(active || null);
  }
);

app.get(
  '/api/support/remote-status',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.permissions.canAccessSettings),
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    res.json({
      controlServerUrl: getControlServerUrlSetting(db, req.authUser!.businessId),
      latestNotice: getLatestSupportNotice(req.authUser!.businessId, db),
    });
  }
);

app.put(
  '/api/support/control-server',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.role === 'admin'),
  async (req: AuthenticatedRequest, res) => {
    const schema = z.object({ controlServerUrl: z.string().max(300) });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Geçersiz kontrol sunucusu adresi' });
    try {
      const saved = await validateAndSetControlServerUrlSetting(
        parsed.data.controlServerUrl,
        getDb(),
        req.authUser!.businessId
      );
      res.json({ ok: true, controlServerUrl: saved });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Kontrol sunucusu kaydedilemedi' });
    }
  }
);

app.post(
  '/api/support/remote-session',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.permissions.canAccessSettings),
  (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      scope: z.enum(['read_diagnostics', 'full_assisted']).default('read_diagnostics'),
      durationMinutes: z.number().int().min(10).max(240).default(60),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: 'Geçersiz destek oturum isteği' });
    if (parsed.data.scope === 'full_assisted' && req.authUser!.role !== 'admin') {
      return res.status(403).json({ error: 'Tam yetkili uzaktan destek izni yalnızca yönetici tarafından verilebilir.' });
    }
    const db = getDb();
    const now = Date.now();
    const bizId = req.authUser!.businessId;
    db.prepare("UPDATE remote_support_sessions SET status = 'revoked', revoked_at = ? WHERE business_id = ? AND status = 'active'")
      .run(now, bizId);
    const id = `sup-${now}-${crypto.randomBytes(2).toString('hex')}`;
    const sessionCode = `TG-SUP-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const expiresAt = now + parsed.data.durationMinutes * 60_000;
    const rawAgentToken = crypto.randomBytes(24).toString('hex');
    const agentTokenHash = hashRemoteAgentToken(rawAgentToken);
    const agentTokenEnc = encryptForTenant(rawAgentToken, bizId);
    db.prepare(
      `INSERT INTO remote_support_sessions (id, business_id, session_code, scope, granted_by, status, expires_at, agent_token_hash, agent_token_enc, created_at)
       VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`
    ).run(id, bizId, sessionCode, parsed.data.scope, req.authUser!.username, expiresAt, agentTokenHash, agentTokenEnc, now);
    writeAuditLog({
      businessId: bizId,
      userId: req.authUser!.id,
      username: req.authUser!.username,
      action: 'REMOTE_SUPPORT_GRANTED',
      entityType: 'support',
      entityId: id,
      details: { sessionCode, scope: parsed.data.scope, expiresAt },
    });
    runCustomerSupportOutboundSyncOnce(db).catch(() => {});
    res.status(201).json(
      db
        .prepare(
          'SELECT id, business_id, session_code, scope, granted_by, status, expires_at, revoked_at, created_at FROM remote_support_sessions WHERE id = ?'
        )
        .get(id)
    );
  }
);

app.delete(
  '/api/support/remote-session/:id',
  requireAuth,
  requireActiveLicense,
  requirePermission((u) => u.permissions.canAccessSettings),
  (req: AuthenticatedRequest, res) => {
    const now = Date.now();
    const db = getDb();
    const bizId = req.authUser!.businessId;
    const existing = db
      .prepare('SELECT session_code, agent_token_enc FROM remote_support_sessions WHERE id = ? AND business_id = ?')
      .get(req.params.id, bizId) as { session_code: string; agent_token_enc: string | null } | undefined;
    const r = db
      .prepare("UPDATE remote_support_sessions SET status = 'revoked', revoked_at = ? WHERE id = ? AND business_id = ?")
      .run(now, req.params.id, bizId);
    if (existing?.session_code) {
      revokeRemoteAgentNode(existing.session_code, db);
      const controlUrl = getControlServerUrlSetting(db, bizId);
      if (controlUrl) {
        let agentToken = '';
        if (existing.agent_token_enc) {
          try {
            agentToken = decryptForTenant(existing.agent_token_enc, bizId);
          } catch {
            agentToken = '';
          }
        }
        const sharedKey = process.env.TG_POS_REMOTE_AGENT_KEY?.trim();
        safeFetchNoSsrf(`${controlUrl}/api/remote-agent/revoke`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(agentToken ? { 'X-TG-Agent-Token': agentToken } : {}),
            ...(sharedKey ? { 'X-TG-Agent-Key': sharedKey } : {}),
          },
          body: JSON.stringify({ sessionCode: existing.session_code }),
        }).catch(() => {});
      }
    }
    res.json({ ok: true, revoked: r.changes > 0 });
  }
);

app.get('/api/orders', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const rows = getDb()
    .prepare('SELECT * FROM online_orders WHERE business_id = ? ORDER BY created_at DESC LIMIT 100')
    .all(req.authUser!.businessId);
  res.json(rows);
});

app.post('/api/orders/ingest/:platform', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const platformParam = String(req.params.platform || '').toLowerCase();
  if (!['yemeksepeti', 'trendyol', 'getir', 'web'].includes(platformParam)) {
    return res.status(400).json({ error: 'Desteklenmeyen sipariş platformu' });
  }
  const schema = z.object({
    externalOrderId: z.string().min(2).max(120),
    customerName: z.string().max(120).optional(),
    customerPhone: z.string().max(40).optional(),
    customerAddress: z.string().max(240).optional(),
    items: z.array(z.object({
      barcode: z.string().max(60).optional(),
      productId: z.string().max(80).optional(),
      name: z.string().min(1).max(200),
      quantity: z.number().finite().positive(),
      unitPrice: z.number().finite().nonnegative(),
    })).min(1),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz online sipariş verisi' });

  const out = ingestOnlineOrder({
    businessId: req.authUser!.businessId,
    platform: platformParam as any,
    ...parsed.data,
  });
  res.status(out.deduplicated ? 200 : 201).json(out);
});

app.patch('/api/customers/:id/whatsapp-optin', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({ optIn: z.boolean() });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz opt-in değeri' });
  const updated = setCustomerWhatsappOptIn(req.authUser!.businessId, String(req.params.id || ''), parsed.data.optIn);
  if (!updated) return res.status(404).json({ error: 'Müşteri bulunamadı' });
  res.json({ ok: true, optIn: parsed.data.optIn });
});

app.post('/api/notifications/whatsapp-send', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  const schema = z.object({
    customerId: z.string().min(1).max(80),
    templateType: z.enum(['receipt', 'order_update', 'campaign']).default('receipt'),
    messageBody: z.string().min(2).max(1000),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz WhatsApp bildirim yükü' });
  const result = queueOptInWhatsappMessage({
    businessId: req.authUser!.businessId,
    ...parsed.data,
  });
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  res.status(201).json(result);
});

app.get('/api/notifications/whatsapp-outbox', requireAuth, requireActiveLicense, (req: AuthenticatedRequest, res) => {
  res.json(listWhatsappOutbox(req.authUser!.businessId));
});

// ============================================================================
// 8.7 ISOLATED STANDALONE WEB ADMIN LICENSE CONSOLE & CROSS-PLATFORM VALIDATOR
// ============================================================================
function requireAdminConsoleAuth(req: Request, res: Response, next: NextFunction) {
  const auth = req.headers.authorization;
  if (typeof auth !== 'string' || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Yönetici konsolu oturumu gerekli.' });
  }
  const payload = verifyAdminConsoleToken(auth.slice(7).trim());
  if (!payload) {
    return res.status(401).json({ error: 'Yönetici konsolu oturumu geçersiz veya süresi dolmuş.' });
  }
  if (payload.adminId !== 'env-admin') {
    const row = getDb()
      .prepare('SELECT session_version FROM admin_panel_credentials WHERE id = ?')
      .get(payload.adminId) as { session_version: number } | undefined;
    if (!row || Number(row.session_version || 1) !== Number(payload.sessionVersion || 1)) {
      return res.status(401).json({ error: 'Yönetici parolası güncellendiği için oturum sonlandırıldı. Lütfen tekrar giriş yapın.' });
    }
  }
  (req as any).adminConsoleUser = payload;
  next();
}

app.get('/api/admin-panel/status', (_req, res) => {
  res.json(getAdminConsoleStatus());
});

app.post('/api/admin-panel/bootstrap', (req, res) => {
  const schema = z.object({
    username: z.string().min(3).max(60),
    passcode: z.string().min(8).max(120),
    enableTotp: z.boolean().optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Kullanıcı adı (en az 3) ve parola (en az 8 karakter) gereklidir.' });
  const result = bootstrapAdminConsole(parsed.data);
  if (!result.ok) return res.status(result.status).json({ error: result.error });
  res.status(201).json(result);
});

app.post('/api/admin-panel/login', (req, res) => {
  const schema = z.object({
    username: z.string().min(2).max(60),
    passcode: z.string().min(1).max(120),
    totpCode: z.string().max(12).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz giriş formu' });
  const result = loginAdminConsole(parsed.data);
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error, requiresTotp: result.requiresTotp });
  }
  res.json(result);
});

app.post('/api/admin-panel/mfa/setup', requireAdminConsoleAuth, (req, res) => {
  const user = (req as any).adminConsoleUser;
  const mfa = setupAdminConsoleTotp(user.adminId);
  if (!mfa) return res.status(400).json({ error: 'Ortam değişkeni tabanlı oturumda DB 2FA desteklenmez' });
  res.json(mfa);
});

app.post('/api/admin-panel/mfa/verify', requireAdminConsoleAuth, (req, res) => {
  const user = (req as any).adminConsoleUser;
  const code = String(req.body?.totpCode || '');
  const ok = enableAdminConsoleTotp(user.adminId, code);
  if (!ok) return res.status(400).json({ error: 'Doğrulama kodu geçersiz' });
  res.json({ ok: true });
});

app.post('/api/admin-panel/change-password', requireAdminConsoleAuth, (req, res) => {
  const schema = z.object({
    currentPasscode: z.string().min(1).max(120),
    newPasscode: z.string().min(8).max(120),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: 'Yeni parola en az 8 karakter olmalıdır.' });
  }
  const user = (req as any).adminConsoleUser;
  const out = changeAdminConsolePassword({
    adminId: user.adminId,
    username: user.username,
    currentPasscode: parsed.data.currentPasscode,
    newPasscode: parsed.data.newPasscode,
  });
  if (!out.ok) return res.status(out.status).json({ error: out.error });
  res.json(out);
});

app.get('/api/admin-panel/licenses', requireAdminConsoleAuth, (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const plan = typeof req.query.plan === 'string' ? req.query.plan : undefined;
  res.json(listAdminLicenses({ search, status, plan }));
});

app.post('/api/admin-panel/licenses/generate', requireAdminConsoleAuth, (req, res) => {
  const schema = z.object({
    count: z.number().int().min(1).max(50).default(1),
    plan: z.enum(['PRO_SINGLE', 'PRO_MULTI', 'ENTERPRISE_22']).default('ENTERPRISE_22'),
    customerName: z.string().max(120).optional(),
    contactPhone: z.string().max(40).optional(),
    contactEmail: z.string().max(120).optional(),
    notes: z.string().max(300).optional(),
    maxActivations: z.number().int().min(1).max(100).default(1),
    expiresInDays: z.number().int().min(1).max(3650).nullable().optional(),
    account: z
      .object({
        username: z.string().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
        fullName: z.string().max(80).optional(),
        password: z.string().min(6).max(120),
        role: z.enum(['admin', 'branch_manager', 'cashier', 'warehouse', 'accounting']).optional(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message || 'Geçersiz lisans üretim parametreleri';
    return res.status(400).json({ error: firstMsg });
  }
  if (parsed.data.account && parsed.data.count > 1) {
    return res.status(400).json({
      error: 'Müşteri hesabı (kullanıcı adı/şifre) aynı anda yalnızca 1 lisans üretirken atanabilir.',
    });
  }

  const db = getDb();
  const generated = generateOfficialLicenses(parsed.data, db);

  if (parsed.data.account && generated.length === 1) {
    const attach = updateAdminLicenseFull(
      generated[0].id,
      {
        customerName: parsed.data.customerName || undefined,
        contactPhone: parsed.data.contactPhone || undefined,
        contactEmail: parsed.data.contactEmail || undefined,
        account: {
          username: parsed.data.account.username,
          fullName: parsed.data.account.fullName || parsed.data.customerName || parsed.data.account.username,
          password: parsed.data.account.password,
          role: parsed.data.account.role || 'admin',
          isActive: true,
        },
      },
      db
    );
    if (!attach.ok) {
      db.prepare('DELETE FROM licenses WHERE id = ?').run(generated[0].id);
      return res.status(attach.statusCode).json({ error: attach.error });
    }
    return res.status(201).json({
      ok: true,
      licenses: generated.map((g) => ({
        ...g,
        username: attach.username || null,
        customerName: parsed.data.customerName || null,
        status: attach.status,
      })),
    });
  }

  res.status(201).json({ ok: true, licenses: generated });
});

app.post('/api/admin-panel/pos-test-session', requireAdminConsoleAuth, (req, res) => {
  const db = getDb();
  seedLicenseCatalogIntoDb(db);
  const now = Date.now();

  let targetUser = db
    .prepare(
      `SELECT u.id, u.username, u.business_id, u.license_id
       FROM users u
       JOIN licenses l ON l.id = u.license_id
       WHERE u.business_id = 'biz-default'
         AND u.is_active = 1
         AND l.status = 'active'
         AND (l.expires_at IS NULL OR l.expires_at > ?)
       ORDER BY CASE WHEN u.role = 'admin' THEN 0 ELSE 1 END, u.created_at ASC
       LIMIT 1`
    )
    .get(now) as { id: string; username: string; business_id: string; license_id: string } | undefined;

  let rawTestKey: string | null = null;

  if (!targetUser) {
    const generated = generateOfficialLicenses(
      {
        count: 1,
        plan: 'ENTERPRISE_22',
        customerName: 'Admin Canlı POS Test Oturumu',
        notes: 'Admin konsolu 1-tık canlı POS test lisansı',
        maxActivations: 5,
        expiresInDays: 30,
      },
      db
    )[0];
    rawTestKey = generated.rawKey;

    const existingTestUser = db
      .prepare("SELECT id, username FROM users WHERE business_id = 'biz-default' AND is_active = 1 ORDER BY created_at ASC LIMIT 1")
      .get() as { id: string; username: string } | undefined;

    const userId = existingTestUser?.id || `usr-admin-test-${now}-${crypto.randomBytes(2).toString('hex')}`;
    const uname = existingTestUser?.username || 'tgpos_admin';

    runInTransaction(() => {
      if (!existingTestUser) {
        const { hash, salt } = hashPassword(crypto.randomBytes(18).toString('hex'));
        db.prepare(
          `INSERT INTO users (
            id, business_id, branch_id, username, full_name, role,
            password_hash, password_salt, license_id, is_active, session_version, created_at, updated_at
          ) VALUES (?, 'biz-default', 'br-main', ?, 'TG POS Yönetici (Test)', 'admin', ?, ?, ?, 1, 1, ?, ?)`
        ).run(userId, uname, hash, salt, generated.id, now, now);
      } else {
        db.prepare('UPDATE users SET license_id = ?, updated_at = ? WHERE id = ?').run(generated.id, now, userId);
      }

      activateLicenseForUser(
        {
          licenseId: generated.id,
          userId,
          username: uname,
          businessId: 'biz-default',
        },
        db
      );
    });

    targetUser = {
      id: userId,
      username: uname,
      business_id: 'biz-default',
      license_id: generated.id,
    };
  }

  const authUser = loadAuthUserById(targetUser.id);
  if (!authUser) {
    return res.status(500).json({ error: 'Test POS kullanıcı oturumu yüklenemedi.' });
  }

  const token = signSessionToken({
    userId: authUser.id,
    businessId: authUser.businessId,
    tenantId: authUser.businessId,
    licenseId: targetUser.license_id,
    role: authUser.role,
    sessionVersion: authUser.sessionVersion,
    exp: now + 1000 * 60 * 60 * 24 * 7,
  });

  writeAuditLog({
    businessId: authUser.businessId,
    userId: authUser.id,
    username: authUser.username,
    action: 'ADMIN_CONSOLE_TEST_POS_SESSION',
    entityType: 'license',
    entityId: targetUser.license_id,
    details: { issuedByAdmin: true },
    ipAddress: req.ip,
  });

  return res.json({
    ok: true,
    token,
    user: authUser,
    tenantId: authUser.businessId,
    rawLicenseKey: rawTestKey,
    license: getLicenseOverview(
      { userId: authUser.id, businessId: authUser.businessId, licenseId: targetUser.license_id },
      db
    ),
  });
});

app.post('/api/admin-panel/pos-test-register', requireAdminConsoleAuth, (req, res) => {
  const schema = z.object({
    username: z
      .string()
      .min(3, 'Kullanıcı adı en az 3 karakter olmalıdır.')
      .max(40)
      .regex(/^[a-zA-Z0-9._-]+$/, 'Kullanıcı adı yalnızca harf, rakam ve . _ - içerebilir.'),
    fullName: z.string().min(2).max(80).optional(),
    password: z.string().min(6, 'Şifre güvenlik gereği en az 6 karakter olmalıdır.').max(120),
    licenseKey: z.string().optional(),
    businessName: z.string().max(120).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz kayıt verisi.' });
  }

  const db = getDb();
  seedLicenseCatalogIntoDb(db);
  const uname = parsed.data.username.trim().toLowerCase();
  const now = Date.now();

  let licenseRecord = parsed.data.licenseKey ? findLicenseByRawKey(parsed.data.licenseKey, db) : null;
  if (!licenseRecord || licenseRecord.status === 'revoked' || licenseRecord.status === 'suspended') {
    const generated = generateOfficialLicenses(
      {
        count: 1,
        plan: 'ENTERPRISE_22',
        customerName: parsed.data.businessName?.trim() || 'Admin POS Test Oturumu',
        notes: 'Admin konsolu POS test kaydı ile otomatik tanımlandı',
        maxActivations: 5,
        expiresInDays: 30,
      },
      db
    )[0];
    licenseRecord = findLicenseById(generated.id, db);
  }

  if (!licenseRecord) {
    return res.status(500).json({ error: 'Test lisansı hazırlanamadı.' });
  }

  const { hash, salt } = hashPassword(parsed.data.password);
  const existingUser = db.prepare('SELECT id FROM users WHERE username = ?').get(uname) as { id: string } | undefined;
  const userId = existingUser?.id || `usr-lic-${now}-${crypto.randomBytes(2).toString('hex')}`;
  const fullName = parsed.data.fullName?.trim() || parsed.data.businessName?.trim() || uname;

  runInTransaction(() => {
    if (existingUser) {
      db.prepare(
        `UPDATE users
         SET full_name = ?, password_hash = ?, password_salt = ?, license_id = ?, is_active = 1, updated_at = ?
         WHERE id = ?`
      ).run(fullName, hash, salt, licenseRecord!.id, now, userId);
    } else {
      db.prepare(
        `INSERT INTO users (
          id, business_id, branch_id, username, full_name, role,
          password_hash, password_salt, license_id, is_active, session_version, created_at, updated_at
        ) VALUES (?, 'biz-default', 'br-main', ?, ?, 'admin', ?, ?, ?, 1, 1, ?, ?)`
      ).run(userId, uname, fullName, hash, salt, licenseRecord!.id, now, now);
    }

    activateLicenseForUser(
      {
        licenseId: licenseRecord!.id,
        userId,
        username: uname,
        businessId: 'biz-default',
      },
      db
    );

    if (parsed.data.businessName?.trim()) {
      db.prepare('UPDATE businesses SET name = ?, updated_at = ? WHERE id = ?').run(
        parsed.data.businessName.trim(),
        now,
        'biz-default'
      );
    }
  });

  const authUser = loadAuthUserById(userId)!;
  const token = signSessionToken({
    userId: authUser.id,
    businessId: authUser.businessId,
    tenantId: authUser.businessId,
    licenseId: licenseRecord.id,
    role: authUser.role,
    sessionVersion: authUser.sessionVersion,
    exp: now + 1000 * 60 * 60 * 24 * 7,
  });

  return res.status(201).json({
    ok: true,
    token,
    user: authUser,
    tenantId: authUser.businessId,
    license: getLicenseOverview({ userId: authUser.id, businessId: authUser.businessId, licenseId: licenseRecord.id }, db),
  });
});

app.patch('/api/admin-panel/licenses/:id', requireAdminConsoleAuth, (req, res) => {
  const schema = z.object({
    status: z.enum(['available', 'active', 'suspended', 'revoked']).optional(),
    plan: z.enum(['PRO_SINGLE', 'PRO_MULTI', 'ENTERPRISE_22']).optional(),
    customerName: z.string().max(120).nullable().optional(),
    contactPhone: z.string().max(40).nullable().optional(),
    contactEmail: z.string().max(120).nullable().optional(),
    notes: z.string().max(300).nullable().optional(),
    maxActivations: z.number().int().min(1).max(100).optional(),
    expiresAt: z.number().nullable().optional(),
    suspendedReason: z.string().max(240).nullable().optional(),
    account: z
      .object({
        username: z.string().max(40).optional(),
        fullName: z.string().max(80).optional(),
        password: z.string().max(120).optional(),
        businessName: z.string().max(120).optional(),
        role: z.enum(['admin', 'branch_manager', 'cashier', 'warehouse', 'accounting']).optional(),
        isActive: z.boolean().optional(),
        unlockAccount: z.boolean().optional(),
      })
      .optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) {
    const firstMsg = parsed.error.issues[0]?.message || 'Geçersiz güncelleme verisi';
    return res.status(400).json({ error: firstMsg });
  }
  const result = updateAdminLicenseFull(String(req.params.id || ''), parsed.data);
  if (!result.ok) {
    return res.status(result.statusCode).json({ error: result.error });
  }
  res.json({
    ok: true,
    userId: result.userId || null,
    username: result.username || null,
    status: result.status,
  });
});

app.delete('/api/admin-panel/licenses/:id/bindings/:bindingId', requireAdminConsoleAuth, (req, res) => {
  const ok = unbindLicenseDevice({ licenseId: String(req.params.id || ''), bindingId: String(req.params.bindingId || '') });
  res.json({ ok });
});

app.post('/api/admin-panel/licenses/:id/reset-bindings', requireAdminConsoleAuth, (req, res) => {
  const ok = unbindLicenseDevice({ licenseId: String(req.params.id || '') });
  res.json({ ok });
});

// Admin Console Remote Support & Customer Repair endpoints
app.get('/api/admin-panel/remote-sessions', requireAdminConsoleAuth, (_req, res) => {
  res.json(listActiveAdminRemoteSessions());
});

app.get('/api/admin-panel/remote-sessions/:sessionCode', requireAdminConsoleAuth, async (req, res) => {
  const detail = await getAdminRemoteSessionDetail(String(req.params.sessionCode || ''));
  if (!detail) {
    return res.status(404).json({ error: 'Aktif destek oturumu bulunamadı veya süresi dolmuş.' });
  }
  res.json(detail);
});

app.post('/api/admin-panel/remote-sessions/:sessionCode/command', requireAdminConsoleAuth, async (req, res) => {
  const schema = z.object({
    commandType: z.enum([
      'run_db_integrity_check',
      'create_safety_backup',
      'reset_stuck_jobs_and_scales',
      'clear_login_lockouts',
      'update_feature_flags',
      'check_software_update',
      'send_support_notice',
      'diagnose_and_reset_hardware',
      'update_sector_config',
      'sync_catalog_and_prices',
      'trigger_remote_update',
    ]),
    payload: z.record(z.string(), z.any()).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz uzaktan onarım komutu' });

  const adminUser = (req as any).adminConsoleUser?.username || 'admin';
  const out = await dispatchAdminRemoteCommand({
    sessionCode: String(req.params.sessionCode || ''),
    commandType: parsed.data.commandType,
    payload: parsed.data.payload,
    issuedBy: adminUser,
  });
  if (!out.ok) return res.status(out.status).json({ error: out.error });
  res.json(out);
});

app.post('/api/admin-panel/remote-sessions/:sessionCode/revoke', requireAdminConsoleAuth, (req, res) => {
  revokeRemoteAgentNode(String(req.params.sessionCode || ''));
  res.json({ ok: true });
});

app.get('/api/admin-panel/system-overview', requireAdminConsoleAuth, (_req, res) => {
  const db = getDb();
  const now = Date.now();
  const integrityRow = db.prepare('PRAGMA integrity_check').get() as Record<string, any> | undefined;
  const integrity = String(integrityRow ? Object.values(integrityRow)[0] : 'unknown');

  const safeCount = (sql: string, ...params: any[]) => {
    try {
      const r = db.prepare(sql).get(...params) as { c?: number } | undefined;
      return Number(r?.c || 0);
    } catch {
      return 0;
    }
  };

  let sectorBreakdown: Array<{ sectorKey: string; productCount: number }> = [];
  try {
    const rows = db
      .prepare(
        `SELECT COALESCE(NULLIF(TRIM(sector_key), ''), 'market') AS sector_key, COUNT(*) AS cnt
         FROM products WHERE status = 'active'
         GROUP BY sector_key ORDER BY cnt DESC`
      )
      .all() as Array<{ sector_key: string; cnt: number }>;
    sectorBreakdown = rows.map((r) => ({
      sectorKey: String(r.sector_key),
      productCount: Number(r.cnt || 0),
    }));
  } catch {
    sectorBreakdown = [];
  }

  let businessesList: Array<{ id: string; name: string; primarySector: string; productsCount: number; salesCount: number }> = [];
  try {
    const bizRows = db
      .prepare(
        `SELECT b.id, b.name, COALESCE(bp.primary_sector, 'market') AS primary_sector
         FROM businesses b
         LEFT JOIN business_profiles bp ON bp.business_id = b.id
         ORDER BY b.created_at ASC LIMIT 50`
      )
      .all() as Array<{ id: string; name: string; primary_sector: string }>;
    businessesList = bizRows.map((b) => ({
      id: String(b.id),
      name: String(b.name),
      primarySector: String(b.primary_sector || 'market'),
      productsCount: safeCount("SELECT COUNT(*) as c FROM products WHERE business_id = ? AND status = 'active'", b.id),
      salesCount: safeCount('SELECT COUNT(*) as c FROM sales WHERE business_id = ?', b.id),
    }));
  } catch {
    businessesList = [];
  }

  const updateInfo = getUpdateStatus();
  let isolatedTenantsCount = 0;
  try {
    isolatedTenantsCount = listRegisteredTenants().filter((t) => t.tenantId !== 'biz-default').length;
  } catch {
    isolatedTenantsCount = 0;
  }

  res.json({
    checkedAt: now,
    appVersion: getInstalledAppVersion(),
    dbPath: getDbPath(),
    integrity,
    healthy: integrity.toLowerCase() === 'ok',
    counts: {
      products: safeCount("SELECT COUNT(*) as c FROM products WHERE status = 'active'"),
      categories: safeCount('SELECT COUNT(*) as c FROM product_categories'),
      sales: safeCount('SELECT COUNT(*) as c FROM sales'),
      customers: safeCount('SELECT COUNT(*) as c FROM customers'),
      users: safeCount('SELECT COUNT(*) as c FROM users WHERE is_active = 1'),
      lockedUsers: safeCount('SELECT COUNT(*) as c FROM users WHERE locked_until IS NOT NULL AND locked_until > ?', now),
      licenses: safeCount('SELECT COUNT(*) as c FROM licenses'),
      hardwareDevices: safeCount('SELECT COUNT(*) as c FROM hardware_devices'),
      scaleProfiles: safeCount('SELECT COUNT(*) as c FROM scale_plu_profiles'),
      scaleErrors: safeCount("SELECT COUNT(*) as c FROM scale_plu_profiles WHERE last_status = 'error' OR last_error IS NOT NULL"),
      stuckScraperJobs: safeCount("SELECT COUNT(*) as c FROM scraper_jobs WHERE status = 'running'"),
      isolatedTenants: isolatedTenantsCount,
    },
    sectorBreakdown,
    businesses: businessesList,
    update: {
      currentVersion: updateInfo.currentVersion,
      status: updateInfo.status,
      channel: updateInfo.channel,
      lastCheckedAt: updateInfo.lastCheckedAt,
      latestVersion: updateInfo.availableUpdate?.version || null,
      updateAvailable: Boolean(updateInfo.availableUpdate && updateInfo.status === 'update_available'),
      lastError: updateInfo.lastError ? String(updateInfo.lastError).replace(/github/gi, 'Güncelleme sunucusu') : null,
    },
  });
});

app.post('/api/admin-panel/system-action', requireAdminConsoleAuth, async (req, res) => {
  const schema = z.object({
    action: z.enum([
      'integrity_check',
      'create_backup',
      'check_updates',
      'unlock_all_users',
      'reset_stuck_jobs',
      'reset_hardware_states',
    ]),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz sistem işlemi.' });

  const db = getDb();
  const now = Date.now();
  const adminUser = (req as any).adminConsoleUser?.username || 'admin';

  try {
    let result: Record<string, any> = {};
    switch (parsed.data.action) {
      case 'integrity_check': {
        const row = db.prepare('PRAGMA integrity_check').get() as Record<string, any> | undefined;
        const val = String(row ? Object.values(row)[0] : 'unknown');
        result = { integrity: val, healthy: val.toLowerCase() === 'ok', message: `SQLite bütünlük sonucu: ${val}` };
        break;
      }
      case 'create_backup': {
        const b = createEncryptedDatabaseBackup('admin-panel', getActiveTenantId());
        result = { filename: b.filename, sizeBytes: b.sizeBytes, message: `Şifreli güvenlik yedeği alındı: ${b.filename}` };
        break;
      }
      case 'check_updates': {
        const upd = await checkForUpdates();
        result = {
          status: upd.status,
          currentVersion: upd.currentVersion,
          latestVersion: upd.availableUpdate?.version || upd.currentVersion,
          updateAvailable: Boolean(upd.availableUpdate),
          message: upd.availableUpdate
            ? `Yeni sürüm bulundu: v ${upd.availableUpdate.version}`
            : `Sistem güncel (v ${upd.currentVersion}).`,
        };
        break;
      }
      case 'unlock_all_users': {
        const r = db.prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = ?').run(now);
        result = { unlocked: Number(r.changes || 0), message: `${Number(r.changes || 0)} kullanıcı kilidi sıfırlandı.` };
        break;
      }
      case 'reset_stuck_jobs': {
        const r = db
          .prepare("UPDATE scraper_jobs SET status = 'failed', finished_at = ? WHERE status = 'running'")
          .run(now);
        result = { resetJobs: Number(r.changes || 0), message: `${Number(r.changes || 0)} takılan işlem temizlendi.` };
        break;
      }
      case 'reset_hardware_states': {
        const h = db.prepare("UPDATE hardware_devices SET connection_status = 'driver_ready', updated_at = ?").run(now);
        const s = db
          .prepare("UPDATE scale_plu_profiles SET last_status = 'idle', last_error = NULL, updated_at = ?")
          .run(now);
        result = {
          resetDevices: Number(h.changes || 0),
          resetScales: Number(s.changes || 0),
          message: `Donanım (${Number(h.changes || 0)}) ve terazi (${Number(s.changes || 0)}) durumları sıfırlandı.`,
        };
        break;
      }
    }

    writeAuditLog({
      businessId: 'biz-default',
      username: adminUser,
      action: `ADMIN_SYSTEM_ACTION_${parsed.data.action.toUpperCase()}`,
      entityType: 'system',
      details: result,
    });

    res.json({ ok: true, action: parsed.data.action, ...result });
  } catch (err: any) {
    res.status(500).json({ error: err?.message || 'Sistem işlemi tamamlanamadı.' });
  }
});

function verifyRemoteAgentHeaders(req: Request): { ok: true; agentToken: string } | { ok: false; status: number; error: string } {
  const configuredSharedKey = process.env.TG_POS_REMOTE_AGENT_KEY?.trim();
  if (configuredSharedKey) {
    const providedKey = String(req.headers['x-tg-agent-key'] || '').trim();
    const a = Buffer.from(providedKey);
    const b = Buffer.from(configuredSharedKey);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { ok: false, status: 401, error: 'Geçersiz veya eksik ajan paylaşım anahtarı.' };
    }
  }
  const agentToken = String(req.headers['x-tg-agent-token'] || '').trim();
  if (agentToken.length < 24) {
    return { ok: false, status: 401, error: 'Uzak ajan oturum belirteci gerekli.' };
  }
  return { ok: true, agentToken };
}

// Outbound Customer Terminal Remote Sync Endpoints (Cross-machine Windows/macOS/Linux)
app.post('/api/remote-agent/sync', (req, res) => {
  const auth = verifyRemoteAgentHeaders(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const schema = z.object({
    sessionCode: z.string().regex(/^TG-SUP-[A-Z0-9_-]{4,32}$/i),
    businessId: z.string().min(1).max(80),
    licenseKeyHint: z.string().max(80).optional(),
    customerName: z.string().max(120).optional(),
    businessName: z.string().max(120).optional(),
    machineFingerprint: z.string().max(128).optional(),
    osPlatform: z.string().max(40).optional(),
    osArch: z.string().max(32).optional(),
    distroName: z.string().max(120).optional(),
    appVersion: z.string().max(40).optional(),
    runtimeStrategy: z.string().max(60).optional(),
    scope: z.enum(['read_diagnostics', 'full_assisted']).default('read_diagnostics'),
    expiresAt: z.number().finite().positive(),
    diagnostics: z.record(z.string(), z.any()),
    completedCommands: z
      .array(
        z.object({
          id: z.string().min(1).max(80),
          status: z.enum(['completed', 'failed', 'rejected']),
          result: z.any().optional(),
          error: z.string().max(400).optional(),
        })
      )
      .optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ error: 'Geçersiz uzak ajan paketi' });

  const now = Date.now();
  if (parsed.data.expiresAt <= now || parsed.data.expiresAt > now + 24 * 60 * 60_000) {
    return res.status(400).json({ error: 'Geçersiz oturum bitiş süresi.' });
  }

  const normalizedCode = parsed.data.sessionCode.trim().toUpperCase();
  const db = getDb();
  const existing = db
    .prepare('SELECT status, agent_token_hash FROM remote_support_nodes WHERE session_code = ?')
    .get(normalizedCode) as { status: string; agent_token_hash: string | null } | undefined;
  if (existing?.status === 'revoked') {
    return res.status(403).json({ revoked: true, error: 'Destek oturumu sonlandırılmış.' });
  }
  if (existing) {
    if (!verifyRemoteAgentToken(auth.agentToken, existing.agent_token_hash)) {
      return res.status(403).json({ error: 'Uzak ajan oturum belirteci uyuşmuyor.' });
    }
  } else {
    const localSess = db
      .prepare('SELECT agent_token_hash FROM remote_support_sessions WHERE session_code = ?')
      .get(normalizedCode) as { agent_token_hash: string | null } | undefined;
    if (localSess?.agent_token_hash && !verifyRemoteAgentToken(auth.agentToken, localSess.agent_token_hash)) {
      return res.status(403).json({ error: 'Uzak ajan oturum belirteci uyuşmuyor.' });
    }
  }

  const out = upsertRemoteAgentNode({ ...parsed.data, agentToken: auth.agentToken });
  res.json(out);
});

app.post('/api/remote-agent/revoke', (req, res) => {
  const auth = verifyRemoteAgentHeaders(req);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const code = String(req.body?.sessionCode || '').trim().toUpperCase();
  if (!/^TG-SUP-[A-Z0-9_-]{4,32}$/.test(code)) {
    return res.status(400).json({ error: 'Geçerli bir destek kodu gerekli' });
  }

  const db = getDb();
  const node = db
    .prepare('SELECT agent_token_hash FROM remote_support_nodes WHERE session_code = ?')
    .get(code) as { agent_token_hash: string | null } | undefined;
  const sess = db
    .prepare('SELECT agent_token_hash FROM remote_support_sessions WHERE session_code = ?')
    .get(code) as { agent_token_hash: string | null } | undefined;

  if (!node && !sess) {
    return res.status(404).json({ error: 'Destek oturumu bulunamadı.' });
  }

  const expectedHash = node?.agent_token_hash ?? sess?.agent_token_hash;
  if (!verifyRemoteAgentToken(auth.agentToken, expectedHash)) {
    return res.status(403).json({ error: 'Destek oturumunu sonlandırma yetkisi doğrulanamadı.' });
  }

  revokeRemoteAgentNode(code, db);
  res.json({ ok: true });
});

// Public cross-platform desktop/mobile license validator
app.post('/api/licenses/validate', (req, res) => {
  const schema = z.object({
    licenseKey: z.string().min(10).max(80),
    machineFingerprint: z.string().max(128).optional(),
    deviceName: z.string().max(80).optional(),
    osPlatform: z.string().max(32).optional(),
    osArch: z.string().max(24).optional(),
  });
  const parsed = schema.safeParse(req.body || {});
  if (!parsed.success) return res.status(400).json({ valid: false, error: 'Lisans anahtarı formatı geçersiz' });

  const result = validateLicenseCrossPlatform(parsed.data);
  if (!result.valid) {
    return res.status(result.statusCode).json({ valid: false, error: result.error });
  }
  res.json(result);
});

// ============================================================================
// 9. VITE DEV MIDDLEWARE / PRODUCTION STATIC MOUNT & SANITIZED ERROR HANDLER
// ============================================================================
async function startServer() {
  if (process.env.TG_POS_DATA_DIR) {
    const userAssetsDir = path.resolve(process.env.TG_POS_DATA_DIR, 'assets');
    const uploadsDir = path.join(userAssetsDir, 'uploads');
    const scrapedDir = path.join(userAssetsDir, 'scraped');
    if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
    if (!fs.existsSync(scrapedDir)) fs.mkdirSync(scrapedDir, { recursive: true });
    app.use('/assets/uploads', express.static(uploadsDir));
    app.use('/assets/scraped', express.static(scrapedDir));
  }

  const httpServer = http.createServer(app);
  let viteServer: { close: () => Promise<void>; middlewares: express.RequestHandler } | null = null;

  if (NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        ws: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        ...(process.env.DISABLE_HMR === 'true' ? { hmr: false } : {}),
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const appRoot = process.env.TG_POS_APP_ROOT ? path.resolve(process.env.TG_POS_APP_ROOT) : process.cwd();
    const distDir = path.resolve(appRoot, 'dist');
    const publicAssetsDir = path.resolve(appRoot, 'public', 'assets');
    if (fs.existsSync(publicAssetsDir)) {
      app.use('/assets', express.static(publicAssetsDir));
    }
    if (fs.existsSync(distDir)) {
      const distAssetsDir = path.join(distDir, 'assets');
      if (fs.existsSync(distAssetsDir)) {
        app.use('/r/assets', express.static(distAssetsDir));
      }
      app.use(express.static(distDir));
      app.use((req: Request, res: Response, next: NextFunction) => {
        if (req.method !== 'GET' || req.path.startsWith('/api/')) {
          return next();
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[TG-POS ERROR]', redactSensitiveData({ message: err?.message, code: err?.code }));
    if (res.headersSent) return;
    res.status(500).json({ error: 'İşlem sırasında beklenmeyen bir sunucu hatası oluştu.' });
  });

  startRemoteSupportAgentPoller();

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceTimer = setTimeout(() => process.exit(0), 2500);
    forceTimer.unref?.();
    Promise.resolve()
      .then(() => (viteServer ? viteServer.close().catch(() => {}) : undefined))
      .then(
        () =>
          new Promise<void>((resolve) => {
            httpServer.close(() => resolve());
          })
      )
      .finally(() => {
        closeDb();
        process.exit(0);
      });
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    console.error('[TG-POS SERVER ERROR]', { code: err?.code, message: err?.message, port: PORT });
    closeDb();
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`TG POS Ultra-Smart Platform running on http://0.0.0.0:${PORT} (${NODE_ENV})`);
    prewarmCoreAssistantVoices();
  });
}

if (process.env.TG_POS_SKIP_LISTEN !== '1') {
  startServer().catch((err) => {
    console.error('[TG-POS STARTUP ERROR]', redactSensitiveData({ message: err?.message, code: err?.code }));
    closeDb();
    process.exit(1);
  });
}
