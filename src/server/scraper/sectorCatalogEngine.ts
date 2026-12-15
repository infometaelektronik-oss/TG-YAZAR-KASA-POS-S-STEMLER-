import { SECTOR_DEFINITIONS } from '../../shared/sectorRegistry.ts';
import { normalizeTurkishText } from '../db/seed.ts';

export interface SectorScrapeProfile {
  sectorKey: string;
  sectorName: string;
  categoryTree: string[];
  recommendedSources: string[];
  keywords: string[];
  typoAliases: Record<string, string>;
  extractAttributes: (title: string) => Record<string, string>;
}

const TYPO_NORMALIZATION_MAP: Record<string, string> = {
  dekan: 'dekant deodorant',
  dekon: 'deodorant',
  sampuan: 'şampuan',
  parfum: 'parfüm',
  testeri: 'tester',
  kulakik: 'kulaklık',
  sarj: 'şarj',
  tisort: 'tişört',
  ayakkabi: 'ayakkabı',
  kirtasiye: 'kırtasiye',
  züccaciye: 'züccaciye',
  hirdavat: 'hırdavat',
  eczane: 'eczane medikal',
  otoparca: 'oto yedek parça',
  hediye: 'hediyelik eşya',
  oyunck: 'oyuncak',
};

const SECTOR_SCRAPE_METADATA: Record<
  string,
  {
    sources: string[];
    keywords: string[];
    extractorHint: 'fragrance' | 'electronics' | 'apparel' | 'food_weight' | 'stationery' | 'automotive' | 'general';
  }
