import { AuthUser } from '../types/pos';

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
  if (inMemoryToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (init.body && typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(input, {
    ...init,
    headers,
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
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    if (resp.status === 401) {
      onUnauthorizedCallback?.();
    }
    throw new Error(data?.error || `Sunucu hatası (${resp.status})`);
  }
  return data as T;
}

export async function loginWithCredentials(payload: {
  username: string;
  password: string;
  tenantId?: string;
  totpCode?: string;
}): Promise<{ mfaRequired?: boolean; message?: string; token?: string; user?: AuthUser }> {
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

