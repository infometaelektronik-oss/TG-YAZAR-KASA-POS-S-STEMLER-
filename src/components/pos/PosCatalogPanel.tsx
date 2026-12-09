import React from 'react';
import { Product } from '../../types/pos';
import { Scale as ScaleIcon, Package, Cpu, Sparkles, Tag } from 'lucide-react';
import { audioService } from '../../services/audioService';
import {
  ALL_PRODUCT_GALLERY_PHOTOS,
  MARKET_CLASSIC_CATEGORIES,
} from '../../shared/sectorRegistry';
import { getSectorTheme } from '../../shared/sectorThemes';
import { getSectorUxProfile } from '../../shared/sectorUxProfiles';
import { resolveProductImageUrl } from '../../shared/sectorProductAssets';

export type PosCategoryKey = string;

export const POS_CATEGORY_LIST: { key: PosCategoryKey; label: string }[] =
  MARKET_CLASSIC_CATEGORIES.map((c) => ({ key: c, label: c }));

export const REFERENCE_PRODUCT_PHOTOS: { label: string; url: string; sector?: string }[] =
  ALL_PRODUCT_GALLERY_PHOTOS;

const formatTR = (num: number, decimals = 2) => num.toFixed(decimals).replace('.', ',');

export const matchesPosCategory = (p: Product, cat: PosCategoryKey): boolean => {
  const upperCat = (cat || 'KARMA').toUpperCase();
  if (upperCat === 'KARMA' || upperCat === 'TÜMÜ') return true;

  const c = (p.category || '').toUpperCase();
  const n = (p.name || '').toLowerCase();

  if (c === upperCat) return true;
  if (c.includes(upperCat) || upperCat.includes(c)) return true;

  switch (upperCat) {
    case 'SEBZE':
      if (c === 'MEYVE & SEBZE') {
        return (
          n.includes('domates') ||
          n.includes('salatalık') ||
          n.includes('patates') ||
          n.includes('soğan') ||
          n.includes('biber') ||
          n.includes('kabak') ||
          n.includes('patlıcan')
        );
      }
      return false;
    case 'MEYVE':
      if (c === 'MEYVE & SEBZE') {
        return (
          n.includes('elma') ||
          n.includes('muz') ||
          n.includes('portakal') ||
          n.includes('limon') ||
          n.includes('armut') ||
          n.includes('çilek') ||
          n.includes('üzüm')
        );
      }
      return false;
    case 'MEYVE-2':
      return c === 'KURUYEMİŞ' || c === 'ATIŞTIRMALIK' || c === 'MEYVE-2';
    case 'YEŞİLLİK':
      return c === 'FIRIN' || c === 'YEŞİLLİK';
    case 'BAKLİYAT':
      return c === 'TEMEL GIDA' || c === 'BAKLİYAT';
    case 'ŞARKÜTERİ':
      return c === 'ŞARKÜTERİ' || c === 'PEYNİR' || c === 'ZEYTİN' || c === 'YUMURTA' || c === 'SÜT ÜRÜNLERİ';
    case 'TEMİZLİK':
      return c === 'İÇECEK' || c === 'TEMİZLİK';
    default:
      return false;
  }
};

interface PosCatalogPanelProps {
  products: Product[];
  categories?: string[];
  activeSectors?: string[];
  primarySector?: string;
  selectedCategory: PosCategoryKey;
  onSelectCategory: (cat: PosCategoryKey) => void;
  searchQuery?: string;
  onProductClick: (product: Product) => void;
}