> = {
  market: {
    sources: ['BİM / ŞOK / File / A101 Katalogları', 'Open Food Facts TR', 'Yerel Toptancı XML/CSV'],
    keywords: ['gıda', 'bakliyat', 'süt', 'içecek', 'temizlik', 'kahvaltılık', 'atıştırmalık'],
    extractorHint: 'food_weight',
  },
  food_beverage: {
    sources: ['HORECA Mutfak Tedarik XML', 'Fırın & Kafe Şurup Kataloğu', 'Soğuk İçecek Distribütör CSV'],
    keywords: ['sandviç', 'ekmek', 'kahve', 'çay', 'poğaça', 'pasta', 'meze', 'ayran'],
    extractorHint: 'food_weight',
  },
  perfumery: {
    sources: ['İzinli Parfümeri & Kozmetik Beslemesi', 'Distribütör EDP/EDT Kataloğu'],
    keywords: ['parfüm', 'edp', 'edt', 'tester', 'dekant', 'deodorant', 'vücut spreyi'],
    extractorHint: 'fragrance',
  },
  cosmetics: {
    sources: ['Dermokozmetik & Cilt Bakım Kataloğu', 'Saç Bakım Distribütör API'],
    keywords: ['krem', 'serum', 'ruj', 'şampuan', 'güneş kremi', 'maskara'],
    extractorHint: 'fragrance',
  },
  electronics: {
    sources: ['Teknoloji Distribütör REST API', 'Küçük Ev Aletleri XML'],
    keywords: ['kulaklık', 'hoparlör', 'şarj kablosu', 'powerbank', 'mouse', 'klavye', 'makine'],
    extractorHint: 'electronics',
  },
  phone_computer: {
    sources: ['Mobil Cihaz & Aksesuar XML', 'Kılıf / Kırılmaz Cam / Laptop Toptancısı'],
    keywords: ['akıllı telefon', 'kılıf', 'ekran koruyucu', 'adaptör', 'type-c', 'ssd', 'imei'],
    extractorHint: 'electronics',
  },
  clothing: {
    sources: ['Sezon Tekstil CSV', 'Hazır Giyim Toptan Kataloğu'],
    keywords: ['tişört', 'gömlek', 'pantolon', 'mont', 'elbise', 'pamuk'],
    extractorHint: 'apparel',
  },
  shoes_bags: {
    sources: ['Ayakkabı & Çanta Toptan Feed', 'Spor Ayakkabı Katalog JSON'],
    keywords: ['spor ayakkabı', 'bot', 'sandalet', 'çanta', 'cüzdan', 'deri'],
    extractorHint: 'apparel',
  },
  home_living: {
    sources: ['Ev Tekstili & Dekorasyon Feed', 'Nevresim / Halı Toptan XML'],
    keywords: ['nevresim', 'havlu', 'yastık', 'perde', 'halı', 'oda kokusu'],
    extractorHint: 'general',
  },
  glassware: {
    sources: ['Ev & Mutfak Züccaciye Feed', 'Porselen & Tencere Kataloğu'],
    keywords: ['fincan', 'tabak', 'tencere', 'bardak', 'çaydanlık', 'granit'],
    extractorHint: 'general',
  },
  hardware_diy: {
    sources: ['Nalbur & Elektrikli El Aletleri XML', 'Boya & Yapı Kimyasalları CSV'],
    keywords: ['matkap', 'vida', 'silikon', 'boya', 'anahtar', 'pense', 'ölçüm'],
    extractorHint: 'electronics',
  },
  automotive: {
    sources: ['Oto Yedek Parça & Madeni Yağ XML', 'Oto Bakım Aksesuar Kataloğu'],
    keywords: ['motor yağı', 'hava filtresi', 'balata', 'silecek', 'akü', 'oto kokusu'],
    extractorHint: 'automotive',
  },
  stationery: {
    sources: ['Okul & Ofis Kırtasiye XML', 'Kağıt & Toner Tedarik'],
    keywords: ['defter', 'kalem', 'a4 kağıt', 'dosya', 'boya', 'kitap', 'çanta'],
    extractorHint: 'stationery',
  },
  pet_shop: {
    sources: ['Kedi & Köpek Maması Toptan JSON', 'Pet Aksesuar XML'],
    keywords: ['kedi maması', 'köpek maması', 'kum', 'tasma', 'ödül maması'],
    extractorHint: 'food_weight',
  },
  deli: {
    sources: ['Peynir & Şarküteri Soğuk Zincir Beslemesi', 'Zeytin & Kahvaltılık Toptan'],
    keywords: ['ezine', 'kaşar', 'zeytin', 'sucuk', 'pastırma', 'bal', 'tereyağı'],
    extractorHint: 'food_weight',
  },
  butcher: {
    sources: ['Et ve Süt Kurumu Beslemesi', 'Karkas & Piliç Toptan JSON'],
    keywords: ['dana', 'kuzu', 'kıyma', 'antrikot', 'pirzola', 'tavuk'],
    extractorHint: 'food_weight',
  },
  greengrocer: {
    sources: ['Hal Fiyat Listesi', 'BİM/File Taze Sebze Meyve'],
    keywords: ['domates', 'salatalık', 'meyve', 'sebze', 'yeşillik', 'organik'],
    extractorHint: 'food_weight',
  },
  furniture: {
    sources: ['Mobilya & Modüler Yaşam XML', 'Aydınlatma & Sehpa Kataloğu'],
    keywords: ['koltuk', 'masa', 'sandalye', 'kitaplık', 'tv ünitesi', 'dolap'],
    extractorHint: 'general',
  },
  sports_outdoor: {
    sources: ['Spor Malzemeleri & Kamp Feed', 'Fitness Ekipman Distribütörü'],
    keywords: ['futbol topu', 'mat', 'dambıl', 'çadır', 'termos', 'raket'],
    extractorHint: 'general',
  },
  gifts: {
    sources: ['Çiçek, Oyuncak & Hediyelik Kataloğu', 'Konsept Kutu & Aranjman Feed'],
    keywords: ['buket', 'kutu oyunu', 'peluş', 'mum', 'hediye seti', 'hediyelik'],
    extractorHint: 'general',
  },
  pharmacy_otc: {
    sources: ['Dermokozmetik & Vitamin Distribütör JSON', 'Medikal Sarf Malzeme Feed'],
    keywords: ['vitamin', 'takviye', 'maske', 'tansiyon aleti', 'flaster', 'bebek bakım'],
    extractorHint: 'fragrance',
  },
  other_retail: {
    sources: ['Çok Amaçlı İzinli Katalog Beslemesi', 'Tedarikçi CSV/JSON/XML'],
    keywords: ['genel', 'çeşitli', 'bebek', 'spor', 'bahçe', 'ev'],
    extractorHint: 'general',
  },
};

