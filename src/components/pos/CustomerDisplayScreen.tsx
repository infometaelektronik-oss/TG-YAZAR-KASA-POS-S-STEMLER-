import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Scale,
  ShoppingBag,
  ShoppingCart,
  User,
} from 'lucide-react';

export interface CustomerDisplayPayload {
  businessName: string;
  receiptNo: string;
  customerName?: string;
  items: Array<{
    id: string;
    name: string;
    quantity: number;
    unit: string;
    unitPrice: number;
    total: number;
  }>;
  subtotal: number;
  discountTotal: number;
  grandTotal: number;
  lastScannedName?: string;
  lastScannedPrice?: number;
  status: 'idle' | 'active' | 'completed';
  paidAmount?: number;
  changeDue?: number;
  updatedAt: number;
}

const CHANNEL_NAME = 'tg_pos_customer_display';
const STORAGE_KEY = 'tg_pos_customer_display_state_v1';

export function publishCustomerDisplayState(payload: CustomerDisplayPayload): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    }
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(CHANNEL_NAME);
      ch.postMessage(payload);
      ch.close();
    }
  } catch {
    // ignore storage/channel errors
  }
}

export function loadLastCustomerDisplayState(): CustomerDisplayPayload | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as CustomerDisplayPayload) : null;
  } catch {
    return null;
  }
}

const formatTR = (n: number, dec = 2) => Number(n || 0).toFixed(dec).replace('.', ',');

