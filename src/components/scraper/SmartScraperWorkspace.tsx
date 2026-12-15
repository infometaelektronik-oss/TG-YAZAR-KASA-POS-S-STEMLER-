import React, { useState, useEffect, useCallback } from 'react';
import {
  LayoutDashboard,
  Globe,
  ScanSearch,
  Sparkles,
  Barcode,
  FolderTree,
  TrendingUp,
  Image as ImageIcon,
  DatabaseZap,
  ShieldAlert,
  History,
  FileText,
  Activity,
  Sliders,
  RefreshCw,
  ArrowLeft,
  CheckCircle2,
  Layers,
} from 'lucide-react';
import { ScraperDataViews } from './ScraperDataViews';
import { ScraperOpsViews } from './ScraperOpsViews';
import { BusinessProfileState } from '../../types/pos';
import { apiFetch, apiJson } from '../../services/apiClient';

export type ScraperSectionKey =
  | 'overview'
  | 'sources'
  | 'scan_center'
  | 'ai_recognition'
  | 'barcodes'
  | 'categories'
  | 'prices'
  | 'images'
  | 'imports'
  | 'quarantine'
  | 'jobs'
  | 'logs'
  | 'performance'
  | 'settings'
  | 'sectors_blueprint';

const SCRAPER_SECTIONS: { key: ScraperSectionKey; label: string; icon: React.ReactNode }[] = [
  { key: 'overview', label: '1. Genel Bakış', icon: <LayoutDashboard className="w-4 h-4" /> },
  { key: 'sources', label: '2. Kaynak Yönetimi', icon: <Globe className="w-4 h-4" /> },
  { key: 'scan_center', label: '3. Ürün Tarama Merkezi', icon: <ScanSearch className="w-4 h-4" /> },
  { key: 'ai_recognition', label: '4. AI Ürün Tanıma', icon: <Sparkles className="w-4 h-4" /> },
  { key: 'barcodes', label: '5. Barkod Merkezi', icon: <Barcode className="w-4 h-4" /> },
  { key: 'categories', label: '6. Kategori Yönetimi', icon: <FolderTree className="w-4 h-4" /> },
  { key: 'prices', label: '7. Fiyat Analizi', icon: <TrendingUp className="w-4 h-4" /> },
  { key: 'images', label: '8. Görsel Yönetimi', icon: <ImageIcon className="w-4 h-4" /> },
  { key: 'imports', label: '9. Ürün Aktarım Merkezi', icon: <DatabaseZap className="w-4 h-4" /> },
  { key: 'quarantine', label: '10. Karantina Yönetimi', icon: <ShieldAlert className="w-4 h-4" /> },
  { key: 'jobs', label: '11. İşlem Geçmişi', icon: <History className="w-4 h-4" /> },
  { key: 'logs', label: '12. Sistem Günlükleri', icon: <FileText className="w-4 h-4" /> },
  { key: 'performance', label: '13. Performans İzleme', icon: <Activity className="w-4 h-4" /> },
  { key: 'settings', label: '14. Otomasyon Ayarları', icon: <Sliders className="w-4 h-4" /> },
  { key: 'sectors_blueprint', label: '15. İki Kapılı Mimari', icon: <Layers className="w-4 h-4" /> },
];

interface SmartScraperWorkspaceProps {
  onCatalogSynced: () => Promise<void>;
  onReturnToPos: () => void;
  businessProfile?: BusinessProfileState;
  embedded?: boolean;
}

