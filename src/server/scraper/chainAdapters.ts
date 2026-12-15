import type { ScrapedRawProduct } from './types.ts';

export type SupermarketChainKey = 'bim' | 'sok' | 'file' | 'a101';

export interface ChainAdapterDescriptor {
  chainKey: SupermarketChainKey;
  displayName: string;
  domain: string;
  adapterUrl: string;
  door: 'chain_market';
  supportedFormats: ('schema_html' | 'json_feed' | 'rest_json')[];
  rulesSummary: string;
}

export const DOOR1_SUPERMARKET_CHAINS: ChainAdapterDescriptor[] = [
  {
    chainKey: 'bim',
    displayName: 'BİM Aktüel & Mağaza Kataloğu',
    domain: 'bim.com.tr',
    adapterUrl: 'https://feeds.local-catalog/chains/bim.json',
    door: 'chain_market',
    supportedFormats: ['schema_html', 'json_feed'],
    rulesSummary: 'Ana raf fiyatı ayrımı, birim fiyat (/kg, /100g) eleme, aktüel tarih etiketi doğrulama',
  },
  {
    chainKey: 'sok',
    displayName: 'ŞOK Marketler (Cepte ŞOK) Adaptörü',
    domain: 'sokmarket.com.tr',
    adapterUrl: 'https://feeds.local-catalog/chains/sok.json',
    door: 'chain_market',
    supportedFormats: ['schema_html', 'json_feed'],
    rulesSummary: '25 TL ve üzeri kasa arkası kampanya fiyatını normal web fiyatından ayırma',
  },
  {
    chainKey: 'file',
    displayName: 'File Market (Harras / Daymore) Adaptörü',
    domain: 'file.com.tr',
    adapterUrl: 'https://feeds.local-catalog/chains/file.json',
    door: 'chain_market',
    supportedFormats: ['schema_html', 'json_feed'],
    rulesSummary: 'Özel marka gramaj normalizasyonu ve kilogram birim fiyat koruması',
  },
  {
    chainKey: 'a101',
    displayName: 'A101 Ekstra & Kapıda Adaptörü',
    domain: 'a101.com.tr',
    adapterUrl: 'https://feeds.local-catalog/chains/a101.json',
    door: 'chain_market',
    supportedFormats: ['schema_html', 'rest_json', 'json_feed'],
    rulesSummary: 'A101 Hadi / Aldın Aldın indirim fiyatlarını liste fiyatından ayrı tutma',
  },
];

/**
 * Removes unit comparison price strings like "215,00 TL/kg", "4,50 TL/100g", "18 TL / L"
 * so they never contaminate product shelf price extraction.
 */
export function stripUnitPriceStrings(rawText: string): string {
  return String(rawText || '')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:tl|₺)?\s*\/\s*(?:kg|gr|g|100\s*g|100\s*ml|lt|l|adet|birim)\b/gi, ' ')
    .replace(/\bbirim\s+fiyat[iı]?\s*:?\s*\d+(?:[.,]\d+)?\s*(?:tl|₺)?/gi, ' ')
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:tl|₺)\s+ve\s+[üu]zeri\b/gi, ' ');
}

export function extractSanitizedPriceFromText(rawText: string): {
  shelfPrice: number | null;
  unitPrice: number | null;
} {
  const raw = String(rawText || '');
  const unitMatch = raw.match(/(\d+(?:[.,]\d+)?)\s*(?:tl|₺)?\s*\/\s*(?:kg|gr|g|100\s*g|100\s*ml|lt|l|adet)/i);
  const unitPrice = unitMatch ? parseFloat(unitMatch[1].replace(',', '.')) : null;

  const cleaned = stripUnitPriceStrings(raw)
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:kg|gr|g|mg|ml|cl|lt|l|adet|li|lu)\b/gi, ' ');
  const shelfMatch = cleaned.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:tl|₺)/i) || cleaned.match(/\b(\d+(?:[.,]\d{1,2})?)\b/);
  const shelfPrice = shelfMatch ? parseFloat(shelfMatch[1].replace(',', '.')) : null;

  return {
    shelfPrice: shelfPrice && Number.isFinite(shelfPrice) && shelfPrice > 0 ? Number(shelfPrice.toFixed(2)) : null,
    unitPrice: unitPrice && Number.isFinite(unitPrice) && unitPrice > 0 ? Number(unitPrice.toFixed(2)) : null,
  };
}

