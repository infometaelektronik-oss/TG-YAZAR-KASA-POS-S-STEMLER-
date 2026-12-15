import React, { useState, useMemo, useEffect } from 'react';
import { BusinessProfileState, CashMovement, Sale, ZReport } from '../../types/pos';
import { storageService } from '../../services/storageService';
import { generateZReport } from '../../services/posCalculations';
import { audioService } from '../../services/audioService';
import { apiFetch, apiJson, getAuthToken } from '../../services/apiClient';
import { assistantEventBus } from '../../services/assistantEventBus';
import { PosHeaderBar } from '../layout/PosHeaderBar';
import { ReceiptModal } from '../pos/ReceiptModal';
import { CameraPhotoModal } from '../inventory/CameraPhotoModal';
import { getSectorTheme } from '../../shared/sectorThemes';
import {
  FileText,
  TrendingUp,
  Banknote,
  Printer,
  Clock,
  CheckCircle2,
  AlertTriangle,
  BarChart2,
  Receipt,
  Eye,
  PieChart,
  Download,
  ShieldAlert,
  Users,
  Trash2,
  Plus,
  Camera,
  Check,
  Ban,
} from 'lucide-react';

interface ReportsScreenProps {
  initialTab?: 'zreport' | 'analytics' | 'history' | 'expenses' | 'cashiers';
  embedded?: boolean;
  businessProfile?: BusinessProfileState;
}

const formatTR = (n: number) => n.toFixed(2).replace('.', ',');

