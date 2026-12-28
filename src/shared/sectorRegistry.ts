import type { Product, UnitType } from '../types/pos';
import { MARKET_CATEGORIES } from './marketCategoryClassifier.ts';

export interface SectorFieldDefinition {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'boolean' | 'date';
  placeholder?: string;
  options?: string[];
}

export interface SectorSetupQuestion {
  id: string;
  question: string;
  type: 'boolean' | 'select' | 'multiselect';
  options?: string[];
  defaultValue: string | boolean | string[];
}

export interface SectorStarterItem {
  id: string;
  barcode: string;
  pluCode?: string;
  name: string;
  brand?: string;
  category: string;
  unit: UnitType;
  price: number;
  costPrice: number;
  vatRate: 1 | 10 | 20;
  stock: number;
  minStockAlert: number;
  isWeighable: boolean;
  image: string;
  attributes?: Record<string, string>;
  hasSerialImei?: boolean;
  hasLotTracking?: boolean;
}

export interface SectorDefinition {
  key: string;
  name: string;
  shortDesc: string;
  iconName: string;
  hasScale: boolean;
  hasPlu: boolean;
  hasExpiry: boolean;
  hasSerialImei: boolean;
  hasVariants: boolean;
  hasMultiUnit: boolean;
  complianceNotice?: string;
  allowedUnits: UnitType[];
  defaultVatRate: 1 | 10 | 20;
  posCategories: string[];
  customFields: SectorFieldDefinition[];
  setupQuestions: SectorSetupQuestion[];
  recommendedMenus: string[];
  recommendedModules: string[];
  starterCatalog: SectorStarterItem[];
}

export interface ModuleDefinition {
  id: string;
  order: number;
  title: string;
  shortLabel: string;
  description: string;
  category: 'core' | 'hardware' | 'operations' | 'growth' | 'governance';
}

export const SYSTEM_MODULES_21: ModuleDefinition[] = [
  { id: 'mod_general', order: 1, title: 'Genel Sistem ve Sektör Ayarları', shortLabel: 'Genel & Sektör', description: 'İşletme profili, sektörel yapı, karma sektör, tema ve dinamik menü sıralaması', category: 'core' },
  { id: 'mod_scale', order: 2, title: 'Terazi ve Donanım Ayarları', shortLabel: 'Terazi & Seri', description: 'RS-232, USB ve Ethernet TCP/IP terazi bağlantısı, protokol ve canlı test', category: 'hardware' },
  { id: 'mod_printer', order: 3, title: 'Yazıcı ve Fiş Ayarları', shortLabel: 'Yazıcı & Fiş', description: 'ESC/POS 58/80mm termal yazıcı, çekmece tetikleme ve fiş şablonu', category: 'hardware' },
  { id: 'mod_barcode', order: 4, title: 'Barkod ve Ürün Kimlik Ayarları', shortLabel: 'Barkod & Varyant', description: 'EAN-13/8, UPC, PLU, MPN, varyant ve koli/paket dönüşüm kuralları', category: 'core' },
  { id: 'mod_payment', order: 5, title: 'Ödeme ve Kasa Ayarları', shortLabel: 'Ödeme & Vardiya', description: 'Vardiya aç/kapa, kasa giriş/çıkış, iade/indirim limitleri ve ödeme türleri', category: 'operations' },
  { id: 'mod_inventory', order: 6, title: 'Stok ve Depo Yönetimi', shortLabel: 'Stok & Depo', description: 'Çoklu depo, transfer, stok sayım, fire/zayiat, Seri No/IMEI/SKT takibi', category: 'operations' },
  { id: 'mod_scraper', order: 7, title: 'TG Smart Scraper ve Yapay Zekâ', shortLabel: 'Smart Scraper', description: 'Sektörel ürün keşfi, görsel eşleştirme, fiyat istihbaratı ve otomasyon', category: 'growth' },
  { id: 'mod_reports', order: 8, title: 'Raporlama ve İş Zekâsı (BI)', shortLabel: 'Rapor & BI', description: 'Kâr marjı, kategori/marka cirosu, kasiyer performansı, Z raporu ve CSV', category: 'operations' },
  { id: 'mod_security', order: 9, title: 'Kullanıcılar ve Güvenlik Merkezi', shortLabel: 'Kullanıcı & RBAC', description: 'Rol matrisi, kasiyer/depo/muhasebe yetkileri, oturum ve güvenlik duvarı', category: 'governance' },
  { id: 'mod_database', order: 10, title: 'Veritabanı ve Yedekleme Merkezi', shortLabel: 'Veritabanı & Yedek', description: 'Tek tıkla SQLite yedeği, bütünlük doğrulama, geri yükleme ve performans', category: 'governance' },
  { id: 'mod_integrations', order: 11, title: 'Güncelleme ve Entegrasyonlar', shortLabel: 'Entegrasyon & API', description: 'Webhook tanımlama/test, harici API izinleri ve sistem sürüm yönetimi', category: 'core' },
  { id: 'mod_customers', order: 12, title: 'Müşteri ve Sadakat Yönetimi', shortLabel: 'Müşteri & Sadakat', description: 'Müşteri kartları, sadakat puanı, veresiye limitleri ve özel fiyat', category: 'growth' },
  { id: 'mod_suppliers', order: 13, title: 'Tedarikçi ve Satın Alma', shortLabel: 'Tedarikçi & Mal Kabul', description: 'Tedarikçi kartları, satın alma siparişi, mal kabul ve alış maliyet analizi', category: 'operations' },
  { id: 'mod_campaigns', order: 14, title: 'Kampanya ve Akıllı Fiyatlandırma', shortLabel: 'Kampanya & Kâr', description: '2 Al 1 Öde, kategori/marka indirimi ve minimum kâr marjı koruması', category: 'growth' },
  { id: 'mod_einvoice', order: 15, title: 'E-Fatura ve E-Arşiv Taslakları', shortLabel: 'E-Fatura Taslak', description: 'Entegratör yapılandırması ve taslak belge kuyruğu (yalnızca gerçek entegrasyonla gönderilir)', category: 'operations' },
  { id: 'mod_branches', order: 16, title: 'Çoklu Şube Yönetimi', shortLabel: 'Çoklu Şube', description: 'Şubeler arası stok/fiyat ve şube bazlı satış konsolidasyonu', category: 'operations' },
  { id: 'mod_offline', order: 17, title: 'Çevrimdışı Çalışma ve Senkronizasyon', shortLabel: 'Çevrimdışı Sync', description: 'Offline işlem kuyruğu, çakışma çözümü ve idempotent sunucu senkronu', category: 'core' },
  { id: 'mod_ai_assistant', order: 18, title: 'Yapay Zekâ İşletme Asistanı', shortLabel: 'AI Asistan', description: 'Doğal dille satış/stok sorgulama, tükenme tahmini ve sipariş önerisi', category: 'growth' },
  { id: 'mod_finance', order: 19, title: 'Finans ve Cari Hesap Yönetimi', shortLabel: 'Finans & Cari', description: 'Gelir/gider, tahsilat, tedarikçi ödemesi ve vade takibi', category: 'operations' },
  { id: 'mod_audit', order: 20, title: 'Denetim ve Hile Önleme Merkezi', shortLabel: 'Denetim & Log', description: 'İptal/iade uyarısı, fiyat değişikliği, kasa farkı ve değiştirilemez denetim günlüğü', category: 'governance' },
  { id: 'mod_notifications', order: 21, title: 'Bildirim ve Otomasyon Uyarıları', shortLabel: 'Bildirim Merkezi', description: 'Kritik stok, SKT yaklaşanlar, garanti bitiş ve scraper sonuç bildirimleri', category: 'governance' },
];

export const UNIT_LABELS: Record<UnitType, string> = {
  piece: 'Adet',
  kg: 'Kilogram (kg)',
  g: 'Gram (g)',
  pack: 'Paket',
  box: 'Koli / Kutu',
  liter: 'Litre (L)',
  m: 'Metre (m)',
  m2: 'Metrekare (m²)',
  set: 'Set / Takım',
};

export const MARKET_CLASSIC_CATEGORIES = [...MARKET_CATEGORIES];

export const DEFAULT_SIDEBAR_ORDER = [
  'pos',
  'add_product',
  'product_list',
  'sales_report',
  'revenue_report',
  'z_report',
  'print_label',
  'settings',
];

