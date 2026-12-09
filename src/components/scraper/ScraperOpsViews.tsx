import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  XCircle,
  Pause,
  Play,
  RotateCcw,
  Save,
  HardDriveDownload,
  ShieldAlert,
  Lock,
  Star,
} from 'lucide-react';

interface ScraperOpsViewsProps {
  section: string;
  images: any[];
  imports: any[];
  quarantine: any[];
  jobs: any[];
  logs: any[];
  performance: any;
  settings: any;
  onJobAction: (jobId: string, action: 'pause' | 'resume' | 'cancel' | 'retry') => Promise<void>;
  onQuarantineDecision: (id: string, decision: 'approve' | 'reject') => Promise<void>;
  onSaveSettings: (nextSettings: any) => Promise<void>;
  onCreateBackup: () => Promise<void>;
  onSelectPrimaryImage?: (productId: string, imageId: string) => Promise<void>;
}

export const ScraperOpsViews: React.FC<ScraperOpsViewsProps> = ({
  section,
  images,
  imports,
  quarantine,
  jobs,
  logs,
  performance,
  settings,
  onJobAction,
  onQuarantineDecision,
  onSaveSettings,
  onCreateBackup,
  onSelectPrimaryImage,
}) => {
  const [settingsDraft, setSettingsDraft] = useState<any>(settings || {});
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (settings) setSettingsDraft(settings);
  }, [settings]);

  // 8. GÖRSEL YÖNETİMİ
  if (section === 'images') {
    return (
      <div className="space-y-3">
        <div className="bg-white border border-slate-300 rounded p-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-black text-slate-900">SHA-256 Tekilleştirilmiş Ürün Görsel Havuzu</h2>
            <p className="text-xs text-slate-600">
              Toplam {images.length} doğrulanmış ürün görseli. Kullanıcı tarafından kilitlenen görseller scraper güncellemelerinde korunur.
            </p>
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
          {images.map((img: any) => {
            const isLocked = Boolean(img.user_selected_locked);
            const isPrimary = Boolean(img.is_primary);
            return (
              <div
                key={img.id}
                className={`bg-white border rounded p-2 flex flex-col justify-between gap-1.5 ${
                  isLocked ? 'border-emerald-600 ring-1 ring-emerald-500/30' : 'border-slate-300'
                }`}
              >
                <div className="h-28 bg-white border border-slate-200 rounded flex items-center justify-center p-0.5 overflow-hidden relative">
                  <img
                    src={img.local_path || img.image_url}
                    alt={img.product_name}
                    referrerPolicy="no-referrer"
                    className="w-[92%] h-[92%] object-contain scale-[1.06]"
                    loading="lazy"
                  />
                  <div className="absolute top-1 left-1 flex flex-col gap-0.5">
                    {isPrimary && (
                      <span className="px-1.5 py-0.5 rounded bg-blue-700 text-white text-[9px] font-extrabold inline-flex items-center gap-0.5">
                        <Star className="w-2.5 h-2.5" />
                        <span>Ana</span>
                      </span>
                    )}
                    {isLocked && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[9px] font-extrabold inline-flex items-center gap-0.5">
                        <Lock className="w-2.5 h-2.5" />
                        <span>Kullanıcı Seçimi Kilitli</span>
                      </span>
                    )}
                  </div>
                </div>
                <div>
                  <div className="font-bold text-[11px] text-slate-900 truncate">{img.product_name}</div>
                  <div className="text-[9px] font-mono text-slate-500 truncate">
                    {img.license_type} • #{(img.sha256_hash || '').slice(0, 8)}
                  </div>
                </div>
                {onSelectPrimaryImage && img.product_id && (
                  <button
                    type="button"
                    disabled={isLocked && isPrimary}
                    onClick={() => onSelectPrimaryImage(img.product_id, img.id)}
                    className="w-full py-1 rounded bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-[10px] font-extrabold cursor-pointer"
                  >
                    {isLocked && isPrimary ? 'Ana Görsel (Kilitli)' : 'Ana Görsel Yap'}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 9. ÜRÜN AKTARIM MERKEZİ
  if (section === 'imports') {
    return (
      <div className="bg-white border border-slate-300 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold">
          OTOMATİK POS KATALOĞU AKTARIM MERKEZİ ({imports.length} İzlenebilirlik Kaydı)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 border-b border-slate-300 text-[10px] font-extrabold uppercase text-slate-600">
              <tr>
                <th className="py-2 px-3">Kaynak Ürün</th>
                <th className="py-2 px-2">POS Hedef Ürün</th>
                <th className="py-2 px-2">Kategori</th>
                <th className="py-2 px-2 text-right font-mono">POS Fiyat</th>
                <th className="py-2 px-2 text-right font-mono">Güven</th>
                <th className="py-2 px-3">Durum</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {imports.map((im: any) => (
                <tr key={im.id} className="hover:bg-slate-50">
                  <td className="py-2 px-3">
                    <div className="font-bold text-slate-900">{im.raw_title}</div>
                    <div className="text-[10px] text-slate-500">{im.source_name || im.source_id}</div>
                  </td>
                  <td className="py-2 px-2 font-semibold text-slate-800">{im.pos_product_name || '—'}</td>
                  <td className="py-2 px-2 text-slate-600">{im.category_name || '—'}</td>
                  <td className="py-2 px-2 text-right font-mono font-bold">
                    {im.pos_price !== null && im.pos_price !== undefined
                      ? `${Number(im.pos_price).toFixed(2).replace('.', ',')} ₺`
                      : '—'}
                  </td>
                  <td className="py-2 px-2 text-right font-mono font-bold">%{im.confidence_score}</td>
                  <td className="py-2 px-3">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        im.action === 'auto_imported'
                          ? 'bg-emerald-100 text-emerald-800'
                          : im.action === 'updated_existing'
                          ? 'bg-blue-100 text-blue-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {im.action}
                    </span>
                  </td>
                </tr>
              ))}
              {imports.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-slate-500">
                    Henüz otomatik aktarım kaydı yok. Tarama merkezinden bir kaynak tarayın.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 10. KARANTİNA YÖNETİMİ
  if (section === 'quarantine') {
    return (
      <div className="bg-white border border-slate-300 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-amber-900 text-white text-xs font-extrabold flex items-center gap-2">
          <ShieldAlert className="w-4 h-4" />
          <span>KARANTİNA YÖNETİMİ (Barkod Çakışması / Eksik Veri / Düşük Güven)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 border-b border-slate-300 text-[10px] font-extrabold uppercase text-slate-600">
              <tr>
                <th className="py-2 px-3">Ürün &amp; Kaynak</th>
                <th className="py-2 px-2">Barkod</th>
                <th className="py-2 px-2 text-right font-mono">Güven</th>
                <th className="py-2 px-2">Çakışma / Sebep</th>
                <th className="py-2 px-3 text-right">Karar</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {quarantine.map((q: any) => (
                <tr key={q.id} className="hover:bg-amber-50/40">
                  <td className="py-2 px-3">
                    <div className="font-bold text-slate-900">{q.raw_title}</div>
                    <div className="text-[10px] text-slate-500">{q.source_name || q.source_id}</div>
                  </td>
                  <td className="py-2 px-2 font-mono">{q.raw_barcode || 'YOK'}</td>
                  <td className="py-2 px-2 text-right font-mono font-bold text-amber-700">%{q.confidence_score}</td>
                  <td className="py-2 px-2 text-[11px] text-slate-700 max-w-md">{q.conflict_reason}</td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    {q.status === 'pending' ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onQuarantineDecision(q.id, 'approve')}
                          className="px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          <span>POS&apos;a Al</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onQuarantineDecision(q.id, 'reject')}
                          className="px-2 py-1 rounded bg-red-700 hover:bg-red-600 text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3 h-3" />
                          <span>Reddet</span>
                        </button>
                      </div>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 text-[10px] font-bold uppercase">
                        {q.status}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
              {quarantine.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    Karantinada bekleyen çakışmalı ürün bulunmuyor.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 11. İŞLEM GEÇMİŞİ (QUEUE JOBS)
  if (section === 'jobs') {
    return (
      <div className="bg-white border border-slate-300 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold">
          ARKA PLAN İŞLEM KUYRUĞU VE GEÇMİŞİ ({jobs.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 border-b border-slate-300 text-[10px] uppercase font-extrabold text-slate-600">
              <tr>
                <th className="py-2 px-3">İş / Kaynak</th>
                <th className="py-2 px-2">Tetik</th>
                <th className="py-2 px-2">Durum</th>
                <th className="py-2 px-2 text-right font-mono">Bulunan / İşlenen</th>
                <th className="py-2 px-2 text-right font-mono">Yeni / Güncel / Kar.</th>
                <th className="py-2 px-3 text-right">Kontrol</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {jobs.map((j: any) => (
                <tr key={j.id} className="hover:bg-slate-50">
                  <td className="py-2 px-3">
                    <div className="font-bold text-slate-900">{j.source_name || j.source_id}</div>
                    <div className="text-[10px] font-mono text-slate-500">{j.id}</div>
                  </td>
                  <td className="py-2 px-2 text-[11px]">{j.trigger_type}</td>
                  <td className="py-2 px-2">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                        j.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : j.status === 'failed'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-blue-100 text-blue-800'
                      }`}
                    >
                      {j.status.toUpperCase()}
                    </span>
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums">
                    {j.processed_count} / {j.total_found}
                  </td>
                  <td className="py-2 px-2 text-right font-mono tabular-nums">
                    <span className="text-emerald-700 font-bold">{j.imported_count}</span> /{' '}
                    <span className="text-blue-700 font-bold">{j.updated_count}</span> /{' '}
                    <span className="text-amber-700 font-bold">{j.quarantined_count}</span>
                  </td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1">
                      {j.status === 'running' && (
                        <button
                          type="button"
                          onClick={() => onJobAction(j.id, 'pause')}
                          className="p-1 rounded border border-slate-300 hover:bg-slate-100 cursor-pointer"
                          title="Duraklat"
                        >
                          <Pause className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {j.status === 'paused' && (
                        <button
                          type="button"
                          onClick={() => onJobAction(j.id, 'resume')}
                          className="p-1 rounded border border-slate-300 hover:bg-slate-100 cursor-pointer"
                          title="Devam Et"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(j.status === 'failed' || j.status === 'completed' || j.status === 'cancelled') && (
                        <button
                          type="button"
                          onClick={() => onJobAction(j.id, 'retry')}
                          className="px-2 py-1 rounded bg-slate-900 text-white text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Yeniden Çalıştır</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 12. SİSTEM GÜNLÜKLERİ
  if (section === 'logs') {
    return (
      <div className="bg-white border border-slate-300 rounded overflow-hidden">
        <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold">
          YAPISAL SİSTEM VE ADAPTÖR GÜNLÜKLERİ ({logs.length})
        </div>
        <div className="divide-y divide-slate-200 max-h-[480px] overflow-y-auto text-xs font-mono">
          {logs.map((l: any) => (
            <div key={l.id} className="px-3 py-2 flex items-start gap-2.5">
              <span className="text-slate-400 whitespace-nowrap">
                {new Date(l.created_at).toLocaleTimeString('tr-TR')}
              </span>
              <span
                className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                  l.level === 'error'
                    ? 'bg-red-100 text-red-800'
                    : l.level === 'warn'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                {l.level}
              </span>
              <span className="font-bold text-slate-700">[{l.module}]</span>
              <span className="text-slate-900 font-sans font-medium flex-1">{l.message}</span>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 13. PERFORMANS İZLEME & YEDEKLEME
  if (section === 'performance') {
    const backups = performance?.backups || [];
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="bg-white border border-slate-300 rounded p-3.5">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Sunucu Bellek Kullanımı</div>
            <div className="text-2xl font-black font-mono mt-1">{performance?.memoryMb ?? 0} MB</div>
          </div>
          <div className="bg-white border border-slate-300 rounded p-3.5">
            <div className="text-[11px] font-bold text-slate-500 uppercase">Çalışma Süresi</div>
            <div className="text-2xl font-black font-mono mt-1">{performance?.uptimeSec ?? 0} sn</div>
          </div>
          <div className="bg-white border border-slate-300 rounded p-3.5 flex items-center justify-between">
            <div>
              <div className="text-[11px] font-bold text-slate-500 uppercase">Veritabanı Yedekleme</div>
              <div className="text-xs text-slate-600 mt-1">{backups.length} SQLite yedek dosyası</div>
            </div>
            <button
              type="button"
              onClick={onCreateBackup}
              className="px-3 py-2 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <HardDriveDownload className="w-4 h-4" />
              <span>Şimdi Yedekle</span>
            </button>
          </div>
        </div>

        <div className="bg-white border border-slate-300 rounded overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold">
            KAYNAK SAĞLIK VE BAŞARI İSTATİSTİKLERİ
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-100 border-b border-slate-300 text-[10px] font-extrabold uppercase text-slate-600">
              <tr>
                <th className="py-2 px-3">Kaynak</th>
                <th className="py-2 px-2">Adaptör</th>
                <th className="py-2 px-2 text-right font-mono">Başarılı</th>
                <th className="py-2 px-3 text-right font-mono">Hata</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {(performance?.sourceStats || []).map((s: any) => (
                <tr key={s.id}>
                  <td className="py-2 px-3 font-bold text-slate-900">{s.name}</td>
                  <td className="py-2 px-2 font-mono">{s.adapter_kind}</td>
                  <td className="py-2 px-2 text-right font-mono font-bold text-emerald-700">{s.success_count}</td>
                  <td className="py-2 px-3 text-right font-mono font-bold text-red-700">{s.error_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // 14. OTOMASYON AYARLARI
  if (section === 'settings') {
    return (
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          await onSaveSettings(settingsDraft);
          setSavedNotice(true);
          setTimeout(() => setSavedNotice(false), 2200);
        }}
        className="bg-white border border-slate-300 rounded p-4 space-y-4 text-xs"
      >
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <div>
            <h2 className="text-sm font-black text-slate-900">Tam Otomatik Yapay Zekâ ve Zamanlama Ayarları</h2>
            <p className="text-[11px] text-slate-600">
              Doğrulanmış ürünler manuel onay gerekmeden POS kataloğuna aktarılır; düşük güven puanlı ürünler karantinaya alınır.
            </p>
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded bg-emerald-700 hover:bg-emerald-600 text-white font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>Ayarları Kaydet</span>
          </button>
        </div>

        {savedNotice && (
          <div className="p-2 rounded bg-emerald-50 border border-emerald-400 text-emerald-900 font-bold">
            Otomasyon kuralları kaydedildi ve zamanlayıcı güncellendi.
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className="block font-bold text-slate-700 mb-1">Tam Otomatik Aktarım Güven Eşiği (%):</label>
            <input
              type="number"
              min={80}
              max={100}
              value={settingsDraft.autoImportMinConfidence ?? 98}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, autoImportMinConfidence: Number(e.target.value) })
              }
              className="w-full py-1.5 px-2.5 rounded border border-slate-400 font-mono font-bold bg-white"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Ek Doğrulama Alt Eşiği (Karantina Sınırı %):</label>
            <input
              type="number"
              min={60}
              max={97}
              value={settingsDraft.extraCheckMinConfidence ?? 85}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, extraCheckMinConfidence: Number(e.target.value) })
              }
              className="w-full py-1.5 px-2.5 rounded border border-slate-400 font-mono font-bold bg-white"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">Zamanlanmış Tarama Aralığı (Dakika):</label>
            <input
              type="number"
              min={5}
              max={1440}
              value={settingsDraft.scheduledScanIntervalMin ?? 60}
              onChange={(e) =>
                setSettingsDraft({ ...settingsDraft, scheduledScanIntervalMin: Number(e.target.value) })
              }
              className="w-full py-1.5 px-2.5 rounded border border-slate-400 font-mono font-bold bg-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2">
          {[
            { key: 'autoPriceSyncEnabled', label: 'Zamanlanmış otomatik fiyat & katalog senkronizasyonunu etkinleştir' },
            { key: 'requireBarcodeValidation', label: 'GTIN/EAN barkod kontrol basamağı doğrulamasını zorunlu tut' },
            { key: 'enableGeminiAiVerification', label: 'Sınır eşleşmelerde Gemini 4 Hydrogen AI doğrulamasını kullan' },
            { key: 'autoUpdatePosSalePrice', label: 'Eşleşen ürünlerde önerilen fiyatı doğrudan POS satış fiyatına yansıt' },
            { key: 'allowAutoCreateRootCategory', label: 'Bilinmeyen kategorilerde otomatik yeni kök kategori oluştur (Önerilmez)' },
          ].map((chk) => (
            <label key={chk.key} className="flex items-center gap-2 p-2.5 rounded border border-slate-200 cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={Boolean(settingsDraft[chk.key])}
                onChange={(e) => setSettingsDraft({ ...settingsDraft, [chk.key]: e.target.checked })}
                className="w-4 h-4 accent-emerald-700"
              />
              <span className="font-semibold text-slate-800">{chk.label}</span>
            </label>
          ))}
        </div>
      </form>
    );
  }

  return null;
};
