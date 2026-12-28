import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ShieldCheck,
  KeyRound,
  Plus,
  Search,
  RefreshCw,
  Copy,
  Check,
  Lock,
  Unlock,
  Ban,
  Laptop,
  Trash2,
  LogOut,
  QrCode,
  Edit3,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Wrench,
  Activity,
  Database,
  Send,
  Scale,
  Server,
  MonitorPlay,
  Maximize2,
  Minimize2,
  ExternalLink,
  Tablet,
  Play,
  Eye,
  EyeOff,
} from 'lucide-react';
import { SECTOR_FEATURE_TOGGLES } from '../../shared/sectorRegistry';
import { AuthUser, LicenseStatusSummary } from '../../types/pos';
import { setAuthSession } from '../../services/apiClient';

interface AdminStatusResponse {
  authMode: 'env' | 'db';
  needsSetup: boolean;
  totpEnabled: boolean;
  configuredUsername?: string;
}

interface LicenseBindingRow {
  id: string;
  machine_fingerprint: string;
  device_name: string | null;
  os_platform: string | null;
  os_arch: string | null;
  last_seen_at: number | null;
  created_at: number;
}

type ManagedUserRole = 'admin' | 'branch_manager' | 'cashier' | 'warehouse' | 'accounting';

const ROLE_LABELS: Record<ManagedUserRole, string> = {
  admin: 'Yönetici (Admin)',
  branch_manager: 'Şube Müdürü',
  cashier: 'Kasiyer',
  warehouse: 'Depo Sorumlusu',
  accounting: 'Muhasebe',
};

interface AdminLicenseRow {
  id: string;
  keyHint: string;
  plan: 'PRO_SINGLE' | 'PRO_MULTI' | 'ENTERPRISE_22';
  status: 'available' | 'active' | 'suspended' | 'revoked';
  customerName: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  boundUserId: string | null;
  boundUsername: string | null;
  boundUserFullName: string | null;
  boundUserRole: ManagedUserRole | null;
  boundUserIsActive: boolean | null;
  boundUserLockedUntil: number | null;
  boundUserFailedAttempts: number;
  boundUserLastLoginAt: number | null;
  boundBusinessId: string | null;
  boundBusinessName: string | null;
  isIsolatedTenant: boolean;
  boundPlatform: string | null;
  maxActivations: number;
  activationCount: number;
  activatedAt: number | null;
  expiresAt: number | null;
  lastVerifiedAt: number | null;
  suspendedReason: string | null;
  notes: string | null;
  createdAt: number;
  bindings: LicenseBindingRow[];
}

interface GeneratedLicenseItem {
  id: string;
  rawKey: string;
  keyHint: string;
  plan: string;
  expiresAt: number | null;
  username?: string | null;
  customerName?: string | null;
  status?: string;
}

function generateStrongCustomerPassword(length = 12): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789!@#$%';
  const arr = new Uint32Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < length; i++) arr[i] = Math.floor(Math.random() * chars.length);
  }
  return Array.from(arr, (v) => chars[v % chars.length]).join('');
}

const PLAN_LABELS: Record<string, string> = {
  PRO_SINGLE: 'PRO Tek Kasa',
  PRO_MULTI: 'PRO Çoklu Şube',
  ENTERPRISE_22: 'Enterprise 22 Sektör',
};

const STATUS_BADGE: Record<string, string> = {
  available: 'bg-sky-100 text-sky-900 border-sky-300',
  active: 'bg-emerald-100 text-emerald-900 border-emerald-300',
  suspended: 'bg-amber-100 text-amber-900 border-amber-300',
  revoked: 'bg-red-100 text-red-900 border-red-300',
};

const STATUS_LABEL: Record<string, string> = {
  available: 'Kullanıma Hazır',
  active: 'Aktif',
  suspended: 'Askıda',
  revoked: 'İptal Edildi',
};

interface AdminPosPreviewParams {
  previewKey: number;
  initialLicenseKey: string | null;
  externalAuthSession: { token: string; user: AuthUser; license: LicenseStatusSummary } | null;
  onDirectAdminTestEnter: () => Promise<void>;
  directAdminTestBusy: boolean;
  onAdminRegisterFallback: (payload: {
    username: string;
    fullName: string;
    password: string;
    licenseKey: string;
    businessName?: string;
  }) => Promise<{ token: string; user: AuthUser; license: LicenseStatusSummary }>;
}

interface AdminLicenseConsoleProps {
  renderPosPreview?: (params: AdminPosPreviewParams) => React.ReactNode;
}