export const CHAIN_BUILTIN_CATALOGS: Record<SupermarketChainKey, ScrapedRawProduct[]> = {
  bim: [
    {
      sourceProductId: 'BIM-101',
      sourceUrl: 'https://feeds.local-catalog/chains/bim.json#BIM-101',
      title: 'Dost Tam Yağlı Süt 1 L',
      brand: 'Dost',
      barcode: '8690565001011',
      categoryHint: 'ŞARKÜTERİ',
      weightText: '1 L',
      webPrice: 34.5,
      competitorPrice: 34.5,
      listPrice: 36.5,
      vatRate: 1,
      inStock: true,
      sourceName: 'BİM Mağaza Kataloğu',
    },
    {
      sourceProductId: 'BIM-102',
      sourceUrl: 'https://feeds.local-catalog/chains/bim.json#BIM-102',
      title: 'Efsane Osmancık Pirinç 2.5 kg',
      brand: 'Efsane',
      barcode: '8696000012346',
      categoryHint: 'BAKLİYAT',
      weightText: '2.5 kg',
      webPrice: 139.0,
      competitorPrice: 139.0,
      unitMeasurePrice: 55.6,
      vatRate: 1,
      inStock: true,
      sourceName: 'BİM Mağaza Kataloğu',
    },
  ],
  sok: [
    {
      sourceProductId: 'SOK-201',
      sourceUrl: 'https://feeds.local-catalog/chains/sok.json#SOK-201',
      title: 'Mis Tam Yağlı Beyaz Peynir 500 g',
      brand: 'Mis',
      barcode: '8690637012345',
      categoryHint: 'ŞARKÜTERİ',
      weightText: '500 g',
      listPrice: 149.0,
      webPrice: 149.0,
      competitorPrice: 149.0,
      campaignPrice: 129.0,
      unitMeasurePrice: 298.0,
      vatRate: 1,
      inStock: true,
      sourceName: 'ŞOK Marketler',
    },
    {
      sourceProductId: 'SOK-202',
      sourceUrl: 'https://feeds.local-catalog/chains/sok.json#SOK-202',
      title: 'Mintax Bulaşık Deterjanı Limon 750 ml',
      brand: 'Mintax',
      barcode: '8697000012342',
      categoryHint: 'TEMİZLİK',
      weightText: '750 ml',
      webPrice: 54.9,
      competitorPrice: 54.9,
      vatRate: 20,
      inStock: true,
      sourceName: 'ŞOK Marketler',
    },
  ],
  file: [
    {
      sourceProductId: 'FILE-301',
      sourceUrl: 'https://feeds.local-catalog/chains/file.json#FILE-301',
      title: 'Harras Sızma Zeytinyağı 1 L',
      brand: 'Harras',
      barcode: '8694000012345',
      categoryHint: 'BAKLİYAT',
      weightText: '1 L',
      listPrice: 329.0,
      webPrice: 319.0,
      competitorPrice: 319.0,
      unitMeasurePrice: 319.0,
      vatRate: 10,
      inStock: true,
      sourceName: 'File Market',
    },
    {
      sourceProductId: 'FILE-302',
      sourceUrl: 'https://feeds.local-catalog/chains/file.json#FILE-302',
      title: 'Harras Kırmızı Mercimek 1 kg',
      brand: 'Harras',
      barcode: '8696000012345',
      categoryHint: 'BAKLİYAT',
      weightText: '1 kg',
      webPrice: 52.5,
      competitorPrice: 52.5,
      vatRate: 1,
      inStock: true,
      sourceName: 'File Market',
    },
  ],
  a101: [
    {
      sourceProductId: 'A101-401',
      sourceUrl: 'https://feeds.local-catalog/chains/a101.json#A101-401',
      title: 'Çaykur Rize Turist Çayı 1000 g',
      brand: 'Çaykur',
      barcode: '8691000012340',
      categoryHint: 'BAKLİYAT',
      weightText: '1000 g',
      listPrice: 185.0,
      webPrice: 174.5,
      competitorPrice: 174.5,
      discountedPrice: 165.0,
      campaignPrice: 159.0,
      vatRate: 10,
      inStock: true,
      sourceName: 'A101 Kapıda',
    },
    {
      sourceProductId: 'A101-402',
      sourceUrl: 'https://feeds.local-catalog/chains/a101.json#A101-402',
      title: 'Birşah Yarım Yağlı Süt 1 L',
      brand: 'Birşah',
      barcode: '8690565001028',
      categoryHint: 'ŞARKÜTERİ',
      weightText: '1 L',
      webPrice: 33.9,
      competitorPrice: 33.9,
      vatRate: 1,
      inStock: true,
      sourceName: 'A101 Kapıda',
    },
  ],
};