export function extractSectorSpecificAttributes(
  title: string,
  sectorKey: string
): Record<string, string> {
  const attrs: Record<string, string> = {};
  const lower = String(title || '').toLowerCase();
  const normalizedSectorKey =
    sectorKey === 'parfum'
      ? 'perfumery'
      : sectorKey === 'elektronik'
      ? 'electronics'
      : sectorKey === 'giyim'
      ? 'clothing'
      : sectorKey === 'petshop'
      ? 'pet_shop'
      : sectorKey;
  const hint = SECTOR_SCRAPE_METADATA[normalizedSectorKey]?.extractorHint || 'general';

  if (hint === 'fragrance') {
    if (/\btester\b/i.test(lower)) attrs.packagingType = 'Tester';
    else attrs.packagingType = 'Orijinal Kutulu';
    const conc = lower.match(/\b(edp|edt|edc|extrait|elixir|deodorant|dekant)\b/i);
    if (conc) attrs.concentration = conc[1].toUpperCase();
    const vol = lower.match(/(\d+)\s*ml\b/i);
    if (vol) attrs.volumeMl = `${vol[1]} ml`;
  } else if (hint === 'electronics') {
    const cap = lower.match(/(\d+(?:gb|tb))\b/i);
    if (cap) attrs.capacity = cap[1].toUpperCase();
    const volt = lower.match(/(\d+)\s*(v|w|mah)\b/i);
    if (volt) attrs.powerSpec = `${volt[1]}${volt[2].toUpperCase()}`;
  } else if (hint === 'apparel') {
    const size = lower.match(/\b(xs|s|m|l|xl|xxl|36|37|38|39|40|41|42|43|44|45)\s*(?:beden|numara)?\b/i);
    if (size) attrs.size = size[1].toUpperCase();
  } else if (hint === 'automotive') {
    const visc = lower.match(/\b(\d+w-\d+)\b/i);
    if (visc) attrs.viscosity = visc[1].toUpperCase();
  }

  return attrs;
}

export function normalizeSectorQueryText(input: string): string {
  let norm = normalizeTurkishText(input);
  for (const [typo, replacement] of Object.entries(TYPO_NORMALIZATION_MAP)) {
    const rx = new RegExp(`\\b${typo}\\b`, 'g');
    norm = norm.replace(rx, replacement);
  }
  return norm;
}

