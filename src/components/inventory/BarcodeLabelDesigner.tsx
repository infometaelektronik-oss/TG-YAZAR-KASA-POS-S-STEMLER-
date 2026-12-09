import React, { useState } from 'react';
import { Product } from '../../types/pos';
import { Printer, X, Tag } from 'lucide-react';

interface BarcodeLabelDesignerProps {
  product: Product;
  isOpen: boolean;
  onClose: () => void;
}

export const BarcodeLabelDesigner: React.FC<BarcodeLabelDesignerProps> = ({
  product,
  isOpen,
  onClose,
}) => {
  const [labelSize, setLabelSize] = useState<'40x30' | '50x30' | '60x40'>('50x30');
  const [copies, setCopies] = useState<number>(1);
  const [showPlu, setShowPlu] = useState<boolean>(true);
  const [showPrice, setShowPrice] = useState<boolean>(true);
  const [showDate, setShowDate] = useState<boolean>(true);

  if (!isOpen) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-white border-2 border-slate-600 w-full max-w-xl rounded-sm shadow-2xl flex flex-col text-slate-900 max-h-[92vh] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 bg-gradient-to-b from-[#fb923c] to-[#ea580c] border-b border-orange-900 text-white">
          <div className="flex items-center gap-2">
            <Tag className="w-4 h-4" />
            <h2 className="font-extrabold text-xs sm:text-sm">
              TERMAL RAF & TERAZİ ETİKETİ TASARIMCISI • {product.name}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-sm text-white hover:bg-white/20 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4 overflow-y-auto">
          {/* Settings */}
          <div className="space-y-3 text-xs">
            <div>
              <label className="block text-slate-700 font-bold mb-1">Etiket Boyutu:</label>
              <select
                value={labelSize}
                onChange={(e) => setLabelSize(e.target.value as '40x30' | '50x30' | '60x40')}
                className="w-full py-2 px-2.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
              >
                <option value="40x30">40 x 30 mm (Kompakt Raf Etiketi)</option>
                <option value="50x30">50 x 30 mm (Standart Manav/Terazi Etiketi)</option>
                <option value="60x40">60 x 40 mm (Geniş Etiket)</option>
              </select>
            </div>

            <div>
              <label className="block text-slate-700 font-bold mb-1">Basılacak Adet:</label>
              <input
                type="number"
                min="1"
                max="100"
                value={copies}
                onChange={(e) => setCopies(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-300">
              <span className="block font-extrabold text-slate-800">Görünecek Alanlar:</span>
              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={showPrice}
                  onChange={(e) => setShowPrice(e.target.checked)}
                  className="w-4 h-4 accent-emerald-700"
                />
                <span>Birim Satış Fiyatı</span>
              </label>
              {product.pluCode && (
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={showPlu}
                    onChange={(e) => setShowPlu(e.target.checked)}
                    className="w-4 h-4 accent-emerald-700"
                  />
                  <span>PLU Kodu (Terazi Kısayolu)</span>
                </label>
              )}
              <label className="flex items-center gap-2 cursor-pointer font-semibold">
                <input
                  type="checkbox"
                  checked={showDate}
                  onChange={(e) => setShowDate(e.target.checked)}
                  className="w-4 h-4 accent-emerald-700"
                />
                <span>Basım Tarihi & SKT</span>
              </label>
            </div>
          </div>

          {/* WYSIWYG Preview */}
          <div className="flex flex-col items-center justify-center p-4 bg-slate-200 rounded-sm border border-slate-400">
            <span className="text-[11px] font-extrabold text-slate-700 mb-2">
              CANLI ETİKET ÖNİZLEME
            </span>

            <div
              className="bg-white text-black p-3 rounded-sm shadow-lg border-2 border-slate-500 flex flex-col justify-between"
              style={{
                width: labelSize === '40x30' ? '200px' : labelSize === '50x30' ? '240px' : '270px',
                minHeight: labelSize === '40x30' ? '140px' : '160px',
                fontFamily: 'sans-serif',
              }}
            >
              <div className="flex justify-between items-start leading-tight">
                <h3 className="font-extrabold text-xs uppercase line-clamp-2">{product.name}</h3>
                {showPlu && product.pluCode && (
                  <span className="text-[10px] font-mono font-black bg-black text-white px-1 rounded-sm ml-1">
                    PLU {product.pluCode}
                  </span>
                )}
              </div>

              {showPrice && (
                <div className="my-1 flex items-baseline justify-between border-t border-b border-black py-0.5">
                  <span className="text-[10px] font-bold text-gray-700">
                    FİYAT / {product.unit.toUpperCase()}
                  </span>
                  <div className="text-base font-black font-mono">
                    {product.price.toFixed(2)} TL
                  </div>
                </div>
              )}

              <div className="my-1 text-center">
                <div className="h-7 w-full flex items-center justify-between px-1">
                  {Array.from({ length: 38 }).map((_, i) => (
                    <span
                      key={i}
                      className={`inline-block h-full ${
                        i % 2 === 0 ? 'w-0.5 bg-black' : 'w-1 bg-black'
                      }`}
                    />
                  ))}
                </div>
                <div className="text-[9px] font-mono tracking-widest font-semibold mt-0.5">
                  {product.barcode}
                </div>
              </div>

              {showDate && (
                <div className="flex justify-between text-[8px] text-gray-600 font-mono mt-1 border-t border-gray-300 pt-0.5">
                  <span>B: {new Date().toLocaleDateString('tr-TR')}</span>
                  {product.expiryDate && <span>SKT: {product.expiryDate}</span>}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="px-4 py-3 bg-[#d4d4d8] border-t border-slate-400 flex items-center justify-between">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-sm bg-white border border-slate-400 text-slate-900 text-xs font-extrabold cursor-pointer"
          >
            KAPAT
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="px-5 py-2 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] text-white font-extrabold text-xs border border-orange-900 flex items-center gap-2 shadow cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>ETİKETİ YAZDIR ({copies} ADET)</span>
          </button>
        </div>
      </div>
    </div>
  );
};
