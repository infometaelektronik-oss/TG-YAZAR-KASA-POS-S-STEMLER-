import React, { useCallback, useEffect, useState } from 'react';
import {
  checkForUpdates,
  getDesktopDiagnostics,
  getUpdateHistory,
  getUpdateStatus,
  prepareUpdate,
  rollbackUpdate,
  runAppRepair,
  runCleanReinstall,
  setUpdateChannel,
} from '../../services/apiClient';
import { APP_VERSION } from '../../shared/appVersion';
import {
  AlertTriangle,
  Cpu,
  Database,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  History,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wrench,
} from 'lucide-react';

interface UpdateCenterPanelProps {
  onStatus?: (msg: string, type?: 'ok' | 'err') => void;
}

const CHANNEL_LABELS: Record<'STABLE' | 'BETA' | 'DEVELOPER', string> = {
  STABLE: 'STABLE (Kararlı Sürüm)',
  BETA: 'BETA (Erken Test)',
  DEVELOPER: 'DEVELOPER (Geliştirici)',
};

const STATUS_LABELS: Record<string, { label: string; badgeClass: string }> = {
  idle: { label: 'Hazır', badgeClass: 'bg-slate-200 text-slate-900' },
  checking: { label: 'Denetleniyor...', badgeClass: 'bg-sky-100 text-sky-900' },
  up_to_date: { label: 'Güncel', badgeClass: 'bg-emerald-100 text-emerald-900' },
  update_available: { label: 'Yeni Güncelleme Hazır', badgeClass: 'bg-amber-100 text-amber-950' },
  downloading: { label: 'İndiriliyor', badgeClass: 'bg-blue-100 text-blue-900' },
  verifying: { label: 'SHA-256 & İmza Doğrulanıyor', badgeClass: 'bg-indigo-100 text-indigo-900' },
  ready_to_install: { label: 'Kuruluma Hazır (Doğrulandı)', badgeClass: 'bg-emerald-100 text-emerald-900' },
  installing: { label: 'Kuruluyor', badgeClass: 'bg-blue-100 text-blue-900' },
  rolled_back: { label: 'Önceki Sürüme Geri Alındı', badgeClass: 'bg-amber-100 text-amber-950' },
  error: { label: 'Engellendi / Hata', badgeClass: 'bg-red-100 text-red-900' },
};