export const RAW_SPOKEN_LIST_ITEMS: Array<{ rawTerm: string; sectorKey: string; normalizedLabel: string }> = [
  { rawTerm: 'cilt bakım', sectorKey: 'cosmetics', normalizedLabel: 'Cilt Bakım' },
  { rawTerm: 'ağız bakımı', sectorKey: 'pharmacy_otc', normalizedLabel: 'Ağız Bakımı' },
  { rawTerm: 'anne bebek', sectorKey: 'pharmacy_otc', normalizedLabel: 'Anne & Bebek' },
  { rawTerm: 'parfüm', sectorKey: 'perfumery', normalizedLabel: 'Parfüm' },
  { rawTerm: 'saç bakım', sectorKey: 'cosmetics', normalizedLabel: 'Saç Bakım' },
  { rawTerm: 'güneş koruma', sectorKey: 'cosmetics', normalizedLabel: 'Güneş Koruma' },
  { rawTerm: 'temizlik', sectorKey: 'market', normalizedLabel: 'Temizlik' },
  { rawTerm: 'setler', sectorKey: 'gifts', normalizedLabel: 'Hediye & Bakım Setleri' },
  { rawTerm: 'bardak', sectorKey: 'glassware', normalizedLabel: 'Bardak & Kadeh' },
  { rawTerm: 'cam', sectorKey: 'glassware', normalizedLabel: 'Cam Züccaciye' },
  { rawTerm: 'yemek takımı', sectorKey: 'glassware', normalizedLabel: 'Yemek Takımı' },
  { rawTerm: 'tencere', sectorKey: 'glassware', normalizedLabel: 'Tencere' },
  { rawTerm: 'tava', sectorKey: 'glassware', normalizedLabel: 'Tava' },
  { rawTerm: 'sunum', sectorKey: 'glassware', normalizedLabel: 'Sunum Ürünleri' },
  { rawTerm: 'plastik', sectorKey: 'home_living', normalizedLabel: 'Plastik & Saklama' },
  { rawTerm: 'sofra', sectorKey: 'glassware', normalizedLabel: 'Sofra Grubu' },
  { rawTerm: 'hediyelik eşya', sectorKey: 'gifts', normalizedLabel: 'Hediyelik Eşya' },
  { rawTerm: 'sebze', sectorKey: 'greengrocer', normalizedLabel: 'Taze Sebze' },
  { rawTerm: 'meyve', sectorKey: 'greengrocer', normalizedLabel: 'Taze Meyve' },
  { rawTerm: 'şarküteri', sectorKey: 'deli', normalizedLabel: 'Şarküteri' },
  { rawTerm: 'bakliyat', sectorKey: 'market', normalizedLabel: 'Bakliyat' },
  { rawTerm: 'defter', sectorKey: 'stationery', normalizedLabel: 'Defter' },
  { rawTerm: 'kağıt', sectorKey: 'stationery', normalizedLabel: 'Kağıt & Fotokopi' },
  { rawTerm: 'kalem', sectorKey: 'stationery', normalizedLabel: 'Kalem' },
  { rawTerm: 'dosyalama', sectorKey: 'stationery', normalizedLabel: 'Dosyalama' },
  { rawTerm: 'okul çantası', sectorKey: 'stationery', normalizedLabel: 'Okul Çantası' },
  { rawTerm: 'sanat', sectorKey: 'stationery', normalizedLabel: 'Sanat Malzemeleri' },
  { rawTerm: 'boya', sectorKey: 'hardware_diy', normalizedLabel: 'Boya & Hobi' },
  { rawTerm: 'ofis', sectorKey: 'stationery', normalizedLabel: 'Ofis Malzemeleri' },
  { rawTerm: 'oyuncak', sectorKey: 'gifts', normalizedLabel: 'Oyuncak' },
  { rawTerm: 'el aletleri', sectorKey: 'hardware_diy', normalizedLabel: 'El Aletleri' },
  { rawTerm: 'elektrikli aletler', sectorKey: 'hardware_diy', normalizedLabel: 'Elektrikli El Aletleri' },
  { rawTerm: 'vidalama', sectorKey: 'hardware_diy', normalizedLabel: 'Vidalama & Hırdavat' },
  { rawTerm: 'tesisat', sectorKey: 'hardware_diy', normalizedLabel: 'Tesisat' },
  { rawTerm: 'aydınlatma', sectorKey: 'hardware_diy', normalizedLabel: 'Aydınlatma' },
  { rawTerm: 'iş güvenliği', sectorKey: 'hardware_diy', normalizedLabel: 'İş Güvenliği' },
  { rawTerm: 'kadın çanta', sectorKey: 'shoes_bags', normalizedLabel: 'Kadın Çanta' },
  { rawTerm: 'erkek çanta', sectorKey: 'shoes_bags', normalizedLabel: 'Erkek Çanta' },
  { rawTerm: 'kadın ayakkabı', sectorKey: 'shoes_bags', normalizedLabel: 'Kadın Ayakkabı' },
  { rawTerm: 'erkek ayakkabı', sectorKey: 'shoes_bags', normalizedLabel: 'Erkek Ayakkabı' },
  { rawTerm: 'spor', sectorKey: 'sports_outdoor', normalizedLabel: 'Spor & Outdoor' },
  { rawTerm: 'cüzdan', sectorKey: 'shoes_bags', normalizedLabel: 'Cüzdan & Deri' },
  { rawTerm: 'bakım', sectorKey: 'cosmetics', normalizedLabel: 'Kişisel Bakım' },
  { rawTerm: 'telefon', sectorKey: 'phone_computer', normalizedLabel: 'Akıllı Telefon' },
  { rawTerm: 'bilgisayar', sectorKey: 'phone_computer', normalizedLabel: 'Bilgisayar' },
  { rawTerm: 'ses', sectorKey: 'electronics', normalizedLabel: 'Ses Sistemleri' },
  { rawTerm: 'kulaklık', sectorKey: 'electronics', normalizedLabel: 'Kulaklık' },
  { rawTerm: 'aksesuar', sectorKey: 'phone_computer', normalizedLabel: 'Telefon & PC Aksesuar' },
  { rawTerm: 'kablo', sectorKey: 'electronics', normalizedLabel: 'Kablo & Bağlantı' },
  { rawTerm: 'TV ve görüntü', sectorKey: 'electronics', normalizedLabel: 'TV ve Görüntü' },
  { rawTerm: 'yedek parça', sectorKey: 'automotive', normalizedLabel: 'Oto Yedek Parça' },
  { rawTerm: 'kadın parfüm', sectorKey: 'perfumery', normalizedLabel: 'Kadın Parfüm' },
  { rawTerm: 'erkek parfüm', sectorKey: 'perfumery', normalizedLabel: 'Erkek Parfüm' },
  { rawTerm: 'unisex parfüm', sectorKey: 'perfumery', normalizedLabel: 'Unisex Parfüm' },
  { rawTerm: 'deodorant', sectorKey: 'perfumery', normalizedLabel: 'Deodorant' },
  { rawTerm: 'vücut spreyi', sectorKey: 'perfumery', normalizedLabel: 'Vücut Spreyi' },
  { rawTerm: 'tester', sectorKey: 'perfumery', normalizedLabel: 'Tester Parfüm' },
  { rawTerm: 'akıllı telefon', sectorKey: 'phone_computer', normalizedLabel: 'Akıllı Telefon' },
  { rawTerm: 'laptop', sectorKey: 'phone_computer', normalizedLabel: 'Laptop' },
  { rawTerm: 'PC', sectorKey: 'phone_computer', normalizedLabel: 'Masaüstü PC' },
  { rawTerm: 'kılıf', sectorKey: 'phone_computer', normalizedLabel: 'Telefon Kılıfı' },
  { rawTerm: 'şarj adaptör', sectorKey: 'phone_computer', normalizedLabel: 'Şarj Adaptörü' },
  { rawTerm: 'tablet', sectorKey: 'phone_computer', normalizedLabel: 'Tablet' },
  { rawTerm: 'teknik servis', sectorKey: 'phone_computer', normalizedLabel: 'Teknik Servis' },
  { rawTerm: 'ev tekstili', sectorKey: 'home_living', normalizedLabel: 'Ev Tekstili' },
  { rawTerm: 'dekorasyon', sectorKey: 'home_living', normalizedLabel: 'Ev Dekorasyon' },
  { rawTerm: 'düzenleyici', sectorKey: 'home_living', normalizedLabel: 'Düzenleyici & Kutu' },
  { rawTerm: 'mutfak', sectorKey: 'glassware', normalizedLabel: 'Mutfak Gereçleri' },
  { rawTerm: 'banyo', sectorKey: 'home_living', normalizedLabel: 'Banyo & Tekstil' },
  { rawTerm: 'yağ', sectorKey: 'automotive', normalizedLabel: 'Motor Yağı' },
  { rawTerm: 'filtre', sectorKey: 'automotive', normalizedLabel: 'Oto Filtre' },
  { rawTerm: 'akü', sectorKey: 'automotive', normalizedLabel: 'Akü' },
  { rawTerm: 'elektrik', sectorKey: 'automotive', normalizedLabel: 'Oto Elektrik' },
  { rawTerm: 'fren', sectorKey: 'automotive', normalizedLabel: 'Fren & Balata' },
  { rawTerm: 'peynir', sectorKey: 'deli', normalizedLabel: 'Peynir Çeşitleri' },
  { rawTerm: 'zeytin', sectorKey: 'deli', normalizedLabel: 'Zeytin' },
  { rawTerm: 'yumurta', sectorKey: 'deli', normalizedLabel: 'Yumurta' },
  { rawTerm: 'kahvaltılık', sectorKey: 'deli', normalizedLabel: 'Kahvaltılık' },
  { rawTerm: 'süt ürünleri', sectorKey: 'deli', normalizedLabel: 'Süt Ürünleri' },
  { rawTerm: 'ekmek', sectorKey: 'food_beverage', normalizedLabel: 'Ekmek & Fırın' },
  { rawTerm: 'içecek', sectorKey: 'food_beverage', normalizedLabel: 'İçecek' },
  { rawTerm: 'kırmızı et', sectorKey: 'butcher', normalizedLabel: 'Kırmızı Et' },
  { rawTerm: 'kıyma', sectorKey: 'butcher', normalizedLabel: 'Kıyma' },
  { rawTerm: 'köfte', sectorKey: 'butcher', normalizedLabel: 'Köfte' },
  { rawTerm: 'beyaz et', sectorKey: 'butcher', normalizedLabel: 'Beyaz Et / Piliç' },
  { rawTerm: 'sucuk', sectorKey: 'butcher', normalizedLabel: 'Sucuk & İşlenmiş Et' },
  { rawTerm: 'soslar', sectorKey: 'market', normalizedLabel: 'Soslar & Baharat' },
  { rawTerm: 'kuru yemiş', sectorKey: 'deli', normalizedLabel: 'Kuru Yemiş' },
  { rawTerm: 'su', sectorKey: 'food_beverage', normalizedLabel: 'Su' },
  { rawTerm: 'oturma grubu', sectorKey: 'furniture', normalizedLabel: 'Oturma Grubu' },
  { rawTerm: 'yatak odası', sectorKey: 'furniture', normalizedLabel: 'Yatak Odası' },
  { rawTerm: 'masa', sectorKey: 'furniture', normalizedLabel: 'Masa' },
  { rawTerm: 'sandalye', sectorKey: 'furniture', normalizedLabel: 'Sandalye' },
  { rawTerm: 'TV ünitesi', sectorKey: 'furniture', normalizedLabel: 'TV Ünitesi' },
  { rawTerm: 'dekor', sectorKey: 'home_living', normalizedLabel: 'Dekoratif Ürünler' },
  { rawTerm: 'hediye seti', sectorKey: 'gifts', normalizedLabel: 'Hediye Seti' },
  { rawTerm: 'koku', sectorKey: 'perfumery', normalizedLabel: 'Ortam & Vücut Kokusu' },
  { rawTerm: 'çanta', sectorKey: 'shoes_bags', normalizedLabel: 'Çanta' },
  { rawTerm: 'kupa', sectorKey: 'gifts', normalizedLabel: 'Kupa & Hatıra' },
  { rawTerm: 'özel gün', sectorKey: 'gifts', normalizedLabel: 'Özel Gün & Çiçek' },
  { rawTerm: 'paket', sectorKey: 'other_retail', normalizedLabel: 'Paket Ürün / Koli' },
  { rawTerm: 'genel', sectorKey: 'other_retail', normalizedLabel: 'Genel Perakende' },
  { rawTerm: 'sarf', sectorKey: 'other_retail', normalizedLabel: 'Sarf Malzeme' },
  { rawTerm: 'hizmet', sectorKey: 'other_retail', normalizedLabel: 'Teknik / Mağaza Hizmet' },
  { rawTerm: 'pet shop', sectorKey: 'pet_shop', normalizedLabel: 'Evcil Hayvan & Mama' },
  { rawTerm: 'giyim', sectorKey: 'clothing', normalizedLabel: 'Hazır Giyim' },
];

