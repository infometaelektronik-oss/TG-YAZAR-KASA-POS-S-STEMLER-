import { Product, Sale, Cart, ZReport, PrinterConfig } from '../types/pos';
import {
  filterProductsForSectors,
  getStarterProductsForSector,
} from '../shared/sectorRegistry';
import {
  isLegacyStockCardHeader,
  detectCsvDelimiter,
  parseDelimitedLine,
  parseStockCardCsv,
  type ParsedStockCardStats,
} from '../shared/stockCardCsvParser';

const STORAGE_KEYS = {
  PRODUCTS: 'market_pos_products_v5',
  LEGACY_PRODUCTS_V4: 'market_pos_products_v4',
  SALES: 'market_pos_sales_v1',
  OFFLINE_QUEUE: 'tg_pos_offline_sales_queue_v1',
  HELD_CARTS: 'market_pos_held_carts_v1',
  Z_REPORTS: 'market_pos_z_reports_v1',
  PRINTER_CONFIG: 'market_pos_printer_v1',
  THEME: 'market_pos_theme_v1',
  CUSTOMERS: 'market_pos_customers_v1',
  CASH_MOVEMENTS: 'market_pos_cash_movements_v1',
};

export interface QueuedOfflineSale {
  idempotencyKey: string;
  queuedAt: number;
  payload: any;
  localSale: Sale;
}

export const INITIAL_CUSTOMERS = [
  {
    id: 'c-1',
    name: 'Ahmet Yılmaz',
    phone: '0532 111 22 33',
    address: 'Dumlupınar Mah. Barış Sok. No:4',
    balance: 345.0,
    creditLimit: 2500.0,
    loyaltyPoints: 120,
    notes: 'Komşu fırın sahibi, haftalık öder',
  },
  {
    id: 'c-2',
    name: 'Fatma Hanım (Öğretmen)',
    phone: '0542 222 33 44',
    address: 'Atatürk Cad. Güneş Apt. No:12 D:5',
    balance: 0.0,
    creditLimit: 1500.0,
    loyaltyPoints: 45,
    notes: 'Maaş günü öder',
  },
  {
    id: 'c-3',
    name: 'Mehmet Demir - Demir İnşaat',
    phone: '0555 444 55 66',
    address: 'Sanayi Sitesi B Blok No:8',
    balance: 850.0,
    creditLimit: 5000.0,
    loyaltyPoints: 230,
    notes: 'Şantiye alışverişleri',
  },
];

