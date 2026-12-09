import React, { useState } from 'react';
import { CashMovement } from '../../types/pos';
import { storageService } from '../../services/storageService';
import { audioService } from '../../services/audioService';
import { apiFetch, getAuthToken } from '../../services/apiClient';
import { ArrowDownRight, ArrowUpRight, Banknote, X, Check } from 'lucide-react';

interface CashMovementModalProps {
  isOpen: boolean;
  onClose: () => void;
  onMovementAdded: () => void;
  cashierName?: string;
}

export const CashMovementModal: React.FC<CashMovementModalProps> = ({
  isOpen,
  onClose,
  onMovementAdded,
  cashierName,
}) => {
  const [type, setType] = useState<'cash_in' | 'cash_out'>('cash_in');
  const [amount, setAmount] = useState<string>('');
  const [reason, setReason] = useState<string>('');

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseFloat(amount);
    if (!val || val <= 0) return;

    audioService.clickKey();
    const finalReason = reason || (type === 'cash_in' ? 'Kasa Açılış Avansı' : 'Kasa Masrafı');
    const movement: CashMovement = {
      id: `mov-${Date.now()}`,
      type,
      amount: val,
      reason: finalReason,
      cashier: cashierName || 'Kasiyer #1',
      timestamp: Date.now(),
    };

    if (getAuthToken()) {
      try {
        const resp = await apiFetch('/api/cash-movements', {
          method: 'POST',
          body: JSON.stringify({ type, amount: val, reason: finalReason }),
        });
        if (resp.ok) {
          const saved = await resp.json().catch(() => null);
          if (saved?.id) movement.id = saved.id;
        }
      } catch {
        // fallback to local persistence below
      }
    }

    storageService.saveCashMovement(movement);
    audioService.chimeCashDrawer();
    setAmount('');
    setReason('');
    onMovementAdded();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-white border-2 border-slate-600 w-full max-w-md rounded-sm shadow-2xl flex flex-col text-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 bg-gradient-to-b from-[#16a34a] to-[#052e16] border-b border-emerald-950 flex items-center justify-between text-white">
          <div className="flex items-center gap-2">
            <Banknote className="w-4 h-4" />
            <h2 className="font-extrabold text-xs sm:text-sm">KASA PARA GİRİŞ / ÇIKIŞ HAREKETİ</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-white hover:bg-white/20 rounded-sm cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5 text-xs">
          <div className="grid grid-cols-2 gap-1.5 bg-slate-200 p-1 rounded-sm border border-slate-400">
            <button
              type="button"
              onClick={() => setType('cash_in')}
              className={`py-2 rounded-sm font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                type === 'cash_in'
                  ? 'bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white shadow border border-emerald-950'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <ArrowDownRight className="w-4 h-4" />
              <span>PARA GİRİŞİ (AVANS)</span>
            </button>

            <button
              type="button"
              onClick={() => setType('cash_out')}
              className={`py-2 rounded-sm font-extrabold flex items-center justify-center gap-1 cursor-pointer ${
                type === 'cash_out'
                  ? 'bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] text-white shadow border border-red-950'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>PARA ÇIKIŞI (MASRAF)</span>
            </button>
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Tutar (TL) *:</label>
            <input
              type="number"
              step="0.01"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="w-full py-2 px-3 rounded-sm bg-[#fffcd6] border border-slate-400 font-mono text-xl font-black text-red-700 focus:outline-none focus:border-blue-700"
            />
          </div>

          <div>
            <label className="block text-slate-700 font-bold mb-1">Açıklama / Sebep:</label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                type === 'cash_in'
                  ? 'Örn: Gün Başı Kasa Avansı, Bozuk Para...'
                  : 'Örn: Toptancı Ödemesi, Yemek Masrafı...'
              }
              className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 text-slate-900 font-semibold focus:outline-none focus:border-blue-700"
            />
          </div>

          <div className="flex gap-1.5 flex-wrap pt-1">
            {[100, 200, 500, 1000, 2500].map((quick) => (
              <button
                key={quick}
                type="button"
                onClick={() => setAmount(String(quick))}
                className="px-2.5 py-1 rounded-sm bg-slate-100 hover:bg-slate-200 text-[11px] font-mono font-bold text-slate-800 border border-slate-400 cursor-pointer"
              >
                +{quick} TL
              </button>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-300 flex items-center justify-between">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-sm bg-slate-200 border border-slate-400 text-slate-900 font-extrabold cursor-pointer"
            >
              İPTAL
            </button>

            <button
              type="submit"
              className={`px-5 py-2 rounded-sm font-extrabold text-xs flex items-center gap-1.5 shadow text-white border cursor-pointer ${
                type === 'cash_in'
                  ? 'bg-gradient-to-b from-[#16a34a] to-[#052e16] border-emerald-950'
                  : 'bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] border-red-950'
              }`}
            >
              <Check className="w-4 h-4 stroke-[3]" />
              <span>{type === 'cash_in' ? 'KASAYA EKLE' : 'KASADAN DÜŞ'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
