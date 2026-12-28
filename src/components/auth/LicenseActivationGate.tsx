import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  KeyRound,
  Lock,
  LogIn,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { AuthUser, LicenseStatusSummary } from '../../types/pos';
import {
  clearApiBaseUrl,
  getApiBaseUrl,
  isNativeClient,
  loginWithLicense,
  registerIsolatedTenant,
  registerWithLicense,
  setApiBaseUrl,
  setAuthSession,
  testServerConnection,
} from '../../services/apiClient';
import { restartPosApplication } from '../../services/appRecoveryService';
import { APP_VERSION } from '../../shared/appVersion';
import { TgAiAssistantOverlay } from '../assistant/TgAiAssistantOverlay';

interface LicenseActivationGateProps {
  embedded?: boolean;
  initialLicenseKey?: string | null;
  onDirectAdminTestEnter?: () => Promise<void> | void;
  directAdminTestBusy?: boolean;
  onAdminRegisterFallback?: (payload: {
    username: string;
    fullName: string;
    password: string;
    licenseKey: string;
    businessName?: string;
  }) => Promise<{ token: string; user: AuthUser; license: LicenseStatusSummary }>;
  licenseStatus: LicenseStatusSummary | null;
  requiresAdminSetup: boolean;
  onAuthenticated: (user: AuthUser, license: LicenseStatusSummary) => Promise<void> | void;
  onReplaySplash?: () => void;
}

