import React, { useState, useEffect } from 'react';
import { PaymentTender } from '../../types/pos';
import { calculateChangeDue } from '../../services/posCalculations';
import { audioService } from '../../services/audioService';
import { Banknote, CreditCard, UserCheck, X, Check, ArrowRight } from 'lucide-react';

interface PaymentModalProps {
  isOpen: boolean;
  grandTotal: number;
  onClose: () => void;
  onCompleteSale: (tenders: PaymentTender[], cashTendered: number, changeDue: number) => void;
  initialMethod?: 'cash' | 'card' | 'credit';
  allowSplitTender?: boolean;
  allowCreditCari?: boolean;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  grandTotal,
  onClose,
  onCompleteSale,
  initialMethod = 'cash',
  allowSplitTender = true,
  allowCreditCari = true,
}) => {
  const safeInitialMethod = !allowCreditCari && initialMethod === 'credit' ? 'cash' : initialMethod;
  const [tenders, setTenders] = useState<PaymentTender[]>([]);
  const [currentAmountInput, setCurrentAmountInput] = useState<string>('');
  const [selectedMethod, setSelectedMethod] = useState<'cash' | 'card' | 'credit'>(safeInitialMethod);

  useEffect(() => {
    if (isOpen) {
      setTenders([]);
      setCurrentAmountInput(grandTotal.toFixed(2));
      setSelectedMethod(!allowCreditCari && initialMethod === 'credit' ? 'cash' : initialMethod);
    }
  }, [isOpen, grandTotal, initialMethod, allowCreditCari]);

  if (!isOpen) return null;

  const currentTendersTotal = tenders.reduce((s, t) => s + t.amount, 0);
  const remainingBeforeInput = Number((grandTotal - currentTendersTotal).toFixed(2));

  const calc = calculateChangeDue(grandTotal, [
    ...tenders,
    ...(currentAmountInput
      ? [{ method: selectedMethod, amount: parseFloat(currentAmountInput) || 0 }]
      : []),
  ]);

  const handleAddTender = (method: 'cash' | 'card' | 'credit', amount: number) => {
    if (amount <= 0) return;
    audioService.clickKey();

    const newTender: PaymentTender = { method, amount };
    const updated = [...tenders, newTender];
    setTenders(updated);

    const newTotal = updated.reduce((s, t) => s + t.amount, 0);
    const newRemaining = Math.max(0, Number((grandTotal - newTotal).toFixed(2)));
    setCurrentAmountInput(newRemaining > 0 ? newRemaining.toFixed(2) : '');
  };

  const handleFinish = () => {
    const finalTenders = [...tenders];
    let cashPaid = 0;

    const inputVal = parseFloat(currentAmountInput) || 0;
    if (inputVal > 0) {
      finalTenders.push({
        method: selectedMethod,
        amount: inputVal,
      });
    }

    for (const t of finalTenders) {
      if (t.method === 'cash') cashPaid += t.amount;
    }

    const finalCalc = calculateChangeDue(grandTotal, finalTenders);
    if (!finalCalc.isFullyPaid) {
      audioService.beepError();
      return;
    }

    onCompleteSale(finalTenders, cashPaid, finalCalc.changeDue);
  };

  const handleNumpadKey = (char: string) => {
    audioService.clickKey();
    if (char === 'C') {
      setCurrentAmountInput('');
    } else if (char === 'BACK') {
      setCurrentAmountInput((prev) => prev.slice(0, -1));
    } else if (char === '.') {
      if (!currentAmountInput.includes('.')) {
        setCurrentAmountInput((prev) => (prev ? prev + '.' : '0.'));
      }
    } else {
      setCurrentAmountInput((prev) => (prev === '0' ? char : prev + char));
    }
  };

  const handleAddCashPreset = (amount: number) => {
    audioService.clickKey();
    setCurrentAmountInput(amount.toFixed(2));
    setSelectedMethod('cash');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-[#d4d4d8] w-full max-w-2xl rounded-sm shadow-2xl border-2 border-slate-600 overflow-hidden flex flex-col text-slate-900 max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-gradient-to-b from-[#3d943b] to-[#276625] border-b border-[#194718] text-white">
          <h2 className="text-sm font-extrabold flex items-center gap-2">
            <Banknote className="w-4 h-4" />
            <span>ÖDEME, TAHSİLAT VE PARA ÜSTÜ HESAPLAMA</span>
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-sm text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto bg-white">
          {/* Left Column */}
          <div className="flex flex-col gap-3">
            {/* Grand Total Box */}
            <div className="bg-[#fffcd6] rounded-sm p-3 border border-slate-400 shadow-inner">
              <span className="text-[11px] uppercase font-extrabold text-slate-700">
                ÖDENECEK TOPLAM TUTAR
              </span>
              <div className="text-3xl font-black font-mono text-[#a60000] mt-0.5 tabular-nums">
                {grandTotal.toFixed(2).replace('.', ',')} TL
              </div>
            </div>

            {/* Remaining & Change Due */}
            <div className="grid grid-cols-2 gap-2">
              <div className="bg-slate-100 rounded-sm p-2.5 border border-slate-400">
                <span className="text-[10px] uppercase font-extrabold text-slate-600">
                  KALAN TUTAR
                </span>
                <div
                  className={`text-xl font-black font-mono mt-0.5 tabular-nums ${
                    calc.remainingDue > 0 ? 'text-amber-700' : 'text-slate-500'
                  }`}
                >
                  {calc.remainingDue.toFixed(2).replace('.', ',')} TL
                </div>
              </div>

              <div
                className={`rounded-sm p-2.5 border ${
                  calc.changeDue > 0
                    ? 'bg-emerald-100 border-emerald-600 text-emerald-900'
                    : 'bg-slate-100 border-slate-400 text-slate-500'
                }`}
              >
                <span className="text-[10px] uppercase font-extrabold">PARA ÜSTÜ</span>
                <div className="text-2xl font-black font-mono mt-0.5 tabular-nums">
                  {calc.changeDue.toFixed(2).replace('.', ',')} TL
                </div>
              </div>
            </div>

            {/* Split Tenders */}
            {tenders.length > 0 && (
              <div className="bg-slate-50 rounded-sm p-2.5 border border-slate-400">
                <span className="text-[11px] font-extrabold text-slate-700 mb-1.5 block">
                  PARÇALI ÖDEMELER:
                </span>
                <div className="space-y-1">
                  {tenders.map((t, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between text-xs py-1 px-2 rounded-sm bg-white border border-slate-300 font-bold"
                    >
                      <span>
                        {t.method === 'cash'
                          ? 'NAKİT'
                          : t.method === 'card'
                          ? 'POS / KART'
                          : 'CARİ HESAP'}
                      </span>
                      <span className="font-mono text-red-700">
                        {t.amount.toFixed(2).replace('.', ',')} TL
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Fast Cash Bill Presets */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-extrabold text-slate-700 uppercase">
                Hızlı Banknot Seçimi:
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {[50, 100, 200, 500].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => handleAddCashPreset(amt)}
                    className="py-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] hover:brightness-110 text-white border border-emerald-900 font-mono font-extrabold text-xs active:scale-95 cursor-pointer"
                  >
                    {amt} TL
                  </button>
                ))}
              </div>
            </div>

            {/* Exact Amount */}
            <button
              type="button"
              onClick={() => setCurrentAmountInput(remainingBeforeInput.toFixed(2))}
              className="py-2 px-3 text-xs font-extrabold rounded-sm bg-slate-200 hover:bg-slate-300 text-slate-900 border border-slate-400 cursor-pointer"
            >
              TAM TUTAR ({remainingBeforeInput.toFixed(2).replace('.', ',')} TL)
            </button>
          </div>

          {/* Right Column */}
          <div className="flex flex-col gap-3">
            {/* Method Tabs */}
            <div className={`grid gap-1.5 ${allowCreditCari ? 'grid-cols-3' : 'grid-cols-2'}`}>
              <button
                type="button"
                onClick={() => setSelectedMethod('cash')}
                className={`py-2.5 px-2 rounded-sm border flex flex-col items-center gap-1 text-xs font-extrabold cursor-pointer ${
                  selectedMethod === 'cash'
                    ? 'bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white border-blue-950 ring-2 ring-blue-400'
                    : 'bg-slate-100 border-slate-400 text-slate-800 hover:bg-slate-200'
                }`}
              >
                <Banknote className="w-4 h-4" />
                <span>NAKİT (F1)</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedMethod('card')}
                className={`py-2.5 px-2 rounded-sm border flex flex-col items-center gap-1 text-xs font-extrabold cursor-pointer ${
                  selectedMethod === 'card'
                    ? 'bg-gradient-to-b from-[#9c5209] to-[#451d03] text-white border-amber-950 ring-2 ring-amber-400'
                    : 'bg-slate-100 border-slate-400 text-slate-800 hover:bg-slate-200'
                }`}
              >
                <CreditCard className="w-4 h-4" />
                <span>POS (F2)</span>
              </button>

              {allowCreditCari && (
                <button
                  type="button"
                  onClick={() => setSelectedMethod('credit')}
                  className={`py-2.5 px-2 rounded-sm border flex flex-col items-center gap-1 text-xs font-extrabold cursor-pointer ${
                    selectedMethod === 'credit'
                      ? 'bg-gradient-to-b from-[#0ea5e9] to-[#0369a1] text-white border-sky-900 ring-2 ring-sky-300'
                      : 'bg-slate-100 border-slate-400 text-slate-800 hover:bg-slate-200'
                  }`}
                >
                  <UserCheck className="w-4 h-4" />
                  <span>CARİ</span>
                </button>
              )}
            </div>

            {/* Input Display */}
            <div className="bg-[#090d0a] rounded-sm p-2.5 border border-slate-700 flex items-center justify-between">
              <span className="text-[11px] text-slate-300 uppercase font-extrabold">
                ALINAN TUTAR:
              </span>
              <div className="text-2xl font-black font-mono text-[#22c55e] tabular-nums">
                {currentAmountInput || '0.00'} TL
              </div>
            </div>

            {/* Navy Numpad */}
            <div className="grid grid-cols-3 gap-1.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '.'].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleNumpadKey(key)}
                  className={`h-11 rounded-sm font-mono text-lg font-extrabold border active:scale-95 cursor-pointer ${
                    key === 'C'
                      ? 'bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] text-white border-red-950'
                      : 'bg-gradient-to-b from-[#0b279c] to-[#040f4d] text-white border-blue-900'
                  }`}
                >
                  {key}
                </button>
              ))}
            </div>

            {allowSplitTender &&
              parseFloat(currentAmountInput) > 0 &&
              parseFloat(currentAmountInput) < remainingBeforeInput && (
                <button
                  type="button"
                  onClick={() =>
                    handleAddTender(selectedMethod, parseFloat(currentAmountInput))
                  }
                  className="py-2 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] text-white border border-orange-900 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span>BU TUTARI EKLE & KALANI AYIR</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 py-3 bg-[#d4d4d8] border-t border-slate-400 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-sm bg-gradient-to-b from-[#7f1d1d] to-[#3b0404] text-white font-extrabold text-xs border border-red-950 cursor-pointer"
          >
            İPTAL (ESC)
          </button>

          <button
            type="button"
            onClick={handleFinish}
            disabled={!calc.isFullyPaid}
            className={`flex-1 py-2.5 px-5 rounded-sm font-extrabold text-sm flex items-center justify-center gap-2 border shadow ${
              calc.isFullyPaid
                ? 'bg-gradient-to-b from-[#16a34a] to-[#052e16] hover:brightness-110 text-white border-emerald-950 cursor-pointer'
                : 'bg-slate-300 text-slate-500 border-slate-400 cursor-not-allowed'
            }`}
          >
            <Check className="w-4 h-4 stroke-[3]" />
            <span>SATIŞI TAMAMLA (ENTER)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
