import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, ReceiptText, CheckCircle2, AlertTriangle, Building2, Calendar } from 'lucide-react';
const formatTR = (num: number, decimals = 2) =>
  Number(num || 0).toFixed(decimals).replace('.', ',');

interface PublicReceiptPayload {
  token: string;
  receiptNo: string;
  issuedAt: number;
  businessName: string;
  businessAddress?: string;
  businessPhone?: string;
  taxNumber?: string;
  cashier: string;
  timestamp: number;
  items: Array<{
    name: string;
    barcode?: string;
    quantity: number;
    unit?: string;
    unitPrice: number;
    vatRate?: number;
    lineTotal: number;
  }>;
  payments: Array<{
    method: string;
    amount: number;
  }>;
  subtotal: number;
  vatTotal: number;
  discountTotal: number;
  grandTotal: number;
  vatBreakdown?: Array<{
    rate: number;
    net: number;
    vat: number;
    gross: number;
  }>;
}

interface DigitalReceiptViewProps {
  token: string;
}

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Nakit',
  card: 'Kredi / Banka Kartı',
  transfer: 'Havale / EFT',
  credit: 'Veresiye / Cari',
};

export const DigitalReceiptView: React.FC<DigitalReceiptViewProps> = ({ token }) => {
  const [receipt, setReceipt] = useState<PublicReceiptPayload | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadReceipt = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/receipts/public/${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Dijital fiş bulunamadı veya süresi dolmuş.');
        }
        if (!active) return;
        setReceipt(data);

        const shareUrl = window.location.href;
        const qr = await QRCode.toDataURL(shareUrl, {
          width: 160,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        if (active) setQrDataUrl(qr);
      } catch (err: any) {
        if (active) setError(err?.message || 'Fiş yüklenemedi.');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadReceipt();
    return () => {
      active = false;
    };
  }, [token]);

  if (loading) {
    return (
      <div className="h-screen overflow-y-auto bg-slate-100 flex items-center justify-center p-4">
        <div className="bg-white border border-slate-300 rounded-sm px-6 py-5 text-sm font-bold text-slate-700 shadow-sm">
          Dijital fiş yükleniyor...
        </div>
      </div>
    );
  }

  if (error || !receipt) {
    return (
      <div className="h-screen overflow-y-auto bg-slate-100 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white border border-red-300 rounded-sm p-6 text-center space-y-3 shadow-sm">
          <AlertTriangle className="w-10 h-10 text-red-600 mx-auto" />
          <h1 className="text-base font-black text-slate-900">Dijital Fiş Görüntülenemedi</h1>
          <p className="text-xs text-slate-600">{error || 'Geçersiz fiş bağlantısı.'}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen overflow-y-auto bg-slate-100 py-6 px-3 sm:px-6 text-slate-900">
      <div className="max-w-lg mx-auto bg-white border border-slate-300 rounded-sm shadow-md overflow-hidden">
        <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ReceiptText className="w-5 h-5 text-emerald-400" />
            <div>
              <h1 className="text-sm font-black tracking-tight">DİJİTAL SATIŞ FİŞİ</h1>
              <p className="text-[11px] font-mono text-slate-300">Fiş No: {receipt.receiptNo}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3 py-1.5 bg-white/10 hover:bg-white/20 text-white rounded-sm text-xs font-bold flex items-center gap-1.5 cursor-pointer print:hidden"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Yazdır / PDF</span>
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3 border-b border-dashed border-slate-300">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-sm font-black text-slate-900">
                <Building2 className="w-4 h-4 text-[#0b238c]" />
                <span>{receipt.businessName || 'TG POS İşletmesi'}</span>
              </div>
              {receipt.businessAddress && (
                <p className="text-xs text-slate-600">{receipt.businessAddress}</p>
              )}
              {receipt.businessPhone && (
                <p className="text-xs text-slate-600 font-mono">Tel: {receipt.businessPhone}</p>
              )}
              {receipt.taxNumber && (
                <p className="text-xs text-slate-600 font-mono">VKN/TCKN: {receipt.taxNumber}</p>
              )}
            </div>
            <div className="text-right text-[11px] text-slate-600 space-y-0.5 flex-shrink-0">
              <div className="flex items-center justify-end gap-1 font-mono font-bold text-slate-800">
                <Calendar className="w-3.5 h-3.5 text-slate-500" />
                <span>{new Date(receipt.timestamp || receipt.issuedAt).toLocaleString('tr-TR')}</span>
              </div>
              <div>Kasiyer: <span className="font-bold text-slate-800">{receipt.cashier}</span></div>
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="grid grid-cols-12 text-[10px] font-black uppercase text-slate-500 pb-1 border-b border-slate-200">
              <span className="col-span-6">Ürün / Hizmet</span>
              <span className="col-span-3 text-right">Miktar x Fiyat</span>
              <span className="col-span-3 text-right">Tutar</span>
            </div>
            {(receipt.items || []).map((item, idx) => (
              <div
                key={`${item.name}-${idx}`}
                className="grid grid-cols-12 items-center py-1.5 border-b border-slate-100 text-xs"
              >
                <div className="col-span-6 pr-2">
                  <div className="font-bold text-slate-900">{item.name}</div>
                  <div className="text-[10px] text-slate-500 font-mono">
                    {item.barcode ? `${item.barcode} • ` : ''}KDV %{item.vatRate ?? 20}
                  </div>
                </div>
                <div className="col-span-3 text-right font-mono text-[11px] text-slate-600">
                  {item.quantity} {item.unit || 'adet'} × {formatTR(item.unitPrice)}
                </div>
                <div className="col-span-3 text-right font-mono font-bold text-slate-900">
                  {formatTR(item.lineTotal)} TL
                </div>
              </div>
            ))}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-sm p-3 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Ara Toplam (KDV Hariç)</span>
              <span className="font-mono font-semibold">{formatTR(receipt.subtotal)} TL</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Toplam KDV</span>
              <span className="font-mono font-semibold">{formatTR(receipt.vatTotal)} TL</span>
            </div>
            {receipt.discountTotal > 0 && (
              <div className="flex justify-between text-red-700 font-semibold">
                <span>İndirim</span>
                <span className="font-mono">-{formatTR(receipt.discountTotal)} TL</span>
              </div>
            )}
            <div className="flex justify-between items-center pt-2 border-t border-slate-300 text-base font-black text-slate-950">
              <span>GENEL TOPLAM</span>
              <span className="font-mono tabular-nums">{formatTR(receipt.grandTotal)} TL</span>
            </div>
          </div>

          {receipt.payments && receipt.payments.length > 0 && (
            <div className="space-y-1 text-xs">
              <div className="text-[11px] font-black uppercase text-slate-500">Ödeme Dağılımı</div>
              {receipt.payments.map((p, i) => (
                <div key={i} className="flex justify-between py-1 px-2.5 bg-emerald-50 border border-emerald-200 rounded-sm">
                  <span className="font-bold text-emerald-950">{PAYMENT_LABELS[p.method] || p.method}</span>
                  <span className="font-mono font-black text-emerald-900">{formatTR(p.amount)} TL</span>
                </div>
              ))}
            </div>
          )}

          {qrDataUrl && (
            <div className="pt-3 border-t border-dashed border-slate-300 flex items-center justify-between gap-4">
              <div className="space-y-1 text-[11px] text-slate-600">
                <div className="flex items-center gap-1 font-bold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Doğrulanmış Dijital Fiş Kaydı</span>
                </div>
                <p>Bu belge kağıt tasarrufu için yerel POS sistemi tarafından dijital olarak oluşturulmuştur.</p>
              </div>
              <img
                src={qrDataUrl}
                alt="Dijital Fiş QR"
                className="w-24 h-24 border border-slate-300 rounded-sm p-1 bg-white flex-shrink-0"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
