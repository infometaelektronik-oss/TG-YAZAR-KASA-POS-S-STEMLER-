import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../services/apiClient';
import {
  SECTOR_DEFINITIONS,
  SECTOR_MAP,
  getStarterProductsForSector,
} from '../../shared/sectorRegistry';
import {
  Play,
  Plus,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Search,
  ToggleLeft,
  ToggleRight,
  Store,
  Layers,
} from 'lucide-react';

interface ScraperDataViewsProps {
  section: string;
  overview: any;
  sources: any[];
  barcodes: any[];
  categories: any[];
  pricesData: { prices: any[]; history: any[] };
  isScanning: boolean;
  activeSectorKey?: string;
  onTriggerScan: (sourceId?: string) => void;
  onAddSource: (payload: any) => Promise<void>;
  onToggleSource: (id: string) => Promise<void>;
  onRefresh: () => Promise<void>;
}

const formatTR = (n: number | null | undefined, d = 2) =>
  n === null || n === undefined ? '—' : `${Number(n).toFixed(d).replace('.', ',')} ₺`;

export const ScraperDataViews: React.FC<ScraperDataViewsProps> = ({
  section,
  overview,
  sources,
  barcodes,
  categories,
  pricesData,
  isScanning,
  activeSectorKey,
  onTriggerScan,
  onAddSource,
  onToggleSource,
}) => {
  const [sectorFilter, setSectorFilter] = useState<string>('all');
  // New Source Form State
  const [showAddSource, setShowAddSource] = useState(false);
  const [srcForm, setSrcForm] = useState({
    name: '',
    baseUrl: 'https://feeds.local-catalog/',
    sectorKey: activeSectorKey || 'market',
    sourceType: 'wholesaler',
    adapterKind: 'json_feed',
    rateLimitRpm: 30,
    timeoutMs: 8000,
    permissionStatus: 'partner_feed',
  });
  const [srcErr, setSrcErr] = useState<string | null>(null);

  const sectorStarterSample = getStarterProductsForSector(activeSectorKey || 'market')[0];

  // AI Recognition Tester State
  const [aiInput, setAiInput] = useState({
    title: sectorStarterSample?.name || 'Örnek Ürün',
    brand: sectorStarterSample?.brand || 'TG Marka',
    barcode: sectorStarterSample?.barcode || '8690000000011',
    weightText: sectorStarterSample?.unit === 'kg' ? '1 kg' : '1 adet',
    categoryHint: sectorStarterSample?.category || 'KARMA',
    webPrice: String(sectorStarterSample?.price || 100),
  });
  const [aiResult, setAiResult] = useState<any | null>(null);
  const [aiTesting, setAiTesting] = useState(false);

  // Barcode Validator State
  const [bcInput, setBcInput] = useState(sectorStarterSample?.barcode || '8690504011231');
  const [bcResult, setBcResult] = useState<any | null>(null);
  const [bcFilter, setBcFilter] = useState('');

  // Category Tester State
  const [catInputTitle, setCatInputTitle] = useState(sectorStarterSample?.name || 'Örnek Ürün');
  const [catInputHint, setCatInputHint] = useState(sectorStarterSample?.category || 'KARMA');
  const [catResolveResult, setCatResolveResult] = useState<any | null>(null);

  // Two-Door Blueprint State
  const [blueprint, setBlueprint] = useState<{
    door1Chains: any[];
    door2Sectors: any[];
    coverage?: {
      totalRawItems: number;
      unmappedCount: number;
      coveredSectorCount: number;
      rawItems?: Array<{ rawTerm: string; sectorKey: string; normalizedLabel: string }>;
      ambiguousTerms?: Array<{
        rawTerm: string;
        aiNote: string;
        defaultOptionIndex: number;
        options: Array<{ label: string; sectorKey: string; canonicalTerm: string }>;
      }>;
    };
    approval?: {
      approved: boolean;
      approvedAt: number;
      approvedBy: string;
      ambiguousResolutions?: Record<string, string>;
    } | null;
  } | null>(null);
  const [blueprintQuery, setBlueprintQuery] = useState('');
  const [blueprintLoading, setBlueprintLoading] = useState(false);
  const [ambiguousSelections, setAmbiguousSelections] = useState<Record<string, string>>({});
  const [approvingBlueprint, setApprovingBlueprint] = useState(false);
  const [blueprintSavedMsg, setBlueprintSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (section !== 'sectors_blueprint') return;
    let active = true;
    setBlueprintLoading(true);
    apiFetch('/api/scraper/sectors-blueprint')
      .then((r) => r.json())
      .then((data) => {
        if (active && data) {
          setBlueprint(data);
          const defaults: Record<string, string> = {};
          (data.coverage?.ambiguousTerms || []).forEach((t: any) => {
            const saved = data.approval?.ambiguousResolutions?.[t.rawTerm];
            defaults[t.rawTerm] = saved || t.options?.[t.defaultOptionIndex || 0]?.label || '';
          });
          setAmbiguousSelections(defaults);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setBlueprintLoading(false);
      });
    return () => {
      active = false;
    };
  }, [section]);

  const handleSubmitSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setSrcErr(null);
    try {
      await onAddSource(srcForm);
      setShowAddSource(false);
      setSrcForm({ ...srcForm, name: '' });
    } catch (err: any) {
      setSrcErr(err?.message || 'Kaynak eklenemedi');
    }
  };

  const handleRunAiTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiTesting(true);
    try {
      const resp = await apiFetch('/api/scraper/recognize-test', {
        method: 'POST',
        body: JSON.stringify({
          ...aiInput,
          webPrice: parseFloat(aiInput.webPrice) || 25,
        }),
      });
      setAiResult(await resp.json());
    } finally {
      setAiTesting(false);
    }
  };

  const handleValidateBarcode = async () => {
    const resp = await apiFetch('/api/scraper/barcodes/validate', {
      method: 'POST',
      body: JSON.stringify({ barcode: bcInput }),
    });
    setBcResult(await resp.json());
  };

  const handleResolveCategory = async () => {
    const resp = await apiFetch('/api/scraper/categories/resolve', {
      method: 'POST',
      body: JSON.stringify({ title: catInputTitle, categoryHint: catInputHint }),
    });
    setCatResolveResult(await resp.json());
  };

  const sourceSectorKeys: string[] = Array.from(
    new Set(sources.map((s: any) => String(s.sector_key || 'market')))
  );
  const filteredSources =
    sectorFilter === 'all'
      ? sources
      : sources.filter((s: any) => (s.sector_key || 'market') === sectorFilter);

  // 1. GENEL BAKIŞ
  if (section === 'overview') {
    const m = overview?.metrics || {};
    const jobs = overview?.jobs || [];
    const logs = overview?.logs || [];

    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Aktif POS Ürün Kataloğu', val: m.totalProducts ?? 0, sub: `${m.scrapedProducts ?? 0} adet Scraper aktarımlı` },
            { label: 'Tanımlı Veri Kaynakları', val: `${m.activeSources ?? 0} / ${m.totalSources ?? 0}`, sub: 'İzinli & izole adaptörler' },
            { label: 'Otomatik AI Eşleşmesi', val: m.totalMatches ?? 0, sub: `${m.totalPrices ?? 0} fiyat kaydı işlendi` },
            { label: 'Karantina Kuyruğu', val: m.quarantinePending ?? 0, sub: 'Çakışma / düşük güven incelemesi', alert: (m.quarantinePending ?? 0) > 0 },
          ].map((k) => (
            <div key={k.label} className="bg-white border border-slate-300 rounded p-3.5">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">{k.label}</div>
              <div className={`text-2xl font-black mt-1 font-mono tabular-nums ${k.alert ? 'text-amber-600' : 'text-slate-900'}`}>
                {k.val}
              </div>
              <div className="text-[11px] text-slate-600 mt-1">{k.sub}</div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white border border-slate-300 rounded overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold flex items-center justify-between">
              <span>SON TARAMA İŞLERİ (JOB QUEUE)</span>
              <span className="font-mono text-[10px] text-slate-300">{jobs.length} kayıt</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 border-b border-slate-300 text-[10px] font-extrabold text-slate-600 uppercase">
                  <tr>
                    <th className="py-2 px-3">İş ID</th>
                    <th className="py-2 px-2">Durum</th>
                    <th className="py-2 px-2 text-right font-mono">Yeni</th>
                    <th className="py-2 px-2 text-right font-mono">Güncel</th>
                    <th className="py-2 px-3 text-right font-mono">Karantina</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {jobs.map((j: any) => (
                    <tr key={j.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-800">{j.id.slice(-10)}</td>
                      <td className="py-2 px-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            j.status === 'completed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : j.status === 'failed'
                              ? 'bg-red-100 text-red-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {j.status.toUpperCase()}
                        </span>
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-emerald-700">{j.imported_count}</td>
                      <td className="py-2 px-2 text-right font-mono font-bold text-blue-700">{j.updated_count}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-amber-700">{j.quarantined_count}</td>
                    </tr>
                  ))}
                  {jobs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-500">
                        Henüz tarama işi çalıştırılmadı. Sağ üstten &ldquo;Tüm Kaynakları Tara&rdquo; butonuna tıklayın.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white border border-slate-300 rounded overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold">
              SON SİSTEM OLAYLARI
            </div>
            <div className="divide-y divide-slate-200 max-h-[280px] overflow-y-auto text-xs">
              {logs.map((l: any) => (
                <div key={l.id} className="px-3 py-2 flex items-start gap-2">
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-extrabold mt-0.5 ${
                      l.level === 'error'
                        ? 'bg-red-100 text-red-800'
                        : l.level === 'warn'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {l.level.toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-900">{l.message}</div>
                    <div className="text-[10px] font-mono text-slate-500">
                      {l.module} • {new Date(l.created_at).toLocaleTimeString('tr-TR')}
                    </div>
                  </div>
                </div>
              ))}
              {logs.length === 0 && (
                <div className="py-6 text-center text-slate-500">Henüz günlük kaydı yok.</div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 2. KAYNAK YÖNETİMİ
  if (section === 'sources') {
    return (
      <div className="space-y-3">
        <div className="bg-white border border-slate-300 rounded p-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black text-slate-900">Modüler Veri Kaynakları ve İzinli Adaptörler</h2>
            <p className="text-xs text-slate-600">
              Her kaynak bağımsız izole adaptörle çalışır; bir kaynaktaki hata diğerlerini etkilemez. Yalnızca HTTPS &amp; izinli beslemeler kabul edilir.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAddSource(!showAddSource)}
            className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Yeni Kaynak Ekle</span>
          </button>
        </div>

        {showAddSource && (
          <form onSubmit={handleSubmitSource} className="bg-white border border-slate-400 rounded p-3.5 space-y-3 text-xs">
            <div className="font-extrabold text-slate-900">Yeni Modüler Kaynak Tanımı</div>
            {srcErr && (
              <div className="p-2 rounded bg-red-50 border border-red-300 text-red-800 font-bold">{srcErr}</div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Kaynak Adı:</label>
                <input
                  type="text"
                  required
                  value={srcForm.name}
                  onChange={(e) => setSrcForm({ ...srcForm, name: e.target.value })}
                  placeholder="Örn: Ege Toptan XML"
                  className="w-full py-1.5 px-2.5 rounded border border-slate-400 bg-white"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">HTTPS Kaynak URL:</label>
                <input
                  type="url"
                  required
                  value={srcForm.baseUrl}
                  onChange={(e) => setSrcForm({ ...srcForm, baseUrl: e.target.value })}
                  className="w-full py-1.5 px-2.5 rounded border border-slate-400 bg-white font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Kaynak Türü:</label>
                <select
                  value={srcForm.sourceType}
                  onChange={(e) => setSrcForm({ ...srcForm, sourceType: e.target.value })}
                  className="w-full py-1.5 px-2 rounded border border-slate-400 bg-white font-bold"
                >
                  <option value="market_chain">Büyük Market Zinciri</option>
                  <option value="local_market">Yerel Market Kataloğu</option>
                  <option value="supermarket_web">Süpermarket Web Mağazası</option>
                  <option value="ecommerce">E-Ticaret Platformu</option>
                  <option value="wholesaler">Toptancı &amp; Tedarikçi</option>
                  <option value="manufacturer">Üretici &amp; Distribütör</option>
                  <option value="feed_service">Açık / İzinli API Servisi</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Adaptör Protokolü:</label>
                <select
                  value={srcForm.adapterKind}
                  onChange={(e) => setSrcForm({ ...srcForm, adapterKind: e.target.value })}
                  className="w-full py-1.5 px-2 rounded border border-slate-400 bg-white font-bold"
                >
                  <option value="rest_json">REST JSON API</option>
                  <option value="xml">XML Ürün Beslemesi</option>
                  <option value="csv">CSV Ürün Beslemesi</option>
                  <option value="json_feed">JSON Katalog Akışı</option>
                  <option value="schema_html">Schema.org İzinli HTML</option>
                  <option value="graphql">GraphQL Servisi</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Hedef Sektör:</label>
                <select
                  value={srcForm.sectorKey}
                  onChange={(e) => setSrcForm({ ...srcForm, sectorKey: e.target.value })}
                  className="w-full py-1.5 px-2 rounded border border-slate-400 bg-white font-bold"
                >
                  {SECTOR_DEFINITIONS.map((sec) => (
                    <option key={sec.key} value={sec.key}>
                      {sec.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Rate Limit (RPM):</label>
                <input
                  type="number"
                  min={1}
                  max={300}
                  value={srcForm.rateLimitRpm}
                  onChange={(e) => setSrcForm({ ...srcForm, rateLimitRpm: parseInt(e.target.value, 10) || 30 })}
                  className="w-full py-1.5 px-2.5 rounded border border-slate-400 bg-white font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddSource(false)}
                className="px-3 py-1.5 rounded border border-slate-400 font-bold text-slate-700 cursor-pointer"
              >
                İptal
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 rounded bg-emerald-700 text-white font-extrabold cursor-pointer"
              >
                Kaynağı Kaydet
              </button>
            </div>
          </form>
        )}

        {/* Sector Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-300 rounded p-2">
          <span className="text-[11px] font-extrabold text-slate-600 px-1">Sektör Filtresi:</span>
          <button
            type="button"
            onClick={() => setSectorFilter('all')}
            className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
              sectorFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Tümü ({sources.length})
          </button>
          {sourceSectorKeys.map((sk) => (
            <button
              key={sk}
              type="button"
              onClick={() => setSectorFilter(sk)}
              className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
                sectorFilter === sk
                  ? 'bg-emerald-700 text-white'
                  : sk === activeSectorKey
                  ? 'bg-emerald-50 text-emerald-900 border border-emerald-300'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {SECTOR_MAP[sk]?.name || sk}
            </button>
          ))}
        </div>

        <div className="bg-white border border-slate-300 rounded overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-white text-[10px] uppercase font-extrabold">
                <tr>
                  <th className="py-2.5 px-3">Kaynak</th>
                  <th className="py-2.5 px-2">Sektör</th>
                  <th className="py-2.5 px-2">Tür / Adaptör</th>
                  <th className="py-2.5 px-2">İzin Durumu</th>
                  <th className="py-2.5 px-2 text-right font-mono">Başarı / Hata</th>
                  <th className="py-2.5 px-3 text-right">İşlemler</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredSources.map((s: any) => (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3">
                      <div className="font-bold text-slate-900">{s.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 truncate max-w-[320px]">{s.base_url}</div>
                    </td>
                    <td className="py-2.5 px-2">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-bold">
                        {SECTOR_MAP[s.sector_key || 'market']?.name || s.sector_key || 'Market'}
                      </span>
                    </td>
                    <td className="py-2.5 px-2">
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 font-mono text-[10px] font-bold">
                        {s.adapter_kind.toUpperCase()}
                      </span>
                      <span className="ml-1 text-[11px] text-slate-600">{s.source_type}</span>
                    </td>
                    <td className="py-2.5 px-2">
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                        {s.permission_status}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                      <span className="text-emerald-700 font-bold">{s.success_count}</span>
                      {' / '}
                      <span className={s.error_count > 0 ? 'text-red-700 font-bold' : 'text-slate-500'}>
                        {s.error_count}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onToggleSource(s.id)}
                          className="p-1 rounded border border-slate-300 hover:bg-slate-100 cursor-pointer"
                          title={s.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                        >
                          {s.is_active ? (
                            <ToggleRight className="w-4 h-4 text-emerald-700" />
                          ) : (
                            <ToggleLeft className="w-4 h-4 text-slate-400" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={isScanning || !s.is_active}
                          onClick={() => onTriggerScan(s.id)}
                          className="px-2.5 py-1 rounded bg-blue-700 hover:bg-blue-600 disabled:opacity-40 text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3 h-3" />
                          <span>Tara</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 3. ÜRÜN TARAMA MERKEZİ
  if (section === 'scan_center') {
    return (
      <div className="space-y-3">
        <div className="bg-white border border-slate-300 rounded p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-black text-slate-900">Asenkron Ürün Tarama Merkezi</h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Seçili kaynakları veya tüm izinli adaptörleri arka planda çalıştırarak ürünleri otomatik POS kataloğuna aktarır.
            </p>
          </div>
          <button
            type="button"
            disabled={isScanning}
            onClick={() => onTriggerScan(undefined)}
            className="px-4 py-2 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
            <span>{isScanning ? 'Tarama İşleniyor...' : 'Tüm Aktif Kaynakları Tara'}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-white border border-slate-300 rounded p-2">
          <span className="text-[11px] font-extrabold text-slate-600 px-1">Sektöre Göre Tara:</span>
          <button
            type="button"
            onClick={() => setSectorFilter('all')}
            className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
              sectorFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            Tüm Sektörler ({sources.length})
          </button>
          {sourceSectorKeys.map((sk) => (
            <button
              key={sk}
              type="button"
              onClick={() => setSectorFilter(sk)}
              className={`px-2.5 py-1 rounded text-[11px] font-bold cursor-pointer ${
                sectorFilter === sk ? 'bg-emerald-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              {SECTOR_MAP[sk]?.name || sk}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {filteredSources.map((s: any) => (
            <div key={s.id} className="bg-white border border-slate-300 rounded p-3 flex flex-col justify-between gap-2.5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-extrabold text-xs text-slate-900">{s.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                      s.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {s.is_active ? 'AKTİF' : 'PASİF'}
                  </span>
                </div>
                <div className="mt-1">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900 text-[10px] font-bold">
                    {SECTOR_MAP[s.sector_key || 'market']?.name || s.sector_key || 'Market'}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-500 mt-1 break-all">{s.base_url}</div>
                <div className="text-[11px] text-slate-600 mt-1.5">
                  Son Tarama:{' '}
                  <span className="font-mono font-bold">
                    {s.last_scan_at ? new Date(s.last_scan_at).toLocaleString('tr-TR') : 'Henüz taranmadı'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                disabled={isScanning || !s.is_active}
                onClick={() => onTriggerScan(s.id)}
                className="w-full py-1.5 rounded bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Bu Kaynağı Tara</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 4. AI ÜRÜN TANIMA
  if (section === 'ai_recognition') {
    const matches = overview?.recentMatches || [];
    return (
      <div className="space-y-4">
        <form onSubmit={handleRunAiTest} className="bg-white border border-slate-300 rounded p-3.5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-black text-slate-900">8 Katmanlı AI Ürün Tanıma ve Eşleştirme Testi</h2>
              <p className="text-[11px] text-slate-600">
                Örn: &ldquo;Coca-Cola 1 L&rdquo; ile &ldquo;Coca-Cola Orijinal Tat 1000 ml&rdquo; birleşir; &ldquo;1L&rdquo; vs &ldquo;2L&rdquo; veya &ldquo;Şekersiz&rdquo; asla karışmaz.
              </p>
            </div>
            <button
              type="submit"
              disabled={aiTesting}
              className="px-3.5 py-1.5 rounded bg-blue-700 hover:bg-blue-600 text-white font-extrabold cursor-pointer whitespace-nowrap"
            >
              {aiTesting ? 'Analiz Ediliyor...' : '8 Katmanlı Analizi Çalıştır'}
            </button>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
            <input
              type="text"
              value={aiInput.title}
              onChange={(e) => setAiInput({ ...aiInput, title: e.target.value })}
              placeholder="Ürün Adı"
              className="col-span-2 py-1.5 px-2 rounded border border-slate-400 bg-white font-semibold"
            />
            <input
              type="text"
              value={aiInput.brand}
              onChange={(e) => setAiInput({ ...aiInput, brand: e.target.value })}
              placeholder="Marka"
              className="py-1.5 px-2 rounded border border-slate-400 bg-white"
            />
            <input
              type="text"
              value={aiInput.barcode}
              onChange={(e) => setAiInput({ ...aiInput, barcode: e.target.value })}
              placeholder="Barkod"
              className="py-1.5 px-2 rounded border border-slate-400 bg-white font-mono"
            />
            <input
              type="text"
              value={aiInput.weightText}
              onChange={(e) => setAiInput({ ...aiInput, weightText: e.target.value })}
              placeholder="Gramaj (1 L)"
              className="py-1.5 px-2 rounded border border-slate-400 bg-white"
            />
            <input
              type="text"
              value={aiInput.webPrice}
              onChange={(e) => setAiInput({ ...aiInput, webPrice: e.target.value })}
              placeholder="Fiyat"
              className="py-1.5 px-2 rounded border border-slate-400 bg-white font-mono"
            />
          </div>
          {aiResult && (
            <div className="p-3 rounded bg-slate-50 border border-slate-300 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-black text-slate-900">
                  Karar: {aiResult.action.toUpperCase()} • Güven: %{aiResult.confidenceScore}
                </span>
                <span className="font-mono text-[11px] bg-slate-200 px-2 py-0.5 rounded">
                  Kategori: {aiResult.resolvedCategory} | Ölçü: {aiResult.parsedMeasure?.canonicalLabel || '—'} | Paket:{' '}
                  {aiResult.parsedMeasure?.packageCount}x
                </span>
              </div>
              <p className="text-slate-700 font-medium">{aiResult.reason}</p>
            </div>
          )}
        </form>

        <div className="bg-white border border-slate-300 rounded overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold">
            SON AI EŞLEŞTİRME KARARLARI ({matches.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 border-b border-slate-300 text-[10px] font-extrabold uppercase text-slate-600">
                <tr>
                  <th className="py-2 px-3">Kaynak Ürün</th>
                  <th className="py-2 px-2">Barkod</th>
                  <th className="py-2 px-2">Karar</th>
                  <th className="py-2 px-2 text-right font-mono">Güven</th>
                  <th className="py-2 px-3">Gerekçe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {matches.map((m: any) => (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="py-2 px-3 font-bold text-slate-900">{m.raw_title}</td>
                    <td className="py-2 px-2 font-mono text-[11px]">{m.raw_barcode || '—'}</td>
                    <td className="py-2 px-2">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          m.action === 'quarantined'
                            ? 'bg-amber-100 text-amber-900'
                            : m.action === 'auto_imported'
                            ? 'bg-emerald-100 text-emerald-900'
                            : 'bg-blue-100 text-blue-900'
                        }`}
                      >
                        {m.action}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right font-mono font-bold">%{m.confidence_score}</td>
                    <td className="py-2 px-3 text-[11px] text-slate-600">{m.decision_reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 5. BARKOD MERKEZİ
  if (section === 'barcodes') {
    const filteredBc = barcodes.filter(
      (b: any) =>
        !bcFilter.trim() ||
        b.barcode.includes(bcFilter.trim()) ||
        (b.product_name || '').toLowerCase().includes(bcFilter.toLowerCase())
    );
    return (
      <div className="space-y-3">
        <div className="bg-white border border-slate-300 rounded p-3.5 space-y-2.5 text-xs">
          <div className="font-black text-slate-900">EAN-8 / EAN-13 / UPC-A / GTIN-14 Doğrulama Testi</div>
          <div className="flex gap-2">
            <input
              type="text"
              value={bcInput}
              onChange={(e) => setBcInput(e.target.value)}
              className="flex-1 py-1.5 px-2.5 rounded border border-slate-400 font-mono font-bold bg-white"
            />
            <button
              type="button"
              onClick={handleValidateBarcode}
              className="px-4 py-1.5 rounded bg-slate-900 text-white font-extrabold cursor-pointer"
            >
              Kontrol Basamağını Doğrula
            </button>
          </div>
          {bcResult && (
            <div
              className={`p-2 rounded border font-mono text-xs font-bold flex items-center gap-2 ${
                bcResult.isValid
                  ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                  : 'bg-red-50 border-red-400 text-red-900'
              }`}
            >
              {bcResult.isValid ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              <span>
                {bcResult.isValid
                  ? `GEÇERLİ (${bcResult.format}): ${bcResult.cleaned}`
                  : `GEÇERSİZ: ${bcResult.reason}`}
              </span>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-300 rounded overflow-hidden">
          <div className="px-3 py-2 bg-slate-100 border-b border-slate-300 flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-900">Kayıtlı Barkod Havuzu ({filteredBc.length})</span>
            <div className="relative w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={bcFilter}
                onChange={(e) => setBcFilter(e.target.value)}
                placeholder="Barkod veya ürün ara..."
                className="w-full pl-7 pr-2 py-1 rounded border border-slate-300 bg-white text-xs"
              />
            </div>
          </div>
          <div className="overflow-x-auto max-h-[380px]">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-900 text-white text-[10px] uppercase font-extrabold">
                <tr>
                  <th className="py-2 px-3">Barkod</th>
                  <th className="py-2 px-2">Tip</th>
                  <th className="py-2 px-2">Ürün Adı</th>
                  <th className="py-2 px-2">Kategori</th>
                  <th className="py-2 px-3 text-right font-mono">POS Fiyat</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredBc.map((b: any) => (
                  <tr key={b.id} className="hover:bg-slate-50">
                    <td className="py-1.5 px-3 font-mono font-bold text-slate-900">{b.barcode}</td>
                    <td className="py-1.5 px-2 font-mono text-[10px]">{b.barcode_type}</td>
                    <td className="py-1.5 px-2 font-semibold">{b.product_name}</td>
                    <td className="py-1.5 px-2 text-slate-600">{b.category_name}</td>
                    <td className="py-1.5 px-3 text-right font-mono font-bold">{formatTR(b.price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // 6. KATEGORİ YÖNETİMİ
  if (section === 'categories') {
    return (
      <div className="space-y-3">
        <div className="bg-white border border-slate-300 rounded p-3.5 space-y-2 text-xs">
          <div className="font-black text-slate-900 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-700" />
            <span>Otomatik POS Kategori Eşleştirme &amp; Kök Kategori Koruması</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={catInputTitle}
              onChange={(e) => setCatInputTitle(e.target.value)}
              placeholder="Ürün başlığı"
              className="py-1.5 px-2 rounded border border-slate-400 bg-white"
            />
            <input
              type="text"
              value={catInputHint}
              onChange={(e) => setCatInputHint(e.target.value)}
              placeholder="Kaynak kategori ipucu"
              className="py-1.5 px-2 rounded border border-slate-400 bg-white"
            />
            <button
              type="button"
              onClick={handleResolveCategory}
              className="py-1.5 px-3 rounded bg-slate-900 text-white font-extrabold cursor-pointer"
            >
              POS Kategorisi Belirle
            </button>
          </div>
          {catResolveResult && (
            <div className="p-2 rounded bg-emerald-50 border border-emerald-400 font-bold text-emerald-950">
              Hedef POS Kategorisi: {catResolveResult.posCategoryName} (%{catResolveResult.confidence}) —{' '}
              {catResolveResult.reason}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {categories.map((c: any) => (
            <div key={c.id} className="bg-white border border-slate-300 rounded p-3">
              <div className="flex items-center justify-between">
                <span className="font-black text-xs text-slate-900">{c.name}</span>
                <span className="font-mono text-xs font-bold bg-slate-100 px-2 py-0.5 rounded">
                  {c.product_count} ürün
                </span>
              </div>
              <div className="text-[10px] text-slate-500 mt-1.5">
                Eş Anlamlılar: {JSON.parse(c.synonyms_json || '[]').join(', ')}
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // 7. FİYAT ANALİZİ
  if (section === 'prices') {
    const prices = pricesData?.prices || [];
    const history = pricesData?.history || [];
    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-300 rounded overflow-hidden">
          <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold">
            AYRIŞTIRILMIŞ FİYAT İSTİHBARATI (LİSTE / İNDİRİMLİ / BİRİM FİYAT / ANOMALİ / KAYNAK)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 border-b border-slate-300 text-[10px] uppercase font-extrabold text-slate-600">
                <tr>
                  <th className="py-2 px-3">Ürün &amp; Kaynak Provenans</th>
                  <th className="py-2 px-2 text-right font-mono">Liste</th>
                  <th className="py-2 px-2 text-right font-mono">İndirimli / Kampanya</th>
                  <th className="py-2 px-2 text-right font-mono">Birim Fiyat</th>
                  <th className="py-2 px-2 text-right font-mono">POS Satış</th>
                  <th className="py-2 px-2">Durum / Anomali</th>
                  <th className="py-2 px-3 text-right font-mono">KDV</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {prices.map((p: any) => {
                  const isOutlier = p.price_status === 'outlier_review';
                  const listPrice = p.list_price ?? p.web_price ?? p.competitor_price;
                  const promoPrice = p.discounted_price ?? p.campaign_price;
                  const unitPriceText = p.unit_measure_price || (p.unit_price_value ? `${formatTR(p.unit_price_value)}/${p.unit_measure_label || 'kg'}` : '—');
                  return (
                    <tr key={p.id} className={`hover:bg-slate-50 ${isOutlier ? 'bg-amber-50/40' : ''}`}>
                      <td className="py-2 px-3">
                        <div className="font-bold text-slate-900">{p.product_name}</div>
                        <div className="text-[10px] text-slate-500 font-mono">
                          {p.source_name || 'Bilinmeyen Kaynak'}
                          {p.last_checked_at ? ` • ${new Date(p.last_checked_at).toLocaleString('tr-TR')}` : ''}
                        </div>
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums">{formatTR(listPrice)}</td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {promoPrice !== null && promoPrice !== undefined ? formatTR(promoPrice) : '—'}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-700">
                        {unitPriceText}
                      </td>
                      <td className="py-2 px-2 text-right font-mono tabular-nums font-black text-slate-900">
                        {formatTR(p.current_pos_price)}
                      </td>
                      <td className="py-2 px-2">
                        {isOutlier ? (
                          <div className="inline-flex flex-col gap-0.5">
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 border border-amber-400 text-amber-900 text-[10px] font-black inline-flex items-center gap-1 w-fit">
                              <AlertTriangle className="w-3 h-3" />
                              outlier_review
                            </span>
                            {p.anomaly_reason && (
                              <span className="text-[10px] text-amber-800">{p.anomaly_reason}</span>
                            )}
                          </div>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                            {p.price_status || 'verified'}
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right font-mono">%{p.vat_rate || 10}</td>
                    </tr>
                  );
                })}
                {prices.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-slate-500">
                      Henüz fiyat istihbaratı verisi yok. Tarama çalıştırarak tedarikçi ve rakip fiyatlarını toplayın.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white border border-slate-300 rounded overflow-hidden">
          <div className="px-3.5 py-2 bg-slate-100 border-b border-slate-300 text-xs font-extrabold text-slate-900">
            FİYAT DEĞİŞİM GEÇMİŞİ (PRICE HISTORY)
          </div>
          <div className="max-h-[240px] overflow-y-auto divide-y divide-slate-200 text-xs">
            {history.map((h: any) => (
              <div key={h.id} className="px-3 py-2 flex items-center justify-between">
                <div>
                  <span className="font-bold text-slate-900">{h.product_name}</span>
                  <span className="ml-2 px-1.5 py-0.5 rounded bg-slate-100 font-mono text-[10px]">{h.price_type}</span>
                </div>
                <div className="font-mono text-xs tabular-nums">
                  <span className="text-slate-500">{formatTR(h.old_price)}</span>
                  {' → '}
                  <span className="font-bold text-emerald-700">{formatTR(h.new_price)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // 15. İKİ KAPILI MİMARİ (KAPI 1 ZİNCİRLER & KAPI 2 22 SEKTÖR)
  if (section === 'sectors_blueprint') {
    const normalizeQuery = (s: string) =>
      String(s || '')
        .toLowerCase()
        .replace(/ğ/g, 'g')
        .replace(/ü/g, 'u')
        .replace(/ş/g, 's')
        .replace(/ı/g, 'i')
        .replace(/ö/g, 'o')
        .replace(/ç/g, 'c')
        .trim();

    const q = normalizeQuery(blueprintQuery);
    const door1 = blueprint?.door1Chains || [];
    const door2 = (blueprint?.door2Sectors || []).filter((sec: any) => {
      if (!q) return true;
      const hay = normalizeQuery(
        `${sec.sectorKey} ${sec.sectorName} ${(sec.categoryTree || []).join(' ')} ${(sec.keywords || []).join(' ')}`
      );
      return hay.includes(q);
    });

    return (
      <div className="space-y-4">
        <div className="bg-white border border-slate-300 rounded p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black text-slate-900">
              İki Kapılı Veri Çekme Mimarisi (Kapı 1 Market Zincirleri + Kapı 2 22 Sektör)
            </h2>
            <p className="text-xs text-slate-600">
              Kapı 1 ulusal zincirlerden liste/kampanya/birim fiyatları toplar; Kapı 2 tüm 22 sektör için kategori ağacı ve katalog eşleştirmesi sunar.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={blueprintQuery}
              onChange={(e) => setBlueprintQuery(e.target.value)}
              placeholder="Sektör, kategori veya yazım hatası ara..."
              className="w-full pl-8 pr-3 py-1.5 rounded border border-slate-300 bg-white text-xs"
            />
          </div>
        </div>

        {blueprintLoading && !blueprint ? (
          <div className="bg-white border border-slate-300 rounded p-6 text-center text-xs font-bold text-slate-600">
            İki Kapılı mimari verileri yükleniyor...
          </div>
        ) : (
          <>
            {/* KAPSAM RAPORU, BELİRSİZ TERİMLER & KULLANICI ONAYI */}
            {blueprint?.coverage && (
              <div className="bg-white border border-slate-300 rounded overflow-hidden">
                <div className="px-3.5 py-2.5 bg-gradient-to-r from-indigo-950 to-slate-900 text-white text-xs font-extrabold flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>
                      HAM LİSTE EŞLEŞTİRME &amp; KULLANICI ONAYI ({blueprint.coverage.totalRawItems}/
                      {blueprint.coverage.totalRawItems} terim {blueprint.coverage.coveredSectorCount} sektöre eşlendi •{' '}
                      {blueprint.coverage.unmappedCount} açıkta)
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {blueprint.approval?.approved && (
                      <span className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-black flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        ONAYLANDI ({blueprint.approval.approvedBy})
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={approvingBlueprint}
                      data-testid="approve-blueprint-btn"
                      onClick={async () => {
                        setApprovingBlueprint(true);
                        setBlueprintSavedMsg(null);
                        try {
                          const resp = await apiFetch('/api/scraper/sectors-blueprint/approve', {
                            method: 'POST',
                            body: JSON.stringify({
                              approved: true,
                              ambiguousResolutions: ambiguousSelections,
                            }),
                          });
                          const resJson = await resp.json();
                          if (resp.ok && resJson.approval) {
                            setBlueprint((prev) => (prev ? { ...prev, approval: resJson.approval } : prev));
                            setBlueprintSavedMsg('22 Sektör haritası ve belirsiz terim seçimleri kaydedilip onaylandı.');
                          }
                        } catch {
                          setBlueprintSavedMsg('Onay kaydı sırasında bağlantı hatası oluştu.');
                        } finally {
                          setApprovingBlueprint(false);
                        }
                      }}
                      className="px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-[11px] font-black cursor-pointer"
                    >
                      {approvingBlueprint ? 'Onaylanıyor...' : '22 Sektör Haritasını Onayla'}
                    </button>
                  </div>
                </div>

                <div className="p-3 space-y-2.5 text-xs">
                  {blueprintSavedMsg && (
                    <div className="p-2 rounded bg-emerald-50 border border-emerald-400 text-emerald-900 font-bold text-[11px]">
                      {blueprintSavedMsg}
                    </div>
                  )}

                  <div className="font-black text-slate-900">
                    Yapay Zeka Belirsiz İfadeleri Netleştirmek İçin Soruyor:
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {(blueprint.coverage.ambiguousTerms || []).map((term) => (
                      <div key={term.rawTerm} className="border border-amber-300 bg-amber-50/70 rounded p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-amber-950 uppercase font-mono">
                            &ldquo;{term.rawTerm}&rdquo;
                          </span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-200 text-amber-950">
                            Netleştirme
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-700">{term.aiNote}</p>
                        <div className="space-y-1 pt-0.5">
                          {(term.options || []).map((opt) => {
                            const checked = ambiguousSelections[term.rawTerm] === opt.label;
                            return (
                              <label
                                key={opt.label}
                                className={`flex items-center gap-2 p-1.5 rounded border text-[11px] font-semibold cursor-pointer ${
                                  checked
                                    ? 'bg-white border-indigo-600 text-indigo-950'
                                    : 'bg-white/70 border-slate-300 text-slate-700'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`amb-${term.rawTerm}`}
                                  checked={checked}
                                  onChange={() =>
                                    setAmbiguousSelections((prev) => ({ ...prev, [term.rawTerm]: opt.label }))
                                  }
                                />
                                <span>{opt.label}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* KAPI 1: BİM, ŞOK, FILE, A101 */}
            <div className="bg-white border border-slate-300 rounded overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold flex items-center gap-2">
                <Store className="w-4 h-4 text-emerald-400" />
                <span>KAPI 1: ULUSAL MARKET ZİNCİRLERİ ({door1.length})</span>
              </div>
              <div className="p-3 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {door1.map((chain: any) => {
                  const matchedSource = sources.find(
                    (s: any) =>
                      String(s.base_url || '').toLowerCase().includes(String(chain.domain || '').toLowerCase()) ||
                      String(s.name || '').toLowerCase().includes(String(chain.chainKey || '').toLowerCase())
                  );
                  return (
                    <div key={chain.chainKey} className="border border-slate-300 rounded p-3 bg-slate-50 flex flex-col justify-between gap-2 text-xs">
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-black text-slate-900">{chain.displayName}</span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 font-mono text-[10px] font-bold">
                            KAPI 1
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">{chain.domain}</div>
                        <p className="text-[11px] text-slate-600 leading-snug">{chain.rulesSummary}</p>
                        <div className="flex flex-wrap gap-1 pt-1">
                          {(chain.supportedFormats || []).map((fmt: string) => (
                            <span key={fmt} className="px-1.5 py-0.5 rounded bg-white border border-slate-300 font-mono text-[9px] font-bold">
                              {fmt}
                            </span>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 pt-2 border-t border-slate-200">
                        {matchedSource ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onToggleSource(matchedSource.id)}
                              className="px-2 py-1 rounded border border-slate-300 bg-white text-[10px] font-bold cursor-pointer"
                            >
                              {matchedSource.is_active ? 'Aktif' : 'Pasif'}
                            </button>
                            <button
                              type="button"
                              disabled={isScanning || !matchedSource.is_active}
                              onClick={() => onTriggerScan(matchedSource.id)}
                              className="flex-1 py-1 rounded bg-blue-700 hover:bg-blue-600 disabled:opacity-40 text-white text-[10px] font-extrabold flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Play className="w-3 h-3" />
                              <span>Zinciri Tara</span>
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              onAddSource({
                                name: `${chain.displayName} Adaptörü`,
                                baseUrl: chain.adapterUrl || `https://${chain.domain}`,
                                sectorKey: 'market',
                                sourceType: 'market_chain',
                                adapterKind: 'json_feed',
                                sourceDoor: 'chain_market',
                                rateLimitRpm: 20,
                                timeoutMs: 8000,
                                permissionStatus: 'partner_feed',
                              })
                            }
                            className="w-full py-1 rounded bg-slate-900 text-white text-[10px] font-extrabold cursor-pointer"
                          >
                            + Kaynak Olarak Bağla
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* KAPI 2: 22 SEKTÖR */}
            <div className="bg-white border border-slate-300 rounded overflow-hidden">
              <div className="px-3.5 py-2.5 bg-slate-900 text-white text-xs font-extrabold flex items-center justify-between">
                <span className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-400" />
                  <span>KAPI 2: 22 SEKTÖR KATALOG &amp; KATEGORİ AĞACI ({door2.length})</span>
                </span>
                {activeSectorKey && (
                  <span className="text-[10px] font-mono text-emerald-300">
                    Aktif İşletme Sektörü: {SECTOR_MAP[activeSectorKey]?.name || activeSectorKey}
                  </span>
                )}
              </div>
              <div className="p-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                {door2.map((sec: any) => {
                  const isCurrent = sec.sectorKey === activeSectorKey;
                  return (
                    <div
                      key={sec.sectorKey}
                      className={`border rounded p-3 text-xs space-y-1.5 ${
                        isCurrent ? 'bg-emerald-50 border-emerald-400' : 'bg-white border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-black text-slate-900">{sec.sectorName}</span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                          {sec.sectorKey}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-700">
                        <span className="font-bold">Kategoriler: </span>
                        {(sec.categoryTree || []).slice(0, 5).join(' • ')}
                      </div>
                      {(sec.recommendedSources || []).length > 0 && (
                        <div className="text-[10px] text-slate-500">
                          <span className="font-bold text-slate-700">Önerilen Kaynaklar: </span>
                          {(sec.recommendedSources || []).slice(0, 3).join(', ')}
                        </div>
                      )}
                      {(sec.keywords || []).length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {(sec.keywords || []).slice(0, 6).map((kw: string) => (
                            <span key={kw} className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[9.5px] font-mono text-slate-700">
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>
    );
  }

  return null;
};
