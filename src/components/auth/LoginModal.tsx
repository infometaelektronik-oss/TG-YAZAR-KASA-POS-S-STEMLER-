import React, { useState } from 'react';
import { AuthUser, LicenseStatusSummary } from '../../types/pos';
import { loginWithLicense, setAuthSession } from '../../services/apiClient';
import { LogIn, AlertTriangle, X, ShieldCheck, Building2, KeyRound } from 'lucide-react';

interface LoginModalProps {
  isOpen: boolean;
  onClose?: () => void;
  onAuthenticated: (user: AuthUser, license?: LicenseStatusSummary) => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  onAuthenticated,
}) => {
  const [tenantId, setTenantId] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [licenseKey, setLicenseKey] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [mfaStep, setMfaStep] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setLoading(true);
    try {
      const payload: {
        username: string;
        password: string;
        licenseKey: string;
        tenantId?: string;
        totpCode?: string;
      } = {
        username: username.trim(),
        password,
        licenseKey: licenseKey.trim().toUpperCase(),
      };
      if (tenantId.trim()) {
        payload.tenantId = tenantId.trim();
      }
      if (mfaStep && totpCode.trim()) {
        payload.totpCode = totpCode.trim();
      }

      const res = await loginWithLicense(payload);

      if (res.mfaRequired) {
        setMfaStep(true);
        setLoading(false);
        return;
      }

      if (res.token && res.user) {
        setAuthSession(res.token, res.user);
        setPassword('');
        setLicenseKey('');
        setTotpCode('');
        setMfaStep(false);
        onAuthenticated(res.user, res.license);
      } else {
        setErrorMsg('Beklenmeyen oturum yanıtı.');
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Giriş veya lisans doğrulaması başarısız.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white border-2 border-slate-500 rounded-md shadow-2xl w-full max-w-sm overflow-hidden text-slate-900">
        <div className="bg-gradient-to-r from-[#040e47] to-[#0b238c] text-white px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img
              src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
              alt="TG POS"
              className="w-5 h-5 object-contain rounded-sm"
            />
            <h2 className="text-sm font-black">TG POS Lisanslı Operatör Girişi</h2>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="p-1 rounded hover:bg-white/20 text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form onSubmit={handleLogin} className="p-4 space-y-3 text-xs">
          <p className="text-slate-600 font-medium">
            Kullanıcı adı, şifre ve aktif lisans anahtarınızı doğrulayarak operatör oturumu açın.
          </p>

          {errorMsg && (
            <div className="p-2 rounded bg-red-50 border border-red-400 text-red-900 font-bold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {!mfaStep ? (
            <>
              <div>
                <label className="block font-bold text-slate-700 mb-1 flex items-center gap-1">
                  <Building2 className="w-3.5 h-3.5 text-slate-500" />
                  <span>İşletme / Kiracı Kodu (Opsiyonel):</span>
                </label>
                <input
                  type="text"
                  value={tenantId}
                  onChange={(e) => setTenantId(e.target.value)}
                  placeholder="Boş bırakın (Ana Mağaza) veya ten_..."
                  className="w-full py-1.5 px-2.5 rounded border border-slate-300 font-mono text-[11px] bg-slate-50"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Kullanıcı Adı *:</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Kullanıcı adı"
                  className="w-full py-2 px-2.5 rounded border border-slate-400 font-mono font-bold bg-white"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Şifre *:</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full py-2 px-2.5 rounded border border-slate-400 font-mono font-bold bg-[#fffcd6]"
                />
              </div>

              <div>
                <label className="block font-bold text-amber-900 mb-1 flex items-center gap-1">
                  <KeyRound className="w-3.5 h-3.5 text-amber-700" />
                  <span>Lisans Anahtarı *:</span>
                </label>
                <input
                  type="text"
                  required
                  value={licenseKey}
                  onChange={(e) => setLicenseKey(e.target.value.toUpperCase())}
                  placeholder="TGPOS-XXXX-XXXX-XXXX-XXXX"
                  className="w-full py-2 px-2.5 rounded border-2 border-amber-500 font-mono font-black tracking-wide bg-amber-50 text-slate-900"
                />
              </div>
            </>
          ) : (
            <div className="space-y-2.5">
              <div className="p-2.5 rounded bg-sky-50 border border-sky-400 text-sky-950 font-semibold flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-sky-700 flex-shrink-0 mt-0.5" />
                <span>
                  Hesabınızda iki faktörlü doğrulama (TOTP 2FA) aktif. Authenticator uygulamanızdaki 6 haneli kodu girin.
                </span>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">6 Haneli TOTP Kodu:</label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="123456"
                  className="w-full py-2 px-2.5 rounded border border-slate-400 font-mono text-center text-base tracking-[0.35em] font-black bg-[#fffcd6]"
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  setMfaStep(false);
                  setTotpCode('');
                  setErrorMsg(null);
                }}
                className="text-[11px] font-bold text-slate-600 hover:text-slate-900 underline cursor-pointer"
              >
                Kullanıcı bilgilerine geri dön
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded bg-gradient-to-b from-[#16a34a] to-[#052e16] hover:brightness-110 disabled:opacity-50 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow"
          >
            <LogIn className="w-4 h-4" />
            <span>{loading ? 'Doğrulanıyor...' : mfaStep ? '2FA Kodunu Doğrula' : 'Lisansla Oturum Aç'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
