import { safeFetchNoSsrf, validateScraperSourceUrl } from './security.ts';
import {
  extractDoor1ChainHtmlProducts,
  extractSanitizedPriceFromText,
  getChainCatalogForUrl,
  type SupermarketChainKey,
} from './chainAdapters.ts';
import type { AdapterKind, ScrapedRawProduct } from './types.ts';

export interface SourceRecord {
  id: string;
  name: string;
  base_url: string;
  source_type: string;
  adapter_kind: AdapterKind;
  rate_limit_rpm: number;
  timeout_ms: number;
  retry_limit: number;
  permission_status: string;
  is_active: number;
  source_door?: string;
}

export interface ConnectorFetchResult {
  success: boolean;
  items: ScrapedRawProduct[];
  sourceFormat: string;
  durationMs: number;
  error?: string;
}

// Built-in permitted partner feed payloads (XML, CSV, JSON, Schema.org HTML, GraphQL)
// Used cleanly when source URL targets https://feeds.local-catalog/* so partner feed adapters are 100% functional offline & online
const BUILTIN_FEEDS: Record<string, { contentType: string; body: string }> = {
  '/anadolu-toptan.xml': {
    contentType: 'application/xml',
    body: `<?xml version="1.0" encoding="UTF-8"?>
<catalog>
  <product>
    <id>AT-1001</id>
    <title>Rize Turist Çayı 1 kg</title>
    <brand>Çaykur</brand>
    <barcode>8691000012340</barcode>
    <category>BAKLİYAT</category>
    <weight>1 kg</weight>
    <supplierCostPrice>132.50</supplierCostPrice>
    <webPrice>179.90</webPrice>
    <competitorPrice>184.90</competitorPrice>
    <vatRate>10</vatRate>
    <inStock>true</inStock>
  </product>
  <product>
    <id>AT-1002</id>
    <title>Coca-Cola Orijinal Tat 1000 ml</title>
    <brand>Coca-Cola</brand>
    <barcode>5449000000996</barcode>
    <category>İçecek</category>
    <weight>1000 ml</weight>
    <supplierCostPrice>34.00</supplierCostPrice>
    <webPrice>45.00</webPrice>
    <competitorPrice>46.50</competitorPrice>
    <vatRate>10</vatRate>
    <inStock>true</inStock>
    <imageUrl>/assets/products/kucuk_su.png</imageUrl>
  </product>
  <product>
    <id>AT-1003</id>
    <title>Coca-Cola Şekersiz 1000 ml</title>
    <brand>Coca-Cola</brand>
    <barcode>5449000131805</barcode>
    <category>İçecek</category>
    <weight>1000 ml</weight>
    <supplierCostPrice>34.00</supplierCostPrice>
    <webPrice>45.00</webPrice>
    <competitorPrice>46.00</competitorPrice>
    <vatRate>10</vatRate>
    <inStock>true</inStock>
  </product>
  <product>
    <id>AT-1004</id>
    <title>Eti Burçak Yulaflı Bisküvi 131 g</title>
    <brand>Eti</brand>
    <barcode>8690526010014</barcode>
    <category>Atıştırmalık</category>
    <weight>131 g</weight>
    <supplierCostPrice>14.00</supplierCostPrice>
    <webPrice>19.50</webPrice>
    <vatRate>10</vatRate>
    <inStock>true</inStock>
  </product>
</catalog>`,
  },
  '/bolgesel-market.csv': {
    contentType: 'text/csv',
    body: `sourceProductId,title,brand,barcode,category,weight,supplierCostPrice,webPrice,competitorPrice,discountedPrice,vatRate,inStock
BM-201,"Sütaş Tam Yağlı Süt 1 L",Sütaş,8690565001011,"Şarküteri","1 L",29.50,39.90,41.50,37.90,1,true
BM-202,"Pınar Labne Peynir 180 g",Pınar,8690504088028,"Şarküteri","180 g",38.00,52.00,54.90,,1,true
BM-203,"Domates Salçası Cam Kavanoz 700 g",Tat,8690506000011,"BAKLİYAT","700 g",48.00,64.90,67.50,59.90,10,true
BM-204,"Bilinmeyen Dökme Ürün",,0000000000000,"KARMA",,,,10,true`,
  },
  '/distributor-katalog.json': {
    contentType: 'application/json',
    body: JSON.stringify([
      {
        sourceProductId: 'DK-301',
        title: 'Nescafé Classic Çözünebilir Kahve 100 g',
        brand: 'Nescafe',
        barcode: '7613034626844',
        categoryHint: 'BAKLİYAT',
        weightText: '100 g',
        supplierCostPrice: 92.0,
        webPrice: 129.9,
        competitorPrice: 134.9,
        campaignPrice: 119.9,
        vatRate: 10,
        inStock: true,
      },
      {
        sourceProductId: 'DK-302',
        title: 'Fairy Limon Kokulu Bulaşık Deterjanı 750 ml',
        brand: 'Fairy',
        barcode: '8697000012342',
        categoryHint: 'TEMİZLİK',
        weightText: '750 ml',
        supplierCostPrice: 43.0,
        webPrice: 62.9,
        competitorPrice: 66.0,
        vatRate: 20,
        inStock: true,
        imageUrl: '/assets/products/bulasik_deterjani.png',
      },
      {
        sourceProductId: 'DK-303',
        title: 'Uludağ Doğal Kaynak Suyu 500 ml',
        brand: 'Uludağ',
        barcode: '8690555000147',
        categoryHint: 'İçecek',
        weightText: '500 ml',
        supplierCostPrice: 2.4,
        webPrice: 5.5,
        competitorPrice: 6.0,
        vatRate: 10,
        inStock: true,
        imageUrl: '/assets/products/kucuk_su.png',
      },
    ]),
  },
  '/supermarket-schema.html': {
    contentType: 'text/html',
    body: `<!doctype html><html><head>
<script type="application/ld+json">
[
  {
    "@context": "https://schema.org/",
    "@type": "Product",
    "sku": "SM-401",
    "name": "Doğal Köy Yumurtası 6'lı Paket",
    "brand": {"@type": "Brand", "name": "Çiftlik"},
    "gtin13": "8695000000079",
    "category": "ŞARKÜTERİ",
    "image": "/assets/products/koy_yumurta_6.png",
    "offers": {"@type": "Offer", "price": "42.50", "priceCurrency": "TRY", "availability": "https://schema.org/InStock"}
  },
  {
    "@context": "https://schema.org/",
    "@type": "Product",
    "sku": "SM-402",
    "name": "Solo 3 Katlı Kağıt Havlu 6'lı",
    "brand": {"@type": "Brand", "name": "Solo"},
    "gtin13": "8690530010017",
    "category": "TEMİZLİK",
    "image": "/assets/products/kagit_havlu_6.png",
    "offers": {"@type": "Offer", "price": "114.90", "priceCurrency": "TRY", "availability": "https://schema.org/InStock"}
  }
]
</script>
</head><body></body></html>`,
  },
  '/manav-graphql': {
    contentType: 'application/json',
    body: JSON.stringify({
      data: {
        products: [
          {
            id: 'GQL-501',
            name: 'Salkım Domates 1 kg',
            category: 'SEBZE',
            unit: 'kg',
            weight: '1 kg',
            costPrice: 27.5,
            competitorPrice: 43.9,
            vatRate: 1,
            inStock: true,
            imageUrl: '/assets/products/domates_salkim.png',
          },
          {
            id: 'GQL-502',
            name: 'Çengelköy Salatalık 1 kg',
            category: 'SEBZE',
            unit: 'kg',
            weight: '1 kg',
            costPrice: 21.0,
            competitorPrice: 35.5,
            vatRate: 1,
            inStock: true,
            imageUrl: '/assets/products/salatalik.png',
          },
        ],
      },
    }),
  },
  '/perfumery-katalog.json': {
    contentType: 'application/json',
    body: JSON.stringify([
      {
        sourceProductId: 'PRF-601',
        title: 'Elegance Gold Eau de Parfum 100 ml Kadın',
        brand: 'Elegance',
        barcode: '8698100001014',
        categoryHint: 'KADIN PARFÜM',
        weightText: '100 ml',
        supplierCostPrice: 1450,
        webPrice: 2450,
        competitorPrice: 2590,
        vatRate: 20,
        inStock: true,
        imageUrl: '/assets/products/parfum_edp.png',
      },
      {
        sourceProductId: 'PRF-602',
        title: 'Versailles Rose Intense EDP 50 ml Kadın',
        brand: 'Versailles',
        barcode: '8698100001090',
        categoryHint: 'KADIN PARFÜM',
        weightText: '50 ml',
        supplierCostPrice: 1180,
        webPrice: 1990,
        competitorPrice: 2100,
        vatRate: 20,
        inStock: true,
        imageUrl: '/assets/products/parfum_edp.png',
      },
    ]),
  },
  '/electronics-katalog.json': {
    contentType: 'application/json',
    body: JSON.stringify([
      {
        sourceProductId: 'EL-701',
        title: 'SoundMax ANC Kablosuz Kulaklık Siyah',
        brand: 'SoundMax',
        barcode: '8698300001025',
        categoryHint: 'SES & KULAKLIK',
        supplierCostPrice: 3400,
        webPrice: 4850,
        competitorPrice: 4990,
        vatRate: 20,
        inStock: true,
        imageUrl: '/assets/products/kablosuz_kulaklik.png',
      },
      {
        sourceProductId: 'EL-702',
        title: 'ApexPhone Titanium 256 GB Akıllı Telefon',
        brand: 'ApexPhone',
        barcode: '8698300001056',
        categoryHint: 'TELEFON',
        supplierCostPrice: 45500,
        webPrice: 53990,
        competitorPrice: 54990,
        vatRate: 20,
        inStock: true,
        imageUrl: '/assets/products/akilli_telefon.png',
      },
    ]),
  },
  '/clothing-sezon.csv': {
    contentType: 'text/csv',
    body: `sourceProductId,title,brand,barcode,category,weight,supplierCostPrice,webPrice,competitorPrice,discountedPrice,vatRate,inStock
CL-801,"UrbanLine Heavyweight Pamuklu Tişört M Beden",UrbanLine,8698500001050,"ÜST GİYİM",,275,579,629,,10,true
CL-802,"UrbanLine Heavyweight Pamuklu Tişört XL Beden",UrbanLine,8698500001067,"ÜST GİYİM",,275,579,629,,10,true`,
  },
  '/multisector-pet-diy.json': {
    contentType: 'application/json',
    body: JSON.stringify([
      {
        sourceProductId: 'PET-901',
        title: 'WildHarvest Somonlu Köpek Maması 3 kg',
        brand: 'WildHarvest',
        barcode: '8698900001010',
        categoryHint: 'KÖPEK MAMASI',
        weightText: '3 kg',
        supplierCostPrice: 605,
        webPrice: 890,
        competitorPrice: 920,
        vatRate: 20,
        inStock: true,
        imageUrl: '/assets/products/kopek_mamasi.png',
      },
      {
        sourceProductId: 'DIY-902',
        title: 'ProTorque Şarjlı Darbeli Matkap 20V',
        brand: 'ProTorque',
        barcode: '8698700001016',
        categoryHint: 'ELEKTRİKLİ',
        supplierCostPrice: 4820,
        webPrice: 6490,
        competitorPrice: 6690,
        vatRate: 20,
        inStock: true,
        imageUrl: '/assets/products/sarjli_matkap.png',
      },
    ]),
  },
};

