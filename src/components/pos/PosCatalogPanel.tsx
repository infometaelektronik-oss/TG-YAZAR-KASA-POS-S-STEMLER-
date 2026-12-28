import React from 'react';
import { Product } from '../../types/pos';
import { Scale as ScaleIcon, Package, Cpu, Sparkles, Tag } from 'lucide-react';
import { audioService } from '../../services/audioService';
import {
  ALL_PRODUCT_GALLERY_PHOTOS,
  MARKET_CLASSIC_CATEGORIES,
  filterProductsForSectors,
  isPhoneStoreSector,
} from '../../shared/sectorRegistry';
import { getSectorTheme } from '../../shared/sectorThemes';
import { getSectorUxProfile } from '../../shared/sectorUxProfiles';
import { resolveProductImageUrl } from '../../shared/sectorProductAssets';
import {
  foldTurkishSearchText,
  matchBarcodeCandidates,
} from '../../shared/marketCategoryClassifier';

export type PosCategoryKey = string;

export const POS_CATEGORY_LIST: { key: PosCategoryKey; label: string }[] =
  MARKET_CLASSIC_CATEGORIES.map((c) => ({ key: c, label: c }));

export const REFERENCE_PRODUCT_PHOTOS: { label: string; url: string; sector?: string }[] =
  ALL_PRODUCT_GALLERY_PHOTOS;

const formatTR = (num: number, decimals = 2) => num.toFixed(decimals).replace('.', ',');

