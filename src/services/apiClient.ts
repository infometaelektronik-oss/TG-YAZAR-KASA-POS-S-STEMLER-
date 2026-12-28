import { AuthUser, LicenseStatusSummary } from '../types/pos';

// Auth session token strictly kept in JS memory (never written to localStorage/sessionStorage)
let inMemoryToken: string | null = null;
let inMemoryUser: AuthUser | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

const API_BASE_STORAGE_KEY = 'tg_pos_api_base_url';

export function isNativeClient(): boolean {
  if (typeof window === 'undefined') return false;
  const proto = window.location?.protocol || '';
  if (proto === 'capacitor:' || proto === 'ionic:') return true;
  const cap = (window as any).Capacitor;
  if (cap && typeof cap.isNativePlatform === 'function') {
    try {
      return Boolean(cap.isNativePlatform());
    } catch {
      return false;
    }
  }
  return false;
}

export function normalizeApiBaseUrl(raw: string): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Geçerli bir sunucu adresi girin (örn: https://sunucu-adresiniz.com veya http://192.168.1.10:3000).');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Sunucu adresi yalnızca http:// veya https:// ile başlayabilir.');
  }
  return parsed.origin;
}

export function getApiBaseUrl(): string {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(API_BASE_STORAGE_KEY);
      if (saved && saved.trim()) {
        return normalizeApiBaseUrl(saved);
      }
    }
  } catch {
    // ignore storage/invalid URL
  }
  try {
    const envBase = (import.meta as any)?.env?.VITE_API_BASE_URL;
    if (typeof envBase === 'string' && envBase.trim()) {
      return normalizeApiBaseUrl(envBase);
    }
  } catch {
    // ignore invalid env URL
  }
  return '';
}

export function setApiBaseUrl(raw: string): string {
  const normalized = normalizeApiBaseUrl(raw);
  if (typeof localStorage !== 'undefined') {
    if (normalized) {
      localStorage.setItem(API_BASE_STORAGE_KEY, normalized);
    } else {
      localStorage.removeItem(API_BASE_STORAGE_KEY);
    }
  }
  return normalized;
}

export function clearApiBaseUrl(): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(API_BASE_STORAGE_KEY);
  }
}

export function resolveApiUrl(input: string): string {
  if (!input.startsWith('/')) return input;
  const base = getApiBaseUrl();
  if (!base) return input;
  return `${base}${input}`;
}

export async function testServerConnection(rawUrl?: string): Promise<{ ok: boolean; url: string; latencyMs: number }> {
  const targetBase = rawUrl !== undefined ? normalizeApiBaseUrl(rawUrl) : getApiBaseUrl();
  const healthUrl = targetBase ? `${targetBase}/api/health` : '/api/health';
  const started = Date.now();
  const resp = await fetch(healthUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    credentials: targetBase ? 'omit' : 'same-origin',
  });
  if (!resp.ok) {
    throw new Error(`Sunucu yanıt verdi ancak hata döndü (HTTP ${resp.status}).`);
  }
  return { ok: true, url: targetBase, latencyMs: Math.max(1, Date.now() - started) };
}

export function setAuthSession(token: string | null, user: AuthUser | null): void {
  inMemoryToken = token;
  inMemoryUser = user;
}

export function clearAuthSession(): void {
  inMemoryToken = null;
  inMemoryUser = null;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function getCurrentAuthUser(): AuthUser | null {
  return inMemoryUser;
}

export function registerUnauthorizedHandler(cb: (() => void) | null): void {
  onUnauthorizedCallback = cb;
}

export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const resolvedUrl = resolveApiUrl(input);
  let isCrossOrigin = false;
  try {
    if (typeof window !== 'undefined' && /^https?:/i.test(resolvedUrl)) {
      isCrossOrigin = new URL(resolvedUrl).origin !== window.location.origin;
    }
  } catch {
    isCrossOrigin = false;
  }

  const timeoutSignal =
    !init.signal && typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).timeout === 'function'
      ? (AbortSignal as any).timeout(30000)
      : undefined;

  let response: Response;
  try {
    response = await fetch(resolvedUrl, {
      credentials: isCrossOrigin ? 'omit' : 'same-origin',
      ...init,
      headers,
      ...(timeoutSignal ? { signal: timeoutSignal } : {}),
    });
  } catch (netErr: any) {
    const base = getApiBaseUrl();
    if (isNativeClient() && !base) {
      throw new Error(
        'Merkezi lisans sunucu adresi henüz ayarlanmamış. "Sunucu Bağlantısı" bölümünden sunucu adresinizi (https://... veya http://...) girin.'
      );
    }
    throw new Error(
      base
        ? `Merkezi sunucuya bağlanılamadı (${base}). İnternet bağlantınızı ve sunucu adresini kontrol edin.`
        : netErr?.message || 'Sunucuya bağlanılamadı.'
    );
  }

  if (response.status === 401 && inMemoryToken) {
    // Token invalidated or expired
    clearAuthSession();
    onUnauthorizedCallback?.();
  }

  return response;
}