export const INITIAL_PRODUCTS: Product[] = [
  { id: 'p-ref-1', sectorKey: 'market', barcode: '8690000000011', name: 'Muhtelif Satış', category: 'BAKLİYAT', unit: 'piece', price: 1.0, costPrice: 0.5, vatRate: 10, stock: 40.0, minStockAlert: 5.0, isWeighable: false, favorite: true, image: '/assets/products/muhtelif.png' },
  { id: 'p-ref-2', sectorKey: 'market', barcode: '8690526010014', name: 'Ekmek', brand: 'Fırın', category: 'BAKLİYAT', unit: 'piece', price: 10.0, costPrice: 7.0, vatRate: 1, stock: 40.0, minStockAlert: 10.0, isWeighable: false, favorite: true, image: '/assets/products/ekmek.png' },
  { id: 'p-ref-3', sectorKey: 'market', barcode: '8695000000031', name: 'Tekli Yumurta', category: 'ŞARKÜTERİ', unit: 'piece', price: 5.0, costPrice: 3.5, vatRate: 1, stock: 5.0, minStockAlert: 2.0, isWeighable: false, favorite: true, image: '/assets/products/tekli_yumurta.png' },
  { id: 'p-ref-4', sectorKey: 'market', barcode: '8695000000048', name: 'Köy Yumurtası', category: 'ŞARKÜTERİ', unit: 'piece', price: 4.0, costPrice: 2.8, vatRate: 1, stock: 40.0, minStockAlert: 10.0, isWeighable: false, favorite: true, image: '/assets/products/koy_yumurtasi.png' },
  { id: 'p-ref-5', sectorKey: 'market', barcode: '8690526010052', name: 'RAMAZAN PİDESİ', category: 'BAKLİYAT', unit: 'piece', price: 15.0, costPrice: 10.0, vatRate: 1, stock: 15.0, minStockAlert: 5.0, isWeighable: false, favorite: true, image: '/assets/products/ramazan_pide.png' },
  { id: 'p-ref-6', sectorKey: 'market', barcode: '8692000000067', name: 'TEKLİ SAKIZ', category: 'MEYVE-2', unit: 'piece', price: 2.0, costPrice: 1.0, vatRate: 20, stock: 10.0, minStockAlert: 3.0, isWeighable: false, favorite: true, image: '/assets/products/tekli_sakiz.png' },
  { id: 'p-ref-7', sectorKey: 'market', barcode: '8695000000079', name: "6'LI KÖY YUMURTASI", category: 'ŞARKÜTERİ', unit: 'pack', price: 40.0, costPrice: 30.0, vatRate: 1, stock: 10.0, minStockAlert: 3.0, isWeighable: false, favorite: true, image: '/assets/products/koy_yumurta_6.png' },
  { id: 'p-ref-8', sectorKey: 'market', barcode: '8695000000086', name: "15'Lİ YUMURTA", category: 'ŞARKÜTERİ', unit: 'box', price: 50.0, costPrice: 38.0, vatRate: 1, stock: 10.0, minStockAlert: 3.0, isWeighable: false, favorite: true, image: '/assets/products/yumurta_15.png' },
  { id: 'p-ref-9', sectorKey: 'market', barcode: '8692000000098', name: 'KELOĞLAN', category: 'MEYVE-2', unit: 'piece', price: 1.0, costPrice: 0.6, vatRate: 10, stock: 8.0, minStockAlert: 3.0, isWeighable: false, favorite: true, image: '/assets/products/keloglan.png' },
  { id: 'p-ref-10', sectorKey: 'market', barcode: '8695000000104', name: "30'LU KÖY YUMURTASI", category: 'ŞARKÜTERİ', unit: 'box', price: 190.0, costPrice: 150.0, vatRate: 1, stock: 15.0, minStockAlert: 4.0, isWeighable: false, favorite: true, image: '/assets/products/yumurta_30.png' },
  { id: 'p-ref-11', sectorKey: 'market', barcode: '8697000000119', name: 'ÇAKMAK', category: 'TEMİZLİK', unit: 'piece', price: 10.0, costPrice: 5.0, vatRate: 20, stock: 10.0, minStockAlert: 3.0, isWeighable: false, favorite: true, image: '/assets/products/cakmak.png' },
  { id: 'p-ref-12', sectorKey: 'market', barcode: '8697000000126', name: 'PET BARDAK', category: 'TEMİZLİK', unit: 'piece', price: 1.0, costPrice: 0.4, vatRate: 20, stock: 8.0, minStockAlert: 3.0, isWeighable: false, favorite: true, image: '/assets/products/pet_bardak.png' },
  { id: 'p-ref-13', sectorKey: 'market', barcode: '8697000000133', name: 'KARTON BARDAK', category: 'TEMİZLİK', unit: 'piece', price: 2.0, costPrice: 1.0, vatRate: 20, stock: 20.0, minStockAlert: 5.0, isWeighable: false, favorite: true, image: '/assets/products/karton.png' },
  { id: 'p-ref-14', sectorKey: 'market', barcode: '8690555000142', name: 'KÜÇÜK SU (0.5L)', brand: 'Aqua Pura', category: 'TEMİZLİK', unit: 'piece', price: 5.0, costPrice: 2.5, vatRate: 10, stock: 10.0, minStockAlert: 4.0, isWeighable: false, favorite: true, image: '/assets/products/kucuk_su.png' },
  { id: 'p-ref-15', sectorKey: 'market', barcode: '8699000000155', name: 'ASPİRİN', category: 'TEMİZLİK', unit: 'pack', price: 10.0, costPrice: 6.0, vatRate: 10, stock: 10.0, minStockAlert: 3.0, isWeighable: false, favorite: true, image: '/assets/products/aspirin.png' },
  { id: 'p-ref-16', sectorKey: 'market', barcode: '8699000000162', name: 'TYLOL-HOT', category: 'TEMİZLİK', unit: 'pack', price: 20.0, costPrice: 13.0, vatRate: 10, stock: 7.0, minStockAlert: 2.0, isWeighable: false, favorite: true, image: '/assets/products/tylol_hot.png' },
  { id: 'p-ref-17', sectorKey: 'market', barcode: '8699000000179', name: 'GRİPİN', category: 'TEMİZLİK', unit: 'pack', price: 35.0, costPrice: 24.0, vatRate: 10, stock: -7.0, minStockAlert: 1.0, isWeighable: false, favorite: true, image: '/assets/products/gripin.png' },
  { id: 'p-ref-18', sectorKey: 'market', barcode: '8698000000186', name: 'PLASTİK TOP', category: 'MEYVE-2', unit: 'piece', price: 50.0, costPrice: 30.0, vatRate: 20, stock: 3.0, minStockAlert: 2.0, isWeighable: false, favorite: true, image: '/assets/products/plastik_top.png' },
  // Manav & Terazi Ürünleri (Gerçek Şeffaf PNG Görselleriyle)
  { id: 'p-101', sectorKey: 'market', pluCode: '101', barcode: '2700101000000', name: 'Domates Salkım', category: 'SEBZE', unit: 'kg', price: 44.5, costPrice: 28.0, vatRate: 1, stock: 85.5, minStockAlert: 20.0, isWeighable: true, favorite: true, image: '/assets/products/domates_salkim.png' },
  { id: 'p-102', sectorKey: 'market', pluCode: '102', barcode: '2700102000000', name: 'Salatalık Çengelköy', category: 'SEBZE', unit: 'kg', price: 36.0, costPrice: 22.0, vatRate: 1, stock: 62.0, minStockAlert: 15.0, isWeighable: true, favorite: true, image: '/assets/products/salatalik.png' },
  { id: 'p-103', sectorKey: 'market', pluCode: '103', barcode: '2700103000000', name: 'Patates Sarıkız', category: 'SEBZE', unit: 'kg', price: 21.5, costPrice: 14.0, vatRate: 1, stock: 140.0, minStockAlert: 30.0, isWeighable: true, favorite: true, image: '/assets/products/patates.png' },
  { id: 'p-104', sectorKey: 'market', pluCode: '104', barcode: '2700104000000', name: 'Kuru Soğan', category: 'SEBZE', unit: 'kg', price: 18.0, costPrice: 11.0, vatRate: 1, stock: 95.0, minStockAlert: 25.0, isWeighable: true, favorite: true, image: '/assets/products/kuru_sogan.png' },
  { id: 'p-105', sectorKey: 'market', pluCode: '105', barcode: '2700105000000', name: 'Elma Starking', category: 'MEYVE', unit: 'kg', price: 42.0, costPrice: 26.0, vatRate: 1, stock: 75.0, minStockAlert: 15.0, isWeighable: true, favorite: true, image: '/assets/products/elma_starking.png' },
  { id: 'p-106', sectorKey: 'market', pluCode: '106', barcode: '2700106000000', name: 'Muz İthal', category: 'MEYVE', unit: 'kg', price: 88.0, costPrice: 62.0, vatRate: 1, stock: 45.0, minStockAlert: 10.0, isWeighable: true, favorite: true, image: '/assets/products/muz_ithal.png' },
  { id: 'p-107', sectorKey: 'market', pluCode: '107', barcode: '2700107000000', name: 'Portakal Sıkmalık', category: 'MEYVE', unit: 'kg', price: 29.5, costPrice: 18.0, vatRate: 1, stock: 90.0, minStockAlert: 20.0, isWeighable: true, favorite: true, image: '/assets/products/portakal.png' },
  { id: 'p-108', sectorKey: 'market', pluCode: '108', barcode: '2700108000000', name: 'Limon Lamas', category: 'MEYVE', unit: 'kg', price: 38.0, costPrice: 24.0, vatRate: 1, stock: 35.0, minStockAlert: 10.0, isWeighable: true, favorite: true, image: '/assets/products/limon.png' },
  { id: 'p-109', sectorKey: 'market', pluCode: '109', barcode: '2700109000000', name: 'Biber Çarliston', category: 'SEBZE', unit: 'kg', price: 52.0, costPrice: 34.0, vatRate: 1, stock: 12.0, minStockAlert: 15.0, isWeighable: true, favorite: true, image: '/assets/products/biber_carliston.png' },
  { id: 'p-110', sectorKey: 'market', pluCode: '110', barcode: '2700110000000', name: 'Ceviz İçi Kelebek', category: 'MEYVE-2', unit: 'kg', price: 430.0, costPrice: 310.0, vatRate: 1, stock: 22.0, minStockAlert: 5.0, isWeighable: true, favorite: true, image: '/assets/products/ceviz_ici.png' },
  { id: 'p-111', sectorKey: 'market', pluCode: '111', barcode: '2700111000000', name: 'Kavrulmuş Fındık', category: 'MEYVE-2', unit: 'kg', price: 480.0, costPrice: 350.0, vatRate: 1, stock: 18.0, minStockAlert: 5.0, isWeighable: true, favorite: true, image: '/assets/products/findik.png' },
  // Barkodlu Paket Ürünler
  { id: 'p-201', sectorKey: 'market', barcode: '8690504011231', name: 'Günlük Süt 1 Litre', brand: 'Pınar', category: 'ŞARKÜTERİ', unit: 'piece', price: 36.5, costPrice: 26.0, vatRate: 1, stock: 48, minStockAlert: 10, expiryDate: '2026-10-27', isWeighable: false, favorite: true, image: '/assets/products/gunluk_sut.png' },
  { id: 'p-202', sectorKey: 'market', barcode: '8690526010021', name: 'Köy Ekmeği Taş Fırın', category: 'YEŞİLLİK', unit: 'piece', price: 15.0, costPrice: 9.0, vatRate: 1, stock: 80, minStockAlert: 15, expiryDate: '2026-10-24', isWeighable: false, favorite: true, image: '/assets/products/koy_ekmegi.png' },
  { id: 'p-203', sectorKey: 'market', barcode: '8690637012345', name: 'Tam Yağlı Beyaz Peynir 500g', category: 'ŞARKÜTERİ', unit: 'pack', price: 145.0, costPrice: 105.0, vatRate: 1, stock: 24, minStockAlert: 8, expiryDate: '2026-12-15', isWeighable: false, favorite: true, image: '/assets/products/beyaz_peynir.png' },
  { id: 'p-204', sectorKey: 'market', barcode: '8690789012345', name: 'Gemlik Siyah Zeytin 500g', category: 'ŞARKÜTERİ', unit: 'pack', price: 125.0, costPrice: 85.0, vatRate: 1, stock: 35, minStockAlert: 10, expiryDate: '2027-02-10', isWeighable: false, favorite: false, image: '/assets/products/siyah_zeytin.png' },
  { id: 'p-205', sectorKey: 'market', barcode: '8691000012345', name: 'Rize Turist Çayı 1000g', brand: 'Çaykur', category: 'BAKLİYAT', unit: 'pack', price: 175.0, costPrice: 130.0, vatRate: 10, stock: 50, minStockAlert: 12, expiryDate: '2027-06-30', isWeighable: false, favorite: true, image: '/assets/products/rize_cay.png' },
  { id: 'p-206', sectorKey: 'market', barcode: '8694000012345', name: 'Soğuk Sıkım Zeytinyağı 1L', category: 'BAKLİYAT', unit: 'liter', price: 320.0, costPrice: 235.0, vatRate: 10, stock: 18, minStockAlert: 6, expiryDate: '2027-08-15', isWeighable: false, favorite: true, image: '/assets/products/zeytinyagi_1l.png' },
  { id: 'p-207', sectorKey: 'market', barcode: '8693000012345', name: 'Burgu Makarna 500g', category: 'BAKLİYAT', unit: 'pack', price: 19.5, costPrice: 13.0, vatRate: 1, stock: 110, minStockAlert: 25, expiryDate: '2027-04-10', isWeighable: false, favorite: false, image: '/assets/products/burgu_makarna.png' },
  { id: 'p-208', sectorKey: 'market', barcode: '8690555012345', name: 'Doğal Kaynak Suyu 5L', category: 'TEMİZLİK', unit: 'piece', price: 24.0, costPrice: 14.5, vatRate: 10, stock: 6, minStockAlert: 15, isWeighable: false, favorite: true, image: '/assets/products/kaynak_su_5l.png' },
  { id: 'p-209', sectorKey: 'market', barcode: '8692000012345', name: 'Fındıklı Çikolata Gofret 35g', category: 'MEYVE-2', unit: 'piece', price: 14.0, costPrice: 8.5, vatRate: 20, stock: 120, minStockAlert: 20, expiryDate: '2026-10-25', isWeighable: false, favorite: false, image: '/assets/products/cikolata_gofret.png' },
  { id: 'p-210', sectorKey: 'market', barcode: '8695000012345', name: "Organik Yumurta 10'lu", category: 'ŞARKÜTERİ', unit: 'box', price: 68.0, costPrice: 48.0, vatRate: 1, stock: 40, minStockAlert: 10, expiryDate: '2026-11-05', isWeighable: false, favorite: true, image: '/assets/products/organik_yumurta_10.png' },
  { id: 'p-211', sectorKey: 'market', pluCode: '112', barcode: '2700112000000', name: 'Maydanoz Demet', category: 'YEŞİLLİK', unit: 'piece', price: 12.5, costPrice: 6.5, vatRate: 1, stock: 45, minStockAlert: 10, isWeighable: false, favorite: true, image: '/assets/products/maydanoz.png' },
  { id: 'p-212', sectorKey: 'market', pluCode: '113', barcode: '2700113000000', name: 'Kıvırcık Marul', category: 'YEŞİLLİK', unit: 'piece', price: 28.0, costPrice: 16.0, vatRate: 1, stock: 30, minStockAlert: 8, isWeighable: false, favorite: true, image: '/assets/products/kivircik_marul.png' },
  { id: 'p-213', sectorKey: 'market', barcode: '8696000012345', name: 'Kırmızı Mercimek 1kg', category: 'BAKLİYAT', unit: 'pack', price: 54.0, costPrice: 39.0, vatRate: 1, stock: 60, minStockAlert: 15, isWeighable: false, favorite: true, image: '/assets/products/kirmizi_mercimek.png' },
  { id: 'p-214', sectorKey: 'market', barcode: '8696000012346', name: 'Osmancık Pirinç 1kg', category: 'BAKLİYAT', unit: 'pack', price: 69.0, costPrice: 51.0, vatRate: 1, stock: 42, minStockAlert: 10, isWeighable: false, favorite: true, image: '/assets/products/osmancik_pirinc.png' },
  { id: 'p-215', sectorKey: 'market', barcode: '8697000012345', name: 'Bulaşık Deterjanı 750ml', brand: 'Fairy', category: 'TEMİZLİK', unit: 'piece', price: 64.5, costPrice: 44.0, vatRate: 20, stock: 28, minStockAlert: 8, isWeighable: false, favorite: true, image: '/assets/products/bulasik_deterjani.png' },
  { id: 'p-216', sectorKey: 'market', barcode: '8697000012346', name: "Kağıt Havlu 6'lı", category: 'TEMİZLİK', unit: 'pack', price: 115.0, costPrice: 82.0, vatRate: 20, stock: 24, minStockAlert: 6, isWeighable: false, favorite: true, image: '/assets/products/kagit_havlu_6.png' },
];