export const PosCatalogPanel: React.FC<PosCatalogPanelProps> = ({
  products,
  categories,
  activeSectors,
  primarySector,
  selectedCategory,
  onSelectCategory,
  searchQuery = '',
  onProductClick,
}) => {
  const [showAllSectors, setShowAllSectors] = React.useState(false);
  const [activeQuickFilter, setActiveQuickFilter] = React.useState<string>('');

  const resolvedPrimarySector = primarySector || activeSectors?.[0] || 'market';
  const sectorTheme = React.useMemo(
    () => getSectorTheme(resolvedPrimarySector),
    [resolvedPrimarySector]
  );
  const sectorUx = React.useMemo(
    () => getSectorUxProfile(resolvedPrimarySector),
    [resolvedPrimarySector]
  );

  const sectorsKey = (activeSectors || []).join(',');
  React.useEffect(() => {
    setShowAllSectors(false);
    setActiveQuickFilter('');
  }, [sectorsKey]);

  const categoryList =
    categories && categories.length > 0 ? categories : MARKET_CLASSIC_CATEGORIES;

  const isMarketActive =
    !activeSectors || activeSectors.length === 0 || activeSectors.includes('market');

  const sectorScopedProducts = React.useMemo(() => {
    if (isMarketActive) return products;
    return products.filter((p) => !p.sectorKey || activeSectors!.includes(p.sectorKey));
  }, [products, activeSectors, isMarketActive]);

  const hasOtherSectorProducts = !isMarketActive && products.length > sectorScopedProducts.length;
  const activeProductPool =
    !isMarketActive && !showAllSectors && sectorScopedProducts.length > 0
      ? sectorScopedProducts
      : products;

  const filteredProducts = activeProductPool.filter((p) => {
    const matchesCat = matchesPosCategory(p, selectedCategory);
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      q === '' ||
      p.name.toLowerCase().includes(q) ||
      p.barcode.includes(q) ||
      (p.brand && p.brand.toLowerCase().includes(q)) ||
      (p.manufacturerCode && p.manufacturerCode.toLowerCase().includes(q)) ||
      (p.pluCode && p.pluCode.includes(q)) ||
      (p.attributes &&
        Object.values(p.attributes).some((v) => String(v).toLowerCase().includes(q)));

    let matchesQuick = true;
    const fq = activeQuickFilter.trim();
    if (fq) {
      if (fq === 'kg:') matchesQuick = Boolean(p.isWeighable || p.unit === 'kg');
      else if (fq === 'plu:') matchesQuick = Boolean(p.pluCode);
      else if (fq === 'imei:') matchesQuick = Boolean(p.hasSerialImei);
      else if (fq === 'low:') matchesQuick = p.stock <= p.minStockAlert;
      else {
        const lowFq = fq.toLowerCase();
        matchesQuick =
          p.name.toLowerCase().includes(lowFq) ||
          (p.category || '').toLowerCase().includes(lowFq) ||
          (p.brand || '').toLowerCase().includes(lowFq) ||
          (p.manufacturerCode || '').toLowerCase().includes(lowFq) ||
          (p.attributes
            ? Object.values(p.attributes).some((v) => String(v).toLowerCase().includes(lowFq))
            : false);
      }
    }
    return matchesCat && matchesSearch && matchesQuick;
  });

  const formatCardMetadata = (p: Product): string => {
    const parts: string[] = [];
    if (p.brand) parts.push(p.brand);
    if (p.attributes) {
      const attrVals = Object.values(p.attributes)
        .filter((v) => v && String(v).trim().length > 0)
        .slice(0, 2);
      parts.push(...attrVals);
    }
    if (parts.length === 0 && p.manufacturerCode) {
      parts.push(p.manufacturerCode);
    }
    if (parts.length === 0 && p.category) {
      parts.push(p.category);
    }
    return parts.join(' · ');
  };

  return (
    <div
      data-sector-layout={sectorTheme.layoutVariant}
      data-sector-key={sectorTheme.key}
      className="flex-1 min-w-0 flex gap-1 overflow-hidden h-full"
    >
      {/* ZONE 3: ORTA-SAĞ DİKEY KATEGORİ SEKMELERİ SÜTUNU (Sektör Temalı) */}
      <div className="w-[96px] sm:w-[116px] lg:w-[126px] flex flex-col gap-1 h-full flex-shrink-0 overflow-y-auto scrollbar-none">
        {categoryList.map((cat) => {
          const isSelected = selectedCategory === cat;
          const isKarma = cat.toUpperCase() === 'KARMA';

          return (
            <button
              key={cat}
              type="button"
              onClick={() => {
                onSelectCategory(cat);
                audioService.clickKey();
              }}
              style={{
                background: isKarma
                  ? sectorTheme.categoryKarmaGradient
                  : sectorTheme.categoryTabGradient,
                borderColor: isSelected ? '#ffffff' : sectorTheme.categoryTabBorder,
              }}
              className={`flex-1 min-h-[40px] px-1.5 rounded-sm font-extrabold text-[11px] sm:text-xs tracking-tight text-white border shadow-sm cursor-pointer transition-all active:scale-[0.97] flex items-center justify-center text-center leading-tight ${
                isSelected
                  ? 'ring-2 ring-white/80 brightness-110'
                  : 'opacity-90 hover:opacity-100 hover:brightness-110'
              }`}
            >
              <span className="line-clamp-2">{cat}</span>
            </button>
          );
        })}
      </div>

      {/* ZONE 4: SEKTÖRE ÖZEL VİTRİN & HIZLI ÜRÜN KARTLARI */}
      <div className="flex-1 min-w-0 h-full overflow-y-auto pr-0.5 flex flex-col gap-1">
        {/* Sector Atmosphere Bar */}
        <div
          style={{
            backgroundColor: sectorTheme.cardBg,
            borderColor: sectorTheme.cardBorder,
          }}
          className="flex items-center justify-between gap-2 border rounded-sm px-2.5 py-1 flex-shrink-0 text-[11px]"
        >
          <span
            className={`font-bold truncate flex items-center gap-1.5 text-slate-800 ${
              sectorTheme.isLuxurySerif ? 'font-serif-luxury text-xs' : ''
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 flex-shrink-0" style={{ color: sectorTheme.priceBadgeBg }} />
            <span className="truncate">{sectorTheme.atmosphereLabel}</span>
          </span>

          {hasOtherSectorProducts && sectorScopedProducts.length > 0 ? (
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                type="button"
                onClick={() => setShowAllSectors(false)}
                style={
                  !showAllSectors
                    ? { backgroundColor: sectorTheme.accentSolidBg, color: sectorTheme.accentSolidText }
                    : undefined
                }
                className={`px-2 py-0.5 rounded-sm font-bold cursor-pointer whitespace-nowrap tabular-nums ${
                  !showAllSectors ? '' : 'bg-slate-200/80 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Sektör ({sectorScopedProducts.length})
              </button>
              <button
                type="button"
                onClick={() => setShowAllSectors(true)}
                className={`px-2 py-0.5 rounded-sm font-bold cursor-pointer whitespace-nowrap tabular-nums ${
                  showAllSectors
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-200/80 text-slate-700 hover:bg-slate-200'
                }`}
              >
                Tümü ({products.length})
              </button>
            </div>
          ) : (
            <span className="text-[10px] font-bold text-slate-500 tabular-nums whitespace-nowrap">
              {filteredProducts.length} Ürün · {sectorUx.architectureBadge}
            </span>
          )}
        </div>

        {/* Sector-Specific Quick Attribute Filter Chips */}
        {sectorUx.quickFilters.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none flex-shrink-0 pb-0.5">
            {sectorUx.quickFilters.map((qf) => {
              const isSelected = activeQuickFilter === qf.query;
              return (
                <button
                  key={qf.id}
                  type="button"
                  onClick={() => {
                    audioService.clickKey();
                    setActiveQuickFilter(qf.query);
                  }}
                  style={
                    isSelected
                      ? { backgroundColor: sectorTheme.accentSolidBg, color: sectorTheme.accentSolidText }
                      : { backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }
                  }
                  className={`px-2.5 py-1 rounded-sm border text-[10.5px] font-bold whitespace-nowrap cursor-pointer transition-all flex-shrink-0 ${
                    isSelected ? 'border-transparent shadow-xs' : 'text-slate-700 hover:brightness-95'
                  }`}
                >
                  {qf.label}
                </button>
              );
            })}
          </div>
        )}

        <div className={`grid ${sectorTheme.gridColsClass} gap-1.5 pb-1`}>
          {filteredProducts.map((p) => {
            const isLowStock = p.stock <= p.minStockAlert;
            const metaText = formatCardMetadata(p);

            if (sectorTheme.layoutVariant === 'boutique_spacious') {
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onProductClick(p)}
                  style={{
                    backgroundColor: sectorTheme.cardBg,
                    borderColor: sectorTheme.cardBorder,
                  }}
                  className={`group active:scale-[0.98] border rounded-md p-2 ${sectorTheme.cardMinHeightClass} flex flex-col justify-between relative shadow-sm hover:shadow-md cursor-pointer transition-all text-left overflow-hidden`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[10px] font-semibold tracking-wide text-slate-500 uppercase truncate">
                      {p.brand || p.category}
                    </span>
                    <span
                      style={{
                        backgroundColor: sectorTheme.priceBadgeBg,
                        color: sectorTheme.priceBadgeText,
                      }}
                      className="font-extrabold text-[11px] px-2 py-0.5 rounded-sm leading-none tabular-nums shadow-sm flex-shrink-0"
                    >
                      {formatTR(p.price)} TL
                    </span>
                  </div>

                  <div
                    style={{ backgroundColor: sectorTheme.cardImageBackdrop }}
                    className="w-full flex-1 min-h-[84px] max-h-[106px] my-1.5 rounded flex items-center justify-center overflow-hidden"
                  >
                    {p.image ? (
                      <img
                        src={resolveProductImageUrl(p.image)}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="w-[88%] h-[88%] object-contain group-hover:scale-105 transition-transform pointer-events-none select-none"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-white/80 border border-slate-200 flex items-center justify-center text-slate-400">
                        <Package className="w-6 h-6" />
                      </div>
                    )}
                  </div>

                  <div className="w-full space-y-0.5">
                    <div
                      className={`${
                        sectorTheme.isLuxurySerif ? 'font-serif-luxury text-[13px]' : 'text-xs'
                      } font-bold text-slate-900 leading-tight line-clamp-1`}
                    >
                      {p.name}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500">
                      <span className="truncate">{metaText}</span>
                      <span
                        className={`font-bold tabular-nums flex-shrink-0 ${
                          p.stock < 0 || isLowStock ? 'text-rose-700' : 'text-slate-600'
                        }`}
                      >
                        Stok: {formatTR(p.stock, 0)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            }

            if (sectorTheme.layoutVariant === 'tech_spec') {
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onProductClick(p)}
                  style={{
                    backgroundColor: sectorTheme.cardBg,
                    borderColor: sectorTheme.cardBorder,
                  }}
                  className={`group active:scale-[0.98] border rounded-sm p-1.5 ${sectorTheme.cardMinHeightClass} flex flex-col justify-between relative shadow-sm hover:shadow cursor-pointer transition-all text-left overflow-hidden`}
                >
                  <div className="flex items-start justify-between gap-1.5 w-full">
                    <span
                      style={{
                        backgroundColor: sectorTheme.priceBadgeBg,
                        color: sectorTheme.priceBadgeText,
                      }}
                      className="font-mono font-extrabold text-[11px] px-1.5 py-0.5 rounded-sm leading-none tabular-nums shadow-sm"
                    >
                      {formatTR(p.price)} TL
                    </span>
                    <div className="flex items-center gap-1">
                      {p.hasSerialImei && (
                        <span className="bg-slate-900 text-cyan-300 text-[8.5px] font-mono font-bold px-1 py-0.5 rounded-sm flex items-center gap-0.5 leading-none">
                          <Cpu className="w-2.5 h-2.5" />
                          IMEI/SN
                        </span>
                      )}
                      <span
                        style={{
                          backgroundColor:
                            p.stock < 0 || isLowStock ? '#fecaca' : sectorTheme.stockOkBg,
                          color:
                            p.stock < 0 || isLowStock ? '#7f1d1d' : sectorTheme.stockOkText,
                        }}
                        className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-sm leading-none tabular-nums"
                      >
                        {formatTR(p.stock, 0)}
                      </span>
                    </div>
                  </div>

                  <div
                    style={{ backgroundColor: sectorTheme.cardImageBackdrop }}
                    className="w-full flex-1 min-h-[72px] max-h-[92px] my-1 rounded-sm flex items-center justify-center overflow-hidden"
                  >
                    {p.image ? (
                      <img
                        src={resolveProductImageUrl(p.image)}
                        alt={p.name}
                        referrerPolicy="no-referrer"
                        className="w-[90%] h-[90%] object-contain group-hover:scale-105 transition-transform pointer-events-none select-none"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded bg-slate-200/70 flex items-center justify-center text-slate-400">
                        <Package className="w-6 h-6" />
                      </div>
                    )}
                  </div>

                  <div className="w-full border-t border-slate-200/80 pt-1">
                    <div className="text-[11px] sm:text-xs font-extrabold text-slate-900 leading-tight line-clamp-1">
                      {p.name}
                    </div>
                    <div className="text-[9.5px] font-mono text-slate-500 truncate mt-0.5 flex items-center gap-1">
                      <Tag className="w-2.5 h-2.5 flex-shrink-0 opacity-70" />
                      <span className="truncate">{metaText || p.barcode}</span>
                    </div>
                  </div>
                </button>
              );
            }

            // Classic Market / Fresh Market / Bistro Tiles
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => onProductClick(p)}
                style={{
                  backgroundColor: sectorTheme.cardBg,
                  borderColor: sectorTheme.cardBorder,
                }}
                className={`active:scale-[0.97] border rounded-sm p-1 ${sectorTheme.cardMinHeightClass} flex flex-col justify-between relative shadow-sm hover:brightness-98 cursor-pointer transition-transform text-left overflow-hidden`}
              >
                {/* Top Price & Stock Badges */}
                <div className="relative z-10 flex items-start justify-between w-full -ml-1">
                  <div className="flex flex-col items-start">
                    <span
                      style={{
                        backgroundColor: sectorTheme.priceBadgeBg,
                        color: sectorTheme.priceBadgeText,
                      }}
                      className="font-extrabold text-[11px] px-2 py-0.5 rounded-r-full leading-none tabular-nums shadow-sm"
                    >
                      {formatTR(p.price)} TL
                    </span>
                    <span
                      style={
                        p.stock < 0 || isLowStock
                          ? undefined
                          : {
                              backgroundColor: sectorTheme.stockOkBg,
                              color: sectorTheme.stockOkText,
                            }
                      }
                      className={`mt-0.5 text-[10px] font-extrabold px-1.5 py-0.5 rounded-r-sm leading-none tabular-nums border border-l-0 ${
                        p.stock < 0 || isLowStock
                          ? 'bg-[#fecaca] text-red-950 border-red-400'
                          : 'border-slate-300'
                      }`}
                    >
                      {formatTR(p.stock, 1)}
                    </span>
                  </div>

                  <div className="flex flex-col items-end gap-0.5 mr-[-4px]">
                    {p.isWeighable && (
                      <span
                        title="Terazi Ürünü"
                        className="bg-emerald-600 text-white text-[9px] font-bold px-1 py-0.5 rounded-sm flex items-center gap-0.5 leading-none"
                      >
                        <ScaleIcon className="w-2.5 h-2.5" />
                        <span>{p.pluCode ? `PLU ${p.pluCode}` : 'KG'}</span>
                      </span>
                    )}
                    {p.hasSerialImei && (
                      <span
                        title="IMEI / Seri Takipli"
                        className="bg-purple-700 text-white text-[8px] font-bold px-1 py-0.5 rounded-sm flex items-center gap-0.5 leading-none"
                      >
                        <Cpu className="w-2.5 h-2.5" />
                        <span>SN</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Large Flush Transparent PNG Area */}
                <div
                  style={{ backgroundColor: sectorTheme.cardImageBackdrop }}
                  className="w-full flex-1 min-h-[78px] max-h-[96px] flex items-center justify-center p-0 overflow-hidden rounded-sm"
                >
                  {p.image ? (
                    <img
                      src={resolveProductImageUrl(p.image)}
                      alt={p.name}
                      referrerPolicy="no-referrer"
                      className="w-[94%] h-[94%] object-contain scale-[1.06] pointer-events-none select-none"
                      loading="lazy"
                    />
                  ) : (
                    <div className="w-14 h-14 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                      <Package className="w-7 h-7" />
                    </div>
                  )}
                </div>

                {/* Bottom Product Name */}
                <div className="relative z-10 w-full text-center text-[11px] sm:text-xs font-bold text-slate-900 leading-tight line-clamp-1 pt-0.5 border-t border-slate-100 bg-white/90">
                  {p.name}
                </div>
              </button>
            );
          })}

          {filteredProducts.length === 0 && (
            <div className="col-span-full bg-white border border-slate-300 rounded-sm p-8 text-center text-slate-500 text-xs font-semibold">
              Bu kategoride veya aramada ürün bulunamadı.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