export async function apiJson<T = any>(input: string, init: RequestInit = {}): Promise<T> {
  const resp = await apiFetch(input, init);
  const rawText = await resp.text().catch(() => '');
  let data: any = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = {};
    }
  }
  if (!resp.ok) {
    if (resp.status === 401 || (resp.status === 403 && data?.licenseRequired)) {
      if (inMemoryToken) {
        clearAuthSession();
      }
      onUnauthorizedCallback?.();
    }
    const fallbackMsg =
      resp.status === 403 && !data?.error
        ? 'Sunucu veya önizleme proxy erişimi reddetti (403). Sayfayı yenileyip yeniden giriş yapın veya Yönetici Konsolu\'ndan "Test Kasasına Direkt Gir" butonunu kullanın.'
        : `Sunucu hatası (${resp.status})`;
    const err = new Error(data?.error || fallbackMsg);
    (err as any).status = resp.status;
    throw err;
  }
  return data as T;
}

export async function getLicenseStatus(): Promise<LicenseStatusSummary> {
  return apiJson('/api/license/status');
}

export async function registerWithLicense(payload: {
  username: string;
  fullName?: string;
  password: string;
  licenseKey: string;
  businessName?: string;
  primarySector?: string;
}): Promise<{
  ok: boolean;
  token: string;
  user: AuthUser;
  tenantId: string;
  license: LicenseStatusSummary;
}> {
  return apiJson('/api/license/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function loginWithLicense(payload: {
  username: string;
  password: string;
  licenseKey: string;
  tenantId?: string;
  totpCode?: string;
}): Promise<{
  ok?: boolean;
  mfaRequired?: boolean;
  tenantId?: string;
  message?: string;
  token?: string;
  user?: AuthUser;
  license?: LicenseStatusSummary;
}> {
  return apiJson('/api/license/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function verifyLicense(): Promise<{ ok: boolean; license: LicenseStatusSummary }> {
  return apiJson('/api/license/verify', { method: 'POST' });
}

export async function getLicenseAudit(): Promise<{ licenses: any[]; events: any[] }> {
  return apiJson('/api/license/audit');
}

export async function loginWithCredentials(payload: {
  username: string;
  password: string;
  licenseKey: string;
  tenantId?: string;
  totpCode?: string;
}): Promise<{
  mfaRequired?: boolean;
  message?: string;
  token?: string;
  user?: AuthUser;
  license?: LicenseStatusSummary;
}> {
  return apiJson('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function registerIsolatedTenant(payload: {
  businessName: string;
  primarySector: string;
  secondarySectors?: string[];
  hybridMode?: boolean;
  theme?: 'dark' | 'light' | 'navy';
  taxNumber?: string;
  phone?: string;
  address?: string;
  setupAnswers?: Record<string, any>;
  seedStarterCatalog?: boolean;
  adminUsername: string;
  adminFullName: string;
  password: string;
  licenseKey: string;
}): Promise<{
  tenantId: string;
  licenseKey: string;
  token: string;
  user: AuthUser;
  profile: any;
}> {
  return apiJson('/api/tenants/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function logoutSession(): Promise<void> {
  try {
    if (inMemoryToken) {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    }
  } finally {
    clearAuthSession();
  }
}

export async function logoutAllDevices(): Promise<void> {
  try {
    await apiJson('/api/auth/logout-all', { method: 'POST' });
  } finally {
    clearAuthSession();
  }
}

export async function setupMfa(): Promise<{ ok?: boolean; secret: string; otpAuthUri: string }> {
  return apiJson('/api/auth/mfa/setup', { method: 'POST' });
}

export async function enableMfa(code: string): Promise<{ ok: boolean; mfaEnabled: boolean }> {
  return apiJson('/api/auth/mfa/enable', {
    method: 'POST',
    body: JSON.stringify({ code }),
  });
}

export async function disableMfa(
  password: string,
  code: string
): Promise<{ ok: boolean; mfaEnabled: boolean }> {
  return apiJson('/api/auth/mfa/disable', {
    method: 'POST',
    body: JSON.stringify({ password, code }),
  });
}

export async function createEncryptedBackup(): Promise<{ ok: boolean; backup: any }> {
  return apiJson('/api/backups/create-encrypted', { method: 'POST' });
}

export async function getSecurityOverview(): Promise<any> {
  return apiJson('/api/security/overview');
}

export async function verifyAuditChain(): Promise<{
  intact: boolean;
  checkedCount: number;
  brokenEntryId?: string;
}> {
  return apiJson('/api/security/audit-verify', { method: 'POST' });
}

export async function exportKvkkCustomer(customerId: string): Promise<any> {
  return apiJson(`/api/security/kvkk/export/${encodeURIComponent(customerId)}`);
}

export async function anonymizeKvkkCustomer(customerId: string): Promise<any> {
  return apiJson(`/api/security/kvkk/anonymize/${encodeURIComponent(customerId)}`, {
    method: 'POST',
  });
}

// Şifresiz yerel kasa oturumu devre dışı bırakılmıştır; lisans + kimlik doğrulaması zorunludur.

export async function setLocalPasswordLock(requireLoginOnStartup: boolean): Promise<{
  ok: boolean;
  requireLoginOnStartup: boolean;
}> {
  return apiJson('/api/security/local-lock', {
    method: 'PUT',
    body: JSON.stringify({ requireLoginOnStartup }),
  });
}

export async function getDesktopDiagnostics(clientScreen?: {
  screenWidth?: number;
  screenHeight?: number;
  width?: number;
  height?: number;
  devicePixelRatio?: number;
  webglSupported?: boolean;
}): Promise<any> {
  return apiJson('/api/system/diagnostics', {
    method: 'POST',
    body: JSON.stringify({
      screenWidth: clientScreen?.screenWidth ?? clientScreen?.width,
      screenHeight: clientScreen?.screenHeight ?? clientScreen?.height,
      devicePixelRatio: clientScreen?.devicePixelRatio,
    }),
  });
}

export interface BarcodeLookupResponse {
  found: boolean;
  barcode: string;
  validFormat: boolean;
  format: string;
  source: 'local_db' | 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts' | 'not_found';
  sourceLabel: string;
  existingProductId?: string;
  name?: string;
  brand?: string;
  model?: string;
  category?: string;
  description?: string;
  quantityLabel?: string;
  unit?: string;
  price?: number;
  vatRate?: number;
  imageUrl?: string;
  message?: string;
}

export async function lookupProductByBarcodeApi(
  barcode: string,
  allowExternal = true
): Promise<BarcodeLookupResponse> {
  const clean = encodeURIComponent(barcode.trim());
  const qs = allowExternal ? '' : '?external=0';
  return apiJson<BarcodeLookupResponse>(`/api/products/barcode-lookup/${clean}${qs}`);
}

export async function getUpdateStatus(): Promise<any> {
  return apiJson('/api/updates/status');
}

export async function checkForUpdates(manifestUrl?: string): Promise<any> {
  return apiJson('/api/updates/check', {
    method: 'POST',
    body: JSON.stringify({ manifestUrl }),
  });
}

export async function setUpdateChannel(channel: 'STABLE' | 'BETA' | 'DEVELOPER', customManifestUrl?: string): Promise<any> {
  return apiJson('/api/updates/channel', {
    method: 'PUT',
    body: JSON.stringify({ channel, customManifestUrl }),
  });
}

export async function prepareUpdate(manifestUrl?: string, artifactUrl?: string): Promise<any> {
  return apiJson('/api/updates/prepare', {
    method: 'POST',
    body: JSON.stringify({ manifestUrl, artifactUrl }),
  });
}

export async function runAppRepair(): Promise<any> {
  return apiJson('/api/updates/repair', {
    method: 'POST',
  });
}

export async function rollbackUpdate(reason?: string): Promise<any> {
  return apiJson('/api/updates/rollback', {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function runCleanReinstall(
  confirmed: boolean,
  confirmationText: string,
  preserveCustomerDatabase = true
): Promise<any> {
  return apiJson('/api/updates/clean-reinstall', {
    method: 'POST',
    body: JSON.stringify({ confirmed, confirmationText, preserveCustomerDatabase }),
  });
}

export async function getUpdateHistory(): Promise<any> {
  return apiJson('/api/updates/history');
}

export interface InventorySyncStatus {
  totalProducts: number;
  stockCardCount: number;
  scrapedCount: number;
  manualCount: number;
  scrapedPriceMatchCount: number;
  lastProductUpdatedAt: number;
  lastScanAt: number;
  activeSourcesCount: number;
  runningJobs: number;
  autoPriceSyncEnabled: boolean;
  scheduledScanIntervalMin: number;
  anomalyCounts: {
    zeroPrice: number;
    negativeStock: number;
    zeroStock: number;
    outlierPrice: number;
    priceDiff: number;
  };
}

export async function getInventorySyncStatusApi(): Promise<InventorySyncStatus> {
  return apiJson<InventorySyncStatus>('/api/inventory/sync-status');
}

export async function triggerAutonomousScanApi(options?: {
  sourceId?: string;
  triggerType?: 'manual' | 'scheduled' | 'price_sync';
  waitForCompletion?: boolean;
}): Promise<{ ok: boolean; jobIds: string[] }> {
  return apiJson('/api/scraper/scan', {
    method: 'POST',
    body: JSON.stringify({
      sourceId: options?.sourceId,
      triggerType: options?.triggerType || 'price_sync',
      waitForCompletion: options?.waitForCompletion ?? false,
    }),
  });
}

export async function applyScrapedPriceApi(payload: {
  productId: string;
  newPrice: number;
  newCostPrice?: number;
  sourceName?: string;
}): Promise<{ ok: boolean; productId: string; oldPrice: number; newPrice: number; costPrice: number; updatedAt: number }> {
  return apiJson('/api/products/apply-scraped-price', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