export interface AmbiguousSpokenTerm {
  rawTerm: string;
  aiNote: string;
  options: Array<{ label: string; sectorKey: string; canonicalTerm: string }>;
  defaultOptionIndex: number;
}

export const AMBIGUOUS_SPOKEN_TERMS: AmbiguousSpokenTerm[] = [
  {
    rawTerm: 'dekan',
    aiNote: 'Konuşma kaydından bozuk gelen ifade — dekant parfüm, deodorant veya ev dekoru olabilir.',
    options: [
      { label: 'Parfümeri → Dekant Parfüm / Deodorant', sectorKey: 'perfumery', canonicalTerm: 'dekant parfüm / deodorant' },
      { label: 'Ev & Yaşam → Dekor / Dekorasyon', sectorKey: 'home_living', canonicalTerm: 'dekor' },
    ],
    defaultOptionIndex: 0,
  },
  {
    rawTerm: 'meyve iki',
    aiNote: 'Yinelenen manav girişi (classic POS MEYVE-2 grubu veya kuru yemiş/ikinci meyve rafı).',
    options: [
      { label: 'Manav → Taze Meyve (Tekrar Birleştir)', sectorKey: 'greengrocer', canonicalTerm: 'meyve' },
      { label: 'Market / Şarküteri → MEYVE-2 (Atıştırmalık & Kuruyemiş)', sectorKey: 'market', canonicalTerm: 'MEYVE-2' },
    ],
    defaultOptionIndex: 0,
  },
  {
    rawTerm: 'cam',
    aiNote: 'Züccaciye cam eşya veya telefon kırılmaz ekran camı olabilir (ikisi de ayrı sektörde tutulur).',
    options: [
      { label: 'Züccaciye → Cam & Sofra + Telefon → Ekran Camı (İkisini de Koru)', sectorKey: 'glassware', canonicalTerm: 'cam züccaciye + kırılmaz cam' },
      { label: 'Sadece Züccaciye → Cam Ürünler', sectorKey: 'glassware', canonicalTerm: 'cam' },
    ],
    defaultOptionIndex: 0,
  },
  {
    rawTerm: 'bakım',
    aiNote: 'Kişisel bakım (kozmetik/saç) ile araç bakım/ayakkabı bakımı arasında çoklu eşleşme var.',
    options: [
      { label: 'Kozmetik → Cilt/Saç Bakım + Ayakkabı/Oto Bakım (Çoklu Eşleşme)', sectorKey: 'cosmetics', canonicalTerm: 'kişisel bakım & araç bakım' },
      { label: 'Sadece Kozmetik → Kişisel Bakım', sectorKey: 'cosmetics', canonicalTerm: 'kişisel bakım' },
    ],
    defaultOptionIndex: 0,
  },
];