export function getChainCatalogForUrl(pathname: string): ScrapedRawProduct[] | null {
  const m = pathname.match(/\/chains\/(bim|sok|file|a101)\.json$/i);
  if (!m) return null;
  const key = m[1].toLowerCase() as SupermarketChainKey;
  return CHAIN_BUILTIN_CATALOGS[key] || null;
}

function stripHtmlTags(s: string): string {
  return String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

function parseBimCardBlocks(html: string, baseUrl: string): ScrapedRawProduct[] {
  const out: ScrapedRawProduct[] = [];
  const blockRx = /<div[^>]*class=["'][^"']*(?:product|urun-kart)[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*(?=<div[^>]*class=["'][^"']*(?:product|urun-kart)|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRx.exec(html)) !== null) {
    const chunk = m[1];
    const titleMatch = chunk.match(/<(?:h2|h3|a|div)[^>]*class=["'][^"']*(?:title|name|urun-adi)[^"']*["'][^>]*>([\s\S]*?)<\/(?:h2|h3|a|div)>/i);
    const title = titleMatch ? stripHtmlTags(titleMatch[1]) : '';
    if (!title) continue;
    const priceMatch = chunk.match(/class=["'][^"']*(?:fiyat|price|number)[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const sanitized = extractSanitizedPriceFromText(priceMatch ? stripHtmlTags(priceMatch[1]) : stripHtmlTags(chunk));
    const imgMatch = chunk.match(/<img[^>]+src=["']([^"']+)["']/i);
    out.push({
      sourceProductId: `bim-dom-${out.length + 1}`,
      sourceUrl: `${baseUrl}#bim-${out.length + 1}`,
      title,
      webPrice: sanitized.shelfPrice,
      competitorPrice: sanitized.shelfPrice,
      unitMeasurePrice: sanitized.unitPrice,
      sourceName: 'BİM Aktüel & Mağaza',
      inStock: true,
      imageUrl: imgMatch ? imgMatch[1] : null,
    });
  }
  return out;
}

function parseSokCardBlocks(html: string, baseUrl: string): ScrapedRawProduct[] {
  const out: ScrapedRawProduct[] = [];
  const blockRx = /<(?:article|div)[^>]*data-product-id=["']([^"']+)["'][^>]*>([\s\S]*?)(?=<(?:article|div)[^>]*data-product-id=|<\/(?:section|main|body)>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRx.exec(html)) !== null) {
    const pid = m[1];
    const chunk = m[2];
    const titleMatch = chunk.match(/class=["'][^"']*product-title[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const title = titleMatch ? stripHtmlTags(titleMatch[1]) : '';
    if (!title) continue;
    const normalMatch = chunk.match(/class=["'][^"']*(?:normal-price|base-price)[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const promoMatch = chunk.match(/class=["'][^"']*(?:campaign-price|kasa-arkasi)[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const shelf = extractSanitizedPriceFromText(normalMatch ? stripHtmlTags(normalMatch[1]) : stripHtmlTags(chunk));
    const campaign = promoMatch ? extractSanitizedPriceFromText(stripHtmlTags(promoMatch[1])).shelfPrice : null;
    out.push({
      sourceProductId: `sok-${pid}`,
      sourceUrl: `${baseUrl}#${pid}`,
      title,
      webPrice: shelf.shelfPrice,
      competitorPrice: shelf.shelfPrice,
      campaignPrice: campaign,
      unitMeasurePrice: shelf.unitPrice,
      sourceName: 'ŞOK Marketler',
      inStock: true,
    });
  }
  return out;
}

function parseFileCardBlocks(html: string, baseUrl: string): ScrapedRawProduct[] {
  const out: ScrapedRawProduct[] = [];
  const blockRx = /<div[^>]*class=["'][^"']*file-product-card[^"']*["'][^>]*>([\s\S]*?)(?=<div[^>]*class=["'][^"']*file-product-card|<\/(?:section|main|body)>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRx.exec(html)) !== null) {
    const chunk = m[1];
    const titleMatch = chunk.match(/class=["'][^"']*product-name[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const title = titleMatch ? stripHtmlTags(titleMatch[1]) : '';
    if (!title) continue;
    const sanitized = extractSanitizedPriceFromText(stripHtmlTags(chunk));
    out.push({
      sourceProductId: `file-dom-${out.length + 1}`,
      sourceUrl: `${baseUrl}#file-${out.length + 1}`,
      title,
      webPrice: sanitized.shelfPrice,
      competitorPrice: sanitized.shelfPrice,
      unitMeasurePrice: sanitized.unitPrice,
      sourceName: 'File Market',
      inStock: true,
    });
  }
  return out;
}

function parseA101CardBlocks(html: string, baseUrl: string): ScrapedRawProduct[] {
  const out: ScrapedRawProduct[] = [];
  const blockRx = /<(?:div|li)[^>]*data-sku=["']([^"']+)["'][^>]*>([\s\S]*?)(?=<(?:div|li)[^>]*data-sku=|<\/(?:ul|section|main|body)>|$)/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRx.exec(html)) !== null) {
    const sku = m[1];
    const chunk = m[2];
    const titleMatch = chunk.match(/class=["'][^"']*(?:name|product-name)[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const title = titleMatch ? stripHtmlTags(titleMatch[1]) : '';
    if (!title) continue;
    const listMatch = chunk.match(/class=["'][^"']*(?:old-price|list-price)[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const curMatch = chunk.match(/class=["'][^"']*(?:current|sale-price|hadi-price)[^"']*["'][^>]*>([\s\S]*?)<\//i);
    const listPrice = listMatch ? extractSanitizedPriceFromText(stripHtmlTags(listMatch[1])).shelfPrice : null;
    const cur = extractSanitizedPriceFromText(curMatch ? stripHtmlTags(curMatch[1]) : stripHtmlTags(chunk));
    out.push({
      sourceProductId: `a101-${sku}`,
      sourceUrl: `${baseUrl}#${sku}`,
      title,
      listPrice,
      webPrice: cur.shelfPrice,
      competitorPrice: cur.shelfPrice,
      discountedPrice: listPrice && cur.shelfPrice && cur.shelfPrice < listPrice ? cur.shelfPrice : null,
      unitMeasurePrice: cur.unitPrice,
      sourceName: 'A101 Kapıda',
      inStock: true,
    });
  }
  return out;
}

export function extractDoor1ChainHtmlProducts(html: string, baseUrl: string, chainKey: SupermarketChainKey): ScrapedRawProduct[] {
  const items: ScrapedRawProduct[] = [];
  const ldRegex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = ldRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of arr) {
        if (node?.['@type'] !== 'Product' || !node?.name) continue;
        const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
        const sanitized = extractSanitizedPriceFromText(String(offer?.price ?? ''));
        const listPrice = node.priceSpecification?.price
          ? extractSanitizedPriceFromText(String(node.priceSpecification.price)).shelfPrice
          : null;
        items.push({
          sourceProductId: String(node.sku || node.gtin13 || `${chainKey}-${items.length + 1}`),
          sourceUrl: `${baseUrl}#${node.sku || items.length + 1}`,
          title: String(node.name).trim(),
          brand: node.brand?.name || (typeof node.brand === 'string' ? node.brand : undefined),
          barcode: node.gtin13 || node.gtin12 || node.gtin8 || null,
          categoryHint: node.category,
          listPrice,
          webPrice: sanitized.shelfPrice,
          competitorPrice: sanitized.shelfPrice,
          unitMeasurePrice: sanitized.unitPrice,
          sourceName: `${chainKey.toUpperCase()} Web`,
          inStock: offer?.availability ? !String(offer.availability).includes('OutOfStock') : true,
          imageUrl: typeof node.image === 'string' ? node.image : Array.isArray(node.image) ? node.image[0] : null,
        });
      }
    } catch {
      // ignore invalid JSON-LD blocks
    }
  }

  if (items.length > 0) return items;

  // Chain-specific HTML DOM structure fallback when JSON-LD is absent
  if (chainKey === 'bim') return parseBimCardBlocks(html, baseUrl);
  if (chainKey === 'sok') return parseSokCardBlocks(html, baseUrl);
  if (chainKey === 'file') return parseFileCardBlocks(html, baseUrl);
  if (chainKey === 'a101') return parseA101CardBlocks(html, baseUrl);
  return items;
}