export const LicenseActivationGate: React.FC<LicenseActivationGateProps> = ({
  embedded = false,
  initialLicenseKey = null,
  onDirectAdminTestEnter,
  directAdminTestBusy = false,
  onAdminRegisterFallback,
  licenseStatus,
  requiresAdminSetup,
  onAuthenticated,
  onReplaySplash,
}) => {
  const defaultTab: 'register' | 'login' =
    licenseStatus?.requiresRegistration || requiresAdminSetup ? 'register' : 'login';

  const [tab, setTab] = useState<'register' | 'login'>(defaultTab);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Registration state
  const [regBusinessName, setRegBusinessName] = useState('');
  const [regFullName, setRegFullName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [regLicenseKey, setRegLicenseKey] = useState(() => initialLicenseKey || '');

  // Login state
  const [loginUsername, setLoginUsername] = useState(licenseStatus?.boundUsername || '');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLicenseKey, setLoginLicenseKey] = useState(() => initialLicenseKey || '');
  const [loginTenantId, setLoginTenantId] = useState('');
  const [mfaStep, setMfaStep] = useState(false);
  const [totpCode, setTotpCode] = useState('');

  // Central server URL configuration (for Android APK & remote Windows clients)
  const nativeClient = isNativeClient();
  const [showServerPanel, setShowServerPanel] = useState(() => nativeClient && !getApiBaseUrl());
  const [serverUrlInput, setServerUrlInput] = useState(() => getApiBaseUrl());
  const [serverBusy, setServerBusy] = useState(false);
  const [serverMsg, setServerMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const handleSaveServerUrl = async () => {
    setServerMsg(null);
    setServerBusy(true);
    try {
      const cleaned = serverUrlInput.trim();
      if (!cleaned) {
        clearApiBaseUrl();
        setServerUrlInput('');
        setServerMsg({ text: 'Yerel sunucu moduna dönüldü.', ok: true });
        return;
      }
      const res = await testServerConnection(cleaned);
      setApiBaseUrl(res.url);
      setServerUrlInput(res.url);
      setServerMsg({ text: `Bağlantı başarılı (${res.latencyMs} ms). Sunucu kaydedildi.`, ok: true });
      setErrorMsg(null);
    } catch (err: any) {
      setServerMsg({ text: err?.message || 'Sunucuya bağlanılamadı.', ok: false });
    } finally {
      setServerBusy(false);
    }
  };

  useEffect(() => {
    if (licenseStatus?.boundUsername && !loginUsername) {
      setLoginUsername(licenseStatus.boundUsername);
    }
  }, [licenseStatus?.boundUsername, loginUsername]);

  useEffect(() => {
    if (initialLicenseKey && initialLicenseKey.trim()) {
      const normalized = initialLicenseKey.trim().toUpperCase();
      setRegLicenseKey(normalized);
      if (!loginLicenseKey) setLoginLicenseKey(normalized);
      setErrorMsg(null);
    }
  }, [initialLicenseKey]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (regPassword !== regPasswordConfirm) {
      setErrorMsg('Şifre ve şifre tekrarı uyuşmuyor.');
      return;
    }
    if (regPassword.length < 6) {
      setErrorMsg('Şifre güvenlik gereği en az 6 karakter olmalıdır.');
      return;
    }

    setLoading(true);
    try {
      const payload = {
        username: regUsername.trim(),
        fullName: regFullName.trim() || regUsername.trim(),
        password: regPassword,
        licenseKey: regLicenseKey.trim().toUpperCase(),
        businessName: regBusinessName.trim() || undefined,
      };

      let res: { token: string; user: AuthUser; license: LicenseStatusSummary };
      try {
        res = await registerWithLicense(payload);
      } catch (primaryErr: any) {
        if (onAdminRegisterFallback && (primaryErr?.status === 403 || primaryErr?.status === 409)) {
          res = await onAdminRegisterFallback({
            ...payload,
            fullName: payload.fullName,
          });
        } else if (
          primaryErr?.status === 409 &&
          String(primaryErr?.message || '').toLocaleLowerCase('tr-TR').includes('ana işletme kurulumu')
        ) {
          const tenantRes = await registerIsolatedTenant({
            businessName: payload.businessName || payload.fullName || payload.username,
            primarySector: 'market',
            adminUsername: payload.username,
            adminFullName: payload.fullName,
            password: payload.password,
            licenseKey: payload.licenseKey,
          });
          res = {
            token: tenantRes.token,
            user: tenantRes.user,
            license: (tenantRes as any).license || {
              licensed: true,
              requiresRegistration: false,
              status: 'active',
              keyHint: tenantRes.licenseKey,
              boundUsername: tenantRes.user.username,
              boundBusinessId: tenantRes.tenantId,
              availablePoolCount: 0,
              activeLicensesCount: 1,
            },
          };
        } else {
          throw primaryErr;
        }
      }

      setAuthSession(res.token, res.user);
      setRegPassword('');
      setRegPasswordConfirm('');
      setRegLicenseKey('');
      await onAuthenticated(res.user, res.license);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Kayıt ve lisans aktivasyonu tamamlanamadı.');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);

    try {
      const res = await loginWithLicense({
        username: loginUsername.trim(),
        password: loginPassword,
        licenseKey: loginLicenseKey.trim().toUpperCase(),
        tenantId: loginTenantId.trim() || undefined,
        totpCode: mfaStep && totpCode.trim() ? totpCode.trim() : undefined,
      });

      if (res.mfaRequired) {
        setMfaStep(true);
        setLoading(false);
        return;
      }

      if (res.token && res.user && res.license) {
        setAuthSession(res.token, res.user);
        setLoginPassword('');
        setLoginLicenseKey('');
        setTotpCode('');
        setMfaStep(false);
        await onAuthenticated(res.user, res.license);
      } else {
        setErrorMsg('Beklenmeyen oturum yanıtı.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Giriş veya lisans doğrulaması başarısız.');
    } finally {
      setLoading(false);
    }
  };

  const hasActiveLocalLicense = Boolean(
    licenseStatus && licenseStatus.status === 'active' && licenseStatus.keyHint
  );

  return (
    <div
      data-testid="license-activation-gate"
      className={`${
        embedded ? 'h-full w-full' : 'h-screen w-screen'
      } bg-[#020714] text-slate-100 flex justify-center p-4 sm:p-6 lg:pl-[292px] overflow-y-auto select-none`}
    >
      <div className="relative z-20 my-auto w-full max-w-4xl bg-[#0b1325] border border-slate-700/80 rounded-lg shadow-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Brand & License Lock Panel */}
        <div className="lg:col-span-5 bg-[#060c1a] border-b lg:border-b-0 lg:border-r border-slate-800 p-6 flex flex-col justify-between gap-5">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
              alt="TG Yazar Kasa POS"
              className="w-10 h-10 object-contain rounded"
              loading="eager"
              decoding="async"
            />
            <div>
              <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-sky-400">
                Lisans Korumalı Erişim
              </div>
              <div className="text-base font-extrabold text-white tracking-tight">
                TG POS YAZAR KASA v {APP_VERSION}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center py-2">
            <img
              src="/assets/aistudio/tg-logo-seffaf_8af6fcf2.png"
              alt="TG POS"
              className="w-36 h-36 object-contain"
              loading="eager"
              decoding="async"
            />
          </div>

          <div className="space-y-2.5 text-xs">
            <div className="p-3 rounded-md bg-slate-900/90 border border-slate-800 space-y-1.5">
              <div className="flex items-center gap-2 font-extrabold text-amber-300">
                <Lock className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span>Zorunlu Kimlik &amp; Lisans Kapısı</span>
              </div>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                Kullanıcı adı, şifre ve resmi lisans anahtarınız doğrulanmadan satış kasası, ürün
                kataloğu, raporlar, donanım ve ayar modüllerine erişilemez.
              </p>
            </div>

            <div className="p-3 rounded-md bg-slate-900/80 border border-slate-800 space-y-1.5 font-mono text-[11px]">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Lisans Durumu</span>
                <span
                  className={
                    hasActiveLocalLicense
                      ? 'text-emerald-400 font-bold'
                      : 'text-amber-300 font-bold'
                  }
                >
                  {hasActiveLocalLicense ? 'Kayıtlı (Doğrulama Bekliyor)' : 'Aktivasyon Bekliyor'}
                </span>
              </div>
              {hasActiveLocalLicense && licenseStatus?.keyHint && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Kayıtlı Anahtar</span>
                  <span className="text-sky-300 font-bold">{licenseStatus.keyHint}</span>
                </div>
              )}
              {hasActiveLocalLicense && licenseStatus?.plan && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">Paket</span>
                  <span className="text-emerald-300 font-bold">{licenseStatus.plan}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-slate-400">Veri Depolama</span>
                <span className="text-emerald-400 font-bold">Yerel SQLite DB</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 pt-2 border-t border-slate-800">
            {onReplaySplash && (
              <button
                type="button"
                onClick={onReplaySplash}
                className="flex-1 py-2 px-2.5 rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 font-semibold text-[11px] flex items-center justify-center gap-1.5 border border-slate-700 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Açılış</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => restartPosApplication()}
              className="flex-1 py-2 px-2.5 rounded-md bg-slate-900 hover:bg-amber-950/60 text-amber-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 border border-amber-700/60 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
              <span>Yeniden Başlat</span>
            </button>
          </div>
        </div>

        {/* Right Form Panel: Register + License OR Licensed Sign-In */}
        <div className="lg:col-span-7 p-6 sm:p-7 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            {embedded && onDirectAdminTestEnter && (
              <div className="p-2.5 rounded-md bg-emerald-950/70 border border-emerald-500/60 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="text-emerald-100 font-semibold">
                  Yönetici POS Önizlemesi — Tek tıkla doğrudan test kasasına geçebilirsiniz
                </div>
                <button
                  type="button"
                  onClick={() => onDirectAdminTestEnter()}
                  disabled={directAdminTestBusy}
                  className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-extrabold text-[11px] whitespace-nowrap cursor-pointer"
                >
                  {directAdminTestBusy ? 'Açılıyor...' : 'Test Kasasına Direkt Gir'}
                </button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-900 border border-slate-800 rounded-md">
              <button
                type="button"
                data-testid="license-tab-register"
                onClick={() => {
                  setTab('register');
                  setErrorMsg(null);
                  setMfaStep(false);
                }}
                className={`py-2 px-3 rounded text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  tab === 'register'
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>İlk Kayıt &amp; Aktivasyon</span>
              </button>
              <button
                type="button"
                data-testid="license-tab-login"
                onClick={() => {
                  setTab('login');
                  setErrorMsg(null);
                }}
                className={`py-2 px-3 rounded text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  tab === 'login'
                    ? 'bg-sky-600 text-white shadow'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Müşteri Girişi</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => setShowServerPanel((v) => !v)}
                className="inline-flex items-center gap-1.5 text-slate-300 hover:text-sky-300 font-bold cursor-pointer"
              >
                <Server className="w-3.5 h-3.5 text-sky-400" />
                <span>
                  Sunucu Bağlantısı:{' '}
                  <span className="font-mono text-sky-300">
                    {getApiBaseUrl() || (nativeClient ? 'Ayarlanmadı!' : 'Yerel Sunucu')}
                  </span>
                </span>
              </button>
              {nativeClient && !getApiBaseUrl() && (
                <span className="text-amber-300 font-bold">Android için sunucu adresi girin</span>
              )}
            </div>

            {showServerPanel && (
              <div className="p-3 rounded-md bg-slate-900/95 border border-sky-700/70 space-y-2 text-[11px]">
                <div className="font-bold text-sky-200 flex items-center gap-1.5">
                  <Server className="w-3.5 h-3.5 text-sky-400" />
                  <span>Merkezi Lisans Sunucu Adresi (Android / Windows)</span>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={serverUrlInput}
                    onChange={(e) => setServerUrlInput(e.target.value)}
                    placeholder="https://sunucu-adresiniz.com veya http://192.168.1.10:3000"
                    className="flex-1 py-1.5 px-2.5 rounded border border-slate-700 bg-slate-950 text-white font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                  <button
                    type="button"
                    onClick={handleSaveServerUrl}
                    disabled={serverBusy}
                    className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white font-extrabold whitespace-nowrap cursor-pointer"
                  >
                    {serverBusy ? 'Test Ediliyor...' : 'Test Et ve Kaydet'}
                  </button>
                </div>
                {serverMsg && (
                  <div className={serverMsg.ok ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                    {serverMsg.text}
                  </div>
                )}
              </div>
            )}

            {errorMsg && (
              <div
                data-testid="license-gate-error"
                className="p-3 rounded-md bg-rose-950/80 border border-rose-500/70 text-rose-100 text-xs font-bold flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-rose-400 flex-shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {tab === 'register' ? (
              <form onSubmit={handleRegister} className="space-y-3 text-xs" data-testid="license-register-form">
                <div>
                  <h1 className="text-lg font-extrabold text-white">
                    Müşteri Hesabı Oluştur ve Lisansı Etkinleştir
                  </h1>
                  <p className="text-slate-400 text-[11px] mt-0.5">
                    İlk kullanımda kullanıcı adı, şifre ve size verilen resmi TG POS lisans kodunu girin.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">
                      Ad Soyad / Yetkili *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      data-testid="reg-fullname-input"
                      value={regFullName}
                      onChange={(e) => setRegFullName(e.target.value)}
                      placeholder="Örn. Ahmet Yılmaz"
                      className="w-full py-2 px-3 rounded border border-slate-700 bg-slate-900 text-white font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">
                      İşletme / Mağaza Adı (Opsiyonel)
                    </label>
                    <input
                      type="text"
                      data-testid="reg-business-input"
                      value={regBusinessName}
                      onChange={(e) => setRegBusinessName(e.target.value)}
                      placeholder="Örn. Yılmaz Market"
                      className="w-full py-2 px-3 rounded border border-slate-700 bg-slate-900 text-white font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-300 mb-1">
                    Kullanıcı Adı * (En az 3 karakter)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    data-testid="reg-username-input"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder="Örn. musteri1"
                    className="w-full py-2 px-3 rounded border border-slate-700 bg-slate-900 text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">
                      Şifre * (En az 6 karakter)
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      data-testid="reg-password-input"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full py-2 px-3 rounded border border-slate-700 bg-slate-900 text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-300 mb-1">
                      Şifre Tekrar *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      data-testid="reg-password-confirm-input"
                      value={regPasswordConfirm}
                      onChange={(e) => setRegPasswordConfirm(e.target.value)}
                      placeholder="••••••"
                      className="w-full py-2 px-3 rounded border border-slate-700 bg-slate-900 text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-amber-300 mb-1 flex items-center gap-1.5">
                    <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                    <span>Resmi Lisans Anahtarı *</span>
                  </label>
                  <input
                    type="text"
                    required
                    data-testid="reg-license-key-input"
                    value={regLicenseKey}
                    onChange={(e) =>
                      setRegLicenseKey(
                        e.target.value
                          .replace(/[\u200B-\u200D\uFEFF]/g, '')
                          .replace(/[–—]/g, '-')
                          .toUpperCase()
                      )
                    }
                    placeholder="TGPOS-XXXX-XXXX-XXXX-XXXX"
                    className="w-full py-2.5 px-3 rounded border-2 border-amber-500/60 bg-slate-950 text-amber-200 font-mono font-black tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-400"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  data-testid="reg-submit-btn"
                  className="w-full py-3 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg transition-colors"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{loading ? 'Lisans Doğrulanıyor...' : 'Kaydı Tamamla ve Lisansı Etkinleştir'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleLogin} className="space-y-3 text-xs" data-testid="license-login-form">
                <div>
                  <h1 className="text-lg font-extrabold text-white">
                    Lisanslı Operatör &amp; Müşteri Girişi
                  </h1>
                  <p className="text-slate-400 text-[11px] mt-0.5">
                    Sisteme erişmek için kayıtlı kullanıcı adınız, şifreniz ve aktif lisans anahtarınızı doğrulayın.
                  </p>
                </div>

                {requiresAdminSetup && (
                  <div className="p-3 rounded-md bg-amber-950/70 border border-amber-500/70 text-amber-100 text-[11px] space-y-2">
                    <div className="font-extrabold text-amber-300">
                      Henüz Kayıtlı Hesap Bulunmuyor (İlk Kurulum Gerekli)
                    </div>
                    <p className="leading-relaxed">
                      Varsayılan bir yönetici şifresi yoktur. İlk giriş için önce <strong>İlk Kayıt &amp; Aktivasyon</strong> sekmesinden kendi kullanıcı adınızı, şifrenizi ve lisans anahtarınızı oluşturmalısınız.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('register');
                        setErrorMsg(null);
                        if (loginLicenseKey && !regLicenseKey) {
                          setRegLicenseKey(loginLicenseKey);
                        }
                      }}
                      className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] cursor-pointer"
                    >
                      İlk Kayıt &amp; Aktivasyon Sekmesine Geç
                    </button>
                  </div>
                )}

                {!mfaStep ? (
                  <>
                    <div>
                      <label className="block font-bold text-slate-300 mb-1 flex items-center gap-1">
                        <Building2 className="w-3.5 h-3.5 text-slate-400" />
                        <span>İşletme Adı (Opsiyonel)</span>
                      </label>
                      <input
                        type="text"
                        value={loginTenantId}
                        onChange={(e) => setLoginTenantId(e.target.value)}
                        placeholder="Örn: Yılmaz Market (boş bırakabilirsiniz)"
                        className="w-full py-1.5 px-3 rounded border border-slate-700 bg-slate-900 text-white text-[11px]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-300 mb-1">Kullanıcı Adı *</label>
                      <input
                        type="text"
                        required
                        data-testid="login-username-input"
                        value={loginUsername}
                        onChange={(e) => setLoginUsername(e.target.value)}
                        placeholder="Kullanıcı adınız"
                        className="w-full py-2 px-3 rounded border border-slate-700 bg-slate-900 text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-slate-300 mb-1">Şifre *</label>
                      <input
                        type="password"
                        required
                        data-testid="login-password-input"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        placeholder="••••••"
                        className="w-full py-2 px-3 rounded border border-slate-700 bg-slate-900 text-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-sky-500"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-amber-300 mb-1 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5 text-amber-400" />
                        <span>Lisans Anahtarı *</span>
                      </label>
                      <input
                        type="text"
                        required
                        data-testid="login-license-key-input"
                        value={loginLicenseKey}
                        onChange={(e) =>
                          setLoginLicenseKey(
                            e.target.value
                              .replace(/[\u200B-\u200D\uFEFF]/g, '')
                              .replace(/[–—]/g, '-')
                              .toUpperCase()
                          )
                        }
                        placeholder="TGPOS-XXXX-XXXX-XXXX-XXXX"
                        className="w-full py-2.5 px-3 rounded border-2 border-amber-500/60 bg-slate-950 text-amber-200 font-mono font-black tracking-wider focus:outline-none focus:ring-2 focus:ring-amber-400"
                      />
                    </div>
                  </>
                ) : (
                  <div className="space-y-3">
                    <div className="p-3 rounded bg-sky-950/70 border border-sky-500/60 text-sky-100 flex items-start gap-2">
                      <ShieldCheck className="w-4 h-4 text-sky-400 flex-shrink-0 mt-0.5" />
                      <span>
                        Hesabınızda iki faktörlü doğrulama (TOTP 2FA) aktif. Authenticator uygulamanızdaki 6 haneli kodu girin.
                      </span>
                    </div>
                    <div>
                      <label className="block font-bold text-slate-300 mb-1">6 Haneli TOTP Kodu *</label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        autoFocus
                        value={totpCode}
                        onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="123456"
                        className="w-full py-2.5 px-3 rounded border border-sky-500 bg-slate-950 text-white font-mono text-center text-lg tracking-[0.35em] font-black"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setMfaStep(false);
                        setTotpCode('');
                      }}
                      className="text-[11px] font-bold text-slate-300 hover:text-white underline cursor-pointer"
                    >
                      Bilgilere geri dön
                    </button>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  data-testid="login-submit-btn"
                  className="w-full py-3 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg transition-colors"
                >
                  <LogIn className="w-4 h-4" />
                  <span>{loading ? 'Doğrulanıyor...' : mfaStep ? '2FA Kodunu Doğrula' : 'Lisansla Giriş Yap'}</span>
                </button>
              </form>
            )}
          </div>

          <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400">
            <span>SHA-256 Lisans Doğrulama · Brute-Force Korumalı</span>
            <span>Yerel Bilgisayar Veritabanı</span>
          </div>
        </div>
      </div>

      {/* Pre-login TG AI Customer Helper (zero business data exposure before auth) */}
      <TgAiAssistantOverlay
        activeContext="auth_gate"
        mode="auth_helper"
        isFirstRegister={tab === 'register'}
      />
    </div>
  );
};
