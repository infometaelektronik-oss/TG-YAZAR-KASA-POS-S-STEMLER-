import React, { useState, useEffect } from 'react';
import { Product, ScaleState } from '../../types/pos';
import { hardwareManager } from '../../services/hardwareService';
import { audioService } from '../../services/audioService';
import { Scale, Search, Check, X } from 'lucide-react';

interface QuickPluModalProps {
  isOpen: boolean;
  onClose: () => void;
  products: Product[];
  primarySector?: string;
  onAddProductWithWeight: (product: Product, weight: number) => void;
}

export const QuickPluModal: React.FC<QuickPluModalProps> = ({
  isOpen,
  onClose,
  products,
  primarySector,
  onAddProductWithWeight,
}) => {
  const [mode, setMode] = useState<'plu' | 'price_check'>('plu');
  const [pluInput, setPluInput] = useState<string>('');
  const [scaleState, setScaleState] = useState<ScaleState>(hardwareManager.getState());

  useEffect(() => {
    const unsub = hardwareManager.subscribeScale((st) => setScaleState({ ...st }));
    return unsub;
  }, []);

  useEffect(() => {
    if (isOpen) {
      setPluInput('');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const matchedProduct = products.find(
    (p) => (p.pluCode && p.pluCode === pluInput.trim()) || p.barcode === pluInput.trim()
  );

  const currentWeight =
    scaleState.weight > 0 ? scaleState.weight : matchedProduct?.isWeighable ? 1.0 : 1.0;
  const calculatedPrice = matchedProduct
    ? Number((matchedProduct.price * currentWeight).toFixed(2))
    : 0;

  const handleNumpadKey = (val: string) => {
    audioService.clickKey();
    if (val === 'C') {
      setPluInput('');
    } else if (val === 'BACK') {
      setPluInput((prev) => prev.slice(0, -1));
    } else {
      setPluInput((prev) => (prev.length < 13 ? prev + val : prev));
    }
  };

  const handleAddAndClose = () => {
    if (!matchedProduct) return;
    audioService.beepBarcode();
    onAddProductWithWeight(matchedProduct, currentWeight);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-[#d4d4d8] border-2 border-slate-600 w-full max-w-xl rounded-sm shadow-2xl flex flex-col text-slate-900 overflow-hidden max-h-[92vh]">
        {/* Header */}
        <div className="px-4 py-2.5 bg-gradient-to-b from-[#0b238c] to-[#040e47] border-b border-blue-950 flex items-center justify-between text-white">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setMode('plu');
                setPluInput('');
              }}
              className={`px-3 py-1 rounded-sm text-xs font-extrabold cursor-pointer ${
                mode === 'plu'
                  ? 'bg-emerald-600 text-white border border-emerald-300'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              HIZLI PLU TARTIM (F4)
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('price_check');
                setPluInput('');
              }}
              className={`px-3 py-1 rounded-sm text-xs font-extrabold cursor-pointer ${
                mode === 'price_check'
                  ? 'bg-orange-600 text-white border border-orange-300'
                  : 'bg-white/15 text-white hover:bg-white/25'
              }`}
            >
              FİYAT & STOK GÖR
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-sm text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto bg-white">
          {/* Left: Numpad */}
          <div className="flex flex-col gap-3">
            <div className="bg-[#fffcd6] rounded-sm p-2.5 border border-slate-400">
              <span className="text-[10px] uppercase font-extrabold text-slate-700">
                {mode === 'plu' ? 'PLU KODU GİRİN:' : 'BARKOD VEYA PLU:'}
              </span>
              <div className="text-3xl font-black font-mono text-[#a60000] h-9 flex items-center tracking-wider">
                {pluInput || (
                  <span className="text-slate-400 text-base font-sans font-semibold">
                    Kod yazın...
                  </span>
                )}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK'].map((key) => (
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
                  {key === 'BACK' ? 'SİL' : key}
                </button>
              ))}
            </div>

            <div className="bg-[#090d0a] p-2.5 rounded-sm border border-slate-700 flex items-center justify-between text-xs">
              <span className="text-slate-300 font-bold flex items-center gap-1.5">
                <Scale className="w-3.5 h-3.5 text-[#22c55e]" />
                TERAZİ:
              </span>
              <span className="font-mono font-black text-[#22c55e] text-sm">
                {scaleState.weight.toFixed(3)} kg ({scaleState.isStable ? 'SABİT' : 'HAREKETLİ'})
              </span>
            </div>
          </div>

          {/* Right: Matched Product Card */}
          <div className="flex flex-col justify-between bg-slate-100 rounded-sm border border-slate-400 p-3.5">
            {matchedProduct ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="text-3xl">{matchedProduct.emoji || '📦'}</span>
                  <div>
                    <h3 className="font-extrabold text-sm text-slate-900 leading-tight">
                      {matchedProduct.name}
                    </h3>
                    <div className="flex items-center gap-2 mt-1">
                      {matchedProduct.pluCode && (
                        <span className="text-[10px] font-mono bg-amber-200 text-amber-950 px-1.5 py-0.5 rounded-sm font-extrabold">
                          PLU: {matchedProduct.pluCode}
                        </span>
                      )}
                      <span className="text-[10px] text-slate-600 font-bold">
                        {matchedProduct.category}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-sm p-3 border border-slate-400 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-700">
                    <span>Birim Fiyat:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {matchedProduct.price.toFixed(2)} TL / {matchedProduct.unit}
                    </span>
                  </div>

                  {matchedProduct.isWeighable && (
                    <div className="flex justify-between text-slate-700">
                      <span>Tartılan Miktar:</span>
                      <span className="font-mono font-extrabold text-emerald-700">
                        {currentWeight.toFixed(3)} kg
                      </span>
                    </div>
                  )}

                  <div className="flex justify-between text-slate-700">
                    <span>Mevcut Stok:</span>
                    <span className="font-mono font-bold text-slate-900">
                      {matchedProduct.stock.toFixed(matchedProduct.unit === 'kg' ? 3 : 0)}{' '}
                      {matchedProduct.unit}
                    </span>
                  </div>

                  <div className="border-t border-slate-300 pt-2 flex justify-between items-baseline">
                    <span className="text-xs font-extrabold text-slate-800">TUTAR:</span>
                    <div className="text-2xl font-black font-mono text-red-700">
                      {calculatedPrice.toFixed(2)} TL
                    </div>
                  </div>
                </div>

                {mode === 'plu' && (
                  <button
                    type="button"
                    onClick={handleAddAndClose}
                    className="w-full py-3 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white font-extrabold text-xs border border-emerald-950 flex items-center justify-center gap-2 shadow cursor-pointer"
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>SEPETE EKLE</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="h-full min-h-[200px] flex flex-col items-center justify-center text-slate-500 gap-2">
                <Search className="w-9 h-9 opacity-40" />
                <p className="text-xs font-bold">
                  {pluInput ? 'Eşleşen PLU bulunamadı' : 'PLU kodu yazın'}
                </p>
                <p className="text-[11px] text-slate-500 text-center max-w-[180px]">
                  {primarySector === 'market' || primarySector === 'greengrocer' || !primarySector
                    ? 'Örn: Domates 101, Salatalık 102, Muz 106'
                    : 'Katalogdaki ürün barkod veya stok kodunu girin'}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