export const SmartScraperWorkspace: React.FC<SmartScraperWorkspaceProps> = ({
  onCatalogSynced,
  onReturnToPos,
  businessProfile,
  embedded = false,
}) => {
  const [activeSection, setActiveSection] = useState<ScraperSectionKey>('overview');
  const [overview, setOverview] = useState<any>(null);
  const [sources, setSources] = useState<any[]>([]);
  const [barcodes, setBarcodes] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [pricesData, setPricesData] = useState<{ prices: any[]; history: any[] }>({ prices: [], history: [] });
  const [images, setImages] = useState<any[]>([]);
  const [imports, setImports] = useState<any[]>([]);
  const [quarantine, setQuarantine] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [performance, setPerformance] = useState<any>(null);
  const [settings, setSettings] = useState<any>(null);

  const [isScanning, setIsScanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 2800);
  };

  const loadAll = useCallback(async () => {
    try {
      const [ov, sr, bc, ca, pr, im, imp, qu, jb, lg, pf, st] = await Promise.all([
        apiFetch('/api/scraper/overview').then((r) => r.json()),
        apiFetch('/api/scraper/sources').then((r) => r.json()),
        apiFetch('/api/scraper/barcodes').then((r) => r.json()),
        apiFetch('/api/scraper/categories').then((r) => r.json()),
        apiFetch('/api/scraper/prices').then((r) => r.json()),
        apiFetch('/api/scraper/images').then((r) => r.json()),
        apiFetch('/api/scraper/imports').then((r) => r.json()),
        apiFetch('/api/scraper/quarantine').then((r) => r.json()),
        apiFetch('/api/scraper/jobs').then((r) => r.json()),
        apiFetch('/api/scraper/logs').then((r) => r.json()),
        apiFetch('/api/scraper/performance').then((r) => r.json()),
        apiFetch('/api/scraper/settings').then((r) => r.json()),
      ]);
      setOverview(ov);
      setSources(Array.isArray(sr) ? sr : []);
      setBarcodes(Array.isArray(bc) ? bc : []);
      setCategories(Array.isArray(ca) ? ca : []);
      setPricesData(pr || { prices: [], history: [] });
      setImages(Array.isArray(im) ? im : []);
      setImports(Array.isArray(imp) ? imp : []);
      setQuarantine(Array.isArray(qu) ? qu : []);
      setJobs(Array.isArray(jb) ? jb : []);
      setLogs(Array.isArray(lg) ? lg : []);
      setPerformance(pf);
      setSettings(st);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleTriggerScan = async (sourceId?: string) => {
    setIsScanning(true);
    try {
      await apiJson('/api/scraper/scan', {
        method: 'POST',
        body: JSON.stringify({
          sourceId,
          triggerType: 'manual',
          waitForCompletion: true,
        }),
      });
      await loadAll();
      await onCatalogSynced();
      notify('Tarama tamamlandı ve doğrulanmış ürünler POS kataloğuna aktarıldı');
    } catch (err: any) {
      notify(err?.message || 'Tarama yetkisi veya bağlantısı başarısız');
    } finally {
      setIsScanning(false);
    }
  };

  const handleAddSource = async (payload: any) => {
    await apiJson('/api/scraper/sources', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    await loadAll();
    notify('Yeni veri kaynağı modüler havuza eklendi');
  };

  const handleToggleSource = async (id: string) => {
    await apiJson(`/api/scraper/sources/${id}/toggle`, { method: 'PATCH' });
    await loadAll();
  };

  const handleJobAction = async (jobId: string, action: 'pause' | 'resume' | 'cancel' | 'retry') => {
    await apiJson(`/api/scraper/jobs/${jobId}/${action}`, { method: 'POST' });
    await loadAll();
    await onCatalogSynced();
  };

  const handleQuarantineDecision = async (id: string, decision: 'approve' | 'reject') => {
    await apiJson(`/api/scraper/quarantine/${id}/${decision}`, { method: 'POST' });
    await loadAll();
    await onCatalogSynced();
    notify(decision === 'approve' ? 'Ürün karantinadan POS kataloğuna aktarıldı' : 'Karantina kaydı reddedildi');
  };

  const handleSaveSettings = async (nextSettings: any) => {
    await apiJson('/api/scraper/settings', {
      method: 'PUT',
      body: JSON.stringify(nextSettings),
    });
    await loadAll();
  };

  const handleCreateBackup = async () => {
    const data = await apiJson('/api/scraper/backup', { method: 'POST' });
    if (data.ok) {
      await loadAll();
      notify(`Veritabanı yedeği alındı: ${data.backup.filename}`);
    }
  };

  const handleSelectPrimaryImage = async (productId: string, imageId: string) => {
    await apiJson('/api/images/select-primary', {
      method: 'POST',
      body: JSON.stringify({ productId, imageId }),
    });
    await loadAll();
    await onCatalogSynced();
    notify('Görsel ana ürün görseli olarak kilitlendi (scraper üzerine yazamaz)');
  };

  const activeMeta = SCRAPER_SECTIONS.find((s) => s.key === activeSection);
  const dataViewKeys = ['overview', 'sources', 'scan_center', 'ai_recognition', 'barcodes', 'categories', 'prices', 'sectors_blueprint'];

  return (
    <div
      className={
        embedded
          ? 'h-[560px] min-h-[460px] flex flex-col md:flex-row bg-slate-100 text-slate-900 overflow-hidden relative border border-slate-400 rounded-sm'
          : 'flex-1 min-h-0 flex flex-col md:flex-row bg-slate-100 text-slate-900 overflow-hidden relative'
      }
    >
      {toast && (
        <div className="fixed top-10 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded shadow-lg border bg-emerald-700 text-white border-emerald-400 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{toast}</span>
        </div>
      )}

      {/* Left 14-Section SaaS Navigation Rail */}
      <aside
        className={`w-full ${
          embedded ? 'md:w-[156px]' : 'md:w-[225px]'
        } bg-slate-900 text-slate-100 border-b md:border-b-0 md:border-r border-slate-800 flex-shrink-0 flex md:flex-col overflow-x-auto md:overflow-y-auto scrollbar-none`}
      >
        <div className="hidden md:block px-3.5 py-3 border-b border-slate-800">
          <div className="text-xs font-black tracking-wide text-white">TG SMART SCRAPER</div>
          <div className="text-[10px] text-slate-400 mt-0.5">AI Ürün Zekâsı &amp; Katalog Motoru</div>
        </div>
        <div className="flex md:flex-col p-1.5 gap-0.5">
          {SCRAPER_SECTIONS.map((sec) => {
            const active = activeSection === sec.key;
            const pendingQ = sec.key === 'quarantine' ? overview?.metrics?.quarantinePending || 0 : 0;
            return (
              <button
                key={sec.key}
                type="button"
                onClick={() => setActiveSection(sec.key)}
                className={`px-2.5 py-2 rounded text-left text-[11px] font-bold flex items-center justify-between gap-2 whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2">
                  {sec.icon}
                  <span>{sec.label}</span>
                </span>
                {pendingQ > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500 text-slate-950 font-mono text-[10px] font-black">
                    {pendingQ}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {/* Clean Breadcrumb & Single Primary Action Header */}
        <header className="bg-white border-b border-slate-300 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 flex-shrink-0">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 font-bold">TG Smart Scraper</span>
            <span className="text-slate-400">/</span>
            <span className="font-black text-slate-900">{activeMeta?.label}</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onReturnToPos}
              className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kasa Ekranına Dön</span>
            </button>
            <button
              type="button"
              disabled={isScanning}
              onClick={() => handleTriggerScan(undefined)}
              className="px-3.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
              <span>{isScanning ? 'Taranıyor...' : 'Tüm Kaynakları Tara'}</span>
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4">
          {dataViewKeys.includes(activeSection) ? (
            <ScraperDataViews
              section={activeSection}
              overview={overview}
              sources={sources}
              barcodes={barcodes}
              categories={categories}
              pricesData={pricesData}
              isScanning={isScanning}
              activeSectorKey={businessProfile?.primarySector}
              onTriggerScan={handleTriggerScan}
              onAddSource={handleAddSource}
              onToggleSource={handleToggleSource}
              onRefresh={loadAll}
            />
          ) : (
            <ScraperOpsViews
              section={activeSection}
              images={images}
              imports={imports}
              quarantine={quarantine}
              jobs={jobs}
              logs={logs}
              performance={performance}
              settings={settings}
              onJobAction={handleJobAction}
              onQuarantineDecision={handleQuarantineDecision}
              onSaveSettings={handleSaveSettings}
              onCreateBackup={handleCreateBackup}
              onSelectPrimaryImage={handleSelectPrimaryImage}
            />
          )}
        </div>
      </div>
    </div>
  );
};