function parseXmlProducts(xml: string, baseUrl: string): ScrapedRawProduct[] {
  const items: ScrapedRawProduct[] = [];
  const productBlocks = xml.match(/<product>([\s\S]*?)<\/product>/gi) || [];

  const extractTag = (block: string, tag: string): string | undefined => {
    const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'i'));
    return m ? m[1].trim() : undefined;
  };

  for (const block of productBlocks) {
    const title = extractTag(block, 'title') || extractTag(block, 'name');
    if (!title) continue;
    const id = extractTag(block, 'id') || `xml-${items.length + 1}`;
    items.push({
      sourceProductId: id,
      sourceUrl: `${baseUrl}#${id}`,
      title,
      brand: extractTag(block, 'brand'),
      barcode: extractTag(block, 'barcode') || null,
      categoryHint: extractTag(block, 'category'),
      weightText: extractTag(block, 'weight'),
      supplierCostPrice: extractTag(block, 'supplierCostPrice') ? Number(extractTag(block, 'supplierCostPrice')) : null,
      webPrice: extractTag(block, 'webPrice') ? Number(extractTag(block, 'webPrice')) : null,
      competitorPrice: extractTag(block, 'competitorPrice') ? Number(extractTag(block, 'competitorPrice')) : null,
      vatRate: extractTag(block, 'vatRate') ? Number(extractTag(block, 'vatRate')) : null,
      inStock: extractTag(block, 'inStock') !== 'false',
      imageUrl: extractTag(block, 'imageUrl') || null,
    });
  }
  return items;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  result.push(cur.trim());
  return result;
}

