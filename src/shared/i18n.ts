export type AppLang = 'tr' | 'en';

const LANG_STORAGE_KEY = 'tg_pos_app_lang_v1';

export function getStoredLang(): AppLang {
  try {
    if (typeof localStorage !== 'undefined') {
      const val = localStorage.getItem(LANG_STORAGE_KEY);
      if (val === 'en' || val === 'tr') return val;
    }
  } catch {
    // ignore
  }
  return 'tr';
}

export function setStoredLang(lang: AppLang): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    }
  } catch {
    // ignore
  }
}

export const TRANSLATIONS = {
  tr: {
    sale_screen: 'Satış Ekranı',
    search_placeholder: 'Barkod okut veya ürün ara...',
    find_btn: 'BUL',
    camera_scan: 'Kamera Barkod',
    voice_ai_btn: 'Sesli Yapay Zeka',
    voice_placeholder: 'Örn: iki sandviç ekmeği, bir 200 gramlık ekmek, üç çay hesapla',
    voice_calc_btn: 'Hesapla',
    pay_cash: 'NAKİT ÖDE',
    pay_card: 'KART ÖDE',
    pay_credit: 'VERESİYE',
    add_product: 'Ürün Ekle',
    stock_products: 'Stok / Ürünler',
    reports: 'Raporlar',
    hardware: 'Donanım',
    settings: 'Ayarlar',
    easy_mode: 'Esnaf Kolay Modu',
    easy_mode_desc: 'Büyük hızlı satış, nakit/kart ve sesli hesap butonları',
    language_label: 'Arayüz Dili / Language',
    unknown_barcode_title: 'Barkod stokta bulunamadı',
    add_with_barcode_btn: 'Ürün Ekle (Barkod Dolu)',
    digital_receipt_qr: 'QR Dijital Fiş',
    total: 'TOPLAM',
    items: 'Kalem',
  },
  en: {
    sale_screen: 'Checkout POS',
    search_placeholder: 'Scan barcode or search product...',
    find_btn: 'FIND',
    camera_scan: 'Camera Scan',
    voice_ai_btn: 'Voice AI',
    voice_placeholder: 'e.g. two sandwich rolls, one 200g bread, three teas',
    voice_calc_btn: 'Calculate',
    pay_cash: 'PAY CASH',
    pay_card: 'PAY CARD',
    pay_credit: 'STORE CREDIT',
    add_product: 'Add Product',
    stock_products: 'Inventory',
    reports: 'Reports',
    hardware: 'Hardware',
    settings: 'Settings',
    easy_mode: 'Easy Cashier Mode',
    easy_mode_desc: 'Extra-large quick-tap payment, scan and voice buttons',
    language_label: 'Interface Language / Dil',
    unknown_barcode_title: 'Barcode not found in inventory',
    add_with_barcode_btn: 'Add Product (Prefilled Barcode)',
    digital_receipt_qr: 'QR Digital Receipt',
    total: 'TOTAL',
    items: 'Items',
  },
} as const;

export type TranslationKey = keyof typeof TRANSLATIONS.tr;

export function translate(lang: AppLang, key: TranslationKey): string {
  return TRANSLATIONS[lang]?.[key] ?? TRANSLATIONS.tr[key];
}
