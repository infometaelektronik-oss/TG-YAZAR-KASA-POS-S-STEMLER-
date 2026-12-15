import React, { useState, useEffect, useMemo } from 'react';
import { BusinessProfileState, Product } from '../../types/pos';
import { storageService } from '../../services/storageService';
import { BarcodeLabelDesigner } from './BarcodeLabelDesigner';
import { PosHeaderBar } from '../layout/PosHeaderBar';
import { getSectorTheme } from '../../shared/sectorThemes';
import {
  filterProductsForSectors,
  getSectorDefinition,
} from '../../shared/sectorRegistry';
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
  const primarySector = businessProfile?.primarySector || 'market';
  const [internalProducts] = useState<Product[]>(() =>
    storageService.getProducts(primarySector)
  );
  const rawProducts = externalProducts ?? internalProducts;

  const products = useMemo(
    () =>
      filterProductsForSectors(
        rawProducts,
        primarySector,
        businessProfile?.secondarySectors || [],
        businessProfile?.hybridMode
      ),
    [
      rawProducts,
      primarySector,
      businessProfile?.secondarySectors,
      businessProfile?.hybridMode,
    ]
  );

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

  const sectorDef = useMemo(() => getSectorDefinition(primarySector), [primarySector]);
  const sectorTheme = getSectorTheme(primarySector);

  return (
    <div
      style={{ backgroundColor: sectorTheme.workspaceBg }}
      className="h-full w-full flex flex-col overflow-hidden text-slate-100"
    >
      {!embedded && (
        <PosHeaderBar
          sectorKey={primarySector}
          leftContent={
            <span className="flex items-center gap-1.5">
              <Barcode className="w-4 h-4 text-sky-400" />
              <span>Etiket Yazdırma Merkezi</span>
            </span>
          }
        />
      )}

      <div className={`flex-1 overflow-y-auto ${embedded ? 'p-1.5 sm:p-2 space-y-2' : 'p-3 space-y-3'}`}>
        {/* Filter Bar Card */}
        <div
          style={{
            backgroundColor: sectorTheme.cardBg,
            borderColor: sectorTheme.cardBorder,
          }}
          className="border rounded-lg shadow-sm p-2.5 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-xs sm:text-sm font-black text-white flex items-center gap-1.5">
                <Barcode className="w-4 h-4 text-sky-400 flex-shrink-0" />
                <span className="truncate">
                  {sectorDef.hasScale
                    ? 'RAF, TERAZİ & ÜRÜN ETİKETİ YAZDIRMA'
                    : 'RAF & ÜRÜN BARKOD ETİKETİ YAZDIRMA'}
                </span>
              </h1>
              <p className="text-[11px] text-slate-300 truncate">
                {businessProfile?.businessName ? `${businessProfile.businessName} • ` : ''}
                {sectorDef.name} ({products.length} ürün) · Etiket tasarlamak için ürüne tıklayın
              </p>
            </div>
          </div>

          <div className="relative w-full">
            <Search className="w-3.5 h-3.5 text-sky-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Ürün adı, marka, barkod veya stok kodu ara..."
              className="w-full pl-8 pr-3 py-1.5 rounded-md border border-[#1a4382] bg-[#040c1e] text-xs font-semibold text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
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
              style={{
                backgroundColor: sectorTheme.cardBg,
                borderColor: sectorTheme.cardBorder,
              }}
              className="border rounded-lg p-2 flex flex-col justify-between shadow-sm hover:border-sky-400/80 transition-all overflow-hidden"
            >
              <div>
                <div className="flex items-start justify-between gap-1 -ml-2">
                  <span
                    style={{
                      backgroundColor: sectorTheme.priceBadgeBg,
                      color: sectorTheme.priceBadgeText,
                    }}
                    className="text-[10.5px] font-extrabold px-2 py-0.5 rounded-r-full tabular-nums shadow-sm leading-none"
                  >
                    {p.price.toFixed(2).replace('.', ',')} TL
                  </span>
                  {p.isWeighable && (
                    <span className="bg-emerald-600 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-sm flex items-center gap-0.5 leading-none">
                      <Scale className="w-2.5 h-2.5" />
                      {p.pluCode || 'KG'}
                    </span>
                  )}
                </div>

                <div
                  style={{ backgroundColor: sectorTheme.cardImageBackdrop }}
                  className="h-[78px] rounded-md flex items-center justify-center my-1.5 overflow-hidden"
                >
                  {p.image ? (
                    <img
                      src={resolveProductImageUrl(p.image)}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-[88%] h-[88%] object-contain pointer-events-none select-none"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                      <Package className="w-6 h-6" />
                    </div>
                  )}
                </div>

                <div className="font-bold text-[11px] text-slate-100 text-center line-clamp-1 leading-tight">
                  {p.name}
                </div>
                <div className="text-[9.5px] font-mono text-slate-400 text-center mt-0.5 truncate">
                  {p.barcode}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedProduct(p)}
                className="mt-2 w-full py-1.5 rounded-md bg-gradient-to-b from-[#0284c7] to-[#0369a1] hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[11px] flex items-center justify-center gap-1 border border-sky-400/50 shadow cursor-pointer"
              >
                <Printer className="w-3 h-3" />
                <span>ETİKET YAZ</span>
              </button>
            </div>
          ))}

          {filtered.length === 0 && (
            <div className="col-span-full bg-[#07142b] border border-[#163c78] rounded-lg p-8 text-center text-slate-300 text-xs font-semibold">
              {sectorDef.name} sektöründe arama kriterine uygun ürün bulunamadı.
            </div>
          )}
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
