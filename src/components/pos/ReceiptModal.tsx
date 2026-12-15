import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Sale, PrinterConfig } from '../../types/pos';
import { hardwareManager } from '../../services/hardwareService';
import { storageService } from '../../services/storageService';
import { apiJson } from '../../services/apiClient';
import { Printer, DoorOpen, CheckCircle, X, QrCode, Check } from 'lucide-react';

interface ReceiptModalProps {
  sale: Sale | null;
  isOpen: boolean;
  digitalReceiptToken?: string | null;
  qrEnabled?: boolean;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  sale,
  isOpen,
  digitalReceiptToken,
  qrEnabled = true,
  onClose,
}) => {
  const [printerConfig] = useState<PrinterConfig>(() => storageService.getPrinterConfig());
  const [drawerKicked, setDrawerKicked] = useState(false);
  const [resolvedToken, setResolvedToken] = useState<string | null>(digitalReceiptToken || null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    setResolvedToken(digitalReceiptToken || null);
  }, [digitalReceiptToken, sale?.id]);

  useEffect(() => {
    if (!isOpen || !sale || !qrEnabled) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    const ensureTokenAndQr = async () => {
      let token = digitalReceiptToken || resolvedToken;
      if (!token && sale.id) {
        try {
          const data = await apiJson(`/api/receipts/${encodeURIComponent(sale.id)}/share`, {
            method: 'POST',
          });
          if (data?.token) token = data.token;
        } catch {
          // keep optional offline mode gracefully
        }
      }
      if (!active || !token) return;
      setResolvedToken(token);
      const url = `${window.location.origin}/r/${token}`;
      try {
        const dataUrl = await QRCode.toDataURL(url, {
          width: 112,
          margin: 1,
          color: { dark: '#0f172a', light: '#ffffff' },
        });
        if (active) setQrDataUrl(dataUrl);
      } catch {
        // ignore qr error
      }
    };
    ensureTokenAndQr();
    return () => {
      active = false;
    };
  }, [isOpen, sale, digitalReceiptToken, resolvedToken, qrEnabled]);

  if (!isOpen || !sale) return null;

  const shareUrl = resolvedToken ? `${window.location.origin}/r/${resolvedToken}` : null;

  const handlePrint = () => {
    window.print();
  };

  const handleKickDrawer = () => {
    hardwareManager.openCashDrawer();
    setDrawerKicked(true);
    setTimeout(() => setDrawerKicked(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-[#d4d4d8] w-full max-w-lg rounded-sm shadow-2xl border-2 border-slate-600 flex flex-col text-slate-900 max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-gradient-to-b from-[#3d943b] to-[#276625] border-b border-[#194718] text-white">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4" />
            <h3 className="font-extrabold text-xs sm:text-sm">
              SATIŞ FİŞİ ÖNİZLEME • FİŞ NO: {sale.receiptNo}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-sm text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Thermal Receipt */}
        <div className="p-4 bg-slate-300 overflow-y-auto flex justify-center">
          <div
            id="printable-thermal-receipt"
            className="w-full max-w-sm bg-amber-50 text-slate-900 font-mono text-xs p-5 rounded-sm shadow-lg border border-slate-400 select-all"
            style={{ fontFamily: "'Courier New', Courier, monospace" }}
          >
            <div className="text-center space-y-0.5 mb-3">
              <h2 className="font-extrabold text-base tracking-wider uppercase">
                {printerConfig.storeName || 'MEGA MARKET'}
              </h2>
              <p className="text-[10px] text-slate-700">{printerConfig.storeAddress}</p>
              <p className="text-[10px] text-slate-700">TEL: {printerConfig.phone}</p>
              <p className="text-[10px] text-slate-700">VKN: {printerConfig.taxNumber}</p>
              <div className="border-b border-dashed border-slate-400 my-2" />
              <div className="flex justify-between text-[10px]">
                <span>FİŞ: {sale.receiptNo}</span>
                <span>{new Date(sale.timestamp).toLocaleTimeString('tr-TR')}</span>
              </div>
              <div className="flex justify-between text-[10px]">
                <span>TARİH: {new Date(sale.timestamp).toLocaleDateString('tr-TR')}</span>
                <span>KASİYER: {sale.cashier}</span>
              </div>
              <div className="border-b border-dashed border-slate-400 my-2" />
            </div>

            <div className="space-y-1.5 my-2">
              {sale.items.map((item, idx) => (
                <div key={idx} className="leading-tight">
                  <div className="flex justify-between font-bold">
                    <span className="truncate pr-2">{item.name}</span>
                    <span>{item.total.toFixed(2)} TL</span>
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-600 pl-2">
                    <span>
                      {item.unit === 'kg'
                        ? `${item.quantity.toFixed(3)} kg x ${item.unitPrice.toFixed(2)} TL`
                        : `${item.quantity} ${item.unit} x ${item.unitPrice.toFixed(2)} TL`}
                    </span>
                    <span>KDV %{item.vatRate}</span>
                  </div>
                  {(item.notes || item.variantLabel) && (
                    <div className="text-[9.5px] text-slate-700 pl-2 italic">
                      {[item.variantLabel, item.notes].filter(Boolean).join(' · ')}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="border-b border-dashed border-slate-400 my-2" />

            <div className="space-y-1 text-xs">
              <div className="flex justify-between">
                <span>Ara Toplam:</span>
                <span>{sale.subtotal.toFixed(2)} TL</span>
              </div>
              {sale.discountTotal > 0 && (
                <div className="flex justify-between text-red-700">
                  <span>Toplam İndirim:</span>
                  <span>-{sale.discountTotal.toFixed(2)} TL</span>
                </div>
              )}
              {printerConfig.printVatDetails && (
                <div className="text-[10px] text-slate-700 space-y-0.5 my-1 bg-slate-200/60 p-1.5 rounded-sm">
                  <div className="font-semibold text-[9px] uppercase">KDV DAĞILIMI:</div>
                  {sale.vatBreakdown.map((vat, i) => (
                    <div key={i} className="flex justify-between">
                      <span>
                        KDV %{vat.rate} (Matrah {vat.base.toFixed(2)} TL)
                      </span>
                      <span>{vat.tax.toFixed(2)} TL</span>
                    </div>
                  ))}
                  <div className="flex justify-between font-bold border-t border-slate-300 pt-0.5">
                    <span>Toplam KDV:</span>
                    <span>{sale.vatTotal.toFixed(2)} TL</span>
                  </div>
                </div>
              )}
              <div className="flex justify-between text-base font-extrabold border-t-2 border-b-2 border-slate-900 py-1 my-1">
                <span>GENEL TOPLAM:</span>
                <span>{sale.grandTotal.toFixed(2)} TL</span>
              </div>
            </div>

            <div className="space-y-0.5 text-[11px] my-2">
              <div className="font-bold text-[10px] uppercase text-slate-600">ÖDEME BİLGİSİ:</div>
              {sale.tendered.map((t, idx) => (
                <div key={idx} className="flex justify-between pl-1">
                  <span>
                    {t.method === 'cash'
                      ? 'Nakit'
                      : t.method === 'card'
                      ? 'Kredi Kartı'
                      : 'Cari Hesap'}
                  </span>
                  <span>{t.amount.toFixed(2)} TL</span>
                </div>
              ))}
              {sale.cashTendered && sale.cashTendered > 0 && (
                <div className="border-t border-dashed border-slate-300 pt-1 text-[10px]">
                  <div className="flex justify-between">
                    <span>Alınan Nakit:</span>
                    <span>{sale.cashTendered.toFixed(2)} TL</span>
                  </div>
                  <div className="flex justify-between font-bold text-slate-900">
                    <span>Para Üstü:</span>
                    <span>{sale.changeDue.toFixed(2)} TL</span>
                  </div>
                </div>
              )}
            </div>

            <div className="text-center my-4">
              <div className="inline-block bg-white px-3 py-1 border border-slate-400">
                <div className="h-8 w-44 flex items-center justify-between mx-auto">
                  {Array.from({ length: 42 }).map((_, i) => (
                    <span
                      key={i}
                      className={`inline-block h-full ${
                        i % 3 === 0 || i % 7 === 0 ? 'w-1 bg-black' : 'w-0.5 bg-black'
                      }`}
                    />
                  ))}
                </div>
                <div className="text-[9px] tracking-widest text-slate-800 mt-1">
                  {sale.receiptNo}
                </div>
              </div>
            </div>

            <div className="text-center text-[10px] text-slate-600 mt-2 space-y-0.5">
              <p>{printerConfig.footerMessage}</p>
              <p className="font-semibold text-[9px]">MALİ DEĞERİ YOKTUR / BİLGİ FİŞİ</p>
            </div>

            {qrEnabled && qrDataUrl && shareUrl && (
              <div className="mt-3 pt-2 border-t border-dashed border-slate-400 flex items-center justify-between gap-2 text-left">
                <div className="text-[9.5px] leading-tight text-slate-700 space-y-0.5">
                  <div className="font-extrabold text-slate-900 uppercase">QR DİJİTAL FİŞ</div>
                  <div>Müşteri telefonundan okutarak fişi dijital görüntüleyebilir.</div>
                </div>
                <img
                  src={qrDataUrl}
                  alt="Dijital Fiş QR"
                  className="w-16 h-16 border border-slate-400 bg-white p-0.5 flex-shrink-0"
                />
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="p-3 bg-[#d4d4d8] border-t border-slate-400 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleKickDrawer}
              className="px-3 py-2 rounded-sm bg-gradient-to-b from-[#c084fc] to-[#7e22ce] text-white text-xs font-extrabold border border-purple-950 flex items-center gap-1.5 cursor-pointer"
            >
              <DoorOpen className="w-3.5 h-3.5" />
              <span>{drawerKicked ? 'AÇILDI!' : 'KASA AÇ'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="px-3 py-2 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] text-white text-xs font-extrabold border border-orange-900 flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>YAZDIR</span>
            </button>
            {qrEnabled && shareUrl && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(shareUrl);
                    setCopiedLink(true);
                    setTimeout(() => setCopiedLink(false), 2000);
                  } catch {
                    // ignore
                  }
                }}
                className="px-3 py-2 rounded-sm bg-slate-800 hover:bg-slate-900 text-white text-xs font-extrabold border border-slate-950 flex items-center gap-1.5 cursor-pointer"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <QrCode className="w-3.5 h-3.5" />}
                <span>{copiedLink ? 'LİNK KOPYALANDI' : 'QR LİNKİ KOPYALA'}</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white font-extrabold text-xs border border-emerald-950 shadow cursor-pointer"
          >
            KAPAT (ESC)
          </button>
        </div>
      </div>
    </div>
  );
};