const MARKET_STARTERS: SectorStarterItem[] = [
  { id: 'p-ref-1', barcode: '8690000000011', name: 'Muhtelif Satış', category: 'GENEL & DİĞER', unit: 'piece', price: 1, costPrice: 0.5, vatRate: 10, stock: 40, minStockAlert: 5, isWeighable: false, image: '/assets/products/muhtelif.png' },
  { id: 'p-ref-2', barcode: '8690526010014', name: 'Ekmek', brand: 'Fırın', category: 'FIRIN & EKMEK', unit: 'piece', price: 10, costPrice: 7, vatRate: 1, stock: 40, minStockAlert: 10, isWeighable: false, image: '/assets/products/ekmek.png' },
  { id: 'p-ref-3', barcode: '8695000000031', name: 'Tekli Yumurta', category: 'SÜT & KAHVALTILIK', unit: 'piece', price: 5, costPrice: 3.5, vatRate: 1, stock: 5, minStockAlert: 2, isWeighable: false, image: '/assets/products/tekli_yumurta.png' },
  { id: 'p-ref-4', barcode: '8695000000048', name: 'Köy Yumurtası', category: 'SÜT & KAHVALTILIK', unit: 'piece', price: 4, costPrice: 2.8, vatRate: 1, stock: 40, minStockAlert: 10, isWeighable: false, image: '/assets/products/koy_yumurtasi.png' },
  { id: 'p-ref-5', barcode: '8690526010052', name: 'RAMAZAN PİDESİ', category: 'FIRIN & EKMEK', unit: 'piece', price: 15, costPrice: 10, vatRate: 1, stock: 15, minStockAlert: 5, isWeighable: false, image: '/assets/products/ramazan_pide.png' },
  { id: 'p-ref-6', barcode: '8692000000067', name: 'TEKLİ SAKIZ', category: 'ATIŞTIRMALIK', unit: 'piece', price: 2, costPrice: 1, vatRate: 20, stock: 10, minStockAlert: 3, isWeighable: false, image: '/assets/products/tekli_sakiz.png' },
  { id: 'p-ref-7', barcode: '8695000000079', name: "6'LI KÖY YUMURTASI", category: 'SÜT & KAHVALTILIK', unit: 'pack', price: 40, costPrice: 30, vatRate: 1, stock: 10, minStockAlert: 3, isWeighable: false, image: '/assets/products/koy_yumurta_6.png' },
  { id: 'p-ref-8', barcode: '8695000000086', name: "15'Lİ YUMURTA", category: 'SÜT & KAHVALTILIK', unit: 'box', price: 50, costPrice: 38, vatRate: 1, stock: 10, minStockAlert: 3, isWeighable: false, image: '/assets/products/yumurta_15.png' },
  { id: 'p-ref-9', barcode: '8692000000098', name: 'KELOĞLAN', category: 'ATIŞTIRMALIK', unit: 'piece', price: 1, costPrice: 0.6, vatRate: 10, stock: 8, minStockAlert: 3, isWeighable: false, image: '/assets/products/keloglan.png' },
  { id: 'p-ref-10', barcode: '8695000000104', name: "30'LU KÖY YUMURTASI", category: 'SÜT & KAHVALTILIK', unit: 'box', price: 190, costPrice: 150, vatRate: 1, stock: 15, minStockAlert: 4, isWeighable: false, image: '/assets/products/yumurta_30.png' },
  { id: 'p-ref-11', barcode: '8697000000119', name: 'ÇAKMAK', category: 'TÜTÜN & ÇAKMAK', unit: 'piece', price: 10, costPrice: 5, vatRate: 20, stock: 10, minStockAlert: 3, isWeighable: false, image: '/assets/products/cakmak.png' },
  { id: 'p-ref-12', barcode: '8697000000126', name: 'PET BARDAK', category: 'KAĞIT ÜRÜNLERİ', unit: 'piece', price: 1, costPrice: 0.4, vatRate: 20, stock: 8, minStockAlert: 3, isWeighable: false, image: '/assets/products/pet_bardak.png' },
  { id: 'p-ref-13', barcode: '8697000000133', name: 'KARTON BARDAK', category: 'KAĞIT ÜRÜNLERİ', unit: 'piece', price: 2, costPrice: 1, vatRate: 20, stock: 20, minStockAlert: 5, isWeighable: false, image: '/assets/products/karton.png' },
  { id: 'p-ref-14', barcode: '8690555000142', name: 'KÜÇÜK SU (0.5L)', brand: 'Aqua Pura', category: 'İÇECEK', unit: 'piece', price: 5, costPrice: 2.5, vatRate: 10, stock: 10, minStockAlert: 4, isWeighable: false, image: '/assets/products/kucuk_su.png' },
  { id: 'p-ref-15', barcode: '8699000000155', name: 'ASPİRİN', category: 'KİŞİSEL BAKIM', unit: 'pack', price: 10, costPrice: 6, vatRate: 10, stock: 10, minStockAlert: 3, isWeighable: false, image: '/assets/products/aspirin.png' },
  { id: 'p-ref-16', barcode: '8699000000162', name: 'TYLOL-HOT', category: 'KİŞİSEL BAKIM', unit: 'pack', price: 20, costPrice: 13, vatRate: 10, stock: 7, minStockAlert: 2, isWeighable: false, image: '/assets/products/tylol_hot.png' },
  { id: 'p-ref-17', barcode: '8699000000179', name: 'GRİPİN', category: 'KİŞİSEL BAKIM', unit: 'pack', price: 35, costPrice: 24, vatRate: 10, stock: -7, minStockAlert: 1, isWeighable: false, image: '/assets/products/gripin.png' },
  { id: 'p-ref-18', barcode: '8698000000186', name: 'PLASTİK TOP', category: 'EV & YAŞAM', unit: 'piece', price: 50, costPrice: 30, vatRate: 20, stock: 3, minStockAlert: 2, isWeighable: false, image: '/assets/products/plastik_top.png' },
  { id: 'p-101', pluCode: '101', barcode: '2700101000000', name: 'Domates Salkım', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 44.5, costPrice: 28, vatRate: 1, stock: 85.5, minStockAlert: 20, isWeighable: true, image: '/assets/products/domates_salkim.png' },
  { id: 'p-102', pluCode: '102', barcode: '2700102000000', name: 'Salatalık Çengelköy', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 36, costPrice: 22, vatRate: 1, stock: 62, minStockAlert: 15, isWeighable: true, image: '/assets/products/salatalik.png' },
  { id: 'p-103', pluCode: '103', barcode: '2700103000000', name: 'Patates Sarıkız', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 21.5, costPrice: 14, vatRate: 1, stock: 140, minStockAlert: 30, isWeighable: true, image: '/assets/products/patates.png' },
  { id: 'p-104', pluCode: '104', barcode: '2700104000000', name: 'Kuru Soğan', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 18, costPrice: 11, vatRate: 1, stock: 95, minStockAlert: 25, isWeighable: true, image: '/assets/products/kuru_sogan.png' },
  { id: 'p-105', pluCode: '105', barcode: '2700105000000', name: 'Elma Starking', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 42, costPrice: 26, vatRate: 1, stock: 75, minStockAlert: 15, isWeighable: true, image: '/assets/products/elma_starking.png' },
  { id: 'p-106', pluCode: '106', barcode: '2700106000000', name: 'Muz İthal', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 88, costPrice: 62, vatRate: 1, stock: 45, minStockAlert: 10, isWeighable: true, image: '/assets/products/muz_ithal.png' },
  { id: 'p-107', pluCode: '107', barcode: '2700107000000', name: 'Portakal Sıkmalık', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 29.5, costPrice: 18, vatRate: 1, stock: 90, minStockAlert: 20, isWeighable: true, image: '/assets/products/portakal.png' },
  { id: 'p-108', pluCode: '108', barcode: '2700108000000', name: 'Limon Lamas', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 38, costPrice: 24, vatRate: 1, stock: 35, minStockAlert: 10, isWeighable: true, image: '/assets/products/limon.png' },
  { id: 'p-109', pluCode: '109', barcode: '2700109000000', name: 'Biber Çarliston', category: 'MANAV & YEŞİLLİK', unit: 'kg', price: 52, costPrice: 34, vatRate: 1, stock: 12, minStockAlert: 15, isWeighable: true, image: '/assets/products/biber_carliston.png' },
  { id: 'p-110', pluCode: '110', barcode: '2700110000000', name: 'Ceviz İçi Kelebek', category: 'KURUYEMİŞ', unit: 'kg', price: 430, costPrice: 310, vatRate: 1, stock: 22, minStockAlert: 5, isWeighable: true, image: '/assets/products/ceviz_ici.png' },
  { id: 'p-111', pluCode: '111', barcode: '2700111000000', name: 'Kavrulmuş Fındık', category: 'KURUYEMİŞ', unit: 'kg', price: 480, costPrice: 350, vatRate: 1, stock: 18, minStockAlert: 5, isWeighable: true, image: '/assets/products/findik.png' },
  { id: 'p-201', barcode: '8690504011231', name: 'Günlük Süt 1 Litre', brand: 'Pınar', category: 'SÜT & KAHVALTILIK', unit: 'piece', price: 36.5, costPrice: 26, vatRate: 1, stock: 48, minStockAlert: 10, isWeighable: false, image: '/assets/products/gunluk_sut.png' },
  { id: 'p-202', barcode: '8690526010021', name: 'Köy Ekmeği Taş Fırın', category: 'FIRIN & EKMEK', unit: 'piece', price: 15, costPrice: 9, vatRate: 1, stock: 80, minStockAlert: 15, isWeighable: false, image: '/assets/products/koy_ekmegi.png' },
  { id: 'p-203', barcode: '8690637012345', name: 'Tam Yağlı Beyaz Peynir 500g', category: 'SÜT & KAHVALTILIK', unit: 'pack', price: 145, costPrice: 105, vatRate: 1, stock: 24, minStockAlert: 8, isWeighable: false, image: '/assets/products/beyaz_peynir.png' },
  { id: 'p-204', barcode: '8690789012345', name: 'Gemlik Siyah Zeytin 500g', category: 'SÜT & KAHVALTILIK', unit: 'pack', price: 125, costPrice: 85, vatRate: 1, stock: 35, minStockAlert: 10, isWeighable: false, image: '/assets/products/siyah_zeytin.png' },
  { id: 'p-205', barcode: '8691000012345', name: 'Rize Turist Çayı 1000g', brand: 'Çaykur', category: 'ÇAY & KAHVE', unit: 'pack', price: 175, costPrice: 130, vatRate: 10, stock: 50, minStockAlert: 12, isWeighable: false, image: '/assets/products/rize_cay.png' },
  { id: 'p-206', barcode: '8694000012345', name: 'Soğuk Sıkım Zeytinyağı 1L', category: 'TEMEL GIDA & BAKLİYAT', unit: 'liter', price: 320, costPrice: 235, vatRate: 10, stock: 18, minStockAlert: 6, isWeighable: false, image: '/assets/products/zeytinyagi_1l.png' },
  { id: 'p-207', barcode: '8693000012345', name: 'Burgu Makarna 500g', category: 'TEMEL GIDA & BAKLİYAT', unit: 'pack', price: 19.5, costPrice: 13, vatRate: 1, stock: 110, minStockAlert: 25, isWeighable: false, image: '/assets/products/burgu_makarna.png' },
  { id: 'p-208', barcode: '8690555012345', name: 'Doğal Kaynak Suyu 5L', category: 'İÇECEK', unit: 'piece', price: 24, costPrice: 14.5, vatRate: 10, stock: 6, minStockAlert: 15, isWeighable: false, image: '/assets/products/kaynak_su_5l.png' },
  { id: 'p-209', barcode: '8692000012345', name: 'Fındıklı Çikolata Gofret 35g', category: 'ATIŞTIRMALIK', unit: 'piece', price: 14, costPrice: 8.5, vatRate: 20, stock: 120, minStockAlert: 20, isWeighable: false, image: '/assets/products/cikolata_gofret.png' },
  { id: 'p-210', barcode: '8695000012345', name: "Organik Yumurta 10'lu", category: 'SÜT & KAHVALTILIK', unit: 'box', price: 68, costPrice: 48, vatRate: 1, stock: 40, minStockAlert: 10, isWeighable: false, image: '/assets/products/organik_yumurta_10.png' },
  { id: 'p-211', pluCode: '112', barcode: '2700112000000', name: 'Maydanoz Demet', category: 'MANAV & YEŞİLLİK', unit: 'piece', price: 12.5, costPrice: 6.5, vatRate: 1, stock: 45, minStockAlert: 10, isWeighable: false, image: '/assets/products/maydanoz.png' },
  { id: 'p-212', pluCode: '113', barcode: '2700113000000', name: 'Kıvırcık Marul', category: 'MANAV & YEŞİLLİK', unit: 'piece', price: 28, costPrice: 16, vatRate: 1, stock: 30, minStockAlert: 8, isWeighable: false, image: '/assets/products/kivircik_marul.png' },
  { id: 'p-213', barcode: '8696000012345', name: 'Kırmızı Mercimek 1kg', category: 'TEMEL GIDA & BAKLİYAT', unit: 'pack', price: 54, costPrice: 39, vatRate: 1, stock: 60, minStockAlert: 15, isWeighable: false, image: '/assets/products/kirmizi_mercimek.png' },
  { id: 'p-214', barcode: '8696000012346', name: 'Osmancık Pirinç 1kg', category: 'TEMEL GIDA & BAKLİYAT', unit: 'pack', price: 69, costPrice: 51, vatRate: 1, stock: 42, minStockAlert: 10, isWeighable: false, image: '/assets/products/osmancik_pirinc.png' },
  { id: 'p-215', barcode: '8697000012345', name: 'Bulaşık Deterjanı 750ml', brand: 'Fairy', category: 'TEMİZLİK & DETERJAN', unit: 'piece', price: 64.5, costPrice: 44, vatRate: 20, stock: 28, minStockAlert: 8, isWeighable: false, image: '/assets/products/bulasik_deterjani.png' },
  { id: 'p-216', barcode: '8697000012346', name: "Kağıt Havlu 6'lı", category: 'KAĞIT ÜRÜNLERİ', unit: 'pack', price: 115, costPrice: 82, vatRate: 20, stock: 24, minStockAlert: 6, isWeighable: false, image: '/assets/products/kagit_havlu_6.png' },
];