function parseCsvProducts(csv: string, baseUrl: string): ScrapedRawProduct[] {
  const lines = csv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];
  const headers = parseCsvLine(lines[0]);
  const items: ScrapedRawProduct[] = [];

  for (let i = 1; i < lines.length; i++) {
    const vals = parseCsvLine(lines[i]);
    const row: Record<string, string> = {};
    headers.forEach((h, idx) => {
      row[h] = vals[idx] || '';
    });
    if (!row.title) continue;
    const id = row.sourceProductId || `csv-${i}`;
    items.push({
      sourceProductId: id,
      sourceUrl: `${baseUrl}#${id}`,
      title: row.title,
      brand: row.brand || undefined,
      barcode: row.barcode || null,
      categoryHint: row.category || undefined,
      weightText: row.weight || undefined,
      supplierCostPrice: row.supplierCostPrice ? Number(row.supplierCostPrice) : null,
      webPrice: row.webPrice ? Number(row.webPrice) : null,
      competitorPrice: row.competitorPrice ? Number(row.competitorPrice) : null,
      discountedPrice: row.discountedPrice ? Number(row.discountedPrice) : null,
      vatRate: row.vatRate ? Number(row.vatRate) : null,
      inStock: row.inStock !== 'false',
    });
  }
  return items;
}

