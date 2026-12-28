import React, { useEffect } from 'react';
import {
  ArrowRight,
  Cpu,
  KeyRound,
  Layers,
  LogOut,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { audioService } from '../../services/audioService';
import { restartPosApplication } from '../../services/appRecoveryService';
import { assistantEventBus } from '../../services/assistantEventBus';
import { APP_VERSION } from '../../shared/appVersion';
import { LicenseStatusSummary } from '../../types/pos';

interface WelcomeScreenProps {
  embedded?: boolean;
  onStartSetup: () => void;
  onReplaySplash: () => void;
  hasExistingSetup: boolean;
  licenseStatus?: LicenseStatusSummary | null;
  username?: string;
  onEnterPos?: () => void;
  onLogout?: () => void;
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({
  embedded = false,
  onStartSetup,
  onReplaySplash,
  hasExistingSetup,
  licenseStatus,
  username,
  onEnterPos,
  onLogout,
}) => {
  useEffect(() => {
    assistantEventBus.emitEvent({ type: 'welcome' });
  }, []);

  return (
    <div
      data-testid="tg-welcome-screen"
      className={`${
        embedded ? 'h-full w-full' : 'h-screen w-screen'
      } bg-[#020714] text-slate-100 flex items-center justify-center p-4 sm:p-6 lg:pl-[292px] overflow-y-auto select-none`}
    >
      <div className="relative z-20 w-full max-w-4xl bg-[#0b1325] border border-slate-700/80 rounded-lg shadow-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
        {/* Left Brand Panel */}
        <div className="lg:col-span-5 bg-[#060c1a] border-b lg:border-b-0 lg:border-r border-slate-800 p-6 flex flex-col justify-between gap-6">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
              alt="TG Yazar Kasa POS İkonu"
              className="w-10 h-10 object-contain rounded"
              loading="eager"
              decoding="async"
            />
            <div>
              <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-sky-400">
                Kurumsal Sürüm v {APP_VERSION}
              </div>
              <div className="text-base font-extrabold text-white tracking-tight">
                TG POS YAZAR KASA
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center justify-center py-2">
            <img
              src="/assets/aistudio/tg-logo-seffaf_8af6fcf2.png"
              alt="TG Yazar Kasa POS Logosu"
              className="w-44 h-44 object-contain"
              loading="eager"
              decoding="async"
            />
          </div>

          <div className="space-y-2 border-t border-slate-800 pt-4 text-xs text-slate-300">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-slate-400">Lisans Durumu</span>
              <span className="text-emerald-400 font-bold flex items-center gap-1">
                <KeyRound className="w-3 h-3" />
                <span>{licenseStatus?.keyHint || 'Aktif'}</span>
              </span>
            </div>
            {username && (
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-slate-400">Yetkili Kullanıcı</span>
                <span className="text-sky-300 font-bold">{username}</span>
              </div>
            )}
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-slate-400">Çekirdek Veritabanı</span>
              <span className="text-emerald-400 font-bold">İzole SQLite WAL</span>
            </div>
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-slate-400">Sektör Desteği</span>
              <span className="text-sky-300 font-bold">22 Modüler Sektör</span>
            </div>
          </div>
        </div>

        {/* Right Welcome & Launch Gate */}
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="space-y-1.5">
              <p className="text-xs font-mono uppercase tracking-[0.18em] text-emerald-400 font-bold">
                Lisans Doğrulandı · İşletme Kurulum Penceresi
              </p>
              <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
                Mağazanızı Dakikalar İçinde Hazırlayın
              </h1>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                TG Yazar Kasa POS; faaliyet gösterdiğiniz sektörü tanır, terazi, termal yazıcı ve
                yazar kasa (ÖKC) donanımlarınızı tarayarak sürücü profillerini otomatik kurar ve
                kasa ekranını işletmenize özel yapılandırır.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div className="p-3 rounded-md bg-slate-900/80 border border-slate-800 space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Layers className="w-4 h-4 text-sky-400" />
                  <span>22 Sektöre Tam Uyum</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Marketten parfümeriye, elektroniğe ve otomotiv yedek parçaya özel ekran yerleşimi.
                </p>
              </div>

              <div className="p-3 rounded-md bg-slate-900/80 border border-slate-800 space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Cpu className="w-4 h-4 text-emerald-400" />
                  <span>Evrensel Donanım &amp; ÖKC</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  RS-232, USB, Ethernet TCP, GİB GMP3 yazar kasa ve terazi otomatik sürücü kurulumu.
                </p>
              </div>

              <div className="p-3 rounded-md bg-slate-900/80 border border-slate-800 space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <Sparkles className="w-4 h-4 text-amber-400" />
                  <span>TG Smart Scraper</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  Otomatik barkod doğrulama, fiyat istihbaratı ve yerel ürün katalog aktarımı.
                </p>
              </div>

              <div className="p-3 rounded-md bg-slate-900/80 border border-slate-800 space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Lisans &amp; Güvenlik Koruması</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-snug">
                  TOTP 2FA, yerel SQLite veritabanı ve değiştirilemez SHA-256 denetim günlüğü.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2.5 pt-2 border-t border-slate-800">
            <button
              type="button"
              data-testid="welcome-start-setup-btn"
              onClick={() => {
                audioService.clickKey();
                onStartSetup();
              }}
              className="w-full py-3.5 px-5 rounded-md bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white font-extrabold text-sm flex items-center justify-center gap-2 border border-emerald-400/40 shadow-lg cursor-pointer transition-colors"
            >
              <span>{hasExistingSetup ? 'Yeniden Kurulum Yap / Sektör Seç' : 'Sektör Kurulumuna Başla'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {hasExistingSetup && onEnterPos ? (
                <button
                  type="button"
                  data-testid="welcome-continue-pos-btn"
                  onClick={() => {
                    audioService.clickKey();
                    onEnterPos();
                  }}
                  className="py-2.5 px-3 rounded-md bg-sky-700 hover:bg-sky-600 text-white font-bold text-xs flex items-center justify-center gap-1.5 border border-sky-500/40 cursor-pointer transition-colors"
                >
                  <span>Kasayı Aç</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                onLogout && (
                  <button
                    type="button"
                    data-testid="welcome-logout-btn"
                    onClick={() => {
                      audioService.clickKey();
                      onLogout();
                    }}
                    className="py-2.5 px-3 rounded-md bg-slate-800 hover:bg-rose-950/70 text-slate-100 font-bold text-xs flex items-center justify-center gap-1.5 border border-slate-600 cursor-pointer transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5 text-rose-400" />
                    <span>Güvenli Çıkış</span>
                  </button>
                )
              )}

              <button
                type="button"
                data-testid="welcome-replay-splash-btn"
                onClick={() => {
                  audioService.clickKey();
                  onReplaySplash();
                }}
                className="py-2.5 px-3 rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 font-semibold text-xs flex items-center justify-center gap-1.5 border border-slate-700 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
                <span>Açılışı Tekrar Oynat</span>
              </button>

              <button
                type="button"
                data-testid="welcome-restart-app-btn"
                onClick={() => {
                  audioService.clickKey();
                  restartPosApplication();
                }}
                title="Donma veya takılma durumunda verileri koruyarak uygulamayı yeniden başlatır"
                className="py-2.5 px-3 rounded-md bg-slate-900 hover:bg-amber-950/60 text-amber-200 font-semibold text-xs flex items-center justify-center gap-1.5 border border-amber-700/60 cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                <span>Uygulamayı Yeniden Başlat</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