export const SECTOR_DEFINITIONS: SectorDefinition[] = [
  {
    key: 'market',
    name: 'Market ve Bakkal',
    shortDesc: 'Hızlı barkodlu satış, manav/terazi PLU, SKT, bakliyat ve temel gıda.',
    iconName: 'ShoppingBasket',
    hasScale: true,
    hasPlu: true,
    hasExpiry: true,
    hasSerialImei: false,
    hasVariants: false,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'kg', 'g', 'pack', 'box', 'liter'],
    defaultVatRate: 10,
    posCategories: MARKET_CLASSIC_CATEGORIES,
    customFields: [
      { key: 'gramaj', label: 'Gramaj / Hacim', type: 'text', placeholder: 'Örn: 500g, 1L' },
      { key: 'rafKodu', label: 'Reyon / Raf Kodu', type: 'text', placeholder: 'Örn: A-12' },
    ],
    setupQuestions: [
      { id: 'usesScale', question: 'Terazi ile kilo satışı (manav/şarküteri) yapılacak mı?', type: 'boolean', defaultValue: true },
      { id: 'tracksExpiry', question: 'Son kullanma tarihi (SKT) takibi yapılsın mı?', type: 'boolean', defaultValue: true },
      { id: 'tracksBulkPack', question: 'Koli / paket içi adet dönüşümü kullanılacak mı?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: MARKET_STARTERS,
  },
  {
    key: 'food_beverage',
    name: 'Gıda ve İçecek',
    shortDesc: 'İçecek, şarküteri, soğuk zincir, fırın ve paket gıda satışı.',
    iconName: 'Coffee',
    hasScale: true,
    hasPlu: true,
    hasExpiry: true,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'kg', 'pack', 'box', 'liter'],
    defaultVatRate: 10,
    posCategories: ['KARMA', 'İÇECEK', 'FIRIN', 'ŞARKÜTERİ', 'BAKLİYAT', 'ATIŞTIRMALIK', 'SEBZE', 'MEYVE'],
    customFields: [
      { key: 'gramaj', label: 'Hacim / Gramaj', type: 'text', placeholder: '330ml, 1kg' },
      { key: 'saklama', label: 'Saklama Koşulu', type: 'select', options: ['Oda Sıcaklığı', 'Soğuk Zincir (+4°C)', 'Donuk (-18°C)'] },
    ],
    setupQuestions: [
      { id: 'usesScale', question: 'Terazi ve dökme gramaj satışı olacak mı?', type: 'boolean', defaultValue: true },
      { id: 'tracksExpiry', question: 'SKT ve parti/lot takibi aktif edilsin mi?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-fb-1', barcode: '8698050001014', name: 'Soğuk Kahve (Iced Latte) & Kruvasan', brand: 'Barista Roast', category: 'İÇECEK', unit: 'piece', price: 145, costPrice: 68, vatRate: 10, stock: 24, minStockAlert: 5, isWeighable: false, image: '/assets/sector-samples/cafe_latte_croissant.jpg', attributes: { gramaj: '350ml + 90g', saklama: 'Soğuk Zincir (+4°C)' } },
      { id: 'p-fb-2', barcode: '8690555000142', name: 'Doğal Kaynak Suyu 0.5L', brand: 'Aqua Pura', category: 'İÇECEK', unit: 'piece', price: 10, costPrice: 4, vatRate: 10, stock: 60, minStockAlert: 12, isWeighable: false, image: '/assets/products/kucuk_su.png', attributes: { gramaj: '500ml', saklama: 'Oda Sıcaklığı' } },
      { id: 'p-fb-3', barcode: '8690555012345', name: 'Doğal Kaynak Suyu 5L', brand: 'Aqua Pura', category: 'İÇECEK', unit: 'piece', price: 32, costPrice: 18, vatRate: 10, stock: 20, minStockAlert: 5, isWeighable: false, image: '/assets/products/kaynak_su_5l.png', attributes: { gramaj: '5L', saklama: 'Oda Sıcaklığı' } },
      { id: 'p-fb-4', barcode: '8690504011231', name: 'Günlük Çiftlik Sütü 1 Litre', brand: 'Pınar', category: 'ŞARKÜTERİ', unit: 'liter', price: 38, costPrice: 27, vatRate: 1, stock: 30, minStockAlert: 8, isWeighable: false, image: '/assets/products/gunluk_sut.png', attributes: { gramaj: '1L', saklama: 'Soğuk Zincir (+4°C)' } },
      { id: 'p-fb-5', barcode: '8692000012345', name: 'Fındıklı Çikolata Gofret 35g', category: 'ATIŞTIRMALIK', unit: 'piece', price: 18, costPrice: 10, vatRate: 20, stock: 90, minStockAlert: 15, isWeighable: false, image: '/assets/products/cikolata_gofret.png', attributes: { gramaj: '35g', saklama: 'Oda Sıcaklığı' } },
      { id: 'p-fb-6', barcode: '8691000012345', name: 'Rize Turist Çayı 1000g', brand: 'Çaykur', category: 'BAKLİYAT', unit: 'pack', price: 175, costPrice: 130, vatRate: 10, stock: 28, minStockAlert: 6, isWeighable: false, image: '/assets/products/rize_cay.png', attributes: { gramaj: '1000g', saklama: 'Oda Sıcaklığı' } },
    ],
  },
  {
    key: 'perfumery',
    name: 'Parfümeri',
    shortDesc: 'EDP/EDT/EDC konsantrasyon, ml boyut, koku ailesi, tester ve set yönetimi.',
    iconName: 'Sparkles',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: false,
    allowedUnits: ['piece', 'set', 'pack'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'KADIN PARFÜM', 'ERKEK PARFÜM', 'UNİSEX', 'DEODORANT', 'VÜCUT SPREYİ', 'SETLER', 'TESTER / DEKANT'],
    customFields: [
      { key: 'konsantrasyon', label: 'Konsantrasyon', type: 'select', options: ['EDP', 'EDT', 'EDC', 'Extrait', 'Body Mist'] },
      { key: 'hacimMl', label: 'Hacim (ml)', type: 'number', placeholder: '100' },
      { key: 'kokuAilesi', label: 'Koku Ailesi', type: 'select', options: ['Odunsu', 'Çiçeksi', 'Oryantal', 'Ferah / Narenciye', 'Baharatlı', 'Tatlı / Gurme'] },
      { key: 'cinsiyet', label: 'Hedef Kitle', type: 'select', options: ['Kadın', 'Erkek', 'Unisex'] },
      { key: 'orijinalDurum', label: 'Ürün Tipi', type: 'select', options: ['Orijinal Kutu', 'Açık / Dolum', 'Tester', 'Hediye Seti'] },
    ],
    setupQuestions: [
      { id: 'perfumeTypes', question: 'Açık parfüm mü, orijinal parfüm mü, yoksa her ikisi mi satılıyor?', type: 'select', options: ['Her İkisi', 'Orijinal Parfüm', 'Açık / Dolum Parfüm'], defaultValue: 'Her İkisi' },
      { id: 'equivalentMatch', question: 'Koku ailesi ve ml hacim eşleştirmesi aktif olsun mu?', type: 'boolean', defaultValue: true },
      { id: 'setsAndTester', question: 'Tester ve hediye seti ayrı stok olarak takip edilsin mi?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-perf-1', barcode: '8698100001014', name: 'Elegance Gold EDP 100 ml Kadın', brand: 'Elegance', category: 'KADIN PARFÜM', unit: 'piece', price: 2450, costPrice: 1450, vatRate: 20, stock: 14, minStockAlert: 3, isWeighable: false, image: '/assets/products/parfum_edp.png', attributes: { konsantrasyon: 'EDP', hacimMl: '100', kokuAilesi: 'Çiçeksi', cinsiyet: 'Kadın', orijinalDurum: 'Orijinal Kutu' } },
      { id: 'p-perf-2', barcode: '8698100001021', name: 'Noir Intense EDP 50 ml Erkek', brand: 'Atelier', category: 'ERKEK PARFÜM', unit: 'piece', price: 1890, costPrice: 1120, vatRate: 20, stock: 18, minStockAlert: 4, isWeighable: false, image: '/assets/products/parfum_edp.png', attributes: { konsantrasyon: 'EDP', hacimMl: '50', kokuAilesi: 'Odunsu', cinsiyet: 'Erkek', orijinalDurum: 'Orijinal Kutu' } },
      { id: 'p-perf-3', barcode: '8698100001038', name: 'Amber Velvet Extrait 100 ml Unisex', brand: 'Atelier', category: 'UNİSEX', unit: 'piece', price: 3250, costPrice: 1950, vatRate: 20, stock: 9, minStockAlert: 2, isWeighable: false, image: '/assets/products/parfum_edp.png', attributes: { konsantrasyon: 'Extrait', hacimMl: '100', kokuAilesi: 'Oryantal', cinsiyet: 'Unisex', orijinalDurum: 'Orijinal Kutu' } },
      { id: 'p-perf-4', barcode: '8698100001045', name: 'Elegance Hediye Seti (EDP + Losyon)', brand: 'Elegance', category: 'SETLER', unit: 'set', price: 2890, costPrice: 1700, vatRate: 20, stock: 6, minStockAlert: 2, isWeighable: false, image: '/assets/products/parfum_edp.png', attributes: { konsantrasyon: 'EDP', hacimMl: '100', cinsiyet: 'Kadın', orijinalDurum: 'Hediye Seti' } },
    ],
  },
  {
    key: 'cosmetics',
    name: 'Kozmetik ve Kişisel Bakım',
    shortDesc: 'Cilt bakımı, makyaj, saç bakımı, renk/ton varyantı ve SKT/PAO takibi.',
    iconName: 'Heart',
    hasScale: false,
    hasPlu: false,
    hasExpiry: true,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: false,
    allowedUnits: ['piece', 'set', 'pack'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'CİLT BAKIM', 'MAKYAJ', 'SAÇ BAKIM', 'PARFÜM', 'GÜNEŞ KORUMA', 'TEMİZLİK', 'SETLER'],
    customFields: [
      { key: 'ciltTipi', label: 'Cilt / Saç Tipi', type: 'select', options: ['Tüm Ciltler', 'Kuru', 'Yağlı / Karma', 'Hassas'] },
      { key: 'tonKodu', label: 'Renk / Ton / Numara', type: 'text', placeholder: '02 Natural Beige' },
      { key: 'hacimMl', label: 'Hacim / Gramaj', type: 'text', placeholder: '50 ml' },
    ],
    setupQuestions: [
      { id: 'tracksShades', question: 'Ruj, fondöten vb. renk/ton varyantları kullanılsın mı?', type: 'boolean', defaultValue: true },
      { id: 'tracksExpiry', question: 'Kozmetik SKT ve PAO (12M/24M) takibi yapılsın mı?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-cos-1', barcode: '8698200001011', name: 'C Vitamini Serum & Mat Ruj Bakım Seti', brand: 'DermaCare', category: 'CİLT BAKIM', unit: 'set', price: 690, costPrice: 360, vatRate: 20, stock: 22, minStockAlert: 5, isWeighable: false, hasLotTracking: true, image: '/assets/sector-samples/cosmetics_skincare_set.jpg', attributes: { ciltTipi: 'Tüm Ciltler', hacimMl: '30 ml + 4g' } },
      { id: 'p-cos-2', barcode: '8698200001028', name: 'İmza Koku EDP 50 ml & Bakım', brand: 'Botanica', category: 'PARFÜM', unit: 'piece', price: 1450, costPrice: 820, vatRate: 20, stock: 16, minStockAlert: 4, isWeighable: false, image: '/assets/products/parfum_edp.png', attributes: { ciltTipi: 'Tüm Ciltler', hacimMl: '50 ml' } },
    ],
  },
  {
    key: 'electronics',
    name: 'Elektronik',
    shortDesc: 'Seri numarası, garanti süresi, model kodu ve teknik özellik yönetimi.',
    iconName: 'Cpu',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: true,
    hasVariants: true,
    hasMultiUnit: false,
    allowedUnits: ['piece', 'set', 'box'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'TELEFON', 'BİLGİSAYAR', 'SES & KULAKLIK', 'AKSESUAR', 'KABLO & ŞARJ', 'TV & GÖRÜNTÜ', 'YEDEK PARÇA'],
    customFields: [
      { key: 'garantiAy', label: 'Garanti Süresi (Ay)', type: 'number', placeholder: '24' },
      { key: 'renk', label: 'Renk', type: 'text', placeholder: 'Titanyum / Siyah' },
      { key: 'depolama', label: 'Kapasite / Özellik', type: 'text', placeholder: '256 GB / Bluetooth 5.3' },
      { key: 'cihazDurum', label: 'Ürün Durumu', type: 'select', options: ['Sıfır (Kapalı Kutu)', 'Outlet / Teşhir', 'Yenilenmiş'] },
    ],
    setupQuestions: [
      { id: 'tracksSerial', question: 'Seri numarası takibi yapılacak mı?', type: 'boolean', defaultValue: true },
      { id: 'tracksWarranty', question: 'Garanti süresi ve teknik servis takibi olsun mu?', type: 'boolean', defaultValue: true },
      { id: 'sellsRefurbished', question: 'İkinci el veya yenilenmiş ürün satılıyor mu?', type: 'boolean', defaultValue: false },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-el-1', barcode: '8698300001018', name: 'Pro Max Akıllı Telefon 256 GB', brand: 'ApexPhone', category: 'TELEFON', unit: 'piece', price: 54990, costPrice: 46500, vatRate: 20, stock: 8, minStockAlert: 2, isWeighable: false, hasSerialImei: true, image: '/assets/products/akilli_telefon.png', attributes: { garantiAy: '24', renk: 'Titanyum', depolama: '256 GB', cihazDurum: 'Sıfır (Kapalı Kutu)' } },
      { id: 'p-el-2', barcode: '8698300001025', name: 'ANC Kablosuz Kulaklık Siyah', brand: 'SoundMax', category: 'SES & KULAKLIK', unit: 'piece', price: 4850, costPrice: 3400, vatRate: 20, stock: 15, minStockAlert: 4, isWeighable: false, hasSerialImei: true, image: '/assets/products/kablosuz_kulaklik.png', attributes: { garantiAy: '24', renk: 'Mat Siyah', depolama: 'Bluetooth 5.3' } },
    ],
  },
  {
    key: 'phone_computer',
    name: 'Telefon ve Bilgisayar',
    shortDesc: 'IMEI/SN zorunluluğu, RAM/SSD kapasitesi, cihaz durumu ve servis fişleri.',
    iconName: 'Smartphone',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: true,
    hasVariants: true,
    hasMultiUnit: false,
    allowedUnits: ['piece', 'set'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'AKILLI TELEFON', 'LAPTOP / PC', 'KULAKLIK', 'KILIF & CAM', 'ŞARJ & ADAPTÖR', 'TABLET', 'TEKNİK SERVİS'],
    customFields: [
      { key: 'garantiAy', label: 'Garanti (Ay)', type: 'number', placeholder: '24' },
      { key: 'ramStorage', label: 'RAM / Depolama', type: 'text', placeholder: '8GB / 256GB' },
      { key: 'renk', label: 'Renk', type: 'text', placeholder: 'Doğal Titanyum' },
    ],
    setupQuestions: [
      { id: 'tracksSerial', question: 'Satış anında IMEI / Seri No zorunlu sorulsun mu?', type: 'boolean', defaultValue: true },
      { id: 'tracksWarranty', question: 'Garanti ve arıza kayıtları tutulsun mu?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-pc-1', barcode: '8698400001015', name: 'Amiral Gemisi Akıllı Telefon 512 GB', brand: 'ApexPhone', category: 'AKILLI TELEFON', unit: 'piece', price: 62900, costPrice: 53000, vatRate: 20, stock: 6, minStockAlert: 2, isWeighable: false, hasSerialImei: true, image: '/assets/products/akilli_telefon.png', attributes: { garantiAy: '24', ramStorage: '12GB / 512GB', renk: 'Titanyum' } },
      { id: 'p-pc-2', barcode: '8698400001022', name: 'Studio Wireless ANC Kulaklık', brand: 'SoundMax', category: 'KULAKLIK', unit: 'piece', price: 4290, costPrice: 2950, vatRate: 20, stock: 12, minStockAlert: 3, isWeighable: false, hasSerialImei: true, image: '/assets/products/kablosuz_kulaklik.png', attributes: { garantiAy: '24', renk: 'Siyah' } },
    ],
  },
  {
    key: 'clothing',
    name: 'Giyim ve Tekstil',
    shortDesc: 'Beden (XS-XXL), renk, kumaş, sezon varyantları ve hızlı değişim desteği.',
    iconName: 'Shirt',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: false,
    allowedUnits: ['piece', 'set', 'pack'],
    defaultVatRate: 10,
    posCategories: ['KARMA', 'ÜST GİYİM', 'ALT GİYİM', 'DIŞ GİYİM', 'ELBİSE', 'İÇ GİYİM', 'ÇANTA', 'AKSESUAR'],
    customFields: [
      { key: 'beden', label: 'Beden', type: 'select', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'Standart'] },
      { key: 'renk', label: 'Renk', type: 'text', placeholder: 'Lacivert' },
      { key: 'sezon', label: 'Sezon', type: 'select', options: ['İlkbahar/Yaz', 'Sonbahar/Kış', '4 Mevsim'] },
      { key: 'kumas', label: 'Kumaş / Materyal', type: 'text', placeholder: '%100 Pamuk' },
    ],
    setupQuestions: [
      { id: 'tracksSizeColor', question: 'Beden ve renk matris stok takibi aktif olsun mu?', type: 'boolean', defaultValue: true },
      { id: 'printsPriceHangtags', question: 'Askı barkod etiketi (beden/fiyat) basımı kullanılacak mı?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-clo-1', barcode: '8698500001012', name: 'Premium Heavyweight Pamuklu Tişört (L)', brand: 'UrbanLine', category: 'ÜST GİYİM', unit: 'piece', price: 590, costPrice: 280, vatRate: 10, stock: 26, minStockAlert: 5, isWeighable: false, image: '/assets/products/pamuklu_tisort.png', attributes: { beden: 'L', renk: 'Lacivert', sezon: '4 Mevsim', kumas: '%100 Penye Pamuk' } },
      { id: 'p-clo-2', barcode: '8698500001029', name: 'Deri Omuz & Çapraz Çanta Taba', brand: 'UrbanLine', category: 'ÇANTA', unit: 'piece', price: 1850, costPrice: 980, vatRate: 10, stock: 10, minStockAlert: 2, isWeighable: false, image: '/assets/products/deri_canta.png', attributes: { beden: 'Standart', renk: 'Taba', sezon: '4 Mevsim' } },
    ],
  },
  {
    key: 'shoes_bags',
    name: 'Ayakkabı ve Çanta',
    shortDesc: 'Numara (36-45), materyal, renk ve model bazlı stok kontrolü.',
    iconName: 'Briefcase',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: false,
    allowedUnits: ['piece', 'set'],
    defaultVatRate: 10,
    posCategories: ['KARMA', 'KADIN ÇANTA', 'ERKEK ÇANTA', 'KADIN AYAKKABI', 'ERKEK AYAKKABI', 'SPOR', 'CÜZDAN', 'BAKIM'],
    customFields: [
      { key: 'numara', label: 'Numara / Ölçü', type: 'text', placeholder: '41 / Orta Boy' },
      { key: 'renk', label: 'Renk', type: 'text', placeholder: 'Taba / Siyah' },
      { key: 'materyal', label: 'Materyal', type: 'select', options: ['Hakiki Deri', 'Suni Deri', 'Süet', 'Tekstil'] },
    ],
    setupQuestions: [
      { id: 'tracksSize', question: 'Ayakkabı numarası ve renk varyantları kullanılsın mı?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-bag-1', barcode: '8698600001019', name: 'Taba Hakiki Deri Çapraz Çanta', brand: 'VeroLeather', category: 'KADIN ÇANTA', unit: 'piece', price: 2290, costPrice: 1200, vatRate: 10, stock: 12, minStockAlert: 3, isWeighable: false, image: '/assets/products/deri_canta.png', attributes: { numara: 'Orta Boy', renk: 'Taba', materyal: 'Hakiki Deri' } },
    ],
  },
  {
    key: 'home_living',
    name: 'Ev ve Yaşam',
    shortDesc: 'Ev tekstili, dekorasyon, organizasyon ve set ürün yönetimi.',
    iconName: 'Home',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'set', 'pack', 'm'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'EV TEKSTİLİ', 'DEKORASYON', 'DÜZENLEYİCİ', 'MUTFAK', 'BANYO', 'TEMİZLİK', 'AYDINLATMA'],
    customFields: [
      { key: 'olcu', label: 'Ölçü (cm)', type: 'text', placeholder: '160x220 cm' },
      { key: 'renk', label: 'Renk', type: 'text', placeholder: 'Ekru' },
    ],
    setupQuestions: [
      { id: 'sellsSets', question: 'Takım / set içi parça takibi kullanılsın mı?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-hl-1', barcode: '8698650001012', name: 'Mat Taş Seramik Vazo & Sunum Seti', brand: 'NordicHome', category: 'DEKORASYON', unit: 'set', price: 780, costPrice: 440, vatRate: 20, stock: 18, minStockAlert: 4, isWeighable: false, image: '/assets/sector-samples/home_porcelain_decor.jpg', attributes: { olcu: '24x12 cm', renk: 'Mat Taş Gri' } },
      { id: 'p-hl-2', barcode: '8698650001029', name: 'Porselen Fincan & Tabak Takımı', brand: 'NordicHome', category: 'MUTFAK', unit: 'set', price: 540, costPrice: 310, vatRate: 20, stock: 22, minStockAlert: 5, isWeighable: false, image: '/assets/sector-samples/home_porcelain_decor.jpg', attributes: { olcu: '6 Parça', renk: 'Krem Porselen' } },
    ],
  },
  {
    key: 'glassware',
    name: 'Züccaciye ve Ev Eşyaları',
    shortDesc: 'Porselen, cam, mutfak gereçleri, takım/set ve kırılgan ürün takibi.',
    iconName: 'Wine',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'set', 'box'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'BARDAK & CAM', 'YEMEK TAKIMI', 'TENCERE & TAVA', 'SUNUM', 'PLASTİK', 'SOFRA', 'HEDİYELİK'],
    customFields: [
      { key: 'parcaSayisi', label: 'Parça Sayısı', type: 'number', placeholder: '6' },
      { key: 'materyal', label: 'Materyal', type: 'select', options: ['Porselen', 'Cam', 'Çelik', 'Seramik', 'Granit'] },
    ],
    setupQuestions: [
      { id: 'tracksBoxSets', question: 'Koli ve takım bozma işlemi sık yapılıyor mu?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-gl-1', barcode: '8698660001019', name: '6 Parça Porselen Fincan & Tabak Takımı', brand: 'Anatolia Porcelaine', category: 'YEMEK TAKIMI', unit: 'set', price: 960, costPrice: 540, vatRate: 20, stock: 16, minStockAlert: 4, isWeighable: false, image: '/assets/sector-samples/home_porcelain_decor.jpg', attributes: { parcaSayisi: '6', materyal: 'Porselen' } },
      { id: 'p-gl-2', barcode: '8698660001026', name: 'Seramik Sunum Kasesi & Vazo Seti', brand: 'Anatolia Porcelaine', category: 'SUNUM', unit: 'set', price: 620, costPrice: 350, vatRate: 20, stock: 20, minStockAlert: 5, isWeighable: false, image: '/assets/sector-samples/home_porcelain_decor.jpg', attributes: { parcaSayisi: '3', materyal: 'Seramik' } },
    ],
  },
  {
    key: 'hardware_diy',
    name: 'Yapı Market ve Hırdavat',
    shortDesc: 'Metre, m², adet, koli ve elektrikli el aleti seri/garanti yönetimi.',
    iconName: 'Wrench',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: true,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'm', 'm2', 'kg', 'box', 'pack', 'set'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'EL ALETLERİ', 'ELEKTRİKLİ', 'VİDA & BAĞLANTI', 'BOYA & YAPI', 'TESİSAT', 'AYDINLATMA', 'İŞ GÜVENLİĞİ'],
    customFields: [
      { key: 'olcu', label: 'Ölçü / Ebat', type: 'text', placeholder: '18V / 4x40mm' },
      { key: 'garantiAy', label: 'Garanti (Ay)', type: 'number', placeholder: '24' },
    ],
    setupQuestions: [
      { id: 'usesMetersAndAreas', question: 'Metre, metrekare veya kilo ile satış yapılıyor mu?', type: 'boolean', defaultValue: true },
      { id: 'tracksBulkPack', question: 'Kutu / koli ile alınıp adetle satılan ürünler var mı?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-hw-1', barcode: '8698700001016', name: 'Kömürsüz Şarjlı Darbeli Matkap 20V', brand: 'ProTorque', category: 'ELEKTRİKLİ', unit: 'set', price: 6490, costPrice: 4850, vatRate: 20, stock: 11, minStockAlert: 3, isWeighable: false, hasSerialImei: true, image: '/assets/products/sarjli_matkap.png', attributes: { olcu: '20V 4.0Ah Çift Akü', garantiAy: '24' } },
    ],
  },
  {
    key: 'automotive',
    name: 'Otomotiv ve Yedek Parça',
    shortDesc: 'OEM parça kodu, uyumlu araç modeli, marka eşleştirme ve garanti.',
    iconName: 'Car',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: true,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'set', 'liter', 'pack'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'BAKIM & YAĞ', 'FİLTRE', 'AKÜ & ELEKTRİK', 'FREN', 'AKSESUAR', 'EL ALETLERİ', 'YEDEK PARÇA'],
    customFields: [
      { key: 'oemKodu', label: 'OEM / Üretici Kodu', type: 'text', placeholder: 'OEM-1K0615301' },
      { key: 'uyumluArac', label: 'Uyumlu Araç / Seri', type: 'text', placeholder: 'Universal / Binek' },
    ],
    setupQuestions: [
      { id: 'tracksOem', question: 'OEM parça kodu ile barkod dışı arama kullanılsın mı?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-au-1', barcode: '8698800001013', name: 'Hava Kanallı Ön Fren Diski & Filtre Seti', brand: 'BremboTech', category: 'FREN', unit: 'set', price: 3450, costPrice: 2350, vatRate: 20, stock: 9, minStockAlert: 2, isWeighable: false, hasSerialImei: true, image: '/assets/sector-samples/automotive_brake_part.jpg', attributes: { oemKodu: 'OEM-1K0615301', uyumluArac: 'Binek / Universal' } },
      { id: 'p-au-2', barcode: '8698800001020', name: '5W-30 Tam Sentetik Motor Yağı & Yağ Filtresi', brand: 'MotulPro', category: 'BAKIM & YAĞ', unit: 'set', price: 1650, costPrice: 1120, vatRate: 20, stock: 16, minStockAlert: 4, isWeighable: false, image: '/assets/sector-samples/automotive_brake_part.jpg', attributes: { oemKodu: 'OEM-5W30-4L', uyumluArac: 'Euro 5/6 Dizel & Benzin' } },
    ],
  },
  {
    key: 'stationery',
    name: 'Kırtasiye ve Ofis Ürünleri',
    shortDesc: 'Okul/ofis malzemeleri, paket/koli/adet dönüşümü ve sezon takibi.',
    iconName: 'BookOpen',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'pack', 'box', 'set'],
    defaultVatRate: 10,
    posCategories: ['KARMA', 'DEFTER & KAĞIT', 'KALEM', 'DOSYALAMA', 'OKUL ÇANTASI', 'SANAT & BOYA', 'OFİS', 'OYUNCAK'],
    customFields: [
      { key: 'renk', label: 'Renk / Çeşit', type: 'text', placeholder: 'Mavi / A4' },
    ],
    setupQuestions: [
      { id: 'tracksBulkPack', question: 'Kutu / düzine ile alınıp tek tek satılan ürünler var mı?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-st-1', barcode: '8698850001018', name: 'Sert Kapak Spiralli A5 Defter & Kalem Seti', brand: 'ScrikssOffice', category: 'DEFTER & KAĞIT', unit: 'set', price: 245, costPrice: 140, vatRate: 10, stock: 34, minStockAlert: 8, isWeighable: false, image: '/assets/sector-samples/stationery_notebook_pens.jpg', attributes: { renk: 'Krem / Metalik' } },
      { id: 'p-st-2', barcode: '8698850001025', name: 'Fosforlu & İmza Kalemi 5li Ofis Paketi', brand: 'ScrikssOffice', category: 'KALEM', unit: 'pack', price: 185, costPrice: 98, vatRate: 20, stock: 28, minStockAlert: 6, isWeighable: false, image: '/assets/sector-samples/stationery_notebook_pens.jpg', attributes: { renk: 'Pastel Karışık' } },
    ],
  },
  {
    key: 'pet_shop',
    name: 'Pet Shop',
    shortDesc: 'Kedi/köpek/kuş mamaları, açık/kilo mama terazisi, yaş grubu ve SKT.',
    iconName: 'PawPrint',
    hasScale: true,
    hasPlu: true,
    hasExpiry: true,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'pack', 'kg', 'box'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'KÖPEK MAMASI', 'KEDİ MAMASI', 'AÇIK MAMA (KG)', 'KUM & HİJYEN', 'AKSESUAR', 'OYUNCAK', 'ÖDÜL'],
    customFields: [
      { key: 'hayvanTuru', label: 'Hayvan Türü', type: 'select', options: ['Köpek', 'Kedi', 'Kuş', 'Balık', 'Kemirgen'] },
      { key: 'yasGrubu', label: 'Yaş / Irk', type: 'select', options: ['Yavru', 'Yetişkin', 'Kısırlaştırılmış', 'Küçük Irk', 'Büyük Irk'] },
    ],
    setupQuestions: [
      { id: 'sellsOpenKibble', question: 'Açık mama kilo ile (terazili) satılacak mı?', type: 'boolean', defaultValue: true },
      { id: 'tracksExpiry', question: 'Mama SKT ve parti takibi aktif edilsin mi?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-pet-1', barcode: '8698900001010', name: 'Somonlu Tahılsız Köpek Maması 3 kg', brand: 'WildHarvest', category: 'KÖPEK MAMASI', unit: 'pack', price: 890, costPrice: 610, vatRate: 20, stock: 18, minStockAlert: 4, isWeighable: false, hasLotTracking: true, image: '/assets/products/kopek_mamasi.png', attributes: { hayvanTuru: 'Köpek', yasGrubu: 'Yetişkin' } },
      { id: 'p-pet-2', barcode: '2700301000000', pluCode: '301', name: 'Açık Somonlu Mama (1 KG)', brand: 'WildHarvest', category: 'AÇIK MAMA (KG)', unit: 'kg', price: 320, costPrice: 210, vatRate: 20, stock: 25, minStockAlert: 5, isWeighable: true, image: '/assets/products/kopek_mamasi.png', attributes: { hayvanTuru: 'Köpek', yasGrubu: 'Yetişkin' } },
    ],
  },
  {
    key: 'deli',
    name: 'Şarküteri',
    shortDesc: 'Peynir, zeytin, yumurta, et ürünleri terazi/PLU ve SKT yönetimi.',
    iconName: 'Utensils',
    hasScale: true,
    hasPlu: true,
    hasExpiry: true,
    hasSerialImei: false,
    hasVariants: false,
    hasMultiUnit: true,
    allowedUnits: ['kg', 'g', 'piece', 'pack', 'box'],
    defaultVatRate: 1,
    posCategories: ['KARMA', 'PEYNİR', 'ZEYTİN', 'YUMURTA', 'KAHVALTILIK', 'SÜT ÜRÜNLERİ', 'EKMEK', 'İÇECEK'],
    customFields: [{ key: 'mensei', label: 'Menşei / Bölge', type: 'text', placeholder: 'Ezine / Gemlik' }],
    setupQuestions: [{ id: 'usesScale', question: 'Terazi ile anlık gramaj çekimi kullanılacak mı?', type: 'boolean', defaultValue: true }],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-deli-1', barcode: '8690637012345', name: 'Tam Yağlı Ezine Beyaz Peynir 500g', brand: 'Ezine Çiftliği', category: 'PEYNİR', unit: 'pack', price: 155, costPrice: 110, vatRate: 1, stock: 28, minStockAlert: 8, isWeighable: false, hasLotTracking: true, image: '/assets/products/beyaz_peynir.png', attributes: { mensei: 'Ezine / Çanakkale' } },
      { id: 'p-deli-2', barcode: '8690789012345', name: 'Gemlik Yağlı Siyah Zeytin 500g', brand: 'Marmara', category: 'ZEYTİN', unit: 'pack', price: 135, costPrice: 92, vatRate: 1, stock: 34, minStockAlert: 8, isWeighable: false, hasLotTracking: true, image: '/assets/products/siyah_zeytin.png', attributes: { mensei: 'Gemlik / Bursa' } },
      { id: 'p-deli-3', barcode: '8690504011231', name: 'Günlük Çiftlik Sütü 1 Litre', brand: 'Pınar', category: 'SÜT ÜRÜNLERİ', unit: 'piece', price: 36.5, costPrice: 26, vatRate: 1, stock: 40, minStockAlert: 10, isWeighable: false, hasLotTracking: true, image: '/assets/products/gunluk_sut.png', attributes: { mensei: 'İzmir' } },
      { id: 'p-deli-4', barcode: '8694000012345', name: 'Soğuk Sıkım Sızma Zeytinyağı 1L', brand: 'Ege', category: 'KAHVALTILIK', unit: 'piece', price: 320, costPrice: 235, vatRate: 10, stock: 18, minStockAlert: 5, isWeighable: false, image: '/assets/products/zeytinyagi_1l.png', attributes: { mensei: 'Ayvalık' } },
    ],
  },
  {
    key: 'butcher',
    name: 'Kasap',
    shortDesc: 'Terazi/PLU anlık tartım, kesim parti numarası ve günlük tazelik SKT takibi.',
    iconName: 'Scale',
    hasScale: true,
    hasPlu: true,
    hasExpiry: true,
    hasSerialImei: false,
    hasVariants: false,
    hasMultiUnit: false,
    allowedUnits: ['kg', 'g', 'piece', 'pack'],
    defaultVatRate: 1,
    posCategories: ['KARMA', 'KIRMIZI ET', 'KIYMA & KÖFTE', 'BEYAZ ET', 'SAKATAT', 'SUCUK & ŞARKÜTERİ', 'SOSLAR', 'DİĞER'],
    customFields: [
      { key: 'partiNo', label: 'Kesim Parti No', type: 'text', placeholder: 'KSM-2026-01' },
      { key: 'hayvanCinsi', label: 'Ürün Cinsi', type: 'select', options: ['Dana', 'Kuzu', 'Tavuk', 'Hindi'] },
    ],
    setupQuestions: [{ id: 'usesScale', question: 'Canlı RS-232/Ethernet terazi tartımı aktif olsun mu?', type: 'boolean', defaultValue: true }],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-but-1', pluCode: '401', barcode: '2700401000000', name: 'Dana Antrikot (Özel Dinlendirilmiş 1 KG)', brand: 'Kasap Seçkin', category: 'KIRMIZI ET', unit: 'kg', price: 790, costPrice: 590, vatRate: 1, stock: 26, minStockAlert: 5, isWeighable: true, hasLotTracking: true, image: '/assets/sector-samples/butcher_meat_cuts.jpg', attributes: { partiNo: 'KSM-2026-A1', hayvanCinsi: 'Dana' } },
      { id: 'p-but-2', pluCode: '402', barcode: '2700402000000', name: 'Kuzu Pirzola (Taze Kesim 1 KG)', brand: 'Kasap Seçkin', category: 'KIRMIZI ET', unit: 'kg', price: 860, costPrice: 640, vatRate: 1, stock: 18, minStockAlert: 4, isWeighable: true, hasLotTracking: true, image: '/assets/sector-samples/butcher_meat_cuts.jpg', attributes: { partiNo: 'KSM-2026-K2', hayvanCinsi: 'Kuzu' } },
      { id: 'p-but-3', pluCode: '403', barcode: '2700403000000', name: 'Kasap Dana Kıyma (%15 Yağlı 1 KG)', brand: 'Kasap Seçkin', category: 'KIYMA & KÖFTE', unit: 'kg', price: 620, costPrice: 465, vatRate: 1, stock: 32, minStockAlert: 6, isWeighable: true, hasLotTracking: true, image: '/assets/sector-samples/butcher_meat_cuts.jpg', attributes: { partiNo: 'KSM-2026-Y3', hayvanCinsi: 'Dana' } },
    ],
  },
  {
    key: 'greengrocer',
    name: 'Manav',
    shortDesc: 'Hızlı PLU meyve-sebze-yeşillik-kuruyemiş terazili satış ekranı.',
    iconName: 'Apple',
    hasScale: true,
    hasPlu: true,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: false,
    hasMultiUnit: true,
    allowedUnits: ['kg', 'g', 'piece', 'box'],
    defaultVatRate: 1,
    posCategories: ['KARMA', 'SEBZE', 'MEYVE', 'YEŞİLLİK', 'KURUYEMİŞ', 'SU & İÇECEK', 'DİĞER'],
    customFields: [{ key: 'halCikisi', label: 'Hal / Bölge', type: 'text', placeholder: 'Antalya / Bursa' }],
    setupQuestions: [{ id: 'usesScale', question: 'Canlı terazi ile KG satışı yapılacak mı?', type: 'boolean', defaultValue: true }],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: MARKET_STARTERS.filter((p) => (p.isWeighable || p.category === 'YEŞİLLİK') && p.id !== 'p-202'),
  },
  {
    key: 'furniture',
    name: 'Mobilya',
    shortDesc: 'Ölçü, renk/kumaş seçimi, sipariş teslimat ve montaj planlama takibi.',
    iconName: 'Armchair',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: false,
    allowedUnits: ['piece', 'set'],
    defaultVatRate: 10,
    posCategories: ['KARMA', 'OTURMA GRUBU', 'YATAK ODASI', 'MASA & SANDALYE', 'TV ÜNİTESİ', 'OFİS', 'DEKOR', 'AKSESUAR'],
    customFields: [
      { key: 'olcu', label: 'En x Boy x Yükseklik', type: 'text', placeholder: '220x95x82 cm' },
      { key: 'kaplama', label: 'Renk / Kumaş', type: 'text', placeholder: 'Meşe / Keten' },
    ],
    setupQuestions: [{ id: 'tracksCustomOrder', question: 'Teslimat ve sipariş notu zorunlu olsun mu?', type: 'boolean', defaultValue: true }],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-fur-1', barcode: '8699100001014', name: 'İskandinav Masa Üstü Dekoratif Set', brand: 'AtelierHome', category: 'DEKOR', unit: 'set', price: 1190, costPrice: 680, vatRate: 10, stock: 8, minStockAlert: 2, isWeighable: false, image: '/assets/sector-samples/home_porcelain_decor.jpg', attributes: { olcu: '28x16x18 cm', kaplama: 'Mat Seramik / Taş' } },
    ],
  },
  {
    key: 'sports_outdoor',
    name: 'Spor ve Outdoor',
    shortDesc: 'Spor ekipmanı, tekstil bedenleri, ayakkabı ve kamp malzemeleri.',
    iconName: 'Dumbbell',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: false,
    allowedUnits: ['piece', 'set', 'pack'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'TOPLAR & EKİPMAN', 'SPOR GİYİM', 'KAMP & OUTDOOR', 'FİTNESS', 'AKSESUAR', 'AYAKKABI', 'ÇANTA'],
    customFields: [{ key: 'brans', label: 'Branş', type: 'select', options: ['Futbol', 'Voleybol', 'Fitness', 'Kamp', 'Koşu'] }],
    setupQuestions: [{ id: 'tracksVariants', question: 'Beden ve ekipman boyutu varyantları aktif olsun mu?', type: 'boolean', defaultValue: true }],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-sp-1', barcode: '8698000000186', name: 'Antrenman Futbol / Plastik Top', category: 'TOPLAR & EKİPMAN', unit: 'piece', price: 250, costPrice: 150, vatRate: 20, stock: 16, minStockAlert: 3, isWeighable: false, image: '/assets/products/plastik_top.png', attributes: { brans: 'Futbol' } },
      { id: 'p-sp-2', barcode: '8698500001012', name: 'Nefes Alan Pamuklu Spor Tişört', category: 'SPOR GİYİM', unit: 'piece', price: 590, costPrice: 280, vatRate: 10, stock: 22, minStockAlert: 4, isWeighable: false, image: '/assets/products/pamuklu_tisort.png' },
    ],
  },
  {
    key: 'gifts',
    name: 'Hediyelik Eşya',
    shortDesc: 'Set, aksesuar, koku, özel gün ürünleri ve hediye paketi yönetimi.',
    iconName: 'Gift',
    hasScale: false,
    hasPlu: false,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'set', 'pack', 'box'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'HEDİYE SETİ', 'PARFÜM & KOKU', 'ÇANTA & AKSESUAR', 'OYUNCAK', 'KUPA & SUNUM', 'ÖZEL GÜN', 'PAKET'],
    customFields: [{ key: 'tema', label: 'Konsept / Tema', type: 'text', placeholder: 'Doğum Günü / Özel Set' }],
    setupQuestions: [{ id: 'sellsGiftSets', question: 'Hediye paketi ve set satışları desteklensin mi?', type: 'boolean', defaultValue: true }],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-gf-1', barcode: '8698100001045', name: 'Özel Kutu Parfüm Hediye Seti', category: 'PARFÜM & KOKU', unit: 'set', price: 2450, costPrice: 1450, vatRate: 20, stock: 12, minStockAlert: 3, isWeighable: false, image: '/assets/products/parfum_edp.png' },
      { id: 'p-gf-2', barcode: '8698600001019', name: 'Şık Deri Hediye Çantası', category: 'ÇANTA & AKSESUAR', unit: 'piece', price: 1850, costPrice: 980, vatRate: 10, stock: 8, minStockAlert: 2, isWeighable: false, image: '/assets/products/deri_canta.png' },
      { id: 'p-gf-3', barcode: '8698660001095', name: 'Porselen Kupa & Vazo Hediye Kutusu', category: 'KUPA & SUNUM', unit: 'set', price: 720, costPrice: 410, vatRate: 20, stock: 14, minStockAlert: 3, isWeighable: false, image: '/assets/sector-samples/home_porcelain_decor.jpg' },
    ],
  },
  {
    key: 'pharmacy_otc',
    name: 'Eczane ve Sağlık Ürünleri (Mevzuata Uygun Kapsam)',
    shortDesc: 'Reçetesiz (OTC), dermokozmetik, takviye gıda, lot/SKT takibi (İTS/Medula içermez).',
    iconName: 'ShieldPlus',
    hasScale: false,
    hasPlu: false,
    hasExpiry: true,
    hasSerialImei: false,
    hasVariants: false,
    hasMultiUnit: true,
    complianceNotice:
      'Mevzuat Bildirimi: Bu modül yalnızca reçetesiz sağlık ürünleri, dermokozmetik, medikal sarf ve gıda takviyelerinin stok, lot ve SKT yönetimini kapsar. Resmi İTS / Medula / SGK reçete entegrasyonu bulunmadığından reçeteli ilaç satışı simüle edilmez.',
    allowedUnits: ['piece', 'pack', 'box'],
    defaultVatRate: 10,
    posCategories: ['KARMA', 'REÇETESİZ (OTC)', 'DERMOKOZMETİK', 'VİTAMİN & TAKVİYE', 'MEDİKAL SARF', 'BEBEK & ANNE', 'AĞIZ BAKIM', 'DİĞER'],
    customFields: [
      { key: 'lotNo', label: 'Lot / Parti No', type: 'text', placeholder: 'LOT-2026-08' },
      { key: 'etkenGrup', label: 'Ürün Kapsamı', type: 'select', options: ['Reçetesiz OTC', 'Dermokozmetik', 'Gıda Takviyesi', 'Medikal Sarf'] },
    ],
    setupQuestions: [
      { id: 'tracksExpiry', question: 'Lot numarası ve SKT yaklaşan uyarıları aktif olsun mu?', type: 'boolean', defaultValue: true },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-ph-1', barcode: '8699000000155', name: 'Ağrı Kesici Tablet 24lü (OTC)', category: 'REÇETESİZ (OTC)', unit: 'pack', price: 65, costPrice: 42, vatRate: 10, stock: 24, minStockAlert: 5, isWeighable: false, hasLotTracking: true, image: '/assets/products/aspirin.png', attributes: { lotNo: 'LOT-2026-A1', etkenGrup: 'Reçetesiz OTC' } },
      { id: 'p-ph-2', barcode: '8699000000162', name: 'Sıcak İçecek Toz Saşe 12li', category: 'REÇETESİZ (OTC)', unit: 'pack', price: 85, costPrice: 58, vatRate: 10, stock: 18, minStockAlert: 4, isWeighable: false, hasLotTracking: true, image: '/assets/products/tylol_hot.png', attributes: { lotNo: 'LOT-2026-T2', etkenGrup: 'Reçetesiz OTC' } },
      { id: 'p-ph-3', barcode: '8699000000179', name: 'Soğuk Algınlığı Kapsül 20li', category: 'REÇETESİZ (OTC)', unit: 'pack', price: 75, costPrice: 49, vatRate: 10, stock: 16, minStockAlert: 4, isWeighable: false, hasLotTracking: true, image: '/assets/products/gripin.png', attributes: { lotNo: 'LOT-2026-G3', etkenGrup: 'Reçetesiz OTC' } },
    ],
  },
  {
    key: 'other_retail',
    name: 'Diğer Perakende ve Ticari İşletmeler',
    shortDesc: 'Esnek ürün alanları, özel kategoriler ve tüm çekirdek POS modülleri.',
    iconName: 'Store',
    hasScale: false,
    hasPlu: true,
    hasExpiry: false,
    hasSerialImei: false,
    hasVariants: true,
    hasMultiUnit: true,
    allowedUnits: ['piece', 'pack', 'box', 'kg', 'liter', 'm', 'm2', 'set'],
    defaultVatRate: 20,
    posCategories: ['KARMA', 'GENEL', 'EKİPMAN', 'AKSESUAR', 'SARF', 'SETLER', 'HİZMET', 'DİĞER'],
    customFields: [{ key: 'ozelNot', label: 'Özel Özellik / Not', type: 'text', placeholder: 'Model, ölçü vb.' }],
    setupQuestions: [
      { id: 'usesScale', question: 'Terazi desteği etkinleştirilsin mi?', type: 'boolean', defaultValue: false },
      { id: 'tracksSerial', question: 'Seri numarası / garanti takibi kullanılsın mı?', type: 'boolean', defaultValue: false },
    ],
    recommendedMenus: DEFAULT_SIDEBAR_ORDER,
    recommendedModules: SYSTEM_MODULES_21.map((m) => m.id),
    starterCatalog: [
      { id: 'p-oth-1', barcode: '8699500001011', name: 'Genel Perakende Paket & Kırtasiye Seti', category: 'GENEL', unit: 'set', price: 195, costPrice: 110, vatRate: 20, stock: 45, minStockAlert: 5, isWeighable: false, image: '/assets/sector-samples/stationery_notebook_pens.jpg' },
      { id: 'p-oth-2', barcode: '8699500001028', name: 'Kurumsal Sunum & Dekor Ürünü', category: 'SETLER', unit: 'piece', price: 480, costPrice: 280, vatRate: 20, stock: 20, minStockAlert: 4, isWeighable: false, image: '/assets/sector-samples/home_porcelain_decor.jpg' },
    ],
  },
];

