import type { PosNavKey } from '../components/layout/PosSidebar';

export type SectorLayoutVariant =
  | 'market_classic'
  | 'boutique_spacious'
  | 'fresh_market'
  | 'bistro_tiles'
  | 'tech_spec';

export interface NavGlassTone {
  inactiveBg: string;
  inactiveBorder: string;
  inactiveText: string;
  inactiveIcon: string;
  activeBg: string;
  activeBorder: string;
  activeText: string;
  activeIcon: string;
  activeShadow: string;
}

export interface SectorTheme {
  key: string;
  atmosphereLabel: string;
  layoutVariant: SectorLayoutVariant;
  isLuxurySerif: boolean;
  isTechnicalFont: boolean;
  headerGradient: string;
  headerBorder: string;
  headerBadgeBg: string;
  headerBadgeText: string;
  workspaceBg: string;
  panelBorder: string;
  railBg: string;
  railBorder: string;
  railHeaderBg: string;
  railBrandText: string;
  totalBoxBg: string;
  totalBoxBorder: string;
  totalTextColor: string;
  cardBg: string;
  cardHoverBg: string;
  cardBorder: string;
  cardImageBackdrop: string;
  priceBadgeBg: string;
  priceBadgeText: string;
  stockOkBg: string;
  stockOkText: string;
  categoryKarmaGradient: string;
  categoryTabGradient: string;
  categoryTabBorder: string;
  accentSolidBg: string;
  accentSolidText: string;
  gridColsClass: string;
  cardMinHeightClass: string;
  navGlass: Record<PosNavKey, NavGlassTone>;
}

type NavAccentHue =
  | 'emerald'
  | 'teal'
  | 'sky'
  | 'indigo'
  | 'amber'
  | 'rose'
  | 'purple'
  | 'slate';

const HUE_RGB: Record<NavAccentHue, [number, number, number]> = {
  emerald: [16, 185, 129],
  teal: [20, 184, 166],
  sky: [14, 165, 233],
  indigo: [59, 130, 246],
  amber: [245, 158, 11],
  rose: [244, 63, 94],
  purple: [168, 85, 247],
  slate: [100, 116, 139],
};

function makeGlassTone(
  rgb: [number, number, number],
  sectorTintRgb: [number, number, number],
  lightText = '#ffffff'
): NavGlassTone {
  const [r, g, b] = rgb;
  const [sr, sg, sb] = sectorTintRgb;
  const mr = Math.round(r * 0.72 + sr * 0.28);
  const mg = Math.round(g * 0.72 + sg * 0.28);
  const mb = Math.round(b * 0.72 + sb * 0.28);

  return {
    inactiveBg: `linear-gradient(155deg, rgba(${mr}, ${mg}, ${mb}, 0.20) 0%, rgba(7, 20, 46, 0.72) 100%)`,
    inactiveBorder: `rgba(${mr}, ${mg}, ${mb}, 0.36)`,
    inactiveText: '#e2e8f0',
    inactiveIcon: `rgb(${Math.min(255, mr + 78)}, ${Math.min(255, mg + 78)}, ${Math.min(255, mb + 78)})`,
    activeBg: `linear-gradient(145deg, rgba(${mr}, ${mg}, ${mb}, 0.92) 0%, rgba(${Math.max(10, mr - 40)}, ${Math.max(18, mg - 40)}, ${Math.max(38, mb - 24)}, 0.94) 100%)`,
    activeBorder: `rgba(${Math.min(255, mr + 95)}, ${Math.min(255, mg + 95)}, ${Math.min(255, mb + 95)}, 0.92)`,
    activeText: lightText,
    activeIcon: '#ffffff',
    activeShadow: `0 6px 16px -3px rgba(${mr}, ${mg}, ${mb}, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.28)`,
  };
}