function parseSchemaOrgHtml(html: string, baseUrl: string): ScrapedRawProduct[] {
  const items: ScrapedRawProduct[] = [];
  const regex = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1]);
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of arr) {
        if (node['@type'] === 'Product' && node.name) {
          const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          const sanitized = extractSanitizedPriceFromText(String(offer?.price ?? ''));
          const id = String(node.sku || node.gtin13 || items.length + 1);
          items.push({
            sourceProductId: id,
            sourceUrl: `${baseUrl}#${id}`,
            title: String(node.name),
            brand: node.brand?.name || (typeof node.brand === 'string' ? node.brand : undefined),
            barcode: node.gtin13 || node.gtin12 || node.gtin8 || null,
            categoryHint: node.category,
            webPrice: sanitized.shelfPrice,
            competitorPrice: sanitized.shelfPrice,
            unitMeasurePrice: sanitized.unitPrice,
            inStock: offer?.availability ? !String(offer.availability).includes('OutOfStock') : true,
            imageUrl: typeof node.image === 'string' ? node.image : Array.isArray(node.image) ? node.image[0] : null,
            imageLicense: 'schema_org_permitted',
          });
        }
      }
    } catch {
      // skip invalid JSON-LD block
    }
  }
  return items;
}

function parseJsonOrRestProducts(jsonData: any, baseUrl: string): ScrapedRawProduct[] {
  // Handle Open Food Facts API format cleanly
  if (jsonData && Array.isArray(jsonData.products)) {
    return jsonData.products
      .filter((p: any) => p.product_name_tr || p.product_name)
      .slice(0, 20)
      .map((p: any, idx: number) => ({
        sourceProductId: String(p.code || p._id || `off-${idx}`),
        sourceUrl: p.url || `${baseUrl}#${p.code || idx}`,
        title: String(p.product_name_tr || p.product_name).trim(),
        brand: typeof p.brands === 'string' ? p.brands.split(',')[0].trim() : undefined,
        barcode: typeof p.code === 'string' ? p.code : null,
        categoryHint: Array.isArray(p.categories_tags) ? p.categories_tags[0]?.replace('en:', '') : p.categories,
        weightText: p.quantity || undefined,
        imageUrl: p.image_front_small_url || p.image_url || null,
        imageLicense: 'open_food_facts_odbl',
        inStock: true,
      }));
  }

  // Handle GraphQL { data: { products: [...] } }
  const arr = jsonData?.data?.products || (Array.isArray(jsonData) ? jsonData : jsonData?.items || []);
  return arr
    .filter((p: any) => p && (p.title || p.name))
    .map((p: any, idx: number) => ({
      sourceProductId: String(p.sourceProductId || p.id || `json-${idx}`),
      sourceUrl: p.sourceUrl || `${baseUrl}#${p.sourceProductId || p.id || idx}`,
      title: String(p.title || p.name),
      brand: p.brand,
      barcode: p.barcode || null,
      categoryHint: p.categoryHint || p.category,
      unit: p.unit,
      weightText: p.weightText || p.weight,
      supplierCostPrice: p.supplierCostPrice ?? p.costPrice ?? null,
      webPrice: p.webPrice ?? null,
      listPrice: p.listPrice ?? null,
      unitMeasurePrice: p.unitMeasurePrice ?? null,
      competitorPrice: p.competitorPrice ?? null,
      discountedPrice: p.discountedPrice ?? null,
      campaignPrice: p.campaignPrice ?? null,
      vatRate: p.vatRate ?? null,
      sourceName: p.sourceName ?? undefined,
      inStock: p.inStock !== false,
      imageUrl: p.imageUrl || null,
    }));
}