export const CustomerDisplayScreen: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const [displayState, setDisplayState] = useState<CustomerDisplayPayload | null>(() =>
    loadLastCustomerDisplayState()
  );
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const syncFromStorage = () => {
      const latest = loadLastCustomerDisplayState();
      if (latest) setDisplayState(latest);
    };

    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel(CHANNEL_NAME);
        ch.onmessage = (evt) => {
          if (evt?.data) setDisplayState(evt.data as CustomerDisplayPayload);
        };
      }
    } catch {
      // ignore
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) syncFromStorage();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', onStorage);
    }

    return () => {
      if (ch) {
        try {
          ch.close();
        } catch {
          // ignore
        }
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('storage', onStorage);
      }
    };
  }, []);

  const st: CustomerDisplayPayload = displayState || {
    businessName: 'TG POS İşletmem',
    receiptNo: '-',
    items: [],
    subtotal: 0,
    discountTotal: 0,
    grandTotal: 0,
    status: 'idle',
    updatedAt: Date.now(),
  };

  const totalUnits = useMemo(
    () => st.items.reduce((sum, it) => sum + Number(it.quantity || 0), 0),
    [st.items]
  );

  const statusHeading =
    st.status === 'completed'
      ? 'TEŞEKKÜR EDERİZ'
      : st.items.length > 0
      ? 'İŞLEM DEVAM EDİYOR'
      : 'HOŞ GELDİNİZ';

  const statusSubheading =
    st.status === 'completed'
      ? 'Ödemeniz başarıyla alındı'
      : st.customerName
      ? st.customerName
      : 'Güzel işler dileriz';

  return (
    <div
      data-testid="customer-display-screen"
      style={{
        background:
          'radial-gradient(circle at 22% 10%, rgba(14, 78, 173, 0.28) 0%, rgba(3, 10, 24, 0.98) 55%, #020712 100%)',
      }}
      className={`${
        embedded ? 'rounded-xl border border-[#17468c]' : 'min-h-screen'
      } text-slate-100 flex flex-col overflow-hidden shadow-[0_24px_64px_rgba(0,0,0,0.75)]`}
    >
      {/* Top Banner */}
      <div className="bg-gradient-to-b from-[#071836] to-[#030b1b] px-4 sm:px-5 py-3 border-b border-[#164182] flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-lg bg-[#051126] border border-[#1d509c] flex items-center justify-center p-1 flex-shrink-0 shadow-inner">
            <img
              src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
              alt="TG POS"
              className="w-full h-full object-contain"
            />
          </div>
          <div className="min-w-0">
            <div className="text-base sm:text-lg font-black tracking-tight text-white truncate">
              {st.businessName}
            </div>
            <div className="text-[11px] font-semibold tracking-wide text-slate-300 truncate">
              CANLI MÜŞTERİ EKRANI <span className="text-sky-400 px-1">•</span> FİŞ NO:{' '}
              <span className="font-mono text-sky-200">{st.receiptNo}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 flex-shrink-0">
          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-[#184486] bg-[#040f24]/95">
            <Clock className="w-4 h-4 text-sky-400 flex-shrink-0" />
            <div>
              <div className="text-sm font-black font-mono tabular-nums text-white leading-tight">
                {now.toLocaleTimeString('tr-TR', {
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </div>
              <div className="text-[10px] font-medium text-slate-300 tabular-nums leading-tight">
                {now.toLocaleDateString('tr-TR', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-lg border border-[#184486] bg-[#040f24]/95">
            <div>
              <div className="text-xs font-black tracking-wide text-white leading-tight">
                {statusHeading}
              </div>
              <div className="text-[10.5px] font-medium text-slate-300 truncate max-w-[140px] leading-tight">
                {statusSubheading}
              </div>
            </div>
            <div className="w-7 h-7 rounded-md bg-[#081b3b] border border-[#1e53a3] flex items-center justify-center flex-shrink-0">
              <User className="w-4 h-4 text-sky-300" />
            </div>
          </div>
        </div>
      </div>

      {/* Main Split Content */}
      <div
        className={`flex-1 grid grid-cols-1 ${
          embedded ? 'md:grid-cols-12' : 'lg:grid-cols-12'
        } gap-3.5 p-3.5 sm:p-4 min-h-0`}
      >
        {/* Left: Cart Table */}
        <div
          className={`${
            embedded ? 'md:col-span-7' : 'lg:col-span-7'
          } bg-[#051024]/95 border border-[#164182] rounded-xl flex flex-col overflow-hidden min-h-[220px] shadow-[inset_0_1px_0_rgba(56,189,248,0.12)]`}
        >
          {/* Table Title Header */}
          <div className="px-4 py-2.5 bg-gradient-to-r from-[#081d42] to-[#061530] border-b border-[#164182] flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-black tracking-wide text-white">
              <ShoppingCart className="w-4 h-4 text-sky-400" />
              <span>SEPETİNİZ ({st.items.length} ÜRÜN)</span>
            </div>
            <span className="font-mono text-xs font-semibold text-slate-300 tabular-nums">
              {new Date(st.updatedAt).toLocaleTimeString('tr-TR')}
            </span>
          </div>

          {/* Column Labels */}
          <div className="grid grid-cols-12 px-4 py-2 bg-[#040d1f] border-b border-[#112d5c] text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
            <div className="col-span-6">ÜRÜN ADI</div>
            <div className="col-span-2 text-center">MİKTAR</div>
            <div className="col-span-2 text-right">BİRİM FİYAT</div>
            <div className="col-span-2 text-right">TUTAR</div>
          </div>

          {/* Rows */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#102952]">
            {st.items.map((item, idx) => (
              <div
                key={item.id}
                className={`grid grid-cols-12 items-center px-4 py-2.5 text-xs ${
                  idx === 0 ? 'bg-[#091f42]/80' : 'bg-transparent'
                }`}
              >
                <div className="col-span-6 min-w-0 pr-2 flex items-center gap-2.5">
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums w-4 flex-shrink-0">
                    {idx + 1}
                  </span>
                  <span className="font-bold text-slate-100 truncate">{item.name}</span>
                </div>
                <div className="col-span-2 text-center font-semibold text-slate-200 tabular-nums">
                  {item.unit === 'kg' ? formatTR(item.quantity, 2) : item.quantity}
                </div>
                <div className="col-span-2 text-right font-mono text-slate-200 tabular-nums">
                  {formatTR(item.unitPrice)} TL
                </div>
                <div className="col-span-2 text-right font-mono font-bold text-white tabular-nums">
                  {formatTR(item.total)} TL
                </div>
              </div>
            ))}

            {st.items.length === 0 && (
              <div className="h-full min-h-[160px] flex flex-col items-center justify-center text-slate-400 text-xs gap-2 p-6 text-center">
                {st.status === 'completed' ? (
                  <>
                    <CheckCircle2 className="w-10 h-10 text-emerald-400" />
                    <div className="text-base font-black text-emerald-300">
                      Bizi Tercih Ettiğiniz İçin Teşekkür Ederiz
                    </div>
                    <div className="text-xs font-mono text-slate-300">Fiş No: {st.receiptNo}</div>
                  </>
                ) : (
                  <>
                    <Scale className="w-8 h-8 text-sky-400/70" />
                    <div className="font-bold text-slate-200 text-sm">Kasa yeni müşteri için hazır.</div>
                    <div className="text-[11px] text-slate-400">
                      Ürünler okutulduğunda kalemler ve toplam tutar burada canlı görüntülenir.
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Bottom Table Footer */}
          <div className="px-4 py-2.5 bg-[#040d1f] border-t border-[#143770] flex items-center justify-between text-xs font-bold">
            <div className="flex items-center gap-2 text-slate-300">
              <ShoppingBag className="w-4 h-4 text-sky-400" />
              <span>
                TOPLAM{' '}
                <strong className="text-sky-400 font-black tabular-nums mx-0.5">
                  {st.items.length}
                </strong>{' '}
                ÜRÜN
              </span>
            </div>
            <div className="flex items-center gap-2 text-slate-300">
              <span>TOPLAM ADET</span>
              <strong className="text-sky-400 font-black font-mono tabular-nums text-sm">
                {Number.isInteger(totalUnits) ? totalUnits : formatTR(totalUnits, 2)}
              </strong>
            </div>
          </div>
        </div>

        {/* Right: Large Emerald Total Card */}
        <div
          className={`${
            embedded ? 'md:col-span-5' : 'lg:col-span-5'
          } bg-gradient-to-b from-[#041d18] via-[#031413] to-[#020c0e] border border-emerald-500/45 rounded-xl p-5 flex flex-col justify-between gap-4 relative overflow-hidden shadow-[inset_0_1px_0_rgba(16,185,129,0.2)]`}
        >
          <div className="space-y-4 relative z-10">
            <div className="text-xs font-black uppercase tracking-wider text-emerald-400">
              {st.status === 'completed' ? 'SON İŞLEM TOPLAMI' : 'ÖDENECEK TOPLAM'}
            </div>

            <div className="text-4xl sm:text-5xl font-black font-mono text-[#22c55e] tabular-nums tracking-tight leading-none">
              {formatTR(st.grandTotal)} TL
            </div>

            <div className="border-t border-emerald-500/20 pt-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="flex items-center gap-2 text-slate-200">
                  <CreditCard className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                  <span>TAHSİL EDİLECEK TUTAR</span>
                </span>
                <span className="font-mono font-black text-emerald-400 text-sm tabular-nums">
                  {formatTR(st.grandTotal)} TL
                </span>
              </div>

              {st.discountTotal > 0 && (
                <div className="flex justify-between text-xs font-mono text-amber-300 pt-1">
                  <span>Uygulanan İndirim:</span>
                  <span>-{formatTR(st.discountTotal)} TL</span>
                </div>
              )}

              {st.status === 'completed' && (
                <div className="pt-2 border-t border-emerald-500/20 space-y-1 text-xs font-mono">
                  {st.paidAmount !== undefined && st.paidAmount > 0 && (
                    <div className="flex justify-between text-slate-200">
                      <span>Alınan Ödeme:</span>
                      <span>{formatTR(st.paidAmount)} TL</span>
                    </div>
                  )}
                  {st.changeDue !== undefined && st.changeDue > 0 && (
                    <div className="flex justify-between text-amber-300 font-black text-sm">
                      <span>PARA ÜSTÜ:</span>
                      <span>{formatTR(st.changeDue)} TL</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {st.lastScannedName && (
              <div className="bg-[#041428]/90 border border-[#174385] rounded-lg p-3 space-y-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                  SON OKUTULAN ÜRÜN
                </div>
                <div className="font-bold text-sm text-white truncate">{st.lastScannedName}</div>
                {st.lastScannedPrice !== undefined && (
                  <div className="font-mono font-black text-emerald-400 text-sm tabular-nums">
                    {formatTR(st.lastScannedPrice)} TL
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Subtle watermark emblem in lower open area */}
          <div className="flex items-center justify-center py-2 opacity-20 pointer-events-none select-none">
            <img
              src="/assets/aistudio/tg-logo-seffaf_8af6fcf2.png"
              alt=""
              className="w-36 h-36 object-contain"
            />
          </div>
        </div>
      </div>

      {/* Quiet Footer */}
      <div className="px-5 pb-2.5 text-right text-[10.5px] font-medium text-slate-400">
        Tüm hakları saklıdır © {new Date().getFullYear()} TG POS
      </div>
    </div>
  );
};