function buildNavGlassPalette(sectorTintRgb: [number, number, number]): Record<PosNavKey, NavGlassTone> {
  return {
    pos: makeGlassTone(HUE_RGB.emerald, sectorTintRgb),
    add_product: makeGlassTone(HUE_RGB.teal, sectorTintRgb),
    product_list: makeGlassTone(HUE_RGB.sky, sectorTintRgb),
    sales_report: makeGlassTone(HUE_RGB.indigo, sectorTintRgb),
    revenue_report: makeGlassTone(HUE_RGB.amber, sectorTintRgb),
    z_report: makeGlassTone(HUE_RGB.rose, sectorTintRgb),
    print_label: makeGlassTone(HUE_RGB.purple, sectorTintRgb),
    smart_scraper: makeGlassTone(HUE_RGB.emerald, sectorTintRgb),
    business_ops: makeGlassTone(HUE_RGB.sky, sectorTintRgb),
    settings: makeGlassTone(HUE_RGB.slate, sectorTintRgb),
  };
}

interface MidnightSectorSpec {
  key: string;
  atmosphereLabel: string;
  layoutVariant: SectorLayoutVariant;
  isLuxurySerif?: boolean;
  isTechnicalFont?: boolean;
  gridColsClass?: string;
  cardMinHeightClass?: string;
  priceBadgeBg?: string;
  accentSolidBg?: string;
  categoryKarmaGradient?: string;
  categoryTabGradient?: string;
  tintRgb?: [number, number, number];
}

function createMidnightTheme(spec: MidnightSectorSpec): SectorTheme {
  return {
    key: spec.key,
    atmosphereLabel: spec.atmosphereLabel,
    layoutVariant: spec.layoutVariant,
    isLuxurySerif: Boolean(spec.isLuxurySerif),
    isTechnicalFont: Boolean(spec.isTechnicalFont),
    headerGradient: 'linear-gradient(180deg, #071734 0%, #030a18 100%)',
    headerBorder: '#153e7a',
    headerBadgeBg: 'rgba(14, 165, 233, 0.16)',
    headerBadgeText: '#bae6fd',
    workspaceBg: '#030a18',
    panelBorder: '#153b75',
    railBg: 'linear-gradient(180deg, #050f24 0%, #020712 100%)',
    railBorder: '#13366d',
    railHeaderBg: '#020712',
    railBrandText: '#60a5fa',
    totalBoxBg: '#031814',
    totalBoxBorder: 'rgba(16, 185, 129, 0.52)',
    totalTextColor: '#22c55e',
    cardBg: '#07142b',
    cardHoverBg: '#0d2247',
    cardBorder: '#163c78',
    cardImageBackdrop: 'rgba(10, 32, 72, 0.55)',
    priceBadgeBg: spec.priceBadgeBg || '#059669',
    priceBadgeText: '#ffffff',
    stockOkBg: '#0b254f',
    stockOkText: '#bae6fd',
    categoryKarmaGradient:
      spec.categoryKarmaGradient || 'linear-gradient(180deg, #059669 0%, #064e3b 100%)',
    categoryTabGradient:
      spec.categoryTabGradient || 'linear-gradient(180deg, #0d2754 0%, #071530 100%)',
    categoryTabBorder: '#1b4a91',
    accentSolidBg: spec.accentSolidBg || '#0284c7',
    accentSolidText: '#ffffff',
    gridColsClass: spec.gridColsClass || 'grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4',
    cardMinHeightClass: spec.cardMinHeightClass || 'min-h-[150px] xl:min-h-[160px]',
    navGlass: buildNavGlassPalette(spec.tintRgb || [14, 116, 214]),
  };
}