const formatMb = (bytes?: number) => {
  if (!bytes || bytes <= 0) return '-';
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const UpdateCenterPanel: React.FC<UpdateCenterPanelProps> = ({ onStatus }) => {
  const [diag, setDiag] = useState<any>(null);
  const [updateState, setUpdateState] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [deferredUntilLater, setDeferredUntilLater] = useState(false);

  const [showReleaseNotes, setShowReleaseNotes] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showCleanModal, setShowCleanModal] = useState(false);
  const [cleanCheckbox, setCleanCheckbox] = useState(false);
  const [cleanPhrase, setCleanPhrase] = useState('');
  const [preserveDbOnClean, setPreserveDbOnClean] = useState(true);

  const desktopBridge = (typeof window !== 'undefined' ? (window as any).tgDesktop : null) as any;

  const refreshAll = useCallback(async () => {
    setLoading(true);
    try {
      const screenHint =
        typeof window !== 'undefined'
          ? {
              screenWidth: window.screen?.width,
              screenHeight: window.screen?.height,
              devicePixelRatio: window.devicePixelRatio || 1,
            }
          : {};
      const [d, u, h] = await Promise.all([
        getDesktopDiagnostics(screenHint),
        getUpdateStatus().catch(() => null),
        getUpdateHistory().catch(() => []),
      ]);
      setDiag(d);
      if (u) setUpdateState(u);
      setHistory(Array.isArray(h) ? h : []);
    } catch (err: any) {
      onStatus?.(err?.message || 'Sistem uyumluluk taraması alınamadı.', 'err');
    } finally {
      setLoading(false);
    }
  }, [onStatus]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const handleCheckUpdates = async () => {
    setBusyAction('check');
    setDeferredUntilLater(false);
    try {
      if (desktopBridge?.updaterCheck) {
        await desktopBridge.updaterCheck().catch(() => null);
      }
      const next = await checkForUpdates();
      setUpdateState(next);
      const h = await getUpdateHistory().catch(() => []);
      setHistory(Array.isArray(h) ? h : []);
      if (next.status === 'error' && next.lastError) {
        onStatus?.(next.lastError, 'err');
      } else if (next.availableUpdate) {
        onStatus?.(`Yeni sürüm hazır: v${next.availableUpdate.version}`);
      } else {
        onStatus?.('Sistem güncel durumda.');
      }
    } catch (err: any) {
      onStatus?.(err?.message || 'Güncelleme kontrolü başarısız.', 'err');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInstallNow = async () => {
    setBusyAction('install');
    try {
      const staged = await prepareUpdate();
      setUpdateState(staged);
      const stagedPath = staged?.availableUpdate?.stagedFilePath;
      if (desktopBridge?.launchStagedInstaller && stagedPath) {
        const res = await desktopBridge.launchStagedInstaller(stagedPath);
        if (!res?.ok) {
          onStatus?.(res?.error || 'Kurulum paketi indirildi ancak başlatılamadı.', 'err');
          return;
        }
        onStatus?.('Doğrulanmış kurulum paketi başlatıldı. Müşteri veritabanınız yedeklendi.');
      } else {
        onStatus?.(
          stagedPath
            ? `Güncelleme paketi doğrulandı ve hazırlandı: ${stagedPath}`
            : 'Güncelleme paketi SHA-256 ile doğrulandı.'
        );
      }
      const h = await getUpdateHistory().catch(() => []);
      setHistory(Array.isArray(h) ? h : []);
    } catch (err: any) {
      onStatus?.(err?.message || 'Güncelleme hazırlanamadı.', 'err');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRepair = async () => {
    setBusyAction('repair');
    try {
      const res = await runAppRepair();
      await refreshAll();
      onStatus?.(
        res.ok
          ? `Uygulama ve SQLite veritabanı onarıldı (Bütünlük: ${res.dbIntegrity}). Müşteri verileri korundu.`
          : `Onarım uyarısı: ${res.dbIntegrity}`,
        res.ok ? 'ok' : 'err'
      );
    } catch (err: any) {
      onStatus?.(err?.message || 'Onarım başarısız.', 'err');
    } finally {
      setBusyAction(null);
    }
  };

  const handleRollback = async () => {
    setBusyAction('rollback');
    try {
      const next = await rollbackUpdate('Kullanıcı tarafından Güncelleme Merkezi üzerinden geri alındı');
      setUpdateState(next);
      const h = await getUpdateHistory().catch(() => []);
      setHistory(Array.isArray(h) ? h : []);
      onStatus?.(`Önceki sürüm kaydına geri dönüldü (${next.previousVersion || next.currentVersion}).`);
    } catch (err: any) {
      onStatus?.(err?.message || 'Geri dönüş başarısız.', 'err');
    } finally {
      setBusyAction(null);
    }
  };

  const handleCleanReinstall = async () => {
    setBusyAction('clean');
    try {
      const res = await runCleanReinstall(cleanCheckbox, cleanPhrase, preserveDbOnClean);
      setShowCleanModal(false);
      setCleanCheckbox(false);
      setCleanPhrase('');
      await refreshAll();
      onStatus?.(res.message);
    } catch (err: any) {
      onStatus?.(err?.message || 'Temiz kurulum başlatılamadı.', 'err');
    } finally {
      setBusyAction(null);
    }
  };

  const statusMeta = STATUS_LABELS[updateState?.status || 'idle'] || STATUS_LABELS.idle;

  return (
    <div className="space-y-3 text-xs" data-testid="update-center-panel">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white border border-slate-700 rounded-sm p-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-black text-sm flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>TG POS Güncelleme &amp; Platform Uyumluluk Merkezi</span>
          </div>
          <div className="text-[11px] text-slate-300 mt-0.5">
            TG POS Otomatik Güncelleme Servisi • Tüm müşteri kayıtları %100 yerel SQLite üzerinde saklanır (Bulut DB Yok).
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`px-2 py-0.5 rounded-sm font-black text-[10px] ${statusMeta.badgeClass}`}>
            {statusMeta.label}
          </span>
          {desktopBridge?.openDataDir && (
            <button
              type="button"
              onClick={() => desktopBridge.openDataDir()}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-sm text-[10px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <FolderOpen className="w-3 h-3" />
              <span>Yerel Veri Klasörü</span>
            </button>
          )}
          {desktopBridge?.openLogsDir && (
            <button
              type="button"
              onClick={() => desktopBridge.openLogsDir()}
              className="px-2 py-1 bg-slate-800 hover:bg-slate-700 border border-slate-600 rounded-sm text-[10px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <FileText className="w-3 h-3" />
              <span>Log Klasörü</span>
            </button>
          )}
        </div>
      </div>

      {/* System & Hardware Diagnostics Card */}
      <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-black flex items-center gap-1.5 text-slate-900">
            <Cpu className="w-4 h-4 text-[#0b238c]" /> Otomatik Sistem, Donanım ve Yerel SQLite Analizi
          </span>
          <button
            type="button"
            onClick={refreshAll}
            disabled={loading}
            className="px-2.5 py-1 bg-slate-800 text-white font-bold rounded-sm text-[10px] flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Sistemi Yeniden Tara</span>
          </button>
        </div>

        {diag ? (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5">
              <div className="p-2 bg-slate-50 border border-slate-300 rounded-sm">
                <div className="text-[10px] font-bold text-slate-500">İŞLETİM SİSTEMİ</div>
                <div className="font-black text-[11px] text-slate-900">{diag.os?.name}</div>
                <div className="text-[10px] font-mono text-slate-500">{diag.os?.release}</div>
              </div>
              <div className="p-2 bg-slate-50 border border-slate-300 rounded-sm">
                <div className="text-[10px] font-bold text-slate-500">MİMARİ &amp; RAM</div>
                <div className="font-black text-[11px] text-slate-900">
                  {diag.cpu?.normalizedArch?.toUpperCase()} ({diag.cpu?.bitness}-bit) • {diag.memory?.totalMb} MB
                </div>
                <div className="text-[10px] text-slate-600">{diag.cpu?.cores} çekirdek</div>
              </div>
              <div className="p-2 bg-slate-50 border border-slate-300 rounded-sm">
                <div className="text-[10px] font-bold text-slate-500">DİSK &amp; EKRAN</div>
                <div className="font-black text-[11px] text-slate-900">
                  {diag.disk?.freeMb !== null ? `${diag.disk.freeMb} MB Boş` : 'Hazır'} • {diag.disk?.writable ? 'Yazılabilir' : 'Salt Okunur'}
                </div>
                <div className="text-[10px] text-slate-600">
                  {diag.display?.screenWidth ? `${diag.display.screenWidth}×${diag.display.screenHeight}` : 'Çözünürlük otomatik'}
                </div>
              </div>
              <div className="p-2 bg-emerald-50 border border-emerald-400 rounded-sm">
                <div className="text-[10px] font-bold text-emerald-800">ÖNERİLEN ÇALIŞMA MODU</div>
                <div className="font-black text-[11px] text-emerald-950">{diag.recommendation?.strategyLabel}</div>
                <div className="text-[10px] font-mono text-emerald-900 truncate" title={diag.recommendation?.packageFilename}>
                  {diag.recommendation?.packageFilename}
                </div>
              </div>
            </div>

            {/* Local SQLite Zero-Cloud Attestation */}
            <div className="p-2 bg-blue-50 border border-blue-300 rounded-sm flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Database className="w-4 h-4 text-[#0b238c] flex-shrink-0" />
                <div>
                  <div className="font-black text-[11px] text-slate-900">
                    {diag.localDatabase?.engine} ({diag.localDatabase?.driver})
                  </div>
                  <div className="font-mono text-[10px] text-slate-700 break-all">
                    DB Yolu: {diag.localDatabase?.dbPath}
                  </div>
                </div>
              </div>
              <span className="px-2 py-0.5 bg-[#0b238c] text-white rounded-sm font-bold text-[10px]">
                Çevrimdışı Hazır
              </span>
            </div>

            {/* Warnings / Missing Dependencies */}
            {Array.isArray(diag.libraries?.missingDependencies) && diag.libraries.missingDependencies.length > 0 && (
              <div className="p-2 bg-red-50 border border-red-400 rounded-sm text-red-900 space-y-0.5">
                <div className="font-black flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" /> Eksik Sistem Bağımlılıkları:
                </div>
                {diag.libraries.missingDependencies.map((d: string, i: number) => (
                  <div key={i} className="text-[11px]">• {d}</div>
                ))}
              </div>
            )}
            {Array.isArray(diag.libraries?.warnings) && diag.libraries.warnings.length > 0 && (
              <div className="p-2 bg-amber-50 border border-amber-400 rounded-sm text-amber-950 space-y-0.5">
                {diag.libraries.warnings.map((w: string, i: number) => (
                  <div key={i} className="text-[11px]">• {w}</div>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="py-4 text-center text-slate-500">Donanım profili taranıyor...</div>
        )}
      </div>

      {/* Update Version & Channel Controls */}
      <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
            <div>
              <div className="text-[10px] font-bold text-slate-500">MEVCUT SÜRÜM</div>
              <div className="font-mono font-black text-sm text-slate-900">v{updateState?.currentVersion || APP_VERSION}</div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-slate-500">YENİ SÜRÜM</div>
              <div className="font-mono font-black text-sm text-[#0b238c]">
                {updateState?.availableUpdate ? `v${updateState.availableUpdate.version}` : 'Güncel'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-slate-500">YAYIN TARİHİ</div>
              <div className="font-mono text-[11px] font-bold text-slate-800">
                {updateState?.availableUpdate?.publishedAt
                  ? new Date(updateState.availableUpdate.publishedAt).toLocaleDateString('tr-TR')
                  : '-'}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold text-slate-500">DOSYA BOYUTU</div>
              <div className="font-mono text-[11px] font-bold text-slate-800">
                {formatMb(updateState?.availableUpdate?.sizeBytes)}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <label className="text-[10px] font-bold text-slate-600">Kanal:</label>
            <select
              value={updateState?.channel || 'STABLE'}
              onChange={async (e) => {
                try {
                  const next = await setUpdateChannel(e.target.value as any);
                  setUpdateState(next);
                  onStatus?.(`Güncelleme kanalı ${e.target.value} olarak ayarlandı.`);
                } catch (err: any) {
                  onStatus?.(err?.message || 'Kanal değiştirilemedi.', 'err');
                }
              }}
              className="px-2 py-1 border border-slate-400 rounded-sm bg-white font-bold text-[11px]"
            >
              {Object.entries(CHANNEL_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Download & Install Progress Bars */}
        {(updateState?.downloadProgress > 0 || updateState?.installProgress > 0) && (
          <div className="space-y-1.5 bg-slate-50 border border-slate-300 rounded-sm p-2">
            <div>
              <div className="flex justify-between text-[10px] font-bold text-slate-700 mb-0.5">
                <span>İndirme İlerlemesi</span>
                <span className="font-mono">%{updateState.downloadProgress || 0}</span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-[#0b238c] transition-all"
                  style={{ width: `${Math.min(100, updateState.downloadProgress || 0)}%` }}
                />
              </div>
            </div>
            <div>
              <div className="flex justify-between text-[10px] font-bold text-slate-700 mb-0.5">
                <span>Doğrulama &amp; Kurulum İlerlemesi</span>
                <span className="font-mono">%{updateState.installProgress || 0}</span>
              </div>
              <div className="w-full h-2 bg-slate-200 rounded-sm overflow-hidden">
                <div
                  className="h-full bg-emerald-600 transition-all"
                  style={{ width: `${Math.min(100, updateState.installProgress || 0)}%` }}
                />
              </div>
            </div>
          </div>
        )}

        {updateState?.lastError && (
          <div className="p-2 bg-red-50 border border-red-400 rounded-sm text-red-900 font-bold text-[11px]">
            {updateState.lastError}
          </div>
        )}

        {updateState?.availableUpdate && !deferredUntilLater && (
          <div className="p-2.5 bg-emerald-50 border border-emerald-400 rounded-sm flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-black text-emerald-950 flex items-center gap-1">
                <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                <span>v{updateState.availableUpdate.version} Cihazınız İçin Doğrulandı</span>
              </div>
              <div className="text-[11px] text-emerald-900">
                {updateState.availableUpdate.compatibilityMessage}
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={busyAction !== null || !updateState.availableUpdate.compatible}
                onClick={handleInstallNow}
                className="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white font-black rounded-sm flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Şimdi Güncelle</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDeferredUntilLater(true);
                  onStatus?.('Güncelleme bildirimi daha sonra hatırlatılmak üzere ertelendi.');
                }}
                className="px-2.5 py-1.5 bg-white border border-slate-400 text-slate-800 font-bold rounded-sm cursor-pointer"
              >
                Daha Sonra Hatırlat
              </button>
            </div>
          </div>
        )}

        {/* All Required Action Buttons */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleCheckUpdates}
            className="px-2.5 py-2 bg-[#0b238c] hover:bg-blue-900 text-white font-extrabold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'check' ? 'animate-spin' : ''}`} />
            <span>Güncellemeleri Kontrol Et</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null || !updateState?.availableUpdate?.compatible}
            onClick={handleInstallNow}
            className="px-2.5 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white font-extrabold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Şimdi Güncelle</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDeferredUntilLater(true);
              onStatus?.('Güncelleme daha sonra hatırlatılacak.');
            }}
            className="px-2.5 py-2 bg-slate-200 hover:bg-slate-300 text-slate-900 font-bold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <HardDrive className="w-3.5 h-3.5" />
            <span>Daha Sonra Hatırlat</span>
          </button>

          <button
            type="button"
            onClick={() => setShowReleaseNotes((p) => !p)}
            className="px-2.5 py-2 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Sürüm Notlarını Görüntüle</span>
          </button>

          <button
            type="button"
            onClick={() => setShowHistory((p) => !p)}
            className="px-2.5 py-2 bg-white hover:bg-slate-100 border border-slate-400 text-slate-900 font-bold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span>Güncelleme Geçmişi ({history.length})</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleRepair}
            className="px-2.5 py-2 bg-sky-700 hover:bg-sky-800 text-white font-extrabold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <Wrench className="w-3.5 h-3.5" />
            <span>Uygulama Onarımı</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleRollback}
            className="px-2.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-extrabold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Önceki Sürüme Geri Dönüş</span>
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => setShowCleanModal((p) => !p)}
            className="px-2.5 py-2 bg-rose-700 hover:bg-rose-800 text-white font-extrabold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Temiz Kurulum</span>
          </button>
        </div>
      </div>

      {/* Release Notes Panel */}
      {showReleaseNotes && (
        <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-black text-slate-900">
              Sürüm Notları ({updateState?.availableUpdate ? `v${updateState.availableUpdate.version}` : `v${updateState?.currentVersion || APP_VERSION}`})
            </span>
            <button
              type="button"
              onClick={() => setShowReleaseNotes(false)}
              className="px-2 py-0.5 bg-slate-200 rounded-sm font-bold text-[10px] cursor-pointer"
            >
              Kapat
            </button>
          </div>
          {updateState?.availableUpdate?.releaseNotes ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
              <div className="p-2 bg-emerald-50 border border-emerald-300 rounded-sm">
                <div className="font-black text-emerald-950 mb-1">Yenilikler</div>
                {(updateState.availableUpdate.releaseNotes.features || []).map((x: string, i: number) => (
                  <div key={i}>• {x}</div>
                ))}
              </div>
              <div className="p-2 bg-sky-50 border border-sky-300 rounded-sm">
                <div className="font-black text-sky-950 mb-1">Düzeltmeler</div>
                {(updateState.availableUpdate.releaseNotes.fixes || []).map((x: string, i: number) => (
                  <div key={i}>• {x}</div>
                ))}
              </div>
              <div className="p-2 bg-amber-50 border border-amber-300 rounded-sm">
                <div className="font-black text-amber-950 mb-1">Güvenlik</div>
                {(updateState.availableUpdate.releaseNotes.security || []).map((x: string, i: number) => (
                  <div key={i}>• {x}</div>
                ))}
              </div>
            </div>
          ) : (
            <div className="text-[11px] text-slate-600">
              Mevcut kurulu sürüm (v{updateState?.currentVersion || APP_VERSION}): 22 sektörlü yerel SQLite masaüstü altyapısı, çapraz platform donanım tanıma ve Ed25519 imzalı güncelleme motoru aktif.
            </div>
          )}
        </div>
      )}

      {/* Update History Drawer */}
      {showHistory && (
        <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-black text-slate-900">Güncelleme ve Bakım Geçmişi</span>
            <button
              type="button"
              onClick={() => setShowHistory(false)}
              className="px-2 py-0.5 bg-slate-200 rounded-sm font-bold text-[10px] cursor-pointer"
            >
              Kapat
            </button>
          </div>
          {history.length === 0 ? (
            <div className="text-slate-500 py-2">Henüz güncelleme veya onarım işlemi kaydedilmedi.</div>
          ) : (
            <div className="max-h-48 overflow-y-auto space-y-1">
              {history.map((h) => (
                <div key={h.id} className="p-1.5 bg-slate-50 border border-slate-300 rounded-sm flex items-center justify-between gap-2 text-[11px]">
                  <div>
                    <span className="font-mono font-bold text-[#0b238c] uppercase">{h.action}</span>{' '}
                    <span className="font-bold">v{h.fromVersion}{h.toVersion ? ` → v${h.toVersion}` : ''}</span>
                    <div className="text-[10px] text-slate-600">{h.message}</div>
                  </div>
                  <div className="text-right flex-shrink-0">
                    <span
                      className={`px-1.5 py-0.5 rounded-sm font-bold text-[9px] ${
                        h.status === 'ok'
                          ? 'bg-emerald-100 text-emerald-900'
                          : h.status === 'blocked'
                          ? 'bg-amber-100 text-amber-900'
                          : 'bg-red-100 text-red-900'
                      }`}
                    >
                      {h.status}
                    </span>
                    <div className="text-[9px] font-mono text-slate-500 mt-0.5">
                      {new Date(h.timestamp).toLocaleString('tr-TR')}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Clean Reinstall Confirmation Dialog */}
      {showCleanModal && (
        <div className="bg-rose-50 border-2 border-rose-500 rounded-sm p-3 space-y-2">
          <div className="font-black text-rose-950 flex items-center gap-1.5">
            <AlertTriangle className="w-4 h-4 text-rose-700" /> Temiz Kurulum Onayı (Güvenlik Yedekli)
          </div>
          <p className="text-[11px] text-rose-900">
            Bu işlem indirilen güncelleme önbelleğini sıfırlar ve temiz kurulum durumuna döner. İşlem öncesi otomatik güvenlik yedeği oluşturulur.
          </p>
          <label className="flex items-center gap-2 text-[11px] font-bold text-slate-900 cursor-pointer">
            <input
              type="checkbox"
              checked={preserveDbOnClean}
              onChange={(e) => setPreserveDbOnClean(e.target.checked)}
            />
            <span>Müşteri veritabanı kayıtlarını (ürünler, satışlar, cariler) koru</span>
          </label>
          <label className="flex items-center gap-2 text-[11px] font-bold text-rose-950 cursor-pointer">
            <input
              type="checkbox"
              checked={cleanCheckbox}
              onChange={(e) => setCleanCheckbox(e.target.checked)}
            />
            <span>Temiz kurulum başlatmak istediğimi onaylıyorum</span>
          </label>
          <div className="flex flex-wrap items-center gap-1.5">
            <input
              type="text"
              value={cleanPhrase}
              onChange={(e) => setCleanPhrase(e.target.value)}
              placeholder="Onay için yazın: TEMİZ KURULUMU ONAYLIYORUM"
              className="flex-1 min-w-[220px] px-2.5 py-1.5 border border-rose-400 rounded-sm bg-white font-mono text-[11px]"
            />
            <button
              type="button"
              disabled={busyAction !== null}
              onClick={handleCleanReinstall}
              className="px-3 py-1.5 bg-rose-700 text-white font-black rounded-sm cursor-pointer"
            >
              Temiz Kurulumu Başlat
            </button>
            <button
              type="button"
              onClick={() => setShowCleanModal(false)}
              className="px-2.5 py-1.5 bg-white border border-slate-400 text-slate-800 font-bold rounded-sm cursor-pointer"
            >
              Vazgeç
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