const INITIAL_PRODUCT_IMAGE_BY_ID = new Map<string, string>(
  INITIAL_PRODUCTS.filter((p) => Boolean(p.image)).map((p) => [p.id, p.image!])
);

export function normalizeProductAssetImages(list: Product[]): Product[] {
  return list.map((p) => {
    let img = p.image;
    if (img && img.startsWith('/assets/products/') && (img.endsWith('.svg') || img.endsWith('.jpg'))) {
      img = img.replace(/\.(svg|jpg)$/, '.png');
    }
    if (!img && INITIAL_PRODUCT_IMAGE_BY_ID.has(p.id)) {
      img = INITIAL_PRODUCT_IMAGE_BY_ID.get(p.id);
    }
    return { ...p, image: img };
  });
}

export const DEFAULT_PRINTER_CONFIG: PrinterConfig = {
  paperWidth: 80,
  storeName: 'TG POS PERAKENDE MERKEZİ',
  storeAddress: 'Atatürk Cad. No:45/A Kadıköy, İstanbul',
  taxNumber: '9876543210',
  phone: '0216 444 02 02',
  headerMessage: 'AKILLI POS & SEKTÖREL OTOMASYON',
  footerMessage: 'BİZİ TERCİH ETTİĞİNİZ İÇİN TEŞEKKÜR EDERİZ!',
  autoPrintOnSale: true,
  openDrawerOnSale: true,
  printVatDetails: true,
};