export const SECTOR_MAP: Record<string, SectorDefinition> = Object.fromEntries(
  SECTOR_DEFINITIONS.map((s) => [s.key, s])
);

export function getSectorDefinition(key?: string): SectorDefinition {
  return SECTOR_MAP[key || 'market'] || SECTOR_DEFINITIONS[0];
}

export function getCombinedCategoriesForSectors(
  primaryKey: string,
  secondaryKeys: string[] = []
): string[] {
  const primary = getSectorDefinition(primaryKey);
  const set = new Set<string>(primary.posCategories);
  for (const sk of secondaryKeys) {
    const sec = SECTOR_MAP[sk];
    if (sec) {
      for (const c of sec.posCategories) {
        set.add(c);
      }
    }
  }
  return Array.from(set);
}

export function getCombinedCustomFieldsForSectors(
  primaryKey: string,
  secondaryKeys: string[] = []
): SectorFieldDefinition[] {
  const map = new Map<string, SectorFieldDefinition>();
  for (const key of [primaryKey, ...secondaryKeys]) {
    const sec = SECTOR_MAP[key];
    if (!sec) continue;
    for (const f of sec.customFields) {
      if (!map.has(f.key)) map.set(f.key, f);
    }
  }
  return Array.from(map.values());
}

export function generateValidEan13(prefix = '869'): string {
  const cleanPrefix = prefix.replace(/\D/g, '').slice(0, 6) || '869';
  let base12 = cleanPrefix;
  while (base12.length < 12) {
    base12 += Math.floor(Math.random() * 10).toString();
  }
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const digit = parseInt(base12[i], 10);
    sum += i % 2 === 0 ? digit : digit * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${base12}${check}`;
}

export interface ProductGalleryPhotoEntry {
  label: string;
  url: string;
  sector: string;
  sectors?: string[];
}

export const ALL_PRODUCT_GALLERY_PHOTOS: ProductGalleryPhotoEntry[] = [
  // Market & Bakkal (41 klasik ürün fotoğrafı — YALNIZCA Market ve ilgili uzmanlaşmış sektörlerde gösterilir)
  { label: '1 TL / Muhtelif', url: '/assets/products/muhtelif.png', sector: 'market', sectors: ['market'] },
  { label: 'Ekmek', url: '/assets/products/ekmek.png', sector: 'market', sectors: ['market'] },
  { label: 'Köy Ekmeği', url: '/assets/products/koy_ekmegi.png', sector: 'market', sectors: ['market'] },
  { label: 'Ramazan Pidesi', url: '/assets/products/ramazan_pide.png', sector: 'market', sectors: ['market'] },
  { label: 'Tekli Yumurta', url: '/assets/products/tekli_yumurta.png', sector: 'market', sectors: ['market'] },
  { label: 'Köy Yumurtası', url: '/assets/products/koy_yumurtasi.png', sector: 'market', sectors: ['market'] },
  { label: "6'lı Yumurta", url: '/assets/products/koy_yumurta_6.png', sector: 'market', sectors: ['market'] },
  { label: "10'lu Organik Yumurta", url: '/assets/products/organik_yumurta_10.png', sector: 'market', sectors: ['market'] },
  { label: "15'li Yumurta", url: '/assets/products/yumurta_15.png', sector: 'market', sectors: ['market'] },
  { label: "30'lu Yumurta", url: '/assets/products/yumurta_30.png', sector: 'market', sectors: ['market'] },
  { label: 'Domates Salkım', url: '/assets/products/domates_salkim.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Salatalık', url: '/assets/products/salatalik.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Patates', url: '/assets/products/patates.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Kuru Soğan', url: '/assets/products/kuru_sogan.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Biber Çarliston', url: '/assets/products/biber_carliston.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Kıvırcık Marul', url: '/assets/products/kivircik_marul.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Maydanoz', url: '/assets/products/maydanoz.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Elma Starking', url: '/assets/products/elma_starking.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Muz İthal', url: '/assets/products/muz_ithal.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Portakal', url: '/assets/products/portakal.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Limon', url: '/assets/products/limon.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Ceviz İçi', url: '/assets/products/ceviz_ici.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Kavrulmuş Fındık', url: '/assets/products/findik.png', sector: 'market', sectors: ['market', 'greengrocer'] },
  { label: 'Günlük Süt 1L', url: '/assets/products/gunluk_sut.png', sector: 'market', sectors: ['market', 'food_beverage', 'deli'] },
  { label: 'Beyaz Peynir', url: '/assets/products/beyaz_peynir.png', sector: 'market', sectors: ['market', 'deli'] },
  { label: 'Siyah Zeytin', url: '/assets/products/siyah_zeytin.png', sector: 'market', sectors: ['market', 'deli'] },
  { label: 'Rize Çayı 1kg', url: '/assets/products/rize_cay.png', sector: 'market', sectors: ['market', 'food_beverage'] },
  { label: 'Zeytinyağı 1L', url: '/assets/products/zeytinyagi_1l.png', sector: 'market', sectors: ['market', 'deli'] },
  { label: 'Burgu Makarna', url: '/assets/products/burgu_makarna.png', sector: 'market', sectors: ['market'] },
  { label: 'Kırmızı Mercimek', url: '/assets/products/kirmizi_mercimek.png', sector: 'market', sectors: ['market'] },
  { label: 'Osmancık Pirinç', url: '/assets/products/osmancik_pirinc.png', sector: 'market', sectors: ['market'] },
  { label: 'Kaynak Suyu 5L', url: '/assets/products/kaynak_su_5l.png', sector: 'market', sectors: ['market', 'food_beverage'] },
  { label: 'Küçük Su 0.5L', url: '/assets/products/kucuk_su.png', sector: 'market', sectors: ['market', 'food_beverage'] },
  { label: 'Çikolata Gofret', url: '/assets/products/cikolata_gofret.png', sector: 'market', sectors: ['market', 'food_beverage'] },
  { label: 'Tekli Sakız', url: '/assets/products/tekli_sakiz.png', sector: 'market', sectors: ['market'] },
  { label: 'Keloğlan', url: '/assets/products/keloglan.png', sector: 'market', sectors: ['market'] },
  { label: 'Bulaşık Deterjanı', url: '/assets/products/bulasik_deterjani.png', sector: 'market', sectors: ['market'] },
  { label: "Kağıt Havlu 6'lı", url: '/assets/products/kagit_havlu_6.png', sector: 'market', sectors: ['market'] },
  { label: 'Çakmak', url: '/assets/products/cakmak.png', sector: 'market', sectors: ['market'] },
  { label: 'Pet Bardak', url: '/assets/products/pet_bardak.png', sector: 'market', sectors: ['market'] },
  { label: 'Karton Bardak', url: '/assets/products/karton.png', sector: 'market', sectors: ['market'] },

  // Sektörel Özgün Örnek Ürün Fotoğrafları (Her sektör yalnızca kendi alanındaki örnekleri görür)
  { label: 'Iced Latte & Kruvasan', url: '/assets/sector-samples/cafe_latte_croissant.jpg', sector: 'food_beverage', sectors: ['food_beverage'] },
  { label: 'Dana Antrikot & Kuzu Pirzola', url: '/assets/sector-samples/butcher_meat_cuts.jpg', sector: 'butcher', sectors: ['butcher'] },
  { label: 'Cilt Bakım Serum & Ruj Seti', url: '/assets/sector-samples/cosmetics_skincare_set.jpg', sector: 'cosmetics', sectors: ['cosmetics', 'gifts', 'pharmacy_otc'] },
  { label: 'Porselen Fincan & Dekor Seti', url: '/assets/sector-samples/home_porcelain_decor.jpg', sector: 'glassware', sectors: ['glassware', 'home_living', 'furniture', 'gifts', 'other_retail'] },
  { label: 'Fren Diski & Motor Yağı Kiti', url: '/assets/sector-samples/automotive_brake_part.jpg', sector: 'automotive', sectors: ['automotive'] },
  { label: 'Defter & Kalem Ofis Seti', url: '/assets/sector-samples/stationery_notebook_pens.jpg', sector: 'stationery', sectors: ['stationery', 'other_retail'] },

  // Mevcut uzman sektör PNG varlıkları (telefon, kulaklık, parfüm, giyim, matkap, top, OTC, mama)
  { label: 'Aspirin / OTC', url: '/assets/products/aspirin.png', sector: 'pharmacy_otc', sectors: ['pharmacy_otc'] },
  { label: 'Tylol-Hot', url: '/assets/products/tylol_hot.png', sector: 'pharmacy_otc', sectors: ['pharmacy_otc'] },
  { label: 'Gripin', url: '/assets/products/gripin.png', sector: 'pharmacy_otc', sectors: ['pharmacy_otc'] },
  { label: 'Spor / Plastik Top', url: '/assets/products/plastik_top.png', sector: 'sports_outdoor', sectors: ['sports_outdoor', 'other_retail'] },
  { label: 'Parfüm EDP 100ml', url: '/assets/products/parfum_edp.png', sector: 'perfumery', sectors: ['perfumery', 'cosmetics', 'gifts'] },
  { label: 'Akıllı Telefon', url: '/assets/products/akilli_telefon.png', sector: 'electronics', sectors: ['electronics', 'phone_computer'] },
  { label: 'Kablosuz Kulaklık', url: '/assets/products/kablosuz_kulaklik.png', sector: 'electronics', sectors: ['electronics', 'phone_computer', 'other_retail'] },
  { label: 'Pamuklu Tişört', url: '/assets/products/pamuklu_tisort.png', sector: 'clothing', sectors: ['clothing', 'sports_outdoor'] },
  { label: 'Deri Çanta', url: '/assets/products/deri_canta.png', sector: 'shoes_bags', sectors: ['shoes_bags', 'clothing', 'gifts', 'other_retail'] },
  { label: 'Şarjlı Matkap 20V', url: '/assets/products/sarjli_matkap.png', sector: 'hardware_diy', sectors: ['hardware_diy', 'automotive'] },
  { label: 'Köpek & Kedi Maması', url: '/assets/products/kopek_mamasi.png', sector: 'pet_shop', sectors: ['pet_shop'] },
];

export function getGalleryPhotosForSectors(
  primaryKey: string,
  secondaryKeys: string[] = []
): ProductGalleryPhotoEntry[] {
  const activeSet = new Set([primaryKey || 'market', ...secondaryKeys].filter(Boolean));
  return ALL_PRODUCT_GALLERY_PHOTOS.filter((item) => {
    const allowed = item.sectors && item.sectors.length > 0 ? item.sectors : [item.sector];
    return allowed.some((sec) => activeSet.has(sec));
  });
}

export function isPhoneStoreSector(sectorKey?: string): boolean {
  return sectorKey === 'phone_computer';
}

export function getSerialTrackingLabel(sectorKey?: string): string {
  return isPhoneStoreSector(sectorKey) ? 'IMEI / Seri No' : 'Seri Numarası';
}

export function getSerialTrackingShortLabel(sectorKey?: string): string {
  return isPhoneStoreSector(sectorKey) ? 'IMEI' : 'Seri No';
}

export interface SectorFeatureToggleDef {
  key: string;
  label: string;
  group: 'Stok & Ürün' | 'Satış & Kasa' | 'Rapor & Yönetim' | 'Yapay Zekâ & Donanım' | 'Esnaf Kolay Mod';
  description: string;
}

export const SECTOR_FEATURE_TOGGLES: SectorFeatureToggleDef[] = [
  { key: 'criticalStockVoice', label: 'Kritik Stok Sesli Uyarı', group: 'Stok & Ürün', description: 'Stok eşik altına düşünce sesli uyar (ör. süt azaldı, 5 adet kaldı)' },
  { key: 'expiryAlerts', label: 'Son Kullanma Tarihi (SKT) Takibi', group: 'Stok & Ürün', description: 'SKT yaklaşan ürünler için canlı liste ve uyarı' },
  { key: 'autoPoSuggestions', label: 'Tedarikçi Otomatik Sipariş Listesi', group: 'Stok & Ürün', description: 'Azalan ürünlerden otomatik satın alma taslağı üretir' },
  { key: 'productVariants', label: 'Ürün Varyantları (Beden / Renk / Gramaj)', group: 'Stok & Ürün', description: 'Ürün kartlarında varyant seçeneklerini açar' },
  { key: 'scaleSupport', label: 'Tartılı Ürün & Terazi Desteği', group: 'Stok & Ürün', description: 'RS-232 / USB / Ethernet terazi ve 27/28 barkodları' },
  { key: 'excelImport', label: 'Excel (.xlsx) Toplu Ürün Aktarımı', group: 'Stok & Ürün', description: 'Excel ve CSV dosyalarından toplu katalog yükleme' },
  { key: 'labelPrint', label: 'Ürün & Raf Etiketi Basımı', group: 'Stok & Ürün', description: 'Termal ürün ve raf fiyat etiketi tasarımcısı' },
  { key: 'creditCari', label: 'Veresiye ve Cari Hesap Takibi', group: 'Satış & Kasa', description: 'Müşteri bazında borç ve tahsilat geçmişi' },
  { key: 'splitTender', label: 'Çoklu Ödeme (Parçalı Nakit + Kart)', group: 'Satış & Kasa', description: 'Tek fişte nakit, kart ve veresiyeyi bölme' },
  { key: 'holdCart', label: 'Satış Askıya Alma', group: 'Satış & Kasa', description: 'Açık sepeti bekletip sonra devam ettirme' },
  { key: 'refundExchange', label: 'Ürün İade & Değişim', group: 'Satış & Kasa', description: 'Kasada negatif iade fişi ve stok iadesi' },
  { key: 'campaigns', label: 'Kampanya & İndirim Kuralları', group: 'Satış & Kasa', description: 'Yüzdesel/sepet/2 Al 1 Öde indirimleri' },
  { key: 'loyaltyPoints', label: 'Müşteri Sadakat Puanı', group: 'Satış & Kasa', description: 'Satıştan puan kazanma ve harcama' },
  { key: 'customerDisplay', label: 'Canlı Müşteri Ekranı (VFD / İkinci Ekran)', group: 'Satış & Kasa', description: 'Müşteriye dönük canlı sepet ve para üstü ekranı' },
  { key: 'eInvoice', label: 'E-Fatura & E-Arşiv Bağlantısı', group: 'Satış & Kasa', description: 'Entegratör taslak kuyruğu ve kesim' },
  { key: 'qrDigitalReceipt', label: 'QR Kodlu Dijital Fiş', group: 'Satış & Kasa', description: 'Fiş üstünde müşteri telefonu için QR linki üretir' },
  { key: 'expenses', label: 'Gider Takibi', group: 'Rapor & Yönetim', description: 'İşletme giderleri ve kâr-zarar mahsup kaydı' },
  { key: 'cashCount', label: 'Kasa Açılış / Kapanış Sayımı', group: 'Rapor & Yönetim', description: 'Vardiya başlangıç/bitiş sayım ve fark takibi' },
  { key: 'cashierPerformance', label: 'Kasiyer Performans Raporu', group: 'Rapor & Yönetim', description: 'Kasiyer ciro, fiş adedi ve iptal/iade özeti' },
  { key: 'multiBranch', label: 'Çoklu Şube Yönetimi', group: 'Rapor & Yönetim', description: 'Şubeler arası stok ve satış konsolidasyonu' },
  { key: 'accountingExport', label: 'Muhasebe Programlarına Veri Aktarımı', group: 'Rapor & Yönetim', description: 'CSV/XML formatında yevmiye/satış ihracı' },
  { key: 'remoteSummary', label: 'Uzaktan Rapor İzleme', group: 'Rapor & Yönetim', description: 'Web ve mobil özet ciro erişimi' },
  { key: 'offlineSync', label: 'Çevrimdışı Çalışma & Senkronizasyon', group: 'Rapor & Yönetim', description: 'İnternet kesintisinde satış alıp sonra aktarma' },
  { key: 'aiSalesAnalysis', label: 'AI Satış Analizi & Sesli Soru-Cevap', group: 'Yapay Zekâ & Donanım', description: 'Ölü stok, en çok satan ve sipariş tavsiyesi' },
  { key: 'aiSmartPricing', label: 'AI Akıllı Fiyat Önerisi', group: 'Yapay Zekâ & Donanım', description: 'Scraper piyasa fiyatı + maliyete göre öneri' },
  { key: 'anomalyDetection', label: 'Kasa Güvenlik Anomalisi & Kamera Eşleştirme', group: 'Yapay Zekâ & Donanım', description: 'Şüpheli iptal/indirim/çekmece açma + kamera karesi' },
  { key: 'onlineOrders', label: 'Online Sipariş Entegrasyonu (Yemeksepeti/Trendyol/Getir)', group: 'Yapay Zekâ & Donanım', description: 'Dış siparişleri POS ve stoka otomatik düşürme' },
  { key: 'whatsappOptIn', label: 'KVKK Onaylı WhatsApp Bildirimi', group: 'Yapay Zekâ & Donanım', description: 'İzin veren müşterilere fiş/hatırlatma mesajı' },
  { key: 'scaleAutoPluSync', label: 'Etiketli Terazi Otonom PLU Senkronu', group: 'Yapay Zekâ & Donanım', description: 'Fiyat değişince Ethernet teraziyi otomatik günceller' },
  { key: 'remoteSupport', label: 'Geliştirici Uzaktan Destek İzni', group: 'Esnaf Kolay Mod', description: 'Müşteri onayıyla tek kullanımlık destek oturum kodu' },
];

export function getDefaultFeatureFlagsForSector(sectorKey: string): Record<string, boolean> {
  const sec = getSectorDefinition(sectorKey);
  const flags: Record<string, boolean> = {};
  for (const item of SECTOR_FEATURE_TOGGLES) {
    flags[item.key] = true;
  }
  flags.scaleSupport = sec.hasScale;
  flags.scaleAutoPluSync = sec.hasScale || sec.hasPlu;
  flags.expiryAlerts = sec.hasExpiry;
  flags.productVariants = sec.hasVariants || ['clothing', 'shoes_bags', 'perfumery', 'cosmetics', 'electronics', 'phone_computer', 'furniture'].includes(sec.key);
  flags.onlineOrders = ['market', 'food_beverage', 'deli', 'butcher', 'greengrocer', 'pet_shop', 'gifts', 'pharmacy_otc'].includes(sec.key);
  return flags;
}

export function getActiveSectorsForProfile(
  primarySector?: string | null,
  secondarySectors: string[] = [],
  hybridMode?: boolean
): string[] {
  const primary = (primarySector || 'market').trim() || 'market';
  const useSecondary =
    hybridMode !== false && Array.isArray(secondarySectors) && secondarySectors.length > 0;
  if (!useSecondary) return [primary];
  return Array.from(new Set([primary, ...secondarySectors.filter((s) => Boolean(s && s.trim()))]));
}

export function isProductAllowedInSectors(
  product: { sectorKey?: string | null; sector_key?: string | null },
  activeSectors: string[]
): boolean {
  const allowed = new Set(activeSectors.length > 0 ? activeSectors : ['market']);
  const rawSector = (product.sectorKey ?? product.sector_key ?? '').toString().trim();
  const effectiveSector = rawSector || 'market';
  return allowed.has(effectiveSector);
}

export function filterProductsForSectors<
  T extends { sectorKey?: string | null; sector_key?: string | null }
>(
  products: T[],
  primarySector?: string | null,
  secondarySectors: string[] = [],
  hybridMode?: boolean
): T[] {
  const activeSectors = getActiveSectorsForProfile(primarySector, secondarySectors, hybridMode);
  return products.filter((p) => isProductAllowedInSectors(p, activeSectors));
}

export function getStarterProductsForSector(sectorKey: string = 'market'): Product[] {
  const sec = getSectorDefinition(sectorKey);
  return sec.starterCatalog.map((item) => ({
    id: item.id,
    sectorKey: sec.key,
    barcode: item.barcode,
    pluCode: item.pluCode,
    name: item.name,
    brand: item.brand,
    category: item.category,
    unit: item.unit,
    price: item.price,
    costPrice: item.costPrice,
    vatRate: item.vatRate,
    stock: item.stock,
    minStockAlert: item.minStockAlert,
    isWeighable: item.isWeighable,
    hasSerialImei: item.hasSerialImei,
    hasLotTracking: item.hasLotTracking,
    attributes: item.attributes || {},
    favorite: true,
    image: item.image,
  }));
}