export const ReportsScreen: React.FC<ReportsScreenProps> = ({
  initialTab = 'zreport',
  embedded = false,
  businessProfile,
}) => {
  const [sales, setSales] = useState<Sale[]>(() => storageService.getSales());
  const [zReports, setZReports] = useState<ZReport[]>(() => storageService.getZReports());
  const [cashMovements, setCashMovements] = useState<CashMovement[]>(() =>
    storageService.getCashMovements()
  );
  const [biMetrics, setBiMetrics] = useState<any>(null);

  const [expenses, setExpenses] = useState<any[]>([]);
  const [expenseForm, setExpenseForm] = useState({
    category: 'Kira & Fatura',
    title: '',
    amount: '',
    vatRate: '20',
    paymentMethod: 'cash' as 'cash' | 'bank' | 'card',
    supplierName: '',
  });
  const [cashierStats, setCashierStats] = useState<any[]>([]);
  const [anomalies, setAnomalies] = useState<any[]>([]);
  const [remoteSummary, setRemoteSummary] = useState<any>(null);
  const [isExportingFormat, setIsExportingFormat] = useState<'csv' | 'xml' | null>(null);

  const featureFlags = businessProfile?.featureFlags;
  const showExpensesSection = featureFlags?.expenses !== false;
  const showAccountingExport = featureFlags?.accountingExport !== false;
  const showRemoteSummary = featureFlags?.remoteSummary !== false;
  const showCashierPerf = featureFlags?.cashierPerformance !== false;
  const showAnomalySection = featureFlags?.anomalyDetection !== false;
  const showExpensesTab = showExpensesSection || showAccountingExport || showRemoteSummary;
  const showCashiersTab = showCashierPerf || showAnomalySection;

  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [activeTab, setActiveTab] = useState<'zreport' | 'analytics' | 'history' | 'expenses' | 'cashiers'>(initialTab);
  const [selectedSaleForReceipt, setSelectedSaleForReceipt] = useState<Sale | null>(null);
  const [snapshotAnomalyId, setSnapshotAnomalyId] = useState<string | null>(null);

  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const showToast = (text: string, type: 'ok' | 'err' = 'ok') => {
    setToastMsg({ text, type });
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 2800);
  };

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (activeTab === 'expenses' && !showExpensesTab) setActiveTab('zreport');
    if (activeTab === 'cashiers' && !showCashiersTab) setActiveTab('zreport');
  }, [activeTab, showExpensesTab, showCashiersTab]);

  useEffect(() => {
    if (activeTab === 'zreport') {
      assistantEventBus.emitEvent({ type: 'daily_report_opened' });
    }
  }, [activeTab]);

  const loadExtendedReports = async () => {
    if (!getAuthToken()) return;
    try {
      const [expRows, cashierRows, anomalyRows, summaryRow] = await Promise.all([
        apiJson<any[]>('/api/expenses').catch(() => []),
        apiJson<any[]>('/api/reports/cashier-performance').catch(() => []),
        apiJson<any[]>('/api/security/anomalies').catch(() => []),
        apiJson<any>('/api/reports/remote-summary').catch(() => null),
      ]);
      setExpenses(Array.isArray(expRows) ? expRows : []);
      setCashierStats(Array.isArray(cashierRows) ? cashierRows : []);
      setAnomalies(Array.isArray(anomalyRows) ? anomalyRows : []);
      if (summaryRow) setRemoteSummary(summaryRow);
    } catch {
      // ignore offline
    }
  };

  useEffect(() => {
    if (!getAuthToken()) return;
    let active = true;
    (async () => {
      try {
        const [salesResp, zResp, cmResp, biResp] = await Promise.all([
          apiFetch('/api/sales'),
          apiFetch('/api/z-reports'),
          apiFetch('/api/cash-movements'),
          apiFetch('/api/business/bi'),
        ]);
        if (!active) return;
        if (salesResp.ok) {
          const rows = await salesResp.json();
          if (Array.isArray(rows) && rows.length > 0) {
            setSales(rows);
            storageService.replaceSales(rows);
          }
        }
        if (zResp.ok) {
          const zRows = await zResp.json();
          if (Array.isArray(zRows) && zRows.length > 0) {
            setZReports(zRows);
          }
        }
        if (cmResp.ok) {
          const cmRows = await cmResp.json();
          if (Array.isArray(cmRows)) {
            setCashMovements(
              cmRows.map((m: any) => ({
                id: m.id,
                type: m.type,
                amount: Number(m.amount || 0),
                reason: m.reason || '',
                cashier: m.cashier || 'Kasiyer',
                timestamp: Number(m.created_at || m.timestamp || Date.now()),
              }))
            );
          }
        }
        if (biResp.ok) {
          setBiMetrics(await biResp.json());
        }
        await loadExtendedReports();
      } catch {
        // stay on local storage fallback
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleDownloadAccountingExport = async (format: 'csv' | 'xml') => {
    if (!getAuthToken()) {
      showToast('Muhasebe ihracatı için lütfen oturum açın', 'err');
      return;
    }
    setIsExportingFormat(format);
    try {
      const resp = await apiFetch(`/api/reports/accounting-export?format=${format}`);
      if (!resp.ok) {
        throw new Error('Muhasebe dışa aktarımı başarısız oldu.');
      }
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `tg-pos-muhasebe.${format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast(`${format.toUpperCase()} muhasebe dosyası indirildi`);
    } catch (err: any) {
      showToast(err?.message || 'İhracat hatası', 'err');
    } finally {
      setIsExportingFormat(null);
    }
  };

  const handleCreateExpense = async () => {
    const amountNum = Number(expenseForm.amount);
    if (!expenseForm.title.trim() || !Number.isFinite(amountNum) || amountNum <= 0) {
      showToast('Gider başlığı ve geçerli tutar giriniz', 'err');
      return;
    }
    try {
      await apiJson('/api/expenses', {
        method: 'POST',
        body: JSON.stringify({
          category: expenseForm.category,
          title: expenseForm.title.trim(),
          amount: amountNum,
          vatRate: Number(expenseForm.vatRate) || 20,
          paymentMethod: expenseForm.paymentMethod,
          supplierName: expenseForm.supplierName.trim() || undefined,
        }),
      });
      setExpenseForm((p) => ({ ...p, title: '', amount: '', supplierName: '' }));
      await loadExtendedReports();
      showToast('İşletme gideri kaydedildi');
    } catch (err: any) {
      showToast(err?.message || 'Gider eklenemedi', 'err');
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      await apiJson(`/api/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadExtendedReports();
      showToast('Gider kaydı silindi');
    } catch (err: any) {
      showToast(err?.message || 'Gider silinemedi', 'err');
    }
  };

  const handleUpdateAnomaly = async (
    id: string,
    patch: { status?: 'open' | 'resolved' | 'dismissed'; frameSnapshotRef?: string }
  ) => {
    try {
      await apiJson(`/api/security/anomalies/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      await loadExtendedReports();
      showToast(
        patch.frameSnapshotRef
          ? 'Kamera görüntüsü güvenlik anomalisine eklendi'
          : 'Anomali durumu güncellendi'
      );
    } catch (err: any) {
      showToast(err?.message || 'Anomali güncellenemedi', 'err');
    }
  };

  const todayStart = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }, []);

  const todaySales = useMemo(
    () => sales.filter((s) => s.timestamp >= todayStart),
    [sales, todayStart]
  );

  const todayMovements = useMemo(
    () => cashMovements.filter((m) => m.timestamp >= todayStart),
    [cashMovements, todayStart]
  );

  const cashInTotal = useMemo(
    () => todayMovements.filter((m) => m.type === 'cash_in').reduce((s, m) => s + m.amount, 0),
    [todayMovements]
  );

  const cashOutTotal = useMemo(
    () => todayMovements.filter((m) => m.type === 'cash_out').reduce((s, m) => s + m.amount, 0),
    [todayMovements]
  );

  const currentZ = useMemo(() => {
    const counted = countedCashInput ? parseFloat(countedCashInput) : undefined;
    const baseZ = generateZReport(
      todaySales,
      zReports.length + 1,
      todayStart,
      Date.now(),
      counted,
      'Kasiyer #1'
    );

    const adjustedExpected = Number((baseZ.cashInDrawerExpected + cashInTotal - cashOutTotal).toFixed(2));
    const disc = counted !== undefined ? Number((counted - adjustedExpected).toFixed(2)) : undefined;

    return {
      ...baseZ,
      cashInDrawerExpected: adjustedExpected,
      discrepancy: disc,
      cashInTotal,
      cashOutTotal,
    };
  }, [todaySales, zReports.length, todayStart, countedCashInput, cashInTotal, cashOutTotal]);

  const handleCloseDayAndSaveZ = () => {
    if (todaySales.length === 0) {
      audioService.beepError();
      showToast('Bugün için henüz tamamlanan satış bulunmuyor.', 'err');
      return;
    }
    audioService.clickKey();
    const updated = storageService.saveZReport(currentZ);
    setZReports(updated);
    if (getAuthToken()) {
      apiFetch('/api/z-reports', {
        method: 'POST',
        body: JSON.stringify(currentZ),
      }).catch(() => {});
    }
    audioService.chimeCashDrawer();
    showToast(`Z-Raporu No: ${currentZ.reportNumber} başarıyla arşivlendi!`, 'ok');
  };

  const handlePrintZ = () => {
    window.print();
  };

  const hourlyData = useMemo(() => {
    const hours = Array.from({ length: 24 }).map((_, i) => ({
      hour: `${String(i).padStart(2, '0')}:00`,
      total: 0,
      count: 0,
    }));

    for (const sale of todaySales) {
      if (sale.status === 'completed') {
        const h = new Date(sale.timestamp).getHours();
        hours[h].total += sale.grandTotal;
        hours[h].count += 1;
      }
    }
    return hours;
  }, [todaySales]);

  const topProducts = useMemo(() => {
    const map = new Map<string, { name: string; quantity: number; revenue: number; unit: string }>();

    for (const sale of todaySales) {
      if (sale.status === 'completed') {
        for (const item of sale.items) {
          const curr = map.get(item.productId) || {
            name: item.name,
            quantity: 0,
            revenue: 0,
            unit: item.unit,
          };
          map.set(item.productId, {
            name: item.name,
            quantity: curr.quantity + item.quantity,
            revenue: curr.revenue + item.total,
            unit: item.unit,
          });
        }
      }
    }

    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 8);
  }, [todaySales]);

  const headerTitle =
    activeTab === 'history'
      ? `Satış Raporu & Fiş Geçmişi (${todaySales.length})`
      : activeTab === 'analytics'
      ? 'Ciro Raporu & Saatlik Analitik'
      : activeTab === 'expenses'
      ? 'Gider Takibi & Muhasebe İhracatı'
      : activeTab === 'cashiers'
      ? 'Kasiyer Performansı & Güvenlik Anomalileri'
      : `Gün Sonu Z-Raporu (Z No: ${currentZ.reportNumber})`;

  const sectorTheme = useMemo(
    () => getSectorTheme(businessProfile?.primarySector || 'market'),
    [businessProfile?.primarySector]
  );

  return (
    <div
      style={{ backgroundColor: sectorTheme.workspaceBg }}
      className="h-full w-full flex flex-col overflow-hidden text-slate-900 relative"
    >
      {!embedded && (
        <PosHeaderBar
          sectorKey={businessProfile?.primarySector}
          leftContent={
            <span className="flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4" />
              <span>{headerTitle}</span>
            </span>
          }
        />
      )}

      {/* Non-blocking Toast */}
      {toastMsg && (
        <div
          className={`fixed top-10 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded shadow-lg border text-xs font-bold flex items-center gap-2 ${
            toastMsg.type === 'err'
              ? 'bg-red-700 text-white border-red-400'
              : 'bg-emerald-700 text-white border-emerald-400'
          }`}
        >
          {toastMsg.type === 'err' ? (
            <AlertTriangle className="w-4 h-4" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          <span>{toastMsg.text}</span>
        </div>
      )}

      <div className={`flex-1 overflow-y-auto ${embedded ? 'p-1.5 sm:p-2 space-y-2' : 'p-3 space-y-3'}`}>
        {/* Top Sub-Navigation Bar */}
        <div className="bg-white border border-slate-400 rounded-sm shadow-sm p-2 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h1 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
              <FileText className="w-4 h-4 text-red-600" />
              <span>FİNANS, CİRO VE MALİ RAPOR MERKEZİ</span>
            </h1>
            <span className="text-[10px] font-mono font-bold bg-slate-100 border border-slate-300 px-1.5 py-0.5 rounded-sm">
              Z No: {currentZ.reportNumber}
            </span>
          </div>

          <div
            className={`grid gap-1 ${
              showExpensesTab && showCashiersTab
                ? 'grid-cols-2 sm:grid-cols-5'
                : showExpensesTab || showCashiersTab
                ? 'grid-cols-2 sm:grid-cols-4'
                : 'grid-cols-3'
            }`}
          >
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`px-2 py-1.5 rounded-sm text-[11px] font-extrabold border cursor-pointer transition-all ${
                activeTab === 'history'
                  ? 'bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white border-blue-950 shadow'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-400'
              }`}
            >
              SATIŞ ({todaySales.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('analytics')}
              className={`px-2 py-1.5 rounded-sm text-[11px] font-extrabold border cursor-pointer transition-all ${
                activeTab === 'analytics'
                  ? 'bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white border-emerald-950 shadow'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-400'
              }`}
            >
              CİRO RAPORU
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('zreport')}
              className={`px-2 py-1.5 rounded-sm text-[11px] font-extrabold border cursor-pointer transition-all ${
                activeTab === 'zreport'
                  ? 'bg-gradient-to-b from-[#e11d48] to-[#991b1b] text-white border-red-950 shadow'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-400'
              }`}
            >
              Z RAPORU
            </button>
            {showExpensesTab && (
              <button
                type="button"
                onClick={() => setActiveTab('expenses')}
                className={`px-2 py-1.5 rounded-sm text-[11px] font-extrabold border cursor-pointer transition-all ${
                  activeTab === 'expenses'
                    ? 'bg-gradient-to-b from-[#0f766e] to-[#042f2e] text-white border-teal-950 shadow'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-400'
                }`}
              >
                GİDER &amp; MUHASEBE
              </button>
            )}
            {showCashiersTab && (
              <button
                type="button"
                onClick={() => setActiveTab('cashiers')}
                className={`px-2 py-1.5 rounded-sm text-[11px] font-extrabold border cursor-pointer transition-all ${
                  activeTab === 'cashiers'
                    ? 'bg-gradient-to-b from-[#7c2d12] to-[#431407] text-white border-orange-950 shadow'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-400'
                }`}
              >
                KASİYER &amp; GÜVENLİK
              </button>
            )}
          </div>
        </div>

        {/* Always-Visible Summary KPI Strip */}
        <div className={`grid gap-1.5 ${embedded ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'}`}>
          <div className="bg-[#fffcd6] border border-slate-400 rounded-sm p-2.5 shadow-sm">
            <span className="text-[10px] font-extrabold text-slate-700 uppercase">NET GÜNLÜK CİRO</span>
            <div className="text-xl font-black text-[#a60000] tabular-nums">
              {formatTR(currentZ.netSales)} TL
            </div>
            <span className="text-[10px] font-bold text-slate-600 tabular-nums">
              {currentZ.totalSalesCount} Tamamlanan Fiş
            </span>
          </div>

          <div className="bg-white border border-slate-400 rounded-sm p-2.5 shadow-sm">
            <span className="text-[10px] font-extrabold text-emerald-800 uppercase">NAKİT TAHSİLAT</span>
            <div className="text-xl font-black text-emerald-700 tabular-nums">
              {formatTR(currentZ.cashTotal)} TL
            </div>
            <span className="text-[10px] font-semibold text-slate-500">Kasa Nakit Girişi</span>
          </div>

          <div className="bg-white border border-slate-400 rounded-sm p-2.5 shadow-sm">
            <span className="text-[10px] font-extrabold text-blue-900 uppercase">POS / KREDİ KARTI</span>
            <div className="text-xl font-black text-blue-800 tabular-nums">
              {formatTR(currentZ.cardTotal)} TL
            </div>
            <span className="text-[10px] font-semibold text-slate-500">Banka POS Toplamı</span>
          </div>

          <div className="bg-white border border-slate-400 rounded-sm p-2.5 shadow-sm">
            <span className="text-[10px] font-extrabold text-red-700 uppercase">İADE / İPTAL</span>
            <div className="text-xl font-black text-red-600 tabular-nums">
              {formatTR(currentZ.cancelledTotal)} TL
            </div>
            <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
              {currentZ.cancelledCount} İşlem
            </span>
          </div>
        </div>

        {/* ================================================================= */}
        {/* TAB 1: Z RAPORU                                                   */}
        {/* ================================================================= */}
        {activeTab === 'zreport' && (
          <div className={`grid gap-2 ${embedded ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-3'}`}>
            <div className={`${embedded ? '' : 'lg:col-span-2'} space-y-2`}>
              {/* Cash Drawer Reconciliation */}
              <div className="bg-white border border-slate-400 rounded-sm shadow-sm overflow-hidden">
                <div className="bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white font-extrabold text-[11px] px-3 py-1.5 flex items-center gap-1.5 border-b border-blue-950">
                  <Banknote className="w-4 h-4" />
                  <span>KASA ÇEKMECESİ SAYIM MUTABAKATI</span>
                </div>

                <div className="p-2.5 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-stretch">
                    <div className="bg-slate-100 p-2 rounded-sm border border-slate-400">
                      <span className="text-[10px] text-slate-600 font-extrabold uppercase">
                        BEKLENEN NAKİT
                      </span>
                      <div className="text-base font-black text-slate-900 tabular-nums">
                        {formatTR(currentZ.cashInDrawerExpected)} TL
                      </div>
                      <div className="text-[9px] text-slate-600 font-mono">
                        Satış: {currentZ.cashTotal.toFixed(0)} | +{currentZ.cashInTotal?.toFixed(0) || 0} / -{currentZ.cashOutTotal?.toFixed(0) || 0}
                      </div>
                    </div>

                    <div className="flex flex-col justify-center">
                      <label className="block text-[10px] text-slate-700 font-extrabold mb-0.5">
                        FİİLİ SAYILAN (TL):
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={countedCashInput}
                        onChange={(e) => setCountedCashInput(e.target.value)}
                        placeholder="0.00"
                        className="w-full py-1.5 px-2.5 rounded-sm bg-[#fffcd6] border border-slate-400 font-mono text-base font-black text-slate-900 focus:outline-none focus:border-blue-700"
                      />
                    </div>

                    <div
                      className={`p-2 rounded-sm border ${
                        currentZ.discrepancy === undefined
                          ? 'bg-slate-100 border-slate-400 text-slate-600'
                          : currentZ.discrepancy === 0
                          ? 'bg-emerald-50 border-emerald-600 text-emerald-900'
                          : currentZ.discrepancy > 0
                          ? 'bg-blue-50 border-blue-600 text-blue-900'
                          : 'bg-red-50 border-red-600 text-red-900'
                      }`}
                    >
                      <span className="text-[10px] font-extrabold uppercase">KASA FARKI</span>
                      <div className="text-base font-black tabular-nums">
                        {currentZ.discrepancy !== undefined
                          ? `${currentZ.discrepancy > 0 ? '+' : ''}${formatTR(currentZ.discrepancy)} TL`
                          : 'Sayılmadı'}
                      </div>
                      <span className="text-[10px] font-bold">
                        {currentZ.discrepancy === 0
                          ? 'Tam Tutuyor'
                          : currentZ.discrepancy && currentZ.discrepancy > 0
                          ? 'Kasa Fazlası'
                          : currentZ.discrepancy && currentZ.discrepancy < 0
                          ? 'Kasa Açığı!'
                          : 'Sayım bekleniyor'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* VAT Breakdown Table */}
              <div className="bg-white border border-slate-400 rounded-sm shadow-sm overflow-hidden">
                <div className="bg-gradient-to-b from-[#e11d48] via-[#dc2626] to-[#991b1b] text-white font-extrabold text-[11px] px-3 py-1.5 border-b border-red-900">
                  MALİ KDV MATRAH DAĞILIMI (%1 / %10 / %20)
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-200 text-slate-800 border-b border-slate-400 uppercase text-[10px] font-extrabold">
                      <tr>
                        <th className="py-1.5 px-2.5">KDV</th>
                        <th className="py-1.5 px-2.5 text-right">Matrah</th>
                        <th className="py-1.5 px-2.5 text-right">KDV Tutarı</th>
                        <th className="py-1.5 px-2.5 text-right">Brüt</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-300 font-mono text-slate-900">
                      {currentZ.vatBreakdown.map((vat) => (
                        <tr key={vat.rate} className="hover:bg-slate-50">
                          <td className="py-1.5 px-2.5 font-extrabold text-red-700">%{vat.rate}</td>
                          <td className="py-1.5 px-2.5 text-right font-semibold">
                            {formatTR(vat.base)} TL
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-bold text-emerald-700">
                            {formatTR(vat.tax)} TL
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-black">
                            {formatTR(vat.base + vat.tax)} TL
                          </td>
                        </tr>
                      ))}
                      {currentZ.vatBreakdown.length === 0 && (
                        <tr>
                          <td colSpan={4} className="py-4 text-center text-slate-500 font-sans font-semibold">
                            Bugün için KDV kaydı bulunmuyor
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Thermal Z-Report Preview & Actions */}
            <div className="bg-white border border-slate-400 rounded-sm shadow-sm flex flex-col justify-between overflow-hidden">
              <div>
                <div className="bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white font-extrabold text-[11px] px-3 py-1.5 flex items-center justify-between border-b border-emerald-950">
                  <span className="flex items-center gap-1.5">
                    <Receipt className="w-3.5 h-3.5" />
                    <span>TERMAL Z-RAPORU ÖNİZLEME</span>
                  </span>
                  <span className="font-mono bg-black/30 px-1.5 py-0.5 rounded-sm">
                    Z No: {currentZ.reportNumber}
                  </span>
                </div>

                <div className="p-2.5 bg-slate-200 flex justify-center">
                  <div
                    className="w-full max-w-xs bg-amber-50 text-slate-900 font-mono text-[11px] p-3 rounded-sm shadow border border-slate-400 space-y-1"
                    style={{ fontFamily: "'Courier New', Courier, monospace" }}
                  >
                    <div className="text-center font-bold">
                      <div className="text-xs">GÜN SONU Z-RAPORU</div>
                      <div className="text-[9px] text-slate-600 uppercase">
                        {businessProfile?.businessName || 'TG POS PERAKENDE MERKEZİ'}
                      </div>
                      <div className="border-b border-dashed border-slate-400 my-1" />
                    </div>

                    <div className="flex justify-between text-[10px]">
                      <span>TARİH / SAAT:</span>
                      <span>
                        {new Date().toLocaleDateString('tr-TR')} {new Date().toLocaleTimeString('tr-TR')}
                      </span>
                    </div>
                    <div className="flex justify-between text-[10px]">
                      <span>Z NO / KASİYER:</span>
                      <span>
                        #{String(currentZ.reportNumber).padStart(4, '0')} • {currentZ.cashier}
                      </span>
                    </div>

                    <div className="border-b border-dashed border-slate-400 my-1" />

                    <div className="flex justify-between font-bold">
                      <span>TOPLAM SATIŞ:</span>
                      <span>{currentZ.totalSalesCount} ADET</span>
                    </div>
                    <div className="flex justify-between font-extrabold text-xs border-t border-b border-black py-0.5 my-1">
                      <span>GENEL TOPLAM:</span>
                      <span>{formatTR(currentZ.netSales)} TL</span>
                    </div>

                    <div className="text-[10px] space-y-0.5">
                      <div className="flex justify-between">
                        <span>NAKİT:</span>
                        <span>{formatTR(currentZ.cashTotal)} TL</span>
                      </div>
                      <div className="flex justify-between">
                        <span>KREDİ KARTI (POS):</span>
                        <span>{formatTR(currentZ.cardTotal)} TL</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-2 bg-[#e4e4e7] border-t border-slate-400 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={handlePrintZ}
                  className="py-2 px-2 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] hover:brightness-110 text-white text-[11px] font-extrabold border border-orange-900 flex items-center justify-center gap-1 shadow cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Z YAZDIR</span>
                </button>

                <button
                  type="button"
                  onClick={handleCloseDayAndSaveZ}
                  className="py-2 px-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] hover:brightness-110 text-white text-[11px] font-extrabold border border-emerald-950 flex items-center justify-center gap-1 shadow cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>GÜNÜ KAPAT</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 2: CİRO RAPORU (BI Summary + Hourly Heatmap & Top Products)   */}
        {/* ================================================================= */}
        {activeTab === 'analytics' && (
          <div className="space-y-2">
            {biMetrics && (
              <div className={`grid gap-1.5 ${embedded ? 'grid-cols-2' : 'grid-cols-2 lg:grid-cols-4'}`}>
                <div className="bg-white border border-slate-400 rounded-sm p-2.5 shadow-sm">
                  <span className="text-[10px] font-extrabold text-slate-600 uppercase">BRÜT KÂR (30 GÜN)</span>
                  <div className="text-lg font-black text-emerald-700 tabular-nums">
                    {formatTR(Number(biMetrics.summary?.grossProfit || 0))} TL
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                    Kâr Marjı: %{(biMetrics.summary?.marginPercent ?? 0).toFixed(1)}
                  </span>
                </div>
                <div className="bg-white border border-slate-400 rounded-sm p-2.5 shadow-sm">
                  <span className="text-[10px] font-extrabold text-slate-600 uppercase">TOPLAM CİRO (30 GÜN)</span>
                  <div className="text-lg font-black text-blue-800 tabular-nums">
                    {formatTR(Number(biMetrics.summary?.totalRevenue || 0))} TL
                  </div>
                  <span className="text-[10px] font-semibold text-slate-500 tabular-nums">
                    {biMetrics.summary?.salesCount || 0} Fiş
                  </span>
                </div>
                {Array.isArray(biMetrics.categoryBreakdown) && biMetrics.categoryBreakdown.length > 0 && (
                  <div className="col-span-2 bg-white border border-slate-400 rounded-sm p-2.5 shadow-sm">
                    <div className="text-[10px] font-extrabold text-slate-700 uppercase flex items-center gap-1 mb-1">
                      <PieChart className="w-3.5 h-3.5 text-emerald-700" />
                      <span>KATEGORİ CİRO DAĞILIMI</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {biMetrics.categoryBreakdown.slice(0, 5).map((cat: any, idx: number) => (
                        <span
                          key={`${cat.category || cat.category_name || 'cat'}-${idx}`}
                          className="px-2 py-0.5 rounded-sm bg-slate-100 border border-slate-300 text-[10px] font-bold tabular-nums"
                        >
                          {cat.category || cat.category_name || 'Genel'}:{' '}
                          {formatTR(Number(cat.inventoryValue ?? cat.revenue ?? 0))} TL
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className={`grid gap-2 ${embedded ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'}`}>
              <div className="bg-white border border-slate-400 rounded-sm shadow-sm overflow-hidden">
                <div className="bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white font-extrabold text-[11px] px-3 py-1.5 flex items-center gap-1.5 border-b border-blue-950">
                  <Clock className="w-3.5 h-3.5" />
                  <span>SAATLİK CİRO DAĞILIMI</span>
                </div>

                <div className="p-2.5 space-y-1.5">
                  {hourlyData
                    .filter((h) => parseInt(h.hour, 10) >= 8 && parseInt(h.hour, 10) <= 22)
                    .map((slot) => {
                      const maxSale = Math.max(...hourlyData.map((h) => h.total), 100);
                      const pct = slot.total > 0 ? Math.max(8, Math.round((slot.total / maxSale) * 100)) : 0;

                      return (
                        <div key={slot.hour} className="flex items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-slate-700 w-11">{slot.hour}</span>
                          <div className="flex-1 bg-slate-200 h-4 rounded-sm overflow-hidden border border-slate-300 flex items-center">
                            {pct > 0 && (
                              <div
                                className="bg-gradient-to-r from-[#16a34a] to-[#15803d] h-full flex items-center justify-end px-1.5"
                                style={{ width: `${pct}%` }}
                              >
                                <span className="text-[10px] font-mono font-extrabold text-white">
                                  {slot.total.toFixed(0)} TL
                                </span>
                              </div>
                            )}
                          </div>
                          <span className="font-mono font-bold text-slate-600 text-[10px] w-12 text-right">
                            {slot.count} fiş
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>

              <div className="bg-white border border-slate-400 rounded-sm shadow-sm overflow-hidden">
                <div className="bg-gradient-to-b from-[#e11d48] via-[#dc2626] to-[#991b1b] text-white font-extrabold text-[11px] px-3 py-1.5 flex items-center gap-1.5 border-b border-red-900">
                  <BarChart2 className="w-3.5 h-3.5" />
                  <span>EN ÇOK SATAN ÜRÜNLER</span>
                </div>

                <div className="p-2.5 space-y-1.5">
                  {topProducts.map((p, idx) => (
                    <div
                      key={p.name}
                      className="p-2 rounded-sm bg-slate-50 border border-slate-300 flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-sm bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white font-extrabold font-mono flex items-center justify-center text-[10px] flex-shrink-0">
                          #{idx + 1}
                        </span>
                        <span className="font-bold text-slate-900 truncate">{p.name}</span>
                      </div>

                      <div className="text-right flex-shrink-0 ml-2">
                        <div className="font-black font-mono text-red-700 text-xs">
                          {formatTR(p.revenue)} TL
                        </div>
                        <span className="text-[10px] font-mono font-bold text-slate-600">
                          {p.quantity.toFixed(p.unit === 'kg' ? 3 : 0)} {p.unit}
                        </span>
                      </div>
                    </div>
                  ))}

                  {topProducts.length === 0 && (
                    <div className="py-8 text-center text-slate-500 text-xs font-semibold">
                      Bugün henüz satış verisi bulunmuyor.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 3: SATIŞ RAPORU (Fiş Geçmişi)                                 */}
        {/* ================================================================= */}
        {activeTab === 'history' && (
          <div className="bg-white border border-slate-400 rounded-sm overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gradient-to-b from-[#e11d48] via-[#dc2626] to-[#991b1b] text-white uppercase text-[10px] font-extrabold border-b border-red-900">
                  <tr>
                    <th className="py-2 px-2">Fiş No</th>
                    <th className="py-2 px-2">Saat</th>
                    <th className="py-2 px-2">Kalem</th>
                    <th className="py-2 px-2">Ödeme</th>
                    <th className="py-2 px-2 text-right">Tutar</th>
                    <th className="py-2 px-2 text-right">Fiş</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300 font-semibold text-slate-900">
                  {todaySales.map((sale) => (
                    <tr
                      key={sale.id}
                      onClick={() => setSelectedSaleForReceipt(sale)}
                      className="hover:bg-sky-50 transition-colors cursor-pointer"
                    >
                      <td className="py-2 px-2 font-mono font-extrabold text-blue-900">
                        {sale.receiptNo}
                      </td>
                      <td className="py-2 px-2 font-mono text-[11px] text-slate-700">
                        {new Date(sale.timestamp).toLocaleTimeString('tr-TR')}
                      </td>
                      <td className="py-2 px-2">{sale.items.length} Kalem</td>
                      <td className="py-2 px-2 text-[11px]">
                        {sale.tendered
                          .map((t) =>
                            t.method === 'cash' ? 'NAKİT' : t.method === 'card' ? 'POS' : 'CARİ'
                          )
                          .join('+')}
                      </td>
                      <td className="py-2 px-2 text-right font-mono font-black text-red-700 text-xs">
                        {formatTR(sale.grandTotal)} TL
                      </td>
                      <td className="py-2 px-2 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedSaleForReceipt(sale);
                          }}
                          className="px-2 py-1 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] text-white text-[10px] font-extrabold border border-orange-900 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                          <span>YAZDIR</span>
                        </button>
                      </td>
                    </tr>
                  ))}

                  {todaySales.length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-10 text-center text-slate-500 font-bold">
                        Bugün için henüz fiş kaydı yok
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 4: GİDERLER, ÖZET NAKİT AKIŞI & MUHASEBE İHRACATI (CSV / XML) */}
        {/* ================================================================= */}
        {activeTab === 'expenses' && showExpensesTab && (
          <div className="space-y-3 text-xs">
            {showRemoteSummary && remoteSummary && (
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="bg-white border border-slate-400 rounded-sm p-2.5">
                  <div className="text-[10px] font-bold text-slate-500">TOPLAM CİRO</div>
                  <div className="text-sm font-black text-emerald-700 tabular-nums">
                    {formatTR(remoteSummary.totalRevenue || 0)} TL
                  </div>
                </div>
                <div className="bg-white border border-slate-400 rounded-sm p-2.5">
                  <div className="text-[10px] font-bold text-slate-500">TOPLAM GİDER</div>
                  <div className="text-sm font-black text-red-700 tabular-nums">
                    {formatTR(remoteSummary.totalExpenses || 0)} TL
                  </div>
                </div>
                <div className="bg-white border border-slate-400 rounded-sm p-2.5">
                  <div className="text-[10px] font-bold text-slate-500">NET NAKİT AKIŞI</div>
                  <div className="text-sm font-black text-blue-900 tabular-nums">
                    {formatTR(remoteSummary.netOperatingCashflow || 0)} TL
                  </div>
                </div>
                <div className="bg-white border border-slate-400 rounded-sm p-2.5">
                  <div className="text-[10px] font-bold text-slate-500">KRİTİK STOK</div>
                  <div className="text-sm font-black text-amber-700 tabular-nums">
                    {remoteSummary.lowStockProductsCount || 0} ürün
                  </div>
                </div>
                <div className="bg-white border border-slate-400 rounded-sm p-2.5">
                  <div className="text-[10px] font-bold text-slate-500">AÇIK ANOMALİ</div>
                  <div className="text-sm font-black text-rose-700 tabular-nums">
                    {remoteSummary.openAnomaliesCount || 0} olay
                  </div>
                </div>
              </div>
            )}

            {showAccountingExport && (
              <div className="bg-white border border-slate-400 rounded-sm p-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-black text-slate-900">Ön Muhasebe &amp; Mali Müşavir İhracatı</div>
                  <div className="text-[11px] text-slate-600">
                    Logo, Mikro, Netsis ve Paraşüt uyumlu satış + gider kayıtlarını CSV veya XML olarak indirin.
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isExportingFormat !== null}
                    onClick={() => handleDownloadAccountingExport('csv')}
                    className="px-3 py-1.5 rounded-sm bg-[#0b238c] hover:bg-blue-900 text-white font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isExportingFormat === 'csv' ? 'İndiriliyor...' : 'CSV İndir'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={isExportingFormat !== null}
                    onClick={() => handleDownloadAccountingExport('xml')}
                    className="px-3 py-1.5 rounded-sm bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{isExportingFormat === 'xml' ? 'İndiriliyor...' : 'XML İndir'}</span>
                  </button>
                </div>
              </div>
            )}

            {showExpensesSection && (
              <>
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black text-slate-900">Yeni İşletme Gideri Ekle</div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-1.5">
                    <select
                      value={expenseForm.category}
                      onChange={(e) => setExpenseForm((p) => ({ ...p, category: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white font-bold"
                    >
                      <option value="Kira & Fatura">Kira &amp; Fatura</option>
                      <option value="Mal Alımı">Mal Alımı</option>
                      <option value="Personel">Personel</option>
                      <option value="Lojistik & Kargo">Lojistik &amp; Kargo</option>
                      <option value="Genel Gider">Genel Gider</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Gider Açıklaması"
                      value={expenseForm.title}
                      onChange={(e) => setExpenseForm((p) => ({ ...p, title: e.target.value }))}
                      className="col-span-2 px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <input
                      type="number"
                      placeholder="Tutar TL"
                      value={expenseForm.amount}
                      onChange={(e) => setExpenseForm((p) => ({ ...p, amount: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm font-mono font-bold"
                    />
                    <select
                      value={expenseForm.paymentMethod}
                      onChange={(e) => setExpenseForm((p) => ({ ...p, paymentMethod: e.target.value as any }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white"
                    >
                      <option value="cash">Nakit Kasa</option>
                      <option value="bank">Banka / EFT</option>
                      <option value="card">Kurumsal Kart</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleCreateExpense}
                      className="px-3 py-1.5 bg-red-700 hover:bg-red-800 text-white font-extrabold rounded-sm flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Gider Ekle</span>
                    </button>
                  </div>
                </div>

                <div className="bg-white border border-slate-400 rounded-sm overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-900 text-white text-[10px] uppercase font-extrabold">
                      <tr>
                        <th className="py-2 px-2">Kategori</th>
                        <th className="py-2 px-2">Açıklama</th>
                        <th className="py-2 px-2">Ödeme</th>
                        <th className="py-2 px-2">Tarih</th>
                        <th className="py-2 px-2 text-right">Tutar</th>
                        <th className="py-2 px-2 text-right">İşlem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {expenses.map((ex) => (
                        <tr key={ex.id} className="hover:bg-slate-50">
                          <td className="py-2 px-2 font-bold">{ex.category}</td>
                          <td className="py-2 px-2">{ex.title}</td>
                          <td className="py-2 px-2 uppercase text-[10px] font-mono">{ex.payment_method}</td>
                          <td className="py-2 px-2 font-mono text-[11px]">{ex.expense_date || '-'}</td>
                          <td className="py-2 px-2 text-right font-mono font-black text-red-700">
                            {formatTR(Number(ex.amount || 0))} TL
                          </td>
                          <td className="py-2 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => handleDeleteExpense(ex.id)}
                              className="p-1 text-red-700 hover:bg-red-50 rounded-sm cursor-pointer"
                              title="Gideri Sil"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {expenses.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500 font-bold">
                            Henüz gider kaydı bulunmuyor
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* ================================================================= */}
        {/* TAB 5: KASİYER PERFORMANSI & HIRSIZLIK / ANOMALİ İZLEME           */}
        {/* ================================================================= */}
        {activeTab === 'cashiers' && showCashiersTab && (
          <div className="space-y-3 text-xs">
            {showCashierPerf && (
              <div className="bg-white border border-slate-400 rounded-sm overflow-hidden">
                <div className="bg-slate-900 text-white px-3 py-2 font-extrabold flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-sky-300" />
                  <span>KASİYER PERFORMANS &amp; İPTAL / İADE İSTATİSTİKLERİ</span>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 border-b border-slate-300 text-[10px] uppercase font-extrabold text-slate-700">
                    <tr>
                      <th className="py-2 px-2">Kasiyer</th>
                      <th className="py-2 px-2 text-right">Toplam Fiş</th>
                      <th className="py-2 px-2 text-right">İptal / İade</th>
                      <th className="py-2 px-2 text-right">Ortalama Sepet</th>
                      <th className="py-2 px-2 text-right">Toplam İskonto</th>
                      <th className="py-2 px-2 text-right">Net Ciro</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {cashierStats.map((c) => (
                      <tr key={c.cashier} className="hover:bg-slate-50">
                        <td className="py-2 px-2 font-bold">{c.cashier}</td>
                        <td className="py-2 px-2 text-right font-mono">{c.completedCount}</td>
                        <td className="py-2 px-2 text-right font-mono font-bold text-red-700">{c.refundVoidCount}</td>
                        <td className="py-2 px-2 text-right font-mono">{formatTR(c.avgBasket || 0)} TL</td>
                        <td className="py-2 px-2 text-right font-mono text-amber-700">
                          {formatTR(c.totalDiscount || 0)} TL
                        </td>
                        <td className="py-2 px-2 text-right font-mono font-black text-emerald-700">
                          {formatTR(c.totalRevenue || 0)} TL
                        </td>
                      </tr>
                    ))}
                    {cashierStats.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500 font-bold">
                          Kasiyer satış istatistiği henüz oluşmadı
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {showAnomalySection && (
              <div className="bg-white border border-slate-400 rounded-sm overflow-hidden">
                <div className="bg-rose-900 text-white px-3 py-2 font-extrabold flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-amber-300" />
                  <span>GÜVENLİK ANOMALİLERİ (OLAĞANDIŞI İPTAL / ÇEKMECE / FİYAT UYARILARI)</span>
                </div>
                <div className="divide-y divide-slate-200">
                  {anomalies.map((an) => (
                    <div key={an.id} className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {an.frame_snapshot_ref && (
                          <img
                            src={an.frame_snapshot_ref}
                            alt="Anomali kamera karesi"
                            className="w-16 h-12 object-cover rounded-sm border border-slate-400 flex-shrink-0 bg-slate-900"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="font-black text-slate-900 flex items-center gap-1.5 flex-wrap">
                            <span
                              className={`px-1.5 py-0.5 rounded-sm text-[9.5px] font-black uppercase ${
                                an.severity === 'critical' || an.severity === 'high'
                                  ? 'bg-red-100 text-red-900'
                                  : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              {an.severity}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-sm text-[9.5px] font-black uppercase ${
                                an.status === 'resolved'
                                  ? 'bg-emerald-100 text-emerald-900'
                                  : an.status === 'dismissed'
                                  ? 'bg-slate-200 text-slate-700'
                                  : 'bg-rose-100 text-rose-900'
                              }`}
                            >
                              {an.status || 'open'}
                            </span>
                            <span>{an.event_type}</span>
                            {an.username && <span className="text-[10px] font-mono text-slate-500">({an.username})</span>}
                          </div>
                          <div className="text-[11px] text-slate-600 mt-0.5 break-all">
                            Tutar: {formatTR(Number(an.amount || 0))} TL • {an.details_json || ''}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                            {new Date(an.created_at).toLocaleString('tr-TR')}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 flex-shrink-0 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setSnapshotAnomalyId(an.id)}
                          className="px-2 py-1 rounded-sm bg-slate-800 hover:bg-slate-900 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Camera className="w-3 h-3" />
                          <span>Kamera Eşleştir</span>
                        </button>
                        {an.status !== 'resolved' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateAnomaly(an.id, { status: 'resolved' })}
                            className="px-2 py-1 rounded-sm bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                            <span>Çözüldü</span>
                          </button>
                        )}
                        {an.status !== 'dismissed' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateAnomaly(an.id, { status: 'dismissed' })}
                            className="px-2 py-1 rounded-sm bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <Ban className="w-3 h-3" />
                            <span>Yoksay</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                  {anomalies.length === 0 && (
                    <div className="py-8 text-center text-slate-500 font-bold">
                      Şüpheli kasa anomalisi kaydedilmedi
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Receipt Preview / Reprint Modal */}
      <ReceiptModal
        sale={selectedSaleForReceipt}
        isOpen={Boolean(selectedSaleForReceipt)}
        onClose={() => setSelectedSaleForReceipt(null)}
      />

      {/* Camera Snapshot Attachment for Security Anomalies */}
      <CameraPhotoModal
        isOpen={snapshotAnomalyId !== null}
        onClose={() => setSnapshotAnomalyId(null)}
        onCaptured={async (dataUrl) => {
          const id = snapshotAnomalyId;
          setSnapshotAnomalyId(null);
          if (id) await handleUpdateAnomaly(id, { frameSnapshotRef: dataUrl });
        }}
      />
    </div>
  );
};
