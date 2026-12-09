import React, { useState, useEffect } from 'react';
import { BusinessProfileState, Product } from '../../types/pos';
import { storageService } from '../../services/storageService';
import { BarcodeLabelDesigner } from './BarcodeLabelDesigner';
import { PosHeaderBar } from '../layout/PosHeaderBar';
import { getSectorTheme } from '../../shared/sectorThemes';
import { resolveProductImageUrl } from '../../shared/sectorProductAssets';
import { Barcode, Search, Printer, Scale, Package } from 'lucide-react';

interface LabelPrintScreenProps {
  products?: Product[];
  businessProfile?: BusinessProfileState;
  embedded?: boolean;
  externalSelectedProduct?: Product | null;
  onExternalProductHandled?: () => void;
}

export const LabelPrintScreen: React.FC<LabelPrintScreenProps> = ({
  products: externalProducts,
  businessProfile,
  embedded = false,
  externalSelectedProduct,
  onExternalProductHandled,
}) => {
  const [internalProducts] = useState<Product[]>(() => storageService.getProducts());
  const products = externalProducts ?? internalProducts;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  useEffect(() => {
    if (externalSelectedProduct) {
      setSelectedProduct(externalSelectedProduct);
      onExternalProductHandled?.();
    }
  }, [externalSelectedProduct, onExternalProductHandled]);

  const filtered = products.filter(
    (p) =>
      !searchQuery.trim() ||
      p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      p.barcode.includes(searchQuery) ||
      (p.pluCode && p.pluCode.includes(searchQuery)) ||
      (p.brand && p.brand.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const sectorTheme = getSectorTheme(businessProfile?.primarySector || 'market');

  return (
    <div
      style={{ backgroundColor: sectorTheme.workspaceBg }}
      className="h-full w-full flex flex-col overflow-hidden text-slate-900"
    >
      {!embedded && (
        <PosHeaderBar
          sectorKey={businessProfile?.primarySector}
          leftContent={
            <span className="flex items-center gap-1.5">
              <Barcode className="w-4 h-4" />
              <span>Etiket Yazdırma Merkezi</span>
            </span>
          }
        />
      )}

      <div className={`flex-1 overflow-y-auto ${embedded ? 'p-1.5 sm:p-2 space-y-2' : 'p-3 space-y-3'}`}>
        {/* Filter Bar Card */}
        <div className="bg-white border border-slate-400 rounded-sm shadow-sm p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
                <Barcode className="w-4 h-4 text-red-600" />
                <span>RAF, TERAZİ &amp; ÜRÜN ETİKETİ YAZDIRMA</span>
              </h1>
              <p className="text-[11px] text-slate-600">
                {businessProfile?.businessName ? `${businessProfile.businessName} • ` : ''}
                Etiket tasarlamak için aşağıdaki veya sağdaki ürün kartına tıklayın
              </p>
            </div>
          </div>

          <div className="relative w-full">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ürün adı, marka, barkod veya PLU ara..."
              className="w-full pl-8 pr-3 py-1.5 rounded-sm border border-slate-400 bg-white text-xs font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-700"
            />
          </div>
        </div>

        {/* Product Label Grid */}
        <div
          className={`grid gap-1.5 ${
            embedded ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5'
          }`}
        >
          {filtered.map((p) => (
            <div
              key={p.id}
              className="bg-white border border-slate-400 rounded-sm p-1.5 flex flex-col justify-between shadow-sm hover:border-blue-700 transition-all overflow-hidden"
            >
              <div>
                <div className="flex items-start justify-between gap-1 -ml-1.5">
                  <span className="bg-[#dc2626] text-white text-[10px] font-extrabold px-2 py-0.5 rounded-r-full tabular-nums shadow-sm leading-none">
                    {p.price.toFixed(2).replace('.', ',')} TL
                  </span>
                  {p.isWeighable && (
                    <span className="bg-emerald-700 text-white text-[9px] font-bold px-1 py-0.5 rounded-sm flex items-center gap-0.5 leading-none">
                      <Scale className="w-2.5 h-2.5" />
                      {p.pluCode || 'KG'}
                    </span>
                  )}
                </div>

                <div className="h-[76px] flex items-center justify-center my-1 overflow-hidden">
                  {p.image ? (
                    <img
                      src={resolveProductImageUrl(p.image)}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-[92%] h-[92%] object-contain scale-[1.06] pointer-events-none select-none"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                      <Package className="w-6 h-6" />
                    </div>
                  )}
                </div>

                <div className="font-bold text-[11px] text-slate-900 text-center line-clamp-1 leading-tight">
                  {p.name}
                </div>
                <div className="text-[9px] font-mono text-slate-500 text-center mt-0.5 truncate">
                  {p.barcode}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedProduct(p)}
                className="mt-1.5 w-full py-1.5 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[11px] flex items-center justify-center gap-1 border border-orange-800 shadow cursor-pointer"
              >
                <Printer className="w-3 h-3" />
                <span>ETİKET YAZ</span>
              </button>
            </div>
          ))}
        </div>
      </div>

      {selectedProduct && (
        <BarcodeLabelDesigner
          product={selectedProduct}
          isOpen={Boolean(selectedProduct)}
          onClose={() => setSelectedProduct(null)}
        />
      )}
    </div>
  );
};