export const matchesPosCategory = (p: Product, cat: PosCategoryKey): boolean => {
  const foldedCat = foldTurkishSearchText(cat || 'KARMA');
  if (!foldedCat || foldedCat === 'karma' || foldedCat === 'tumu') return true;

  const foldedProdCat = foldTurkishSearchText(p.category || '');
  if (!foldedProdCat) return foldedCat === 'genel & diger';
  if (foldedProdCat === foldedCat) return true;

  // Support exact alias equivalence across older saved/starter labels without cross-routing
  switch (foldedCat) {
    case 'bakliyat':
      return foldedProdCat === 'temel gida' || foldedProdCat === 'temel gida & bakliyat';
    case 'temel gida & bakliyat':
      return foldedProdCat === 'temel gida' || foldedProdCat === 'bakliyat';
    case 'temizlik & deterjan':
      return foldedProdCat === 'temizlik';
    case 'sut & kahvaltilik':
      return (
        foldedProdCat === 'sut urunleri' ||
        foldedProdCat === 'peynir' ||
        foldedProdCat === 'zeytin' ||
        foldedProdCat === 'yumurta' ||
        foldedProdCat === 'kahvaltilik'
      );
    case 'sarkuteri & et':
      return foldedProdCat === 'sarkuteri';
    case 'manav & yesillik':
      return (
        foldedProdCat === 'meyve & sebze' ||
        foldedProdCat === 'sebze' ||
        foldedProdCat === 'meyve' ||
        foldedProdCat === 'yesillik'
      );
    case 'firin & ekmek':
      return foldedProdCat === 'firin' || foldedProdCat === 'ekmek';
    case 'kagit urunleri':
      return foldedProdCat === 'kagit' || foldedProdCat === 'kagit urunleri';
    case 'tutun & cakmak':
      return foldedProdCat === 'tutun' || foldedProdCat === 'sigara';
    case 'genel & diger':
      return foldedProdCat === 'genel' || foldedProdCat === 'diger';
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
  const CATALOG_PAGE_SIZE = 120;
  const [activeQuickFilter, setActiveQuickFilter] = React.useState<string>('');
  const [visibleLimit, setVisibleLimit] = React.useState<number>(CATALOG_PAGE_SIZE);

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
    setActiveQuickFilter('');
  }, [sectorsKey]);

  React.useEffect(() => {
    setVisibleLimit(CATALOG_PAGE_SIZE);
  }, [selectedCategory, searchQuery, activeQuickFilter, sectorsKey]);

  const categoryList =
    categories && categories.length > 0 ? categories : MARKET_CLASSIC_CATEGORIES;

  const activeProductPool = React.useMemo(
    () =>
      filterProductsForSectors(
        products,
        resolvedPrimarySector,
        activeSectors || [],
        Boolean(activeSectors && activeSectors.length > 1)
      ),
    [products, resolvedPrimarySector, activeSectors]
  );

  const filteredProducts = React.useMemo(() => {
    const rawTrimmed = searchQuery.trim();
    const foldedQuery = foldTurkishSearchText(rawTrimmed);
    const fq = activeQuickFilter.trim();
    const foldedFq = foldTurkishSearchText(fq);

    return activeProductPool.filter((p) => {
      const matchesCat = matchesPosCategory(p, selectedCategory);
      if (!matchesCat) return false;

      let matchesSearch = true;
      if (rawTrimmed !== '') {
        matchesSearch =
          foldTurkishSearchText(p.name).includes(foldedQuery) ||
          p.barcode.includes(rawTrimmed) ||
          matchBarcodeCandidates(
            rawTrimmed,
            p.barcode,
            p.pluCode,
            p.manufacturerCode,
            p.unitConversions
          ) ||
          (p.brand ? foldTurkishSearchText(p.brand).includes(foldedQuery) : false) ||
          (p.category ? foldTurkishSearchText(p.category).includes(foldedQuery) : false) ||
          (p.manufacturerCode
            ? foldTurkishSearchText(p.manufacturerCode).includes(foldedQuery)
            : false) ||
          (p.pluCode ? p.pluCode.includes(rawTrimmed) : false) ||
          (p.attributes
            ? Object.values(p.attributes).some((v) =>
                foldTurkishSearchText(String(v)).includes(foldedQuery)
              )
            : false);
      }
      if (!matchesSearch) return false;

      if (fq) {
        if (fq === 'kg:') return Boolean(p.isWeighable || p.unit === 'kg');
        if (fq === 'plu:') return Boolean(p.pluCode);
        if (fq === 'imei:' || fq === 'serial:') return Boolean(p.hasSerialImei);
        if (fq === 'low:') return p.stock <= p.minStockAlert;
        return (
          foldTurkishSearchText(p.name).includes(foldedFq) ||
          foldTurkishSearchText(p.category || '').includes(foldedFq) ||
          foldTurkishSearchText(p.brand || '').includes(foldedFq) ||
          foldTurkishSearchText(p.manufacturerCode || '').includes(foldedFq) ||
          (p.attributes
            ? Object.values(p.attributes).some((v) =>
                foldTurkishSearchText(String(v)).includes(foldedFq)
              )
            : false)
        );
      }
      return true;
    });
  }, [activeProductPool, selectedCategory, searchQuery, activeQuickFilter]);

  const visibleProducts = React.useMemo(
    () => filteredProducts.slice(0, visibleLimit),
    [filteredProducts, visibleLimit]
  );
  const remainingCount = Math.max(0, filteredProducts.length - visibleProducts.length);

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
      className="flex-1 min-w-0 flex gap-2 overflow-hidden h-full"
    >
      {/* ZONE 3: ORTA-SAĞ DİKEY KATEGORİ SEKMELERİ SÜTUNU (Midnight Navy & Emerald) */}
      <div className="w-[104px] sm:w-[120px] lg:w-[132px] flex flex-col gap-1.5 h-full flex-shrink-0 overflow-y-auto scrollbar-none pr-0.5">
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
                borderColor: isSelected ? '#38bdf8' : sectorTheme.categoryTabBorder,
              }}
              className={`${
                categoryList.length > 10 ? 'flex-none min-h-[46px]' : 'flex-1 min-h-[42px]'
              } px-2 py-1.5 rounded-lg font-extrabold text-[11px] sm:text-xs tracking-tight text-white border shadow-sm cursor-pointer transition-all active:scale-[0.97] flex items-center justify-center text-center leading-tight ${
                isSelected
                  ? 'ring-2 ring-sky-400/90 brightness-125'
                  : 'opacity-90 hover:opacity-100 hover:brightness-115'
              }`}
            >
              <span className="line-clamp-2">{cat}</span>
            </button>
          );
        })}
      </div>

      {/* ZONE 4: SEKTÖRE ÖZEL VİTRİN & HIZLI ÜRÜN KARTLARI */}
      <div className="flex-1 min-w-0 h-full overflow-y-auto pr-1 flex flex-col gap-2">
        {/* Sector Atmosphere Bar */}
        <div
          style={{
            backgroundColor: sectorTheme.cardBg,
            borderColor: sectorTheme.cardBorder,
          }}
          className="flex items-center justify-between gap-2 border rounded-lg px-3 py-2 flex-shrink-0 text-[11px]"
        >
          <span
            className={`font-bold min-w-0 truncate flex items-center gap-1.5 text-slate-100 ${
              sectorTheme.isLuxurySerif ? 'font-serif-luxury text-xs' : ''
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 flex-shrink-0 text-sky-400" />
            <span className="truncate">{sectorTheme.atmosphereLabel}</span>
          </span>

          <span className="text-[10.5px] font-bold text-sky-300/85 tabular-nums truncate max-w-[55%] text-right">
            {filteredProducts.length} Ürün · {sectorUx.architectureBadge}
          </span>
        </div>

        {/* Sector-Specific Quick Attribute Filter Chips */}
        {sectorUx.quickFilters.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none flex-shrink-0 pb-0.5">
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
                  className={`px-3 py-1.5 rounded-md border text-[11px] font-bold whitespace-nowrap cursor-pointer transition-all flex-shrink-0 ${
                    isSelected ? 'border-sky-400 shadow-xs' : 'text-slate-200 hover:brightness-125'
                  }`}
                >
                  {qf.label}
                </button>
              );
            })}
          </div>
        )}

        <div className={`grid ${sectorTheme.gridColsClass} gap-2 sm:gap-2.5 pb-1.5`}>
          {visibleProducts.map((p) => {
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
                  className={`group active:scale-[0.98] border rounded-lg p-2 ${sectorTheme.cardMinHeightClass} flex flex-col justify-between relative shadow-sm hover:border-sky-400/75 cursor-pointer transition-all text-left overflow-hidden`}
                >
                  <div className="flex items-center justify-between gap-2 w-full">
                    <span className="text-[10px] font-semibold tracking-wide text-slate-400 uppercase truncate">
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
                    className="w-full flex-1 min-h-[84px] max-h-[106px] my-1.5 rounded-md flex items-center justify-center overflow-hidden"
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
                      <div className="w-12 h-12 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                        <Package className="w-6 h-6" />
                      </div>
                    )}
                  </div>

                  <div className="w-full space-y-0.5">
                    <div
                      className={`${
                        sectorTheme.isLuxurySerif ? 'font-serif-luxury text-[13px]' : 'text-xs'
                      } font-bold text-slate-100 leading-tight line-clamp-1`}
                    >
                      {p.name}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400">
                      <span className="truncate">{metaText}</span>
                      <span
                        className={`font-bold tabular-nums flex-shrink-0 ${
                          p.stock < 0 || isLowStock ? 'text-rose-400' : 'text-emerald-300'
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
                  className={`group active:scale-[0.98] border rounded-lg p-1.5 ${sectorTheme.cardMinHeightClass} flex flex-col justify-between relative shadow-sm hover:border-sky-400/75 cursor-pointer transition-all text-left overflow-hidden`}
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
                        <span className="bg-[#0b234d] border border-cyan-500/40 text-cyan-300 text-[8.5px] font-mono font-bold px-1 py-0.5 rounded-sm flex items-center gap-0.5 leading-none">
                          <Cpu className="w-2.5 h-2.5" />
                          {isPhoneStoreSector(p.sectorKey || resolvedPrimarySector) ? 'IMEI/SN' : 'SERİ NO'}
                        </span>
                      )}
                      <span
                        style={{
                          backgroundColor:
                            p.stock < 0 || isLowStock ? '#7f1d1d' : sectorTheme.stockOkBg,
                          color:
                            p.stock < 0 || isLowStock ? '#fecaca' : sectorTheme.stockOkText,
                        }}
                        className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded-sm leading-none tabular-nums"
                      >
                        {formatTR(p.stock, 0)}
                      </span>
                    </div>
                  </div>

                  <div
                    style={{ backgroundColor: sectorTheme.cardImageBackdrop }}
                    className="w-full flex-1 min-h-[72px] max-h-[92px] my-1 rounded-md flex items-center justify-center overflow-hidden"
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
                      <div className="w-12 h-12 rounded bg-slate-100 flex items-center justify-center text-slate-400">
                        <Package className="w-6 h-6" />
                      </div>
                    )}
                  </div>

                  <div className="w-full border-t border-[#163c78] pt-1">
                    <div className="text-[11px] sm:text-xs font-extrabold text-slate-100 leading-tight line-clamp-1">
                      {p.name}
                    </div>
                    <div className="text-[9.5px] font-mono text-slate-400 truncate mt-0.5 flex items-center gap-1">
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
                className={`active:scale-[0.97] border rounded-xl p-2 ${sectorTheme.cardMinHeightClass} flex flex-col justify-between relative shadow-sm hover:border-sky-400/75 cursor-pointer transition-all text-left overflow-hidden`}
              >
                {/* Top Price & Stock Badges */}
                <div className="relative z-10 flex items-start justify-between gap-1.5 w-full">
                  <div className="flex flex-col items-start gap-0.5">
                    <span
                      style={{
                        backgroundColor: sectorTheme.priceBadgeBg,
                        color: sectorTheme.priceBadgeText,
                      }}
                      className="font-extrabold text-[11px] px-2 py-0.5 rounded-md leading-none tabular-nums shadow-sm"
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
                      className={`text-[10px] font-extrabold px-1.5 py-0.5 rounded-sm leading-none tabular-nums border ${
                        p.stock < 0 || isLowStock
                          ? 'bg-rose-950 text-rose-200 border-rose-500/60'
                          : 'border-[#1d4d96]'
                      }`}
                    >
                      {formatTR(p.stock, 1)}
                    </span>
                  </div>

                  <div className="flex flex-col items-end gap-0.5">
                    {p.isWeighable && (
                      <span
                        title="Terazi Ürünü"
                        className="bg-emerald-600 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-sm flex items-center gap-0.5 leading-none"
                      >
                        <ScaleIcon className="w-2.5 h-2.5" />
                        <span>{p.pluCode ? `PLU ${p.pluCode}` : 'KG'}</span>
                      </span>
                    )}
                    {p.hasSerialImei && (
                      <span
                        title={
                          isPhoneStoreSector(p.sectorKey || resolvedPrimarySector)
                            ? 'IMEI / Seri Takipli'
                            : 'Seri Numarası Takipli'
                        }
                        className="bg-sky-700 text-white text-[8.5px] font-bold px-1.5 py-0.5 rounded-sm flex items-center gap-0.5 leading-none"
                      >
                        <Cpu className="w-2.5 h-2.5" />
                        <span>SN</span>
                      </span>
                    )}
                  </div>
                </div>

                {/* Large Crisp Image Backdrop */}
                <div
                  style={{ backgroundColor: sectorTheme.cardImageBackdrop }}
                  className="w-full flex-1 min-h-[82px] max-h-[104px] my-1.5 flex items-center justify-center p-1 overflow-hidden rounded-lg"
                >
                  {p.image ? (
                    (() => {
                      const resolvedSrc = resolveProductImageUrl(p.image);
                      const isExternalPhoto = Boolean(
                        resolvedSrc && /^https?:\/\//i.test(resolvedSrc)
                      );
                      return (
                        <div
                          className={`w-full h-full flex items-center justify-center overflow-hidden ${
                            isExternalPhoto ? 'bg-white/95 rounded-md p-1 shadow-inner' : ''
                          }`}
                        >
                          <img
                            src={resolvedSrc}
                            alt={p.name}
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                              const fallback = e.currentTarget.nextElementSibling as HTMLElement | null;
                              if (fallback) fallback.style.display = 'flex';
                            }}
                            className={`${
                              isExternalPhoto ? 'w-full h-full' : 'w-[90%] h-[90%]'
                            } object-contain pointer-events-none select-none`}
                            loading="lazy"
                          />
                          <div
                            style={{ display: 'none' }}
                            className="w-12 h-12 rounded bg-slate-800/80 border border-sky-400/25 items-center justify-center text-sky-300/70"
                          >
                            <Package className="w-6 h-6" />
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <div className="w-14 h-14 rounded-lg bg-[#071836] border border-sky-400/20 flex items-center justify-center text-sky-300/50">
                      <Package className="w-7 h-7" />
                    </div>
                  )}
                </div>

                {/* Bottom Brand + Product Name */}
                <div className="relative z-10 w-full text-center pt-1.5 border-t border-[#143770] space-y-0.5">
                  {p.brand && (
                    <div className="text-[9.5px] font-extrabold uppercase tracking-wider text-sky-300/90 leading-none truncate">
                      {p.brand}
                    </div>
                  )}
                  <div className="text-[11.5px] sm:text-xs font-bold text-slate-100 leading-tight line-clamp-1">
                    {p.name}
                  </div>
                </div>
              </button>
            );
          })}

          {remainingCount > 0 && (
            <button
              type="button"
              onClick={() => {
                audioService.clickKey();
                setVisibleLimit((prev) => prev + CATALOG_PAGE_SIZE);
              }}
              className="col-span-full bg-[#0b234d] hover:bg-[#11316b] border border-sky-500/40 rounded-lg py-3 px-4 text-center text-sky-200 text-xs font-extrabold cursor-pointer transition-colors"
            >
              Daha Fazla Göster ({remainingCount} ürün daha)
            </button>
          )}

          {filteredProducts.length === 0 && (
            <div className="col-span-full bg-[#07142b] border border-[#163c78] rounded-lg p-8 text-center text-slate-400 text-xs font-semibold">
              Bu kategoride veya aramada ürün bulunamadı.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