export const AdminLicenseConsole: React.FC<AdminLicenseConsoleProps> = ({ renderPosPreview }) => {
  const [statusInfo, setStatusInfo] = useState<AdminStatusResponse | null>(null);
  const [adminToken, setAdminTokenState] = useState<string | null>(() => {
    try {
      return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('tg_admin_console_token_v1') : null;
    } catch {
      return null;
    }
  });
  const [adminUsername, setAdminUsernameState] = useState<string>(() => {
    try {
      return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('tg_admin_console_user_v1') || '' : '';
    } catch {
      return '';
    }
  });
  const [loadingStatus, setLoadingStatus] = useState(true);

  const setAdminToken = useCallback((tok: string | null) => {
    setAdminTokenState(tok);
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (tok) sessionStorage.setItem('tg_admin_console_token_v1', tok);
        else sessionStorage.removeItem('tg_admin_console_token_v1');
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const setAdminUsername = useCallback((uname: string) => {
    setAdminUsernameState(uname);
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (uname) sessionStorage.setItem('tg_admin_console_user_v1', uname);
        else sessionStorage.removeItem('tg_admin_console_user_v1');
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  // Auth / Setup forms
  const [authUser, setAuthUser] = useState('admin');
  const [authPass, setAuthPass] = useState('');
  const [showAuthPass, setShowAuthPass] = useState(false);
  const [authTotp, setAuthTotp] = useState('');
  const [enableTotpOnSetup, setEnableTotpOnSetup] = useState(false);
  const [requiresTotp, setRequiresTotp] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);

  // 2FA QR Enrollment state
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpAuthUri: string; qrUrl: string } | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');

  // Licenses state
  const [licenses, setLicenses] = useState<AdminLicenseRow[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [listBusy, setListBusy] = useState(false);
  const [expandedLicenseId, setExpandedLicenseId] = useState<string | null>(null);

  // Generate form state
  const [genPlan, setGenPlan] = useState<'PRO_SINGLE' | 'PRO_MULTI' | 'ENTERPRISE_22'>('ENTERPRISE_22');
  const [genCount, setGenCount] = useState(1);
  const [genMaxActivations, setGenMaxActivations] = useState(1);
  const [genDays, setGenDays] = useState('365');
  const [genCustomer, setGenCustomer] = useState('');
  const [genPhone, setGenPhone] = useState('');
  const [genEmail, setGenEmail] = useState('');
  const [genNotes, setGenNotes] = useState('');
  const [genWithAccount, setGenWithAccount] = useState(false);
  const [genUsername, setGenUsername] = useState('');
  const [genFullName, setGenFullName] = useState('');
  const [genPassword, setGenPassword] = useState('');
  const [genRole, setGenRole] = useState<ManagedUserRole>('admin');
  const [showGenPassword, setShowGenPassword] = useState(true);
  const [genBusy, setGenBusy] = useState(false);
  const [newlyGenerated, setNewlyGenerated] = useState<GeneratedLicenseItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Edit modal state
  const [editingLicense, setEditingLicense] = useState<AdminLicenseRow | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [editForm, setEditForm] = useState({
    status: 'available' as 'available' | 'active' | 'suspended' | 'revoked',
    customerName: '',
    contactPhone: '',
    contactEmail: '',
    plan: 'ENTERPRISE_22' as 'PRO_SINGLE' | 'PRO_MULTI' | 'ENTERPRISE_22',
    maxActivations: 1,
    expiresDate: '',
    suspendedReason: '',
    notes: '',
    username: '',
    fullName: '',
    businessName: '',
    password: '',
    role: 'admin' as ManagedUserRole,
    isActive: true,
    unlockAccount: false,
  });

  const [banner, setBanner] = useState<{ msg: string; tone: 'ok' | 'err' } | null>(null);

  // Tab & Remote Support Control state
  const [activeTab, setActiveTab] = useState<'licenses' | 'remote' | 'system' | 'pos_preview'>('licenses');
  const [systemOverview, setSystemOverview] = useState<any | null>(null);
  const [systemBusy, setSystemBusy] = useState(false);
  const [systemActionResult, setSystemActionResult] = useState<string | null>(null);
  const [posPreviewKey, setPosPreviewKey] = useState(1);
  const [posViewport, setPosViewport] = useState<'full' | 'desktop' | 'tablet'>('full');
  const [posExpanded, setPosExpanded] = useState(false);
  const [quickTestKey, setQuickTestKey] = useState<string | null>(null);
  const [quickTestBusy, setQuickTestBusy] = useState(false);
  const [posTestSession, setPosTestSession] = useState<{
    token: string;
    user: AuthUser;
    license: LicenseStatusSummary;
  } | null>(null);
  const [directPosBusy, setDirectPosBusy] = useState(false);
  const [remoteSessions, setRemoteSessions] = useState<any[]>([]);
  const [remoteListBusy, setRemoteListBusy] = useState(false);
  const [connectCodeInput, setConnectCodeInput] = useState('');
  const [selectedRemoteDetail, setSelectedRemoteDetail] = useState<any | null>(null);
  const [remoteBusy, setRemoteBusy] = useState(false);
  const [supportNoticeDraft, setSupportNoticeDraft] = useState('');
  const [remoteFlagsDraft, setRemoteFlagsDraft] = useState<Record<string, boolean>>({});
  const [remoteEasyModeDraft, setRemoteEasyModeDraft] = useState<boolean>(false);

  // Change Password modal state
  const [isChangePassOpen, setIsChangePassOpen] = useState(false);
  const [currentPassInput, setCurrentPassInput] = useState('');
  const [newPassInput, setNewPassInput] = useState('');
  const [changePassBusy, setChangePassBusy] = useState(false);

  const notify = (msg: string, tone: 'ok' | 'err' = 'ok') => {
    setBanner({ msg, tone });
    setTimeout(() => setBanner((prev) => (prev?.msg === msg ? null : prev)), 4000);
  };

  const adminFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      if (adminToken) headers.set('Authorization', `Bearer ${adminToken}`);
      if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
      const res = await fetch(url, { ...init, headers });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 && adminToken) {
        setAdminToken(null);
        setAuthError('Oturum süresi doldu, lütfen tekrar giriş yapın.');
      }
      if (!res.ok) {
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      return data;
    },
    [adminToken, setAdminToken]
  );

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const res = await fetch('/api/admin-panel/status');
      const data: AdminStatusResponse = await res.json();
      setStatusInfo(data);
      if (data.configuredUsername) setAuthUser(data.configuredUsername);
      if (data.totpEnabled) setRequiresTotp(true);
    } catch {
      setAuthError('Sunucu durumuna erişilemedi.');
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    const onEmbeddedRestart = () => setPosPreviewKey((k) => k + 1);
    window.addEventListener('tg-pos-embedded-restart', onEmbeddedRestart);
    return () => window.removeEventListener('tg-pos-embedded-restart', onEmbeddedRestart);
  }, []);

  const loadLicenses = useCallback(async () => {
    if (!adminToken) return;
    setListBusy(true);
    try {
      const qs = new URLSearchParams();
      if (searchQuery.trim()) qs.set('search', searchQuery.trim());
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (planFilter !== 'all') qs.set('plan', planFilter);
      const data = await adminFetch(`/api/admin-panel/licenses?${qs.toString()}`);
      setLicenses(Array.isArray(data) ? data : []);
    } catch (err: any) {
      notify(err?.message || 'Lisanslar listelenemedi.', 'err');
    } finally {
      setListBusy(false);
    }
  }, [adminToken, adminFetch, searchQuery, statusFilter, planFilter]);

  const loadRemoteSessions = useCallback(async () => {
    if (!adminToken) return;
    setRemoteListBusy(true);
    try {
      const data = await adminFetch('/api/admin-panel/remote-sessions');
      setRemoteSessions(Array.isArray(data) ? data : []);
    } catch (err: any) {
      notify(err?.message || 'Uzaktan destek oturumları alınamadı.', 'err');
    } finally {
      setRemoteListBusy(false);
    }
  }, [adminToken, adminFetch]);

  const loadSystemOverview = useCallback(async () => {
    if (!adminToken) return;
    setSystemBusy(true);
    try {
      const data = await adminFetch('/api/admin-panel/system-overview');
      setSystemOverview(data);
    } catch (err: any) {
      notify(err?.message || 'Sistem teşhis özeti alınamadı.', 'err');
    } finally {
      setSystemBusy(false);
    }
  }, [adminToken, adminFetch]);

  const handleRunSystemAction = async (action: string, label: string) => {
    setSystemBusy(true);
    setSystemActionResult(null);
    try {
      const res = await adminFetch('/api/admin-panel/system-action', {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      const msg = res?.message || `${label} tamamlandı.`;
      setSystemActionResult(msg);
      notify(msg);
      await loadSystemOverview();
    } catch (err: any) {
      notify(err?.message || `${label} başarısız.`, 'err');
    } finally {
      setSystemBusy(false);
    }
  };

  const loadRemoteSessionDetail = useCallback(
    async (sessionCode: string) => {
      const clean = sessionCode.trim().toUpperCase();
      if (!clean || !adminToken) return;
      setRemoteBusy(true);
      try {
        const detail = await adminFetch(`/api/admin-panel/remote-sessions/${encodeURIComponent(clean)}`);
        setSelectedRemoteDetail(detail);
        setConnectCodeInput(detail.sessionCode || clean);
        setRemoteFlagsDraft({ ...(detail.diagnostics?.business?.featureFlags || {}) });
        setRemoteEasyModeDraft(Boolean(detail.diagnostics?.business?.easyMode));
      } catch (err: any) {
        notify(err?.message || 'Destek oturumu bulunamadı veya süresi dolmuş.', 'err');
      } finally {
        setRemoteBusy(false);
      }
    },
    [adminToken, adminFetch]
  );

  const handleExecuteRemoteCommand = async (
    commandType: string,
    payload?: Record<string, any>,
    successMsg?: string
  ) => {
    if (!selectedRemoteDetail?.sessionCode) return;
    setRemoteBusy(true);
    try {
      const res = await adminFetch(
        `/api/admin-panel/remote-sessions/${encodeURIComponent(selectedRemoteDetail.sessionCode)}/command`,
        {
          method: 'POST',
          body: JSON.stringify({ commandType, payload }),
        }
      );
      notify(
        successMsg ||
          (res.executedImmediately
            ? 'Uzaktan onarım komutu çalıştırıldı.'
            : 'Komut uzak müşteri terminali kuyruğuna eklendi (5 sn içinde uygulanır).')
      );
      await loadRemoteSessionDetail(selectedRemoteDetail.sessionCode);
    } catch (err: any) {
      notify(err?.message || 'Komut çalıştırılamadı.', 'err');
    } finally {
      setRemoteBusy(false);
    }
  };

  const handleRevokeRemoteSession = async (sessionCode: string) => {
    try {
      await adminFetch(`/api/admin-panel/remote-sessions/${encodeURIComponent(sessionCode)}/revoke`, {
        method: 'POST',
      });
      setSelectedRemoteDetail(null);
      await loadRemoteSessions();
      notify('Uzaktan destek oturumu kapatıldı.');
    } catch (err: any) {
      notify(err?.message || 'Oturum sonlandırılamadı.', 'err');
    }
  };

  useEffect(() => {
    if (adminToken) {
      loadLicenses();
      loadRemoteSessions();
    }
  }, [adminToken, loadLicenses, loadRemoteSessions]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/admin-panel/bootstrap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: authUser.trim(),
          passcode: authPass,
          enableTotp: enableTotpOnSetup,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Kurulum tamamlanamadı.');
      setAdminToken(data.token);
      setAdminUsername(data.username);
      setAuthPass('');
      if (data.totpSecret && data.otpAuthUri) {
        const qrUrl = await QRCode.toDataURL(data.otpAuthUri, { width: 160, margin: 1 });
        setMfaSetup({ secret: data.totpSecret, otpAuthUri: data.otpAuthUri, qrUrl });
      }
      await loadStatus();
      notify('Yönetici konsolu hesabı oluşturuldu.');
    } catch (err: any) {
      setAuthError(err?.message || 'Kurulum hatası.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthBusy(true);
    try {
      const res = await fetch('/api/admin-panel/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: authUser.trim(),
          passcode: authPass,
          totpCode: authTotp.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data?.requiresTotp) setRequiresTotp(true);
        throw new Error(data?.error || 'Giriş başarısız.');
      }
      setAdminToken(data.token);
      setAdminUsername(data.username);
      setAuthPass('');
      setAuthTotp('');
    } catch (err: any) {
      setAuthError(err?.message || 'Kimlik doğrulama hatası.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleStartMfaSetup = async () => {
    try {
      const data = await adminFetch('/api/admin-panel/mfa/setup', { method: 'POST' });
      const qrUrl = await QRCode.toDataURL(data.otpAuthUri, { width: 160, margin: 1 });
      setMfaSetup({ secret: data.secret, otpAuthUri: data.otpAuthUri, qrUrl });
    } catch (err: any) {
      notify(err?.message || '2FA başlatılamadı.', 'err');
    }
  };

  const handleVerifyMfaSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminFetch('/api/admin-panel/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ totpCode: mfaVerifyCode.trim() }),
      });
      setMfaSetup(null);
      setMfaVerifyCode('');
      await loadStatus();
      notify('2FA Authenticator koruması başarıyla etkinleştirildi.');
    } catch (err: any) {
      notify(err?.message || '2FA doğrulama kodu geçersiz.', 'err');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setChangePassBusy(true);
    try {
      const data = await adminFetch('/api/admin-panel/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPasscode: currentPassInput,
          newPasscode: newPassInput,
        }),
      });
      if (data?.token) setAdminToken(data.token);
      setIsChangePassOpen(false);
      setCurrentPassInput('');
      setNewPassInput('');
      await loadStatus();
      notify('Yönetici parolası başarıyla güncellendi.');
    } catch (err: any) {
      notify(err?.message || 'Parola güncellenemedi.', 'err');
    } finally {
      setChangePassBusy(false);
    }
  };

  const handleGenerateQuickTestLicense = useCallback(async () => {
    setQuickTestBusy(true);
    try {
      const data = await adminFetch('/api/admin-panel/licenses/generate', {
        method: 'POST',
        body: JSON.stringify({
          count: 1,
          plan: 'ENTERPRISE_22',
          customerName: 'Admin POS Test Oturumu',
          notes: 'Admin konsolu POS önizleme test anahtarı',
          maxActivations: 3,
          expiresInDays: 30,
        }),
      });
      const rawKey = data?.licenses?.[0]?.rawKey || data?.created?.[0]?.rawKey;
      if (rawKey) {
        setQuickTestKey(rawKey);
        setPosTestSession(null);
        await loadLicenses();
        notify('POS testi için 22 sektörlü lisans anahtarı oluşturuldu ve kayıt kutusuna dolduruldu.');
      } else {
        notify('Test lisansı yanıtı alınamadı.', 'err');
      }
    } catch (err: any) {
      notify(err?.message || 'Test lisansı oluşturulamadı.', 'err');
    } finally {
      setQuickTestBusy(false);
    }
  }, [adminFetch, loadLicenses]);

  useEffect(() => {
    if (activeTab === 'pos_preview' && adminToken && !quickTestKey && !quickTestBusy && !posTestSession) {
      handleGenerateQuickTestLicense();
    }
  }, [activeTab, adminToken, quickTestKey, quickTestBusy, posTestSession, handleGenerateQuickTestLicense]);

  const handleAdminRegisterFallback = useCallback(
    async (payload: {
      username: string;
      fullName: string;
      password: string;
      licenseKey: string;
      businessName?: string;
    }) => {
      const data = await adminFetch('/api/admin-panel/pos-test-register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (!data?.token || !data?.user || !data?.license) {
        throw new Error('Test POS kaydı tamamlanamadı.');
      }
      await loadLicenses();
      return {
        token: data.token as string,
        user: data.user as AuthUser,
        license: data.license as LicenseStatusSummary,
      };
    },
    [adminFetch, loadLicenses]
  );

  const handleLaunchDirectPosTest = async () => {
    setDirectPosBusy(true);
    try {
      const data = await adminFetch('/api/admin-panel/pos-test-session', {
        method: 'POST',
      });
      if (data?.token && data?.user && data?.license) {
        setAuthSession(data.token, data.user);
        if (data.rawLicenseKey) {
          setQuickTestKey(data.rawLicenseKey);
        }
        setPosTestSession({
          token: data.token,
          user: data.user,
          license: data.license,
        });
        setPosPreviewKey((k) => k + 1);
        await loadLicenses();
        notify('Canlı POS test oturumu açıldı! Tüm 22 sektörü test edebilirsiniz.');
      } else {
        notify('Test oturumu yanıtı alınamadı.', 'err');
      }
    } catch (err: any) {
      notify(err?.message || 'Canlı POS test oturumu başlatılamadı.', 'err');
    } finally {
      setDirectPosBusy(false);
    }
  };

  const handleGenerateLicenses = async (e: React.FormEvent) => {
    e.preventDefault();
    const countVal = Math.max(1, Math.min(50, Number(genCount) || 1));
    if (genWithAccount && countVal === 1) {
      if (genUsername.trim().length < 3) {
        notify('Müşteri kullanıcı adı en az 3 karakter olmalıdır.', 'err');
        return;
      }
      if (genPassword.length < 6) {
        notify('Müşteri şifresi en az 6 karakter olmalıdır.', 'err');
        return;
      }
    }

    setGenBusy(true);
    try {
      const daysNum = Number(genDays);
      const data = await adminFetch('/api/admin-panel/licenses/generate', {
        method: 'POST',
        body: JSON.stringify({
          count: countVal,
          plan: genPlan,
          customerName: genCustomer.trim() || undefined,
          contactPhone: genPhone.trim() || undefined,
          contactEmail: genEmail.trim() || undefined,
          notes: genNotes.trim() || undefined,
          maxActivations: Math.max(1, Math.min(100, Number(genMaxActivations) || 1)),
          expiresInDays: daysNum > 0 ? daysNum : null,
          ...(genWithAccount && countVal === 1
            ? {
                account: {
                  username: genUsername.trim().toLowerCase(),
                  fullName: genFullName.trim() || genCustomer.trim() || genUsername.trim(),
                  password: genPassword,
                  role: genRole,
                },
              }
            : {}),
        }),
      });
      setNewlyGenerated(data.licenses || []);
      setGenCustomer('');
      setGenPhone('');
      setGenEmail('');
      setGenNotes('');
      setGenUsername('');
      setGenFullName('');
      setGenPassword('');
      setGenWithAccount(false);
      await loadLicenses();
      notify(`${(data.licenses || []).length} adet resmi lisans anahtarı üretildi.`);
    } catch (err: any) {
      notify(err?.message || 'Lisans üretilemedi.', 'err');
    } finally {
      setGenBusy(false);
    }
  };

  const handleStatusChange = async (lic: AdminLicenseRow, nextStatus: AdminLicenseRow['status']) => {
    try {
      await adminFetch(`/api/admin-panel/licenses/${lic.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          suspendedReason: nextStatus === 'suspended' ? 'Yönetici tarafından geçici olarak askıya alındı' : null,
        }),
      });
      await loadLicenses();
      notify(`Lisans durumu güncellendi: ${STATUS_LABEL[nextStatus]}`);
    } catch (err: any) {
      notify(err?.message || 'Durum güncellenemedi.', 'err');
    }
  };

  const openEditModal = (lic: AdminLicenseRow) => {
    setEditingLicense(lic);
    setShowEditPassword(false);
    setEditForm({
      status: lic.status,
      customerName: lic.customerName || '',
      contactPhone: lic.contactPhone || '',
      contactEmail: lic.contactEmail || '',
      plan: lic.plan,
      maxActivations: lic.maxActivations,
      expiresDate: lic.expiresAt ? new Date(lic.expiresAt).toISOString().slice(0, 10) : '',
      suspendedReason: lic.suspendedReason || '',
      notes: lic.notes || '',
      username: lic.boundUsername || '',
      fullName: lic.boundUserFullName || lic.customerName || '',
      businessName: lic.boundBusinessName || lic.customerName || '',
      password: '',
      role: lic.boundUserRole || 'admin',
      isActive: lic.boundUserIsActive !== false,
      unlockAccount: false,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingLicense) return;

    const wantsAccountUpdate =
      Boolean(editingLicense.boundUserId) ||
      Boolean(editForm.username.trim()) ||
      Boolean(editForm.password);

    if (wantsAccountUpdate && !editingLicense.boundUserId) {
      if (!editForm.username.trim() || editForm.username.trim().length < 3) {
        notify('Yeni müşteri hesabı için en az 3 karakterli kullanıcı adı girin.', 'err');
        return;
      }
      if (!editForm.password || editForm.password.length < 6) {
        notify('Yeni müşteri hesabı için en az 6 karakterli şifre girin.', 'err');
        return;
      }
    }
    if (editForm.password && editForm.password.length < 6) {
      notify('Yeni şifre en az 6 karakter olmalıdır.', 'err');
      return;
    }

    setEditSaving(true);
    try {
      await adminFetch(`/api/admin-panel/licenses/${editingLicense.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: editForm.status,
          customerName: editForm.customerName.trim() || null,
          contactPhone: editForm.contactPhone.trim() || null,
          contactEmail: editForm.contactEmail.trim() || null,
          plan: editForm.plan,
          maxActivations: Math.max(1, Number(editForm.maxActivations) || 1),
          expiresAt: editForm.expiresDate ? new Date(`${editForm.expiresDate}T23:59:59`).getTime() : null,
          suspendedReason: editForm.suspendedReason.trim() || null,
          notes: editForm.notes.trim() || null,
          ...(wantsAccountUpdate
            ? {
                account: {
                  username: editForm.username.trim().toLowerCase() || undefined,
                  fullName: editForm.fullName.trim() || undefined,
                  businessName: editingLicense.isIsolatedTenant
                    ? editForm.businessName.trim() || undefined
                    : undefined,
                  password: editForm.password || undefined,
                  role: editForm.role,
                  isActive: editForm.isActive,
                  unlockAccount: editForm.unlockAccount || undefined,
                },
              }
            : {}),
        }),
      });
      setEditingLicense(null);
      await loadLicenses();
      notify('Lisans ve müşteri hesabı bilgileri kaydedildi.');
    } catch (err: any) {
      notify(err?.message || 'Güncelleme başarısız.', 'err');
    } finally {
      setEditSaving(false);
    }
  };

  const handleUnbindDevice = async (licenseId: string, bindingId?: string) => {
    try {
      if (bindingId) {
        await adminFetch(`/api/admin-panel/licenses/${licenseId}/bindings/${bindingId}`, {
          method: 'DELETE',
        });
        notify('Cihaz bağlantısı kaldırıldı.');
      } else {
        await adminFetch(`/api/admin-panel/licenses/${licenseId}/reset-bindings`, {
          method: 'POST',
        });
        notify('Tüm cihaz bağlantıları sıfırlandı.');
      }
      await loadLicenses();
    } catch (err: any) {
      notify(err?.message || 'Cihaz bağlantısı kaldırılamadı.', 'err');
    }
  };

  const handleCopyKey = async (rawKey: string) => {
    try {
      await navigator.clipboard.writeText(rawKey);
      setCopiedKey(rawKey);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  if (loadingStatus) {
    return (
      <div className="h-screen overflow-y-auto bg-slate-950 text-slate-200 flex items-center justify-center p-6">
        <div className="text-sm font-bold tracking-wide">Yönetici konsolu başlatılıyor...</div>
      </div>
    );
  }

  if (!adminToken) {
    const isSetup = Boolean(statusInfo?.needsSetup);
    return (
      <div className="h-screen overflow-y-auto bg-slate-950 text-slate-100 flex justify-center p-4">
        <div className="my-auto w-full max-w-md bg-slate-900 border border-slate-700 rounded-md shadow-2xl overflow-hidden">
          <div className="bg-slate-950 border-b border-slate-800 px-6 py-4 flex items-center gap-3">
            <div className="p-2 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-sm font-black tracking-wide text-white">
                LİSANS &amp; CİHAZ YÖNETİM KONSOLU
              </h1>
              <p className="text-[11px] text-slate-400">
                {isSetup ? 'İlk Yönetici Hesabı Kurulumu' : 'İzole Yönetici Doğrulama'}
              </p>
            </div>
          </div>

          <form onSubmit={isSetup ? handleBootstrap : handleLogin} className="p-6 space-y-4 text-xs">
            {authError && (
              <div className="p-2.5 rounded bg-red-950/60 border border-red-500/50 text-red-200 font-semibold flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 flex-shrink-0 text-red-400" />
                <span>{authError}</span>
              </div>
            )}

            {!isSetup && statusInfo?.authMode === 'env' && (
              <div className="p-2.5 rounded bg-sky-950/50 border border-sky-500/40 text-sky-200 text-[11px] leading-relaxed">
                <span className="font-bold text-sky-300">Ortam Anahtarı (ENV) Modu:</span>{' '}
                Yerel veritabanında kayıtlı yönetici hesabı bulunmadığı için giriş yalnızca AI Studio Secrets / ortam değişkenlerindeki{' '}
                <code className="font-mono text-white">{statusInfo.configuredUsername || 'TGBİLİŞİM'}</code> kullanıcı adı ve{' '}
                <code className="font-mono text-white">ADMIN_PANEL_PASSCODE</code> parolası ile yapılır.
              </div>
            )}

            <div>
              <label className="block font-bold text-slate-300 mb-1">Yönetici Kullanıcı Adı</label>
              <input
                type="text"
                required
                minLength={3}
                value={authUser}
                onChange={(e) => setAuthUser(e.target.value)}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700 text-white font-mono focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-300 mb-1">
                {isSetup ? 'Yönetici Parolası (en az 8 karakter)' : 'Yönetici Parolası'}
              </label>
              <div className="relative">
                <input
                  type={showAuthPass ? 'text' : 'password'}
                  required
                  minLength={isSetup ? 8 : 1}
                  value={authPass}
                  onChange={(e) => setAuthPass(e.target.value)}
                  className="w-full px-3 py-2 pr-10 rounded bg-slate-950 border border-slate-700 text-white font-mono focus:outline-none focus:border-emerald-500"
                />
                <button
                  type="button"
                  onClick={() => setShowAuthPass((v) => !v)}
                  aria-label={showAuthPass ? 'Parolayı gizle' : 'Parolayı göster'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 cursor-pointer"
                >
                  {showAuthPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {isSetup && (
              <label className="flex items-center gap-2 p-2.5 rounded bg-slate-950 border border-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableTotpOnSetup}
                  onChange={(e) => setEnableTotpOnSetup(e.target.checked)}
                />
                <span className="text-slate-300 font-semibold">
                  Kurulumda 2FA (TOTP Authenticator) anahtarı oluştur
                </span>
              </label>
            )}

            {!isSetup && (requiresTotp || statusInfo?.totpEnabled) && (
              <div>
                <label className="block font-bold text-emerald-300 mb-1">2FA Doğrulama Kodu (6 Haneli)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={8}
                  value={authTotp}
                  onChange={(e) => setAuthTotp(e.target.value)}
                  placeholder="123456"
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-emerald-700 text-white font-mono tracking-widest focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={authBusy}
              className="w-full py-2.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-black tracking-wide transition-colors cursor-pointer disabled:opacity-60"
            >
              {authBusy ? 'Doğrulanıyor...' : isSetup ? 'Yönetici Hesabını Oluştur ve Gir' : 'Konsola Giriş Yap'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-y-auto bg-slate-100 text-slate-900">
      {/* Top Bar */}
      <header className="bg-slate-950 text-white border-b border-slate-800 px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <KeyRound className="w-5 h-5 text-emerald-400" />
          <div>
            <h1 className="text-sm font-black tracking-wide">RESMİ LİSANS &amp; DONANIM BAĞLAMA KONSOLU</h1>
            <p className="text-[11px] text-slate-400 font-mono">
              Oturum: {adminUsername} • Mod: {statusInfo?.authMode === 'env' ? 'ENV' : 'Yerel Şifreli DB'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsChangePassOpen(true)}
            className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-amber-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Şifre Değiştir</span>
          </button>
          {statusInfo?.authMode === 'db' && !statusInfo.totpEnabled && (
            <button
              type="button"
              onClick={handleStartMfaSetup}
              className="px-3 py-1.5 rounded bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>2FA Authenticator Kur</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAdminToken(null);
              setAdminUsername('');
              setLicenses([]);
              setNewlyGenerated([]);
            }}
            className="px-3 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Çıkış</span>
          </button>
        </div>
      </header>

      <main className={`${activeTab === 'pos_preview' ? 'max-w-[1600px]' : 'max-w-7xl'} mx-auto p-4 sm:p-6 space-y-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-300 rounded-md p-2 shadow-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('licenses')}
              className={`px-3.5 py-2 rounded text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'licenses' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Lisans &amp; Cihaz Yönetimi</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('remote');
                loadRemoteSessions();
              }}
              className={`px-3.5 py-2 rounded text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'remote' ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Wrench className="w-3.5 h-3.5" />
              <span>Uzaktan Kontrol &amp; Onarım ({remoteSessions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('system');
                loadSystemOverview();
              }}
              className={`px-3.5 py-2 rounded text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'system' ? 'bg-sky-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Database className="w-3.5 h-3.5" />
              <span>Sistem &amp; Veritabanı</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('pos_preview')}
              className={`px-3.5 py-2 rounded text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'pos_preview' ? 'bg-indigo-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <MonitorPlay className="w-3.5 h-3.5" />
              <span>Uygulamayı Test Et (POS)</span>
            </button>
          </div>
          <div className="text-[11px] font-mono text-slate-600 flex items-center gap-2 px-2">
            <span>Merkezi Kontrol URL:</span>
            <strong className="text-slate-900 select-all">
              {typeof window !== 'undefined' ? window.location.origin : ''}
            </strong>
          </div>
        </div>
        {banner && (
          <div
            className={`px-4 py-2.5 rounded border text-xs font-bold ${
              banner.tone === 'err'
                ? 'bg-red-50 border-red-400 text-red-900'
                : 'bg-emerald-50 border-emerald-400 text-emerald-900'
            }`}
          >
            {banner.msg}
          </div>
        )}

        {/* 2FA Enrollment Card */}
        {mfaSetup && (
          <div className="bg-white border-2 border-indigo-400 rounded-md p-4 flex flex-col sm:flex-row items-center gap-4 shadow-sm">
            <img src={mfaSetup.qrUrl} alt="2FA QR" className="w-32 h-32 border border-slate-300 rounded p-1" />
            <div className="flex-1 space-y-2 text-xs">
              <h2 className="text-sm font-black text-indigo-950">2FA Authenticator Kurulumu</h2>
              <p className="text-slate-600">
                Google Authenticator veya Authy ile karekodu tarayın, ardından oluşan 6 haneli kodu girerek doğrulayın.
              </p>
              <div className="font-mono text-[11px] bg-slate-100 border border-slate-300 px-2.5 py-1.5 rounded">
                Gizli Anahtar: <strong>{mfaSetup.secret}</strong>
              </div>
              <form onSubmit={handleVerifyMfaSetup} className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={mfaVerifyCode}
                  onChange={(e) => setMfaVerifyCode(e.target.value)}
                  placeholder="6 haneli kod"
                  className="px-2.5 py-1.5 border border-slate-400 rounded font-mono w-36"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 bg-indigo-700 text-white font-bold rounded cursor-pointer"
                >
                  Doğrula ve Aç
                </button>
                <button
                  type="button"
                  onClick={() => setMfaSetup(null)}
                  className="px-3 py-1.5 border border-slate-300 rounded text-slate-600 font-bold cursor-pointer"
                >
                  Kapat
                </button>
              </form>
            </div>
          </div>
        )}

        {/* Generator Card */}
        {activeTab === 'licenses' && (
        <>
        <section className="bg-white border border-slate-300 rounded-md p-4 shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-slate-900 flex items-center gap-2">
              <Plus className="w-4 h-4 text-emerald-700" />
              <span>Yeni Resmi Lisans Anahtarı Üret</span>
            </h2>
            <span className="text-[11px] text-slate-500">Üretilen ham anahtar güvenlik gereği yalnızca bir kez gösterilir</span>
          </div>

          <form onSubmit={handleGenerateLicenses} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Paket / Plan</label>
              <select
                value={genPlan}
                onChange={(e) => setGenPlan(e.target.value as any)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded bg-white font-bold"
              >
                <option value="ENTERPRISE_22">Enterprise 22 Sektör</option>
                <option value="PRO_MULTI">PRO Çoklu Şube</option>
                <option value="PRO_SINGLE">PRO Tek Kasa</option>
              </select>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Adet (1-50)</label>
              <input
                type="number"
                min={1}
                max={50}
                value={genCount}
                onChange={(e) => setGenCount(Number(e.target.value) || 1)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Maks. Cihaz</label>
              <input
                type="number"
                min={1}
                max={100}
                value={genMaxActivations}
                onChange={(e) => setGenMaxActivations(Number(e.target.value) || 1)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Geçerlilik (Gün, 0=Süresiz)</label>
              <input
                type="number"
                min={0}
                max={3650}
                value={genDays}
                onChange={(e) => setGenDays(e.target.value)}
                className="w-full px-2.5 py-2 border border-slate-300 rounded font-mono"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Müşteri / Firma Adı</label>
              <input
                type="text"
                value={genCustomer}
                onChange={(e) => setGenCustomer(e.target.value)}
                placeholder="Örn: Yıldız Market"
                className="w-full px-2.5 py-2 border border-slate-300 rounded"
              />
            </div>

            <div className="flex items-end">
              <button
                type="submit"
                disabled={genBusy}
                className="w-full py-2 px-3 bg-emerald-700 hover:bg-emerald-800 text-white font-black rounded cursor-pointer disabled:opacity-60"
              >
                {genBusy ? 'Üretiliyor...' : 'Lisans Üret'}
              </button>
            </div>

            <div className="sm:col-span-2 lg:col-span-6 grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                value={genPhone}
                onChange={(e) => setGenPhone(e.target.value)}
                placeholder="Telefon (isteğe bağlı, örn: 05xx...)"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
              />
              <input
                type="email"
                value={genEmail}
                onChange={(e) => setGenEmail(e.target.value)}
                placeholder="E-posta (isteğe bağlı)"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
              />
              <input
                type="text"
                value={genNotes}
                onChange={(e) => setGenNotes(e.target.value)}
                placeholder="Yönetici notu (isteğe bağlı)"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs"
              />
            </div>

            {Number(genCount) === 1 && (
              <div className="sm:col-span-2 lg:col-span-6 border border-slate-200 rounded bg-slate-50 p-3 space-y-2.5">
                <label className="inline-flex items-center gap-2 font-black text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={genWithAccount}
                    onChange={(e) => setGenWithAccount(e.target.checked)}
                    className="rounded border-slate-400"
                  />
                  <span>Müşteri hesabını (Kullanıcı Adı &amp; Şifre) şimdi oluştur — Android / Windows / Web'de hemen giriş yapsın</span>
                </label>

                {genWithAccount && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Kullanıcı Adı *</label>
                      <input
                        type="text"
                        required={genWithAccount}
                        minLength={3}
                        value={genUsername}
                        onChange={(e) => setGenUsername(e.target.value)}
                        placeholder="örn: yilmazmarket"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Ad Soyad / Yetkili</label>
                      <input
                        type="text"
                        value={genFullName}
                        onChange={(e) => setGenFullName(e.target.value)}
                        placeholder="örn: Ahmet Yılmaz"
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Yetki Rolü</label>
                      <select
                        value={genRole}
                        onChange={(e) => setGenRole(e.target.value as ManagedUserRole)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-bold"
                      >
                        {Object.entries(ROLE_LABELS).map(([k, label]) => (
                          <option key={k} value={k}>{label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Şifre * (min. 6)</label>
                      <div className="flex gap-1">
                        <input
                          type={showGenPassword ? 'text' : 'password'}
                          required={genWithAccount}
                          minLength={6}
                          value={genPassword}
                          onChange={(e) => setGenPassword(e.target.value)}
                          placeholder="••••••"
                          className="w-full min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => setShowGenPassword((v) => !v)}
                          className="px-2 border border-slate-300 rounded bg-white hover:bg-slate-100 cursor-pointer"
                          title="Göster/Gizle"
                        >
                          {showGenPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const pw = generateStrongCustomerPassword(12);
                            setGenPassword(pw);
                            setShowGenPassword(true);
                          }}
                          className="px-2 rounded bg-slate-900 text-white font-bold text-[10px] whitespace-nowrap cursor-pointer"
                          title="Güçlü şifre üret"
                        >
                          Üret
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </form>

          {newlyGenerated.length > 0 && (
            <div className="bg-emerald-50 border border-emerald-400 rounded p-3 space-y-2">
              <div className="text-xs font-black text-emerald-950">
                Üretilen Lisans Anahtarları (Şimdi Kopyalayın — Tek Seferlik Gösterim)
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                {newlyGenerated.map((g) => (
                  <div
                    key={g.id}
                    className="flex items-center justify-between gap-2 bg-white border border-emerald-300 rounded px-3 py-2"
                  >
                    <div>
                      <div className="font-mono text-sm font-black text-slate-900 select-all">{g.rawKey}</div>
                      <div className="text-[10px] text-slate-600">
                        {PLAN_LABELS[g.plan] || g.plan} •{' '}
                        {g.expiresAt ? `Bitiş: ${new Date(g.expiresAt).toLocaleDateString('tr-TR')}` : 'Süresiz'}
                        {g.username ? ` • Hesap: @${g.username}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleCopyKey(g.rawKey)}
                      className="px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === g.rawKey ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedKey === g.rawKey ? 'Kopyalandı' : 'Kopyala'}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* License Directory Table */}
        <section className="bg-white border border-slate-300 rounded-md shadow-xs overflow-hidden">
          <div className="p-3 bg-slate-50 border-b border-slate-300 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Anahtar, müşteri, telefon, e-posta, kullanıcı..."
                  className="pl-8 pr-3 py-1.5 border border-slate-300 rounded bg-white w-72"
                />
              </div>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded bg-white font-bold"
              >
                <option value="all">Tüm Durumlar</option>
                <option value="available">Kullanıma Hazır</option>
                <option value="active">Aktif</option>
                <option value="suspended">Askıda</option>
                <option value="revoked">İptal Edildi</option>
              </select>

              <select
                value={planFilter}
                onChange={(e) => setPlanFilter(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-300 rounded bg-white font-bold"
              >
                <option value="all">Tüm Paketler</option>
                <option value="ENTERPRISE_22">Enterprise 22</option>
                <option value="PRO_MULTI">PRO Çoklu</option>
                <option value="PRO_SINGLE">PRO Tek</option>
              </select>
            </div>

            <button
              type="button"
              onClick={loadLicenses}
              disabled={listBusy}
              className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${listBusy ? 'animate-spin' : ''}`} />
              <span>Yenile ({licenses.length})</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-white text-[10px] uppercase font-extrabold">
                <tr>
                  <th className="py-2.5 px-3">Anahtar / Plan</th>
                  <th className="py-2.5 px-2">Durum</th>
                  <th className="py-2.5 px-2">Müşteri / Kullanıcı</th>
                  <th className="py-2.5 px-2 text-center">Cihaz Kotası</th>
                  <th className="py-2.5 px-2">Geçerlilik</th>
                  <th className="py-2.5 px-3 text-right">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {licenses.map((lic) => {
                  const isExpanded = expandedLicenseId === lic.id;
                  return (
                    <React.Fragment key={lic.id}>
                      <tr className="hover:bg-slate-50">
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setExpandedLicenseId(isExpanded ? null : lic.id)}
                              className="p-0.5 rounded hover:bg-slate-200 text-slate-600 cursor-pointer"
                              title="Bağlı cihazları göster"
                            >
                              {isExpanded ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </button>
                            <div>
                              <div className="font-mono font-black text-slate-900">{lic.keyHint}</div>
                              <div className="text-[10px] font-bold text-slate-500">
                                {PLAN_LABELS[lic.plan] || lic.plan}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2">
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-extrabold ${
                              STATUS_BADGE[lic.status] || 'bg-slate-100 text-slate-700 border-slate-300'
                            }`}
                          >
                            {STATUS_LABEL[lic.status] || lic.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-2">
                          <div className="font-bold text-slate-900 flex flex-wrap items-center gap-1.5">
                            <span>{lic.customerName || lic.boundBusinessName || '—'}</span>
                            {lic.isIsolatedTenant && (
                              <span className="px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 text-[9px] font-mono font-bold">
                                İzole DB
                              </span>
                            )}
                            {lic.boundPlatform && (
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-700 border border-slate-300 text-[9px] font-mono">
                                {lic.boundPlatform}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] font-mono text-slate-600 flex flex-wrap items-center gap-1.5 mt-0.5">
                            {lic.boundUsername ? (
                              <>
                                <span className="font-bold text-slate-800">@{lic.boundUsername}</span>
                                {lic.boundUserFullName && <span>({lic.boundUserFullName})</span>}
                                {lic.boundUserLockedUntil && lic.boundUserLockedUntil > Date.now() && (
                                  <span className="px-1.5 rounded bg-red-100 text-red-800 border border-red-300 font-sans font-bold">
                                    Kilitli
                                  </span>
                                )}
                                {lic.boundUserIsActive === false && (
                                  <span className="px-1.5 rounded bg-amber-100 text-amber-800 border border-amber-300 font-sans font-bold">
                                    Pasif
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="text-slate-400">Hesap atanmadı (Düzenle ile ekleyin)</span>
                            )}
                          </div>
                          {(lic.contactPhone || lic.contactEmail) && (
                            <div className="text-[10px] text-slate-500 mt-0.5">
                              {[lic.contactPhone, lic.contactEmail].filter(Boolean).join(' • ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono font-bold">
                          <span className={lic.activationCount >= lic.maxActivations ? 'text-amber-700' : 'text-emerald-700'}>
                            {lic.activationCount} / {lic.maxActivations}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 font-mono text-[11px] text-slate-600">
                          {lic.expiresAt ? new Date(lic.expiresAt).toLocaleDateString('tr-TR') : 'Süresiz'}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(lic)}
                              className="p-1.5 rounded border border-slate-300 hover:bg-slate-100 text-slate-700 cursor-pointer"
                              title="Düzenle"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            {lic.status !== 'suspended' && lic.status !== 'revoked' && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(lic, 'suspended')}
                                className="p-1.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 cursor-pointer"
                                title="Askıya Al"
                              >
                                <Lock className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {(lic.status === 'suspended' || lic.status === 'revoked') && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(lic, lic.boundUsername ? 'active' : 'available')}
                                className="p-1.5 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 cursor-pointer"
                                title="Aktifleştir"
                              >
                                <Unlock className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {lic.status !== 'revoked' && (
                              <button
                                type="button"
                                onClick={() => handleStatusChange(lic, 'revoked')}
                                className="p-1.5 rounded border border-red-300 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer"
                                title="İptal Et"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50">
                          <td colSpan={6} className="px-6 py-3 border-t border-slate-200">
                            <div className="flex items-center justify-between mb-2">
                              <div className="text-[11px] font-black text-slate-700 flex items-center gap-1.5">
                                <Laptop className="w-3.5 h-3.5 text-slate-600" />
                                <span>Bağlı Cihazlar ({lic.bindings.length})</span>
                                {lic.notes && <span className="font-normal text-slate-500">• Not: {lic.notes}</span>}
                              </div>
                              {lic.bindings.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleUnbindDevice(lic.id)}
                                  className="px-2.5 py-1 rounded bg-red-700 hover:bg-red-800 text-white text-[10px] font-bold cursor-pointer"
                                >
                                  Tüm Cihazları Sıfırla
                                </button>
                              )}
                            </div>

                            {lic.bindings.length === 0 ? (
                              <div className="text-[11px] text-slate-500 italic">Bu lisansa henüz cihaz bağlanmamış.</div>
                            ) : (
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                {lic.bindings.map((b) => (
                                  <div
                                    key={b.id}
                                    className="flex items-center justify-between gap-2 bg-white border border-slate-300 rounded px-3 py-2 text-[11px]"
                                  >
                                    <div>
                                      <div className="font-bold text-slate-900">
                                        {b.device_name || 'Bilinmeyen Cihaz'} ({b.os_platform || '?'} / {b.os_arch || '?'})
                                      </div>
                                      <div className="font-mono text-[10px] text-slate-500">
                                        FP: {b.machine_fingerprint.slice(0, 18)}... • Son görülme:{' '}
                                        {b.last_seen_at ? new Date(b.last_seen_at).toLocaleString('tr-TR') : '—'}
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => handleUnbindDevice(lic.id, b.id)}
                                      className="p-1.5 rounded border border-red-200 hover:bg-red-50 text-red-700 cursor-pointer"
                                      title="Bu cihazı ayır"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
                {licenses.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500 font-semibold">
                      Kayıtlı lisans bulunamadı.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
        </>
        )}

        {activeTab === 'remote' && (
          <section className="space-y-4">
            {/* Connect by Support Code Bar */}
            <div className="bg-white border border-slate-300 rounded-md p-4 shadow-xs flex flex-wrap items-center justify-between gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  loadRemoteSessionDetail(connectCodeInput);
                }}
                className="flex flex-wrap items-center gap-2 flex-1"
              >
                <input
                  type="text"
                  value={connectCodeInput}
                  onChange={(e) => setConnectCodeInput(e.target.value.toUpperCase())}
                  placeholder="Müşteri Destek Kodu (örn: TG-SUP-A1B2C3)"
                  className="px-3 py-2 border border-slate-300 rounded font-mono text-xs w-72 uppercase"
                />
                <button
                  type="submit"
                  disabled={remoteBusy || !connectCodeInput.trim()}
                  className="px-4 py-2 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  Oturuma Bağlan
                </button>
              </form>
              <button
                type="button"
                onClick={() => {
                  loadRemoteSessions();
                  if (selectedRemoteDetail?.sessionCode) {
                    loadRemoteSessionDetail(selectedRemoteDetail.sessionCode);
                  }
                }}
                disabled={remoteListBusy || remoteBusy}
                className="px-3 py-2 rounded bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${remoteListBusy || remoteBusy ? 'animate-spin' : ''}`} />
                <span>Oturumları Yenile</span>
              </button>
            </div>

            {/* Active Customer Sessions Directory */}
            <div className="bg-white border border-slate-300 rounded-md shadow-xs overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-300 text-xs font-black text-slate-900 flex items-center justify-between">
                <span>Aktif Müşteri Destek Oturumları (Windows / macOS / Tüm Linux Dağıtımları)</span>
                <span className="text-[11px] font-normal text-slate-500">
                  Müşteri Ayarlar &rarr; Genel &rarr; İzinli Kod Üret ile açar
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-900 text-white text-[10px] uppercase font-extrabold">
                    <tr>
                      <th className="py-2 px-3">Destek Kodu</th>
                      <th className="py-2 px-2">İşletme / Müşteri</th>
                      <th className="py-2 px-2">İşletim Sistemi / Linux Dağıtımı</th>
                      <th className="py-2 px-2">Yetki Kapsamı</th>
                      <th className="py-2 px-2">Bitiş</th>
                      <th className="py-2 px-3 text-right">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {remoteSessions.map((rs) => (
                      <tr key={rs.sessionCode} className="hover:bg-slate-50">
                        <td className="py-2 px-3 font-mono font-black text-emerald-900">{rs.sessionCode}</td>
                        <td className="py-2 px-2">
                          <div className="font-bold text-slate-900">{rs.businessName}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            {rs.source === 'remote_agent' ? 'Uzak Terminal Ajanı' : 'Yerel Sunucu'} • v{rs.appVersion}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-[11px]">
                          <div className="font-bold">{rs.distroName || rs.osPlatform}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            {rs.osPlatform} / {rs.osArch}
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-extrabold ${
                              rs.scope === 'full_assisted'
                                ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                                : 'bg-sky-100 text-sky-900 border-sky-300'
                            }`}
                          >
                            {rs.scope === 'full_assisted' ? 'Tam Yardımlı Onarım' : 'Sadece Teşhis'}
                          </span>
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px]">
                          {new Date(rs.expiresAt).toLocaleTimeString('tr-TR')}
                        </td>
                        <td className="py-2 px-3 text-right space-x-1">
                          <button
                            type="button"
                            onClick={() => loadRemoteSessionDetail(rs.sessionCode)}
                            className="px-2.5 py-1 rounded bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Yönet
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRevokeRemoteSession(rs.sessionCode)}
                            className="px-2 py-1 rounded border border-red-300 text-red-700 hover:bg-red-50 text-[11px] font-bold cursor-pointer"
                          >
                            Kapat
                          </button>
                        </td>
                      </tr>
                    ))}
                    {remoteSessions.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          Şu anda aktif destek oturumu yok. Müşteriden aldığı <span className="font-mono font-bold">TG-SUP-...</span> kodunu yukarıya girerek de bağlanabilirsiniz.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Selected Customer Remote Diagnostics & Repair Workspace */}
            {selectedRemoteDetail && (
              <div className="space-y-4">
                <div className="bg-white border-2 border-emerald-600 rounded-md p-4 shadow-sm space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                    <div>
                      <div className="text-sm font-black text-slate-900 flex items-center gap-2">
                        <Activity className="w-4 h-4 text-emerald-700" />
                        <span>
                          {selectedRemoteDetail.diagnostics?.business?.businessName || selectedRemoteDetail.businessId} —{' '}
                          <span className="font-mono text-emerald-800">{selectedRemoteDetail.sessionCode}</span>
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 font-mono">
                        {selectedRemoteDetail.diagnostics?.host?.distroName} ({selectedRemoteDetail.diagnostics?.host?.platform}/
                        {selectedRemoteDetail.diagnostics?.host?.arch}) • Sektör:{' '}
                        {selectedRemoteDetail.diagnostics?.business?.primarySector} • Mod:{' '}
                        {selectedRemoteDetail.scope === 'full_assisted' ? 'Tam Yardımlı Onarım Açık' : 'Salt Okunur Teşhis'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevokeRemoteSession(selectedRemoteDetail.sessionCode)}
                      className="px-3 py-1.5 rounded bg-red-700 hover:bg-red-800 text-white text-xs font-bold cursor-pointer"
                    >
                      Oturumu Sonlandır
                    </button>
                  </div>

                  {/* Health KPIs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2 text-xs">
                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold">Aktif Ürün</div>
                      <div className="text-sm font-black font-mono">
                        {selectedRemoteDetail.diagnostics?.health?.productsCount ?? 0}
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold">RAM Boş / Toplam</div>
                      <div className="text-sm font-black font-mono">
                        {selectedRemoteDetail.diagnostics?.host?.memoryFreeMb ?? 0} /{' '}
                        {selectedRemoteDetail.diagnostics?.host?.memoryTotalMb ?? 0} MB
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold">Terazi Hatası</div>
                      <div
                        className={`text-sm font-black font-mono ${
                          (selectedRemoteDetail.diagnostics?.health?.scaleErrorsCount ?? 0) > 0
                            ? 'text-red-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {selectedRemoteDetail.diagnostics?.health?.scaleErrorsCount ?? 0}
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold">Takılan Scraper</div>
                      <div className="text-sm font-black font-mono">
                        {selectedRemoteDetail.diagnostics?.health?.stuckScraperJobsCount ?? 0}
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold">Kilitli Kasiyer</div>
                      <div className="text-sm font-black font-mono">
                        {selectedRemoteDetail.diagnostics?.health?.lockedUsersCount ?? 0}
                      </div>
                    </div>
                    <div className="p-2 rounded bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 font-bold">Açık Anomali</div>
                      <div className="text-sm font-black font-mono">
                        {selectedRemoteDetail.diagnostics?.health?.openAnomaliesCount ?? 0}
                      </div>
                    </div>
                  </div>

                  {/* Quick Remote Repair Actions */}
                  <div className="space-y-2">
                    <div className="text-xs font-black text-slate-900">Uzaktan Teşhis &amp; Onarım Araçları</div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={remoteBusy}
                        onClick={() => handleExecuteRemoteCommand('run_db_integrity_check')}
                        className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>SQLite Bütünlük Testi</span>
                      </button>
                      <button
                        type="button"
                        disabled={remoteBusy}
                        onClick={() => handleExecuteRemoteCommand('check_software_update')}
                        className="px-3 py-1.5 rounded bg-sky-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Server className="w-3.5 h-3.5" />
                        <span>Güncelleme Kontrolü</span>
                      </button>
                      <button
                        type="button"
                        disabled={remoteBusy || selectedRemoteDetail.scope !== 'full_assisted'}
                        onClick={() => handleExecuteRemoteCommand('create_safety_backup')}
                        className="px-3 py-1.5 rounded bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                      >
                        Şifreli Güvenlik Yedeği Al
                      </button>
                      <button
                        type="button"
                        disabled={remoteBusy || selectedRemoteDetail.scope !== 'full_assisted'}
                        onClick={() => handleExecuteRemoteCommand('reset_stuck_jobs_and_scales')}
                        className="px-3 py-1.5 rounded bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                      >
                        <Scale className="w-3.5 h-3.5" />
                        <span>Takılan Terazi &amp; Scraper İşlerini Sıfırla</span>
                      </button>
                      <button
                        type="button"
                        disabled={remoteBusy || selectedRemoteDetail.scope !== 'full_assisted'}
                        onClick={() => handleExecuteRemoteCommand('clear_login_lockouts')}
                        className="px-3 py-1.5 rounded bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                      >
                        Kilitli Kullanıcı Girişlerini Aç
                      </button>
                      <button
                        type="button"
                        disabled={remoteBusy || selectedRemoteDetail.scope !== 'full_assisted'}
                        onClick={() => handleExecuteRemoteCommand('diagnose_and_reset_hardware')}
                        className="px-3 py-1.5 rounded bg-cyan-700 text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                      >
                        Donanım Teşhis &amp; Sıfırla
                      </button>
                      <button
                        type="button"
                        disabled={remoteBusy || selectedRemoteDetail.scope !== 'full_assisted'}
                        onClick={() => handleExecuteRemoteCommand('sync_catalog_and_prices')}
                        className="px-3 py-1.5 rounded bg-violet-700 text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                      >
                        Katalog &amp; Fiyat Senkronize Et
                      </button>
                      <button
                        type="button"
                        disabled={remoteBusy || selectedRemoteDetail.scope !== 'full_assisted'}
                        onClick={() => handleExecuteRemoteCommand('trigger_remote_update')}
                        className="px-3 py-1.5 rounded bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-45"
                      >
                        Güncelleme Bildirimi Gönder
                      </button>
                    </div>

                    {/* Send Support Notice */}
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={supportNoticeDraft}
                        onChange={(e) => setSupportNoticeDraft(e.target.value)}
                        placeholder="Müşteri POS ekranına destek notu gönder..."
                        className="flex-1 min-w-[240px] px-2.5 py-1.5 border border-slate-300 rounded text-xs"
                      />
                      <button
                        type="button"
                        disabled={remoteBusy || selectedRemoteDetail.scope !== 'full_assisted' || !supportNoticeDraft.trim()}
                        onClick={async () => {
                          const msg = supportNoticeDraft.trim();
                          await handleExecuteRemoteCommand('send_support_notice', { message: msg }, 'Destek mesajı gönderildi.');
                          setSupportNoticeDraft('');
                        }}
                        className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Mesaj Gönder</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Remote Feature Flags Editor + Command History */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="bg-white border border-slate-300 rounded-md p-4 shadow-xs space-y-2.5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-black text-slate-900">Uzaktan Modül &amp; Özellik Onarımı (30 Anahtar)</h3>
                      <button
                        type="button"
                        disabled={remoteBusy || selectedRemoteDetail.scope !== 'full_assisted'}
                        onClick={() =>
                          handleExecuteRemoteCommand(
                            'update_feature_flags',
                            { featureFlags: remoteFlagsDraft, easyMode: remoteEasyModeDraft },
                            'Müşteri modül ayarları güncellendi.'
                          )
                        }
                        className="px-3 py-1 rounded bg-emerald-700 text-white text-[11px] font-black cursor-pointer disabled:opacity-45"
                      >
                        Değişiklikleri Müşteriye Uygula
                      </button>
                    </div>
                    <label className="flex items-center gap-2 p-2 rounded bg-slate-50 border border-slate-200 text-xs font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={remoteEasyModeDraft}
                        disabled={selectedRemoteDetail.scope !== 'full_assisted'}
                        onChange={(e) => setRemoteEasyModeDraft(e.target.checked)}
                      />
                      <span>Esnaf Kolay Modu (Büyük Dokunmatik Kasa)</span>
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-64 overflow-y-auto pr-1 text-[11px]">
                      {SECTOR_FEATURE_TOGGLES.map((t) => (
                        <label
                          key={t.key}
                          className="flex items-center gap-2 px-2 py-1.5 rounded border border-slate-200 bg-slate-50 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={remoteFlagsDraft[t.key] !== false}
                            disabled={selectedRemoteDetail.scope !== 'full_assisted'}
                            onChange={(e) =>
                              setRemoteFlagsDraft((prev) => ({ ...prev, [t.key]: e.target.checked }))
                            }
                          />
                          <span className="truncate font-semibold">{t.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white border border-slate-300 rounded-md p-4 shadow-xs space-y-2.5">
                    <h3 className="text-xs font-black text-slate-900">Uzaktan Komut &amp; Teşhis Günlüğü</h3>
                    <div className="space-y-1.5 max-h-72 overflow-y-auto text-[11px]">
                      {(selectedRemoteDetail.commands || []).map((cmd: any) => (
                        <div key={cmd.id} className="p-2 rounded border border-slate-200 bg-slate-50">
                          <div className="flex items-center justify-between font-bold">
                            <span className="font-mono text-slate-900">{cmd.commandType}</span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] ${
                                cmd.status === 'completed'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : cmd.status === 'pending'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-red-100 text-red-900'
                              }`}
                            >
                              {cmd.status}
                            </span>
                          </div>
                          {cmd.errorMessage && <div className="text-red-700 mt-0.5">{cmd.errorMessage}</div>}
                          {cmd.result && (
                            <pre className="mt-1 p-1.5 bg-white border border-slate-200 rounded text-[10px] font-mono overflow-x-auto">
                              {JSON.stringify(cmd.result, null, 2)}
                            </pre>
                          )}
                        </div>
                      ))}
                      {(selectedRemoteDetail.commands || []).length === 0 && (
                        <div className="text-slate-500 italic">Bu oturumda henüz uzaktan komut çalıştırılmadı.</div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* TAB: SYSTEM HEALTH, LOCAL DB, SECTOR ISOLATION & FULL CONTROL */}
        {activeTab === 'system' && (
          <section className="space-y-4">
            <div className="bg-white border border-slate-300 rounded-md p-4 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-slate-900">
                    Sistem Sağlığı, Yerel SQLite Veritabanı ve Sektör İzolasyonu
                  </h2>
                  <p className="text-[11px] text-slate-600">
                    Tüm veritabanı, kullanıcı kilitleri, donanım durumları ve güncellemeleri tek panelden kontrol edin.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={systemBusy}
                  onClick={loadSystemOverview}
                  className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {systemBusy ? 'Kontrol Ediliyor...' : 'Canlı Yenile'}
                </button>
              </div>

              {systemActionResult && (
                <div className="p-2.5 rounded bg-emerald-50 border border-emerald-400 text-emerald-950 text-xs font-bold">
                  {systemActionResult}
                </div>
              )}

              {systemOverview ? (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                    <div className={`p-2.5 rounded border ${systemOverview.healthy ? 'bg-emerald-50 border-emerald-300' : 'bg-red-50 border-red-300'}`}>
                      <div className="text-[10px] font-bold text-slate-600">SQLite Bütünlük</div>
                      <div className="font-black text-sm font-mono uppercase">{systemOverview.integrity}</div>
                    </div>
                    <div className="p-2.5 rounded border bg-slate-50 border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">Aktif Ürün</div>
                      <div className="font-black text-sm font-mono">{systemOverview.counts?.products ?? 0}</div>
                    </div>
                    <div className="p-2.5 rounded border bg-slate-50 border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">Kategori</div>
                      <div className="font-black text-sm font-mono">{systemOverview.counts?.categories ?? 0}</div>
                    </div>
                    <div className="p-2.5 rounded border bg-slate-50 border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">Satış Kaydı</div>
                      <div className="font-black text-sm font-mono">{systemOverview.counts?.sales ?? 0}</div>
                    </div>
                    <div className="p-2.5 rounded border bg-slate-50 border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">İzole İşletme</div>
                      <div className="font-black text-sm font-mono">{systemOverview.counts?.isolatedTenants ?? 0}</div>
                    </div>
                    <div className="p-2.5 rounded border bg-slate-50 border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">Sürüm</div>
                      <div className="font-black text-sm font-mono">v {systemOverview.appVersion}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2.5 rounded border bg-slate-50 border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">Aktif Kullanıcı / Kilitli</div>
                      <div className="font-black font-mono">
                        {systemOverview.counts?.users ?? 0} /{' '}
                        <span className={(systemOverview.counts?.lockedUsers ?? 0) > 0 ? 'text-red-700' : 'text-emerald-700'}>
                          {systemOverview.counts?.lockedUsers ?? 0}
                        </span>
                      </div>
                    </div>
                    <div className="p-2.5 rounded border bg-slate-50 border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">Donanım / Terazi</div>
                      <div className="font-black font-mono">
                        {systemOverview.counts?.hardwareDevices ?? 0} / {systemOverview.counts?.scaleProfiles ?? 0}
                      </div>
                    </div>
                    <div className="p-2.5 rounded border bg-slate-50 border-slate-200">
                      <div className="text-[10px] font-bold text-slate-600">Terazi / İş Hatası</div>
                      <div className="font-black font-mono">
                        {systemOverview.counts?.scaleErrors ?? 0} / {systemOverview.counts?.stuckScraperJobs ?? 0}
                      </div>
                    </div>
                    <div className="p-2.5 rounded border bg-sky-50 border-sky-200">
                      <div className="text-[10px] font-bold text-sky-800">Güncelleme Merkezi</div>
                      <div className="font-black text-sky-950">
                        {systemOverview.update?.updateAvailable
                          ? `Yeni: v ${systemOverview.update.latestVersion}`
                          : `Güncel (v ${systemOverview.update?.currentVersion || systemOverview.appVersion})`}
                      </div>
                    </div>
                  </div>

                  {/* Quick Full-Control Repair Buttons */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      disabled={systemBusy}
                      onClick={() => handleRunSystemAction('integrity_check', 'SQLite Bütünlük Testi')}
                      className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      SQLite Bütünlük Testi
                    </button>
                    <button
                      type="button"
                      disabled={systemBusy}
                      onClick={() => handleRunSystemAction('create_backup', 'Şifreli Yedek')}
                      className="px-3 py-1.5 rounded bg-indigo-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Şifreli Güvenlik Yedeği Al
                    </button>
                    <button
                      type="button"
                      disabled={systemBusy}
                      onClick={() => handleRunSystemAction('reset_hardware_states', 'Donanım Sıfırlama')}
                      className="px-3 py-1.5 rounded bg-cyan-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Donanım &amp; Terazi Hatalarını Sıfırla
                    </button>
                    <button
                      type="button"
                      disabled={systemBusy}
                      onClick={() => handleRunSystemAction('reset_stuck_jobs', 'Takılan İş Temizleme')}
                      className="px-3 py-1.5 rounded bg-amber-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Takılan İşleri Temizle
                    </button>
                    <button
                      type="button"
                      disabled={systemBusy}
                      onClick={() => handleRunSystemAction('unlock_all_users', 'Kilit Açma')}
                      className="px-3 py-1.5 rounded bg-emerald-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Tüm Kullanıcı Kilitlerini Aç
                    </button>
                    <button
                      type="button"
                      disabled={systemBusy}
                      onClick={() => handleRunSystemAction('check_updates', 'Güncelleme Kontrolü')}
                      className="px-3 py-1.5 rounded bg-sky-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Güncellemeleri Sessiz Kontrol Et
                    </button>
                  </div>

                  {/* Sector Isolation Breakdown + Registered Businesses */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2">
                    <div className="border border-slate-200 rounded p-3 space-y-2">
                      <div className="text-xs font-black text-slate-900">Sektör Bazlı Ürün Ayrımı</div>
                      <div className="flex flex-wrap gap-1.5">
                        {(systemOverview.sectorBreakdown || []).map((s: any) => (
                          <span
                            key={s.sectorKey}
                            className="px-2.5 py-1 rounded bg-slate-100 border border-slate-300 text-[11px] font-bold font-mono text-slate-900"
                          >
                            {s.sectorKey}: {s.productCount}
                          </span>
                        ))}
                        {(systemOverview.sectorBreakdown || []).length === 0 && (
                          <span className="text-xs text-slate-500 italic">Henüz aktif ürün yok.</span>
                        )}
                      </div>
                    </div>

                    <div className="border border-slate-200 rounded p-3 space-y-2">
                      <div className="text-xs font-black text-slate-900">Kayıtlı İşletmeler &amp; Sektörler</div>
                      <div className="space-y-1 max-h-40 overflow-y-auto text-[11px]">
                        {(systemOverview.businesses || []).map((b: any) => (
                          <div
                            key={b.id}
                            className="flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-slate-50 border border-slate-200"
                          >
                            <div className="font-bold text-slate-900 truncate">
                              {b.name} <span className="text-slate-500 font-mono">({b.primarySector})</span>
                            </div>
                            <div className="font-mono text-slate-700 shrink-0">
                              {b.productsCount} ürün · {b.salesCount} satış
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-500 py-4">Sistem özeti yükleniyor...</div>
              )}
            </div>
          </section>
        )}

        {/* TAB 3: EMBEDDED LIVE POS APPLICATION TEST WORKSPACE */}
        {activeTab === 'pos_preview' && (
          <section className={posExpanded ? 'fixed inset-0 z-50 bg-slate-950 flex flex-col p-2 gap-2' : 'space-y-3'}>
            <div className="bg-white border border-slate-300 rounded-md p-2.5 sm:p-3 shadow-xs flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-black text-slate-900">Canlı POS Uygulama Test Alanı</span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="text-[11px] text-slate-600">
                  Müşteri arayüzünün birebir çalışan sürümü — lisans aktivasyonu, 22 sektör ve kasa satışı burada test edilir.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPosViewport('full')}
                    className={`px-2.5 py-1 rounded text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                      posViewport === 'full' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Tam Genişlik
                  </button>
                  <button
                    type="button"
                    onClick={() => setPosViewport('desktop')}
                    className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                      posViewport === 'desktop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Laptop className="w-3 h-3" />
                    <span>1280px</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPosViewport('tablet')}
                    className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                      posViewport === 'tablet' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Tablet className="w-3 h-3" />
                    <span>1024px</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleLaunchDirectPosTest}
                  disabled={directPosBusy}
                  className="px-3 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-black flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 shadow-xs"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{directPosBusy ? 'Açılıyor...' : 'Test Kasasına Direkt Gir'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleGenerateQuickTestLicense}
                  disabled={quickTestBusy}
                  className="px-3 py-1.5 rounded bg-sky-700 hover:bg-sky-600 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{quickTestBusy ? 'Üretiliyor...' : 'Hızlı Test Lisansı Üret'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPosPreviewKey((k) => k + 1)}
                  className="px-3 py-1.5 rounded bg-slate-100 hover:bg-slate-200 border border-slate-300 text-slate-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Yenile</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPosExpanded((v) => !v)}
                  className="px-3 py-1.5 rounded bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {posExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                  <span>{posExpanded ? 'Konsola Küçült' : 'Tam Ekran Test Et'}</span>
                </button>

                <a
                  href="/?pos_preview=1"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Yeni Sekmede Aç</span>
                </a>
              </div>
            </div>

            {quickTestKey && (
              <div className="bg-emerald-50 border border-emerald-400 rounded-md px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
                <div className="flex flex-wrap items-center gap-2 text-emerald-950">
                  <KeyRound className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span className="font-bold">Test Lisans Anahtarı:</span>
                  <code className="font-mono font-black bg-white border border-emerald-300 px-2 py-0.5 rounded select-all">
                    {quickTestKey}
                  </code>
                  <span className="text-emerald-800 text-[11px]">
                    (Kayıt kutusuna otomatik dolduruldu; dilerseniz "Test Kasasına Direkt Gir" ile doğrudan geçebilirsiniz)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyKey(quickTestKey)}
                  className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedKey === quickTestKey ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedKey === quickTestKey ? 'Kopyalandı' : 'Anahtarı Kopyala'}</span>
                </button>
              </div>
            )}

            <div className={`bg-slate-900 border border-slate-400 rounded-md overflow-hidden shadow-md flex justify-center ${posExpanded ? 'flex-1 min-h-0' : ''}`}>
              <div
                data-pos-embedded="1"
                className={`relative overflow-hidden [transform:translateZ(0)] w-full transition-all duration-150 ${
                  posViewport === 'tablet'
                    ? 'max-w-[1024px] border-x border-slate-700'
                    : posViewport === 'desktop'
                    ? 'max-w-[1280px] border-x border-slate-700'
                    : 'max-w-full'
                } ${posExpanded ? 'h-full' : 'h-[calc(100vh-235px)] min-h-[540px]'}`}
              >
                {renderPosPreview ? (
                  renderPosPreview({
                    previewKey: posPreviewKey,
                    initialLicenseKey: quickTestKey,
                    externalAuthSession: posTestSession,
                    onDirectAdminTestEnter: handleLaunchDirectPosTest,
                    directAdminTestBusy: directPosBusy,
                    onAdminRegisterFallback: handleAdminRegisterFallback,
                  })
                ) : (
                  <iframe
                    key={posPreviewKey}
                    src={`/?pos_preview=1&v=${posPreviewKey}`}
                    title="TG POS Canlı Uygulama Önizleme"
                    className="w-full h-full border-0 bg-slate-950"
                  />
                )}
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Full License & Customer Account Edit Modal */}
      {editingLicense && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white border border-slate-400 rounded-md shadow-2xl p-5 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
              <div>
                <h3 className="text-sm font-black text-slate-900 flex items-center gap-2">
                  <span>Lisans &amp; Müşteri Hesabı Düzenle</span>
                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 border border-slate-300">
                    {editingLicense.keyHint}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Firma bilgileri, lisans durumu, müşteri kullanıcı adı, şifre sıfırlama ve bağlı cihazları tek ekrandan yönetin.
                  {editingLicense.isIsolatedTenant && editingLicense.boundBusinessId && (
                    <span className="ml-1 font-mono text-indigo-700 font-bold">
                      (Kiracı: {editingLicense.boundBusinessId})
                    </span>
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingLicense(null)}
                className="text-slate-500 hover:text-slate-800 font-bold cursor-pointer px-2 py-1"
              >
                Kapat
              </button>
            </div>

            {/* Section 1: License & Company Info */}
            <div className="space-y-2.5 border border-slate-200 rounded-md p-3.5 bg-slate-50/70">
              <div className="font-black text-slate-800 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-slate-600" />
                <span>1. Lisans &amp; Firma Bilgileri</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Lisans Durumu</label>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm((p) => ({ ...p, status: e.target.value as any }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-bold"
                  >
                    <option value="available">Kullanıma Hazır</option>
                    <option value="active">Aktif</option>
                    <option value="suspended">Askıda</option>
                    <option value="revoked">İptal Edildi</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Paket</label>
                  <select
                    value={editForm.plan}
                    onChange={(e) => setEditForm((p) => ({ ...p, plan: e.target.value as any }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-bold"
                  >
                    <option value="ENTERPRISE_22">Enterprise 22 Sektör</option>
                    <option value="PRO_MULTI">PRO Çoklu Şube</option>
                    <option value="PRO_SINGLE">PRO Tek Kasa</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Maks. Cihaz Kotası</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={editForm.maxActivations}
                    onChange={(e) => setEditForm((p) => ({ ...p, maxActivations: Number(e.target.value) || 1 }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Müşteri / Firma Adı</label>
                  <input
                    type="text"
                    value={editForm.customerName}
                    onChange={(e) => setEditForm((p) => ({ ...p, customerName: e.target.value }))}
                    placeholder="Örn: Yılmaz Market"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Telefon</label>
                  <input
                    type="text"
                    value={editForm.contactPhone}
                    onChange={(e) => setEditForm((p) => ({ ...p, contactPhone: e.target.value }))}
                    placeholder="05xx xxx xx xx"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">E-posta</label>
                  <input
                    type="email"
                    value={editForm.contactEmail}
                    onChange={(e) => setEditForm((p) => ({ ...p, contactEmail: e.target.value }))}
                    placeholder="musteri@firma.com"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Bitiş Tarihi (Boş bırakılırsa süresiz)</label>
                  <div className="flex gap-1.5">
                    <input
                      type="date"
                      value={editForm.expiresDate}
                      onChange={(e) => setEditForm((p) => ({ ...p, expiresDate: e.target.value }))}
                      className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditForm((p) => ({
                          ...p,
                          expiresDate: new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 10),
                        }))
                      }
                      className="px-2 py-1 border border-slate-300 rounded bg-white hover:bg-slate-100 font-bold text-[10px] cursor-pointer"
                    >
                      +30g
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setEditForm((p) => ({
                          ...p,
                          expiresDate: new Date(Date.now() + 365 * 86400_000).toISOString().slice(0, 10),
                        }))
                      }
                      className="px-2 py-1 border border-slate-300 rounded bg-white hover:bg-slate-100 font-bold text-[10px] cursor-pointer"
                    >
                      +1 Yıl
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditForm((p) => ({ ...p, expiresDate: '' }))}
                      className="px-2 py-1 border border-slate-300 rounded bg-white hover:bg-slate-100 font-bold text-[10px] cursor-pointer"
                    >
                      Süresiz
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Askıya Alma Nedeni</label>
                  <input
                    type="text"
                    value={editForm.suspendedReason}
                    onChange={(e) => setEditForm((p) => ({ ...p, suspendedReason: e.target.value }))}
                    placeholder="Sadece askıdaysa açıklama girin"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Yönetici Notları</label>
                <textarea
                  rows={2}
                  value={editForm.notes}
                  onChange={(e) => setEditForm((p) => ({ ...p, notes: e.target.value }))}
                  className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                />
              </div>
            </div>

            {/* Section 2: Customer Account Credentials */}
            <div className="space-y-2.5 border border-sky-300 rounded-md p-3.5 bg-sky-50/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-black text-sky-950 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-sky-700" />
                  <span>2. Müşteri Hesabı (Kullanıcı Adı &amp; Şifre)</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-extrabold ${
                    editingLicense.boundUserId
                      ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                      : 'bg-amber-100 text-amber-900 border-amber-300'
                  }`}
                >
                  {editingLicense.boundUserId
                    ? `Bağlı Hesap: @${editingLicense.boundUsername}`
                    : 'Hesap Yok — Kaydederken Oluşturulacak'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Kullanıcı Adı {!editingLicense.boundUserId && '(Yeni hesap için gerekli)'}
                  </label>
                  <input
                    type="text"
                    value={editForm.username}
                    onChange={(e) => setEditForm((p) => ({ ...p, username: e.target.value }))}
                    placeholder="örn: ahmetmarket"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Ad Soyad / Yetkili</label>
                  <input
                    type="text"
                    value={editForm.fullName}
                    onChange={(e) => setEditForm((p) => ({ ...p, fullName: e.target.value }))}
                    placeholder="örn: Ahmet Yılmaz"
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Yetki Rolü</label>
                  <select
                    value={editForm.role}
                    onChange={(e) => setEditForm((p) => ({ ...p, role: e.target.value as ManagedUserRole }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white font-bold"
                  >
                    {Object.entries(ROLE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>{label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    {editingLicense.boundUserId ? 'Yeni Şifre (Değiştirmek istemiyorsanız boş bırakın)' : 'Şifre (En az 6 karakter)'}
                  </label>
                  <div className="flex gap-1">
                    <input
                      type={showEditPassword ? 'text' : 'password'}
                      value={editForm.password}
                      onChange={(e) => setEditForm((p) => ({ ...p, password: e.target.value }))}
                      placeholder={editingLicense.boundUserId ? 'Şifre sıfırla...' : '••••••'}
                      className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-300 rounded bg-white font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowEditPassword((v) => !v)}
                      className="px-2 border border-slate-300 rounded bg-white hover:bg-slate-100 cursor-pointer"
                      title="Göster / Gizle"
                    >
                      {showEditPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const pw = generateStrongCustomerPassword(12);
                        setEditForm((p) => ({ ...p, password: pw }));
                        setShowEditPassword(true);
                      }}
                      className="px-2 rounded bg-slate-900 text-white font-bold text-[10px] whitespace-nowrap cursor-pointer"
                      title="Güçlü rastgele şifre üret"
                    >
                      Üret
                    </button>
                    {editForm.password && (
                      <button
                        type="button"
                        onClick={() => handleCopyKey(editForm.password)}
                        className="px-2 border border-slate-300 rounded bg-white hover:bg-slate-100 cursor-pointer"
                        title="Şifreyi kopyala"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {editingLicense.isIsolatedTenant && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    İzole İşletme Adı (Müşterinin kendi veritabanında güncellenir)
                  </label>
                  <input
                    type="text"
                    value={editForm.businessName}
                    onChange={(e) => setEditForm((p) => ({ ...p, businessName: e.target.value }))}
                    className="w-full px-2.5 py-1.5 border border-slate-300 rounded bg-white"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editForm.isActive}
                    onChange={(e) => setEditForm((p) => ({ ...p, isActive: e.target.checked }))}
                  />
                  <span>Müşteri hesabı aktif (girişe izin ver)</span>
                </label>

                {editingLicense.boundUserId &&
                  ((editingLicense.boundUserLockedUntil && editingLicense.boundUserLockedUntil > Date.now()) ||
                    editingLicense.boundUserFailedAttempts > 0) && (
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-100 border border-amber-400 text-amber-900 font-bold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editForm.unlockAccount}
                        onChange={(e) => setEditForm((p) => ({ ...p, unlockAccount: e.target.checked }))}
                      />
                      <span>
                        Hesap Kilidini Aç (Hatalı deneme: {editingLicense.boundUserFailedAttempts})
                      </span>
                    </label>
                  )}
              </div>

              <div className="text-[10px] text-slate-600 bg-white/80 border border-sky-200 rounded px-2.5 py-1.5">
                Şifreler sunucuda tek yönlü güvenli özet (scrypt) ile saklanır; eski şifre okunamaz, buradan yalnızca yeni şifre tanımlanabilir. Şifre sıfırlandığında müşterinin eski oturumları anında sonlandırılır.
              </div>
            </div>

            {/* Section 3: Bound Devices */}
            <div className="space-y-2 border border-slate-200 rounded-md p-3.5 bg-slate-50/70">
              <div className="flex items-center justify-between">
                <div className="font-black text-slate-800 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                  <Laptop className="w-3.5 h-3.5 text-slate-600" />
                  <span>
                    3. Bağlı Cihazlar ({editingLicense.activationCount} / {editingLicense.maxActivations})
                  </span>
                </div>
                {editingLicense.bindings.length > 0 && (
                  <button
                    type="button"
                    onClick={async () => {
                      await handleUnbindDevice(editingLicense.id);
                      setEditingLicense((prev) =>
                        prev ? { ...prev, bindings: [], activationCount: 0 } : null
                      );
                    }}
                    className="px-2 py-1 rounded bg-red-700 hover:bg-red-800 text-white text-[10px] font-bold cursor-pointer"
                  >
                    Tüm Cihazları Sıfırla
                  </button>
                )}
              </div>

              {editingLicense.bindings.length === 0 ? (
                <div className="text-[11px] text-slate-500 italic">Bu lisansa bağlı cihaz kaydı yok.</div>
              ) : (
                <div className="space-y-1.5">
                  {editingLicense.bindings.map((b) => (
                    <div
                      key={b.id}
                      className="flex items-center justify-between gap-2 bg-white border border-slate-300 rounded px-2.5 py-1.5 text-[11px]"
                    >
                      <div>
                        <span className="font-bold text-slate-900">
                          {b.device_name || 'Bilinmeyen Cihaz'} ({b.os_platform || '?'} / {b.os_arch || '?'})
                        </span>
                        <span className="ml-2 font-mono text-[10px] text-slate-500">
                          FP: {b.machine_fingerprint.slice(0, 14)}...
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          await handleUnbindDevice(editingLicense.id, b.id);
                          setEditingLicense((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  bindings: prev.bindings.filter((x) => x.id !== b.id),
                                  activationCount: Math.max(0, prev.activationCount - 1),
                                }
                              : null
                          );
                        }}
                        className="p-1 rounded border border-red-200 hover:bg-red-50 text-red-700 cursor-pointer"
                        title="Cihazı ayır"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setEditingLicense(null)}
                className="px-3.5 py-2 border border-slate-300 rounded font-bold cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="px-5 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white rounded font-black cursor-pointer"
              >
                {editSaving ? 'Kaydediliyor...' : 'Tüm Değişiklikleri Kaydet'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* Change Password Modal */}
      {isChangePassOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleChangePassword}
            className="w-full max-w-sm bg-white border border-slate-400 rounded-md shadow-2xl p-5 space-y-3 text-xs"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-sm font-black text-slate-900">Yönetici Şifresini Değiştir</h3>
              <button
                type="button"
                onClick={() => setIsChangePassOpen(false)}
                className="text-slate-500 hover:text-slate-800 font-bold cursor-pointer"
              >
                Kapat
              </button>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Mevcut Şifre</label>
              <input
                type="password"
                required
                value={currentPassInput}
                onChange={(e) => setCurrentPassInput(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Yeni Şifre (en az 8 karakter)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassInput}
                onChange={(e) => setNewPassInput(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsChangePassOpen(false)}
                className="px-3 py-1.5 border border-slate-300 rounded font-bold cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                disabled={changePassBusy}
                className="px-4 py-1.5 bg-slate-900 text-white rounded font-black cursor-pointer disabled:opacity-50"
              >
                {changePassBusy ? 'Kaydediliyor...' : 'Şifreyi Güncelle'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