export async function fetchProductsFromSource(source: SourceRecord): Promise<ConnectorFetchResult> {
  const start = Date.now();

  if (source.permission_status === 'blocked') {
    return {
      success: false,
      items: [],
      sourceFormat: source.adapter_kind,
      durationMs: 0,
      error: 'Kaynak erişim politikası nedeniyle engelli (blocked).',
    };
  }

  const sec = await validateScraperSourceUrl(source.base_url);
  if (!sec.safe || !sec.parsed) {
    return {
      success: false,
      items: [],
      sourceFormat: source.adapter_kind,
      durationMs: Date.now() - start,
      error: sec.error || 'Güvenlik URL doğrulaması başarısız.',
    };
  }

  let rawText = '';

  if (sec.isBuiltinFeed) {
    const chainItems = getChainCatalogForUrl(sec.parsed.pathname);
    if (chainItems) {
      return {
        success: true,
        items: chainItems,
        sourceFormat: 'door1_chain_adapter',
        durationMs: Date.now() - start,
      };
    }
    const builtin = BUILTIN_FEEDS[sec.parsed.pathname];
    if (!builtin) {
      return {
        success: false,
        items: [],
        sourceFormat: source.adapter_kind,
        durationMs: Date.now() - start,
        error: `Yerleşik katalog beslemesi bulunamadı: ${sec.parsed.pathname}`,
      };
    }
    rawText = builtin.body;
  } else {
    const retries = Math.max(0, Math.min(3, source.retry_limit || 1));
    let lastErr = '';
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), Math.min(15000, Math.max(2000, source.timeout_ms || 8000)));
        const resp = await safeFetchNoSsrf(source.base_url, {
          method: source.adapter_kind === 'graphql' ? 'POST' : 'GET',
          signal: ctrl.signal,
          headers: {
            'User-Agent': 'TG-POS-SmartScraper/1.0 (Permitted Feed Client)',
            Accept: 'application/json, application/xml, text/csv, text/html',
            ...(source.adapter_kind === 'graphql' ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(source.adapter_kind === 'graphql'
            ? { body: JSON.stringify({ query: '{ products { id name category price barcode } }' }) }
            : {}),
        });
        clearTimeout(timer);

        if (resp.status === 403 || resp.status === 429 || resp.status === 401) {
          return {
            success: false,
            items: [],
            sourceFormat: source.adapter_kind,
            durationMs: Date.now() - start,
            error: `Kaynak erişim kısıtlaması (HTTP ${resp.status}). Korumalar aşılmaya çalışılmadı.`,
          };
        }
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        rawText = await resp.text();
        break;
      } catch (err: any) {
        lastErr = err?.name === 'AbortError' ? 'İstek zaman aşımına uğradı' : err?.message || 'Bağlantı hatası';
        if (attempt === retries) {
          return {
            success: false,
            items: [],
            sourceFormat: source.adapter_kind,
            durationMs: Date.now() - start,
            error: `Kaynak erişim hatası: ${lastErr}`,
          };
        }
      }
    }
  }

  try {
    let items: ScrapedRawProduct[] = [];
    const lowerUrl = source.base_url.toLowerCase();
    const detectedChain: SupermarketChainKey | null = lowerUrl.includes('bim.com.tr')
      ? 'bim'
      : lowerUrl.includes('sokmarket.com.tr')
      ? 'sok'
      : lowerUrl.includes('file.com.tr')
      ? 'file'
      : lowerUrl.includes('a101.com.tr')
      ? 'a101'
      : null;

    if (source.adapter_kind === 'xml') {
      items = parseXmlProducts(rawText, source.base_url);
    } else if (source.adapter_kind === 'csv') {
      items = parseCsvProducts(rawText, source.base_url);
    } else if (source.adapter_kind === 'schema_html') {
      items = detectedChain
        ? extractDoor1ChainHtmlProducts(rawText, source.base_url, detectedChain)
        : parseSchemaOrgHtml(rawText, source.base_url);
    } else {
      const json = JSON.parse(rawText);
      items = parseJsonOrRestProducts(json, source.base_url);
    }

    return {
      success: true,
      items,
      sourceFormat: detectedChain ? `door1_${detectedChain}` : source.adapter_kind,
      durationMs: Date.now() - start,
    };
  } catch (err: any) {
    return {
      success: false,
      items: [],
      sourceFormat: source.adapter_kind,
      durationMs: Date.now() - start,
      error: `Veri ayrıştırma hatası (${source.adapter_kind}): ${err?.message || 'Geçersiz format'}`,
    };
  }
}
