import { AuthUser, LicenseStatusSummary } from '../types/pos';

// Auth session token strictly kept in JS memory (never written to localStorage/sessionStorage)
let inMemoryToken: string | null = null;
let inMemoryUser: AuthUser | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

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

  const timeoutSignal =
    !init.signal && typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).timeout === 'function'
      ? (AbortSignal as any).timeout(30000)
      : undefined;

  const response = await fetch(input, {
    credentials: 'same-origin',
    ...init,
    headers,
    ...(timeoutSignal ? { signal: timeoutSignal } : {}),
  });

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