const SECTOR_THEMES: Record<string, SectorTheme> = {
  market: createMidnightTheme({
    key: 'market',
    atmosphereLabel: 'Süpermarket & Hızlı Kasa',
    layoutVariant: 'market_classic',
    priceBadgeBg: '#059669',
    accentSolidBg: '#0284c7',
    tintRgb: [14, 165, 233],
  }),
  perfumery: createMidnightTheme({
    key: 'perfumery',
    atmosphereLabel: 'Lüks Parfümeri & Esans Butiği',
    layoutVariant: 'boutique_spacious',
    isLuxurySerif: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[164px] sm:min-h-[178px]',
    priceBadgeBg: '#7e22ce',
    accentSolidBg: '#9333ea',
    tintRgb: [168, 85, 247],
  }),
  cosmetics: createMidnightTheme({
    key: 'cosmetics',
    atmosphereLabel: 'Kozmetik & Bakım Stüdyosu',
    layoutVariant: 'boutique_spacious',
    isLuxurySerif: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[160px] sm:min-h-[174px]',
    priceBadgeBg: '#be185d',
    accentSolidBg: '#db2777',
    tintRgb: [236, 72, 153],
  }),
  food_beverage: createMidnightTheme({
    key: 'food_beverage',
    atmosphereLabel: 'Kafe, Restoran & Bistro Masası',
    layoutVariant: 'bistro_tiles',
    cardMinHeightClass: 'min-h-[146px] sm:min-h-[156px]',
    priceBadgeBg: '#d97706',
    accentSolidBg: '#d97706',
    tintRgb: [245, 158, 11],
  }),
  electronics: createMidnightTheme({
    key: 'electronics',
    atmosphereLabel: 'Elektronik & Teknoloji Showroom',
    layoutVariant: 'tech_spec',
    isTechnicalFont: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[154px] sm:min-h-[164px]',
    priceBadgeBg: '#2563eb',
    accentSolidBg: '#2563eb',
    tintRgb: [59, 130, 246],
  }),
  phone_computer: createMidnightTheme({
    key: 'phone_computer',
    atmosphereLabel: 'Mobil, Bilgisayar & IMEI Servis',
    layoutVariant: 'tech_spec',
    isTechnicalFont: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[154px] sm:min-h-[164px]',
    priceBadgeBg: '#0284c7',
    accentSolidBg: '#0284c7',
    tintRgb: [6, 182, 212],
  }),
  clothing: createMidnightTheme({
    key: 'clothing',
    atmosphereLabel: 'Giyim & Moda Koleksiyonu',
    layoutVariant: 'boutique_spacious',
    isLuxurySerif: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[162px] sm:min-h-[176px]',
    priceBadgeBg: '#059669',
    accentSolidBg: '#0284c7',
    tintRgb: [56, 189, 248],
  }),
  shoes_bags: createMidnightTheme({
    key: 'shoes_bags',
    atmosphereLabel: 'Ayakkabı & Deri Aksesuar',
    layoutVariant: 'boutique_spacious',
    isLuxurySerif: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[160px] sm:min-h-[174px]',
    priceBadgeBg: '#b45309',
    accentSolidBg: '#d97706',
    tintRgb: [217, 119, 6],
  }),
  home_living: createMidnightTheme({
    key: 'home_living',
    atmosphereLabel: 'Ev Tekstili & Yaşam Alanı',
    layoutVariant: 'boutique_spacious',
    isLuxurySerif: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[158px] sm:min-h-[170px]',
    priceBadgeBg: '#059669',
    accentSolidBg: '#10b981',
    tintRgb: [16, 185, 129],
  }),
  glassware: createMidnightTheme({
    key: 'glassware',
    atmosphereLabel: 'Züccaciye & Kristal Mutfak',
    layoutVariant: 'tech_spec',
    cardMinHeightClass: 'min-h-[146px] sm:min-h-[156px]',
    priceBadgeBg: '#0891b2',
    accentSolidBg: '#0891b2',
    tintRgb: [6, 182, 212],
  }),
  hardware_diy: createMidnightTheme({
    key: 'hardware_diy',
    atmosphereLabel: 'Hırdavat, Nalbur & Yapı Market',
    layoutVariant: 'tech_spec',
    isTechnicalFont: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[148px] sm:min-h-[158px]',
    priceBadgeBg: '#ea580c',
    accentSolidBg: '#ea580c',
    tintRgb: [234, 88, 12],
  }),
  automotive: createMidnightTheme({
    key: 'automotive',
    atmosphereLabel: 'Oto Yedek Parça & Garaj',
    layoutVariant: 'tech_spec',
    isTechnicalFont: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[148px] sm:min-h-[158px]',
    priceBadgeBg: '#dc2626',
    accentSolidBg: '#2563eb',
    tintRgb: [59, 130, 246],
  }),
  stationery: createMidnightTheme({
    key: 'stationery',
    atmosphereLabel: 'Kırtasiye, Kitabevi & Ofis',
    layoutVariant: 'tech_spec',
    cardMinHeightClass: 'min-h-[144px] sm:min-h-[154px]',
    priceBadgeBg: '#4f46e5',
    accentSolidBg: '#4f46e5',
    tintRgb: [99, 102, 241],
  }),
  pet_shop: createMidnightTheme({
    key: 'pet_shop',
    atmosphereLabel: 'Pet Shop & Evcil Dostlar',
    layoutVariant: 'market_classic',
    priceBadgeBg: '#059669',
    accentSolidBg: '#059669',
    tintRgb: [16, 185, 129],
  }),
  deli: createMidnightTheme({
    key: 'deli',
    atmosphereLabel: 'Şarküteri & Gurme Kahvaltılık',
    layoutVariant: 'fresh_market',
    cardMinHeightClass: 'min-h-[142px] sm:min-h-[152px]',
    priceBadgeBg: '#059669',
    accentSolidBg: '#10b981',
    tintRgb: [16, 185, 129],
  }),
  butcher: createMidnightTheme({
    key: 'butcher',
    atmosphereLabel: 'Kasap & Et Tezgâhı',
    layoutVariant: 'fresh_market',
    cardMinHeightClass: 'min-h-[142px] sm:min-h-[152px]',
    priceBadgeBg: '#e11d48',
    accentSolidBg: '#e11d48',
    tintRgb: [244, 63, 94],
  }),
  greengrocer: createMidnightTheme({
    key: 'greengrocer',
    atmosphereLabel: 'Manav & Taze Hal Tezgâhı',
    layoutVariant: 'fresh_market',
    cardMinHeightClass: 'min-h-[144px] sm:min-h-[154px]',
    priceBadgeBg: '#059669',
    accentSolidBg: '#10b981',
    tintRgb: [16, 185, 129],
  }),
  furniture: createMidnightTheme({
    key: 'furniture',
    atmosphereLabel: 'Mobilya & Aydınlatma Galerisi',
    layoutVariant: 'boutique_spacious',
    isLuxurySerif: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[164px] sm:min-h-[178px]',
    priceBadgeBg: '#d97706',
    accentSolidBg: '#d97706',
    tintRgb: [217, 119, 6],
  }),
  sports_outdoor: createMidnightTheme({
    key: 'sports_outdoor',
    atmosphereLabel: 'Spor, Outdoor & Performans',
    layoutVariant: 'tech_spec',
    isTechnicalFont: true,
    cardMinHeightClass: 'min-h-[148px] sm:min-h-[158px]',
    priceBadgeBg: '#0d9488',
    accentSolidBg: '#0d9488',
    tintRgb: [20, 184, 166],
  }),
  gifts: createMidnightTheme({
    key: 'gifts',
    atmosphereLabel: 'Hediyelik & Özel Tasarım',
    layoutVariant: 'boutique_spacious',
    isLuxurySerif: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[160px] sm:min-h-[172px]',
    priceBadgeBg: '#e11d48',
    accentSolidBg: '#e11d48',
    tintRgb: [244, 63, 94],
  }),
  pharmacy_otc: createMidnightTheme({
    key: 'pharmacy_otc',
    atmosphereLabel: 'Eczane OTC & Dermokozmetik',
    layoutVariant: 'tech_spec',
    isTechnicalFont: true,
    gridColsClass: 'grid-cols-2 2xl:grid-cols-3',
    cardMinHeightClass: 'min-h-[150px] sm:min-h-[160px]',
    priceBadgeBg: '#0d9488',
    accentSolidBg: '#0d9488',
    tintRgb: [20, 184, 166],
  }),
  other_retail: createMidnightTheme({
    key: 'other_retail',
    atmosphereLabel: 'Kurumsal Genel Perakende',
    layoutVariant: 'market_classic',
    priceBadgeBg: '#2563eb',
    accentSolidBg: '#2563eb',
    tintRgb: [59, 130, 246],
  }),
};

export function getSectorTheme(sectorKey?: string): SectorTheme {
  if (!sectorKey) return SECTOR_THEMES.market;
  return SECTOR_THEMES[sectorKey] || SECTOR_THEMES.market;
}

export function getAllSectorThemes(): SectorTheme[] {
  return Object.values(SECTOR_THEMES);
}