class StorageService {
  getProducts(sectorKey?: string): Product[] {
    try {
      const dataV5 = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
      if (dataV5) {
        const parsed: Product[] = JSON.parse(dataV5);
        const normalized = normalizeProductAssetImages(parsed);
        return sectorKey ? filterProductsForSectors(normalized, sectorKey) : normalized;
      }
      const legacyV4 = localStorage.getItem(STORAGE_KEYS.LEGACY_PRODUCTS_V4);
      if (legacyV4) {
        const migrated = normalizeProductAssetImages(JSON.parse(legacyV4));
        this.saveProducts(migrated);
        return sectorKey ? filterProductsForSectors(migrated, sectorKey) : migrated;
      }
    } catch {
      // fallback
    }
    const starter =
      sectorKey && sectorKey !== 'market'
        ? getStarterProductsForSector(sectorKey)
        : INITIAL_PRODUCTS;
    this.saveProducts(starter);
    return starter;
  }

  saveProducts(products: Product[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(normalizeProductAssetImages(products)));
    } catch {
      // ignore
    }
  }

  addProduct(product: Product): Product[] {
    const list = this.getProducts();
    const updated = [product, ...list];
    this.saveProducts(updated);
    return updated;
  }

  updateProduct(product: Product): Product[] {
    const list = this.getProducts();
    const updated = list.map((p) => (p.id === product.id ? product : p));
    this.saveProducts(updated);
    return updated;
  }

  deleteProduct(productId: string): Product[] {
    const list = this.getProducts();
    const updated = list.filter((p) => p.id !== productId);
    this.saveProducts(updated);
    return updated;
  }

  deductStock(items: { productId: string; quantity: number }[]): Product[] {
    const list = this.getProducts();
    const map = new Map(items.map((i) => [i.productId, i.quantity]));
    const updated = list.map((p) => {
      const soldQty = map.get(p.id);
      if (soldQty) {
        return {
          ...p,
          stock: Math.max(0, Number((p.stock - soldQty).toFixed(3))),
        };
      }
      return p;
    });
    this.saveProducts(updated);
    return updated;
  }

  // Sales Receipts
  getSales(): Sale[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.SALES);
      if (data) return JSON.parse(data);
    } catch {
      // ignore
    }
    return [];
  }

  saveSale(sale: Sale): Sale[] {
    const list = this.getSales().filter((s) => s.id !== sale.id);
    const updated = [sale, ...list];
    try {
      localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(updated.slice(0, 500)));
    } catch {
      // ignore
    }
    return updated;
  }

  replaceSales(sales: Sale[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.SALES, JSON.stringify(sales.slice(0, 500)));
    } catch {
      // ignore
    }
  }

  // Offline Sale Sync Queue
  getPendingOfflineSales(): QueuedOfflineSale[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.OFFLINE_QUEUE);
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return [];
  }

  queueOfflineSale(entry: QueuedOfflineSale): QueuedOfflineSale[] {
    const list = this.getPendingOfflineSales().filter((e) => e.idempotencyKey !== entry.idempotencyKey);
    const next = [...list, entry];
    try {
      localStorage.setItem(STORAGE_KEYS.OFFLINE_QUEUE, JSON.stringify(next));
    } catch {
      // ignore
    }
    return next;
  }

  clearSyncedOfflineSales(syncedKeys: string[]): QueuedOfflineSale[] {
    const set = new Set(syncedKeys);
    const remaining = this.getPendingOfflineSales().filter((e) => !set.has(e.idempotencyKey));
    try {
      localStorage.setItem(STORAGE_KEYS.OFFLINE_QUEUE, JSON.stringify(remaining));
    } catch {
      // ignore
    }
    return remaining;
  }

  // Held Carts
  getHeldCarts(): Cart[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.HELD_CARTS);
      if (data) return JSON.parse(data);
    } catch {
      // ignore
    }
    return [];
  }

  saveHeldCarts(carts: Cart[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.HELD_CARTS, JSON.stringify(carts));
    } catch {
      // ignore
    }
  }

  // Z-Reports
  getZReports(): ZReport[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.Z_REPORTS);
      if (data) return JSON.parse(data);
    } catch {
      // ignore
    }
    return [];
  }

  saveZReport(report: ZReport): ZReport[] {
    const list = this.getZReports().filter((r) => r.id !== report.id);
    const updated = [report, ...list];
    try {
      localStorage.setItem(STORAGE_KEYS.Z_REPORTS, JSON.stringify(updated));
    } catch {
      // ignore
    }
    return updated;
  }

  // Printer Config
  getPrinterConfig(): PrinterConfig {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.PRINTER_CONFIG);
      if (data) return JSON.parse(data);
    } catch {
      // ignore
    }
    return DEFAULT_PRINTER_CONFIG;
  }

  savePrinterConfig(config: PrinterConfig): void {
    try {
      localStorage.setItem(STORAGE_KEYS.PRINTER_CONFIG, JSON.stringify(config));
    } catch {
      // ignore
    }
  }

  // Theme
  getTheme(): 'dark' | 'light' | 'navy' {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.THEME);
      if (data === 'light' || data === 'navy' || data === 'dark') return data;
    } catch {
      // ignore
    }
    return 'dark';
  }

  saveTheme(theme: 'dark' | 'light' | 'navy'): void {
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, theme);
    } catch {
      // ignore
    }
  }

  // CSV Export & Import
  exportProductsToCSV(customProducts?: Product[]): string {
    const safeCsvCell = (val: unknown): string => {
      let s = String(val ?? '').replace(/\r?\n/g, ' ');
      if (/^[=+\-@\t\r]/.test(s)) {
        s = `'${s}`;
      }
      if (s.includes(',') || s.includes('"') || s.includes("'")) {
        return `"${s.replace(/"/g, '""')}"`;
      }
      return s;
    };
    const products = customProducts ?? this.getProducts();
    const headers = [
      'id',
      'barcode',
      'pluCode',
      'name',
      'category',
      'unit',
      'price',
      'costPrice',
      'vatRate',
      'stock',
      'minStockAlert',
      'expiryDate',
      'isWeighable',
    ];
    const rows = products.map((p) => [
      safeCsvCell(p.id),
      safeCsvCell(p.barcode),
      safeCsvCell(p.pluCode || ''),
      safeCsvCell(p.name),
      safeCsvCell(p.category),
      safeCsvCell(p.unit),
      p.price,
      p.costPrice,
      p.vatRate,
      p.stock,
      p.minStockAlert,
      safeCsvCell(p.expiryDate || ''),
      p.isWeighable ? '1' : '0',
    ]);
    return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  }

  importProductsFromCSV(
    csvText: string,
    defaultSectorKey?: string,
    encoding: 'utf-8' | 'windows-1254' = 'utf-8'
  ): {
    success: boolean;
    count: number;
    importedProducts?: Product[];
    stats?: ParsedStockCardStats;
    error?: string;
  } {
    try {
      const clean = csvText.replace(/^\uFEFF/, '');
      const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) {
        return { success: false, count: 0, error: 'Dosya boş veya geçersiz format.' };
      }

      const delim = detectCsvDelimiter(lines[0]);
      const headers = parseDelimitedLine(lines[0], delim);
      const useStockCardParser =
        isLegacyStockCardHeader(headers) || delim === '\t' || delim === ';';

      let importedProducts: Product[] = [];
      let stats: ParsedStockCardStats | undefined;

      if (useStockCardParser) {
        const parsed = parseStockCardCsv(clean, defaultSectorKey || 'market', encoding);
        importedProducts = parsed.products;
        stats = parsed.stats;
      } else {
        for (let i = 1; i < lines.length; i++) {
          const parts = parseDelimitedLine(lines[i], ',');
          if (parts.length >= 7) {
            const barcode = parts[1]?.trim() || '';
            const name = parts[3]?.replace(/^"|"$/g, '').trim() || 'Ürün';
            const price = parseFloat(parts[6]) || 0;
            const parsedStock = parseFloat(parts[9]);
            const parsedMinAlert = parseFloat(parts[10]);
            importedProducts.push({
              id: parts[0]?.trim() || `p-imp-${Date.now()}-${i}`,
              sectorKey: defaultSectorKey || 'market',
              barcode,
              pluCode: parts[2]?.trim() || undefined,
              name,
              category: parts[4]?.trim() || 'KARMA',
              unit: (parts[5]?.trim() as any) || 'piece',
              price,
              costPrice: parseFloat(parts[7]) || price * 0.7,
              vatRate: (parseInt(parts[8], 10) as any) || 10,
              stock: Number.isFinite(parsedStock) ? parsedStock : 10,
              minStockAlert: Number.isFinite(parsedMinAlert) ? parsedMinAlert : 5,
              expiryDate: parts[11]?.trim() || undefined,
              isWeighable: parts[12]?.trim() === '1' || parts[12]?.toLowerCase() === 'true',
              favorite: true,
            });
          }
        }
      }

      if (importedProducts.length > 0) {
        const current = this.getProducts();
        const byId = new Map<string, Product>(current.map((p) => [p.id, p]));
        for (const imp of importedProducts) {
          byId.set(imp.id, imp);
        }
        this.saveProducts(Array.from(byId.values()));
        return { success: true, count: importedProducts.length, importedProducts, stats };
      }
      return { success: false, count: 0, error: 'Geçerli ürün satırı bulunamadı.' };
    } catch (err: any) {
      return { success: false, count: 0, error: err?.message || 'İçe aktarma hatası.' };
    }
  }

  // Customers & Accounts
  getCustomers(): any[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CUSTOMERS);
      if (data) return JSON.parse(data);
    } catch {
      // ignore
    }
    this.saveCustomers(INITIAL_CUSTOMERS);
    return INITIAL_CUSTOMERS;
  }

  saveCustomers(customers: any[]): void {
    try {
      localStorage.setItem(STORAGE_KEYS.CUSTOMERS, JSON.stringify(customers));
    } catch {
      // ignore
    }
  }

  addCustomerBalance(customerId: string, amount: number): void {
    const list = this.getCustomers();
    const updated = list.map((c) => (c.id === customerId ? { ...c, balance: Number((c.balance + amount).toFixed(2)) } : c));
    this.saveCustomers(updated);
  }

  // Cash Movements
  getCashMovements(): any[] {
    try {
      const data = localStorage.getItem(STORAGE_KEYS.CASH_MOVEMENTS);
      if (data) return JSON.parse(data);
    } catch {
      // ignore
    }
    return [];
  }

  saveCashMovement(movement: any): any[] {
    const list = this.getCashMovements();
    const updated = [movement, ...list];
    try {
      localStorage.setItem(STORAGE_KEYS.CASH_MOVEMENTS, JSON.stringify(updated.slice(0, 300)));
    } catch {
      // ignore
    }
    return updated;
  }
}

export const storageService = new StorageService();