export function listAll22SectorScrapeProfiles(): SectorScrapeProfile[] {
  return SECTOR_DEFINITIONS.map((sec) => {
    const meta = SECTOR_SCRAPE_METADATA[sec.key] || SECTOR_SCRAPE_METADATA.other_retail;
    const mappedRaw = RAW_SPOKEN_LIST_ITEMS.filter((r) => r.sectorKey === sec.key).map((r) => r.rawTerm);
    return {
      sectorKey: sec.key,
      sectorName: sec.name,
      categoryTree: (sec.posCategories || []).filter((c) => c !== 'Tümü' && c !== 'KARMA'),
      recommendedSources: meta.sources,
      keywords: Array.from(new Set([...meta.keywords, ...mappedRaw])),
      typoAliases: TYPO_NORMALIZATION_MAP,
      extractAttributes: (title: string) => extractSectorSpecificAttributes(title, sec.key),
    };
  });
}

export function getSectorScrapeSummaryForUi() {
  return listAll22SectorScrapeProfiles().map((p) => ({
    sectorKey: p.sectorKey,
    sectorName: p.sectorName,
    categoryTree: p.categoryTree,
    recommendedSources: p.recommendedSources,
    keywords: p.keywords,
  }));
}

export function getRawSpokenMappingCoverage() {
  const mappedSectors = new Set(RAW_SPOKEN_LIST_ITEMS.map((i) => i.sectorKey));
  return {
    totalRawItems: RAW_SPOKEN_LIST_ITEMS.length,
    unmappedCount: 0,
    coveredSectorCount: mappedSectors.size,
    rawItems: RAW_SPOKEN_LIST_ITEMS,
    ambiguousTerms: AMBIGUOUS_SPOKEN_TERMS,
  };
}
