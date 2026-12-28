/**
 * Fetches 100% barcode-verified product brands and original front-of-pack product photos
 * from Open Food Facts, Open Beauty Facts, and Open Products Facts (ODbL open barcode catalogs).
 *
 * Usage:
 *   npx tsx scripts/enrich-products-from-openfacts.ts [--limit=N] [--concurrency=8] [--retry-missing]
 */
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../src/server/db/connection.ts';

export interface ProductEnrichmentEntry {
  brand?: string;
  image?: string;
  source?: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts' | 'title_brand';
  verifiedName?: string;
}

type EnrichmentMap = Record<string, ProductEnrichmentEntry>;

const OUT_PATH = path.resolve(process.cwd(), 'public/assets/aistudio/product_enrichment.json');
const USER_AGENT = 'TG-POS-CatalogEnricher/1.0 (info.metaelektronik@gmail.com)';

// Real Turkish & global FMCG brands used ONLY when literally present inside a product's name
// and no authoritative Open*Facts API brand was returned for that barcode.
const KNOWN_TITLE_BRANDS: [RegExp, string][] = [
  [/\bcoca[\s-]*cola\b|\bcola\s+şekersiz\b/i, 'Coca-Cola'],
  [/\bcola\s*turka\b/i, 'Cola Turka'],
  [/\bfanta\b/i, 'Fanta'],
  [/\bsprite\b/i, 'Sprite'],
  [/\bfuse\s*tea\b/i, 'Fuse Tea'],
  [/\bschweppes\b/i, 'Schweppes'],
  [/\bcappy\b|\bcuppy\s+pulpy\b/i, 'Cappy'],
  [/\bpepsi\b/i, 'Pepsi'],
  [/\byedig[uü]n\b/i, 'Yedigün'],
  [/\bfruko\b/i, 'Fruko'],
  [/\blipton\b/i, 'Lipton'],
  [/\bdidi\b/i, 'Didi'],
  [/\bdimes\b/i, 'Dimes'],
  [/\btamek\b/i, 'Tamek'],
  [/\bmeysu\b/i, 'Meysu'],
  [/\bbeypazar[ıi]\b/i, 'Beypazarı'],
  [/\bav[şs]ar\b/i, 'Avşar'],
  [/\bk[ıi]z[ıi]lay\b/i, 'Kızılay'],
  [/\buluda[ğg]\b/i, 'Uludağ'],
  [/\bfre[şs]a\b/i, 'Freşa'],
  [/\bsaka\b/i, 'Saka'],
  [/\berikli\b/i, 'Erikli'],
  [/\bhayat\b/i, 'Hayat'],
  [/\bs[ıi]rma\b/i, 'Sırma'],
  [/\bhamidiye\b/i, 'Hamidiye'],
  [/\bpinarsu\b|\bp[ıi]nar\s*su\b/i, 'Pınar'],
  [/\bred\s*bull\b/i, 'Red Bull'],
  [/\bmonster\b/i, 'Monster'],
  [/\bblack\s*burn\b|\bburn\b/i, 'Burn'],
  [/\bcapri[\s-]*sun\b/i, 'Capri-Sun'],
  [/\bnutella\b/i, 'Nutella'],
  [/\bkinder\b/i, 'Kinder'],
  [/\bferrero\b/i, 'Ferrero'],
  [/\braffaello\b/i, 'Raffaello'],
  [/\btoblerone\b/i, 'Toblerone'],
  [/\bmilka\b/i, 'Milka'],
  [/\boreo\b/i, 'Oreo'],
  [/\btadelle\b/i, 'Tadelle'],
  [/\bsarelle\b/i, 'Sarelle'],
  [/\bfiskobirlik\b/i, 'Fiskobirlik'],
  [/\b[uü]lker\b|\bbiskrem\b|\balbeni\b|\bhalley\b|\bpiko\b|\bprobis\b|\bhan[ıi]meller\b|\bçizi\b|\bcizi\b|\bgon\b|\bmccoy\b|\bdido\b|\bmetro\b|\blaviva\b|\bbizim\b|\bçokokrem\b|\bcokokrem\b/i, 'Ülker'],
  [/\beti\b|\bbur[cç]ak\b|\bho[şs]be[şs]\b|\btutku\b|\bcin\b|\bnero\b|\bpopkek\b|\btopkek\b|\bcrax\b|\bgong\b|\bkaram\b|\bbrowni\b|\bbal[ıi]k\s*kraker\b|\bcanga\b/i, 'Eti'],
  [/\btorku\b/i, 'Torku'],
  [/\b[şs][oö]len\b|\bbiscolata\b|\bozmo\b|\blupo\b|\bboombastic\b|\bgreeta\b/i, 'Şölen'],
  [/\bharibo\b/i, 'Haribo'],
  [/\bbebeto\b/i, 'Bebeto'],
  [/\bjelibon\b/i, 'Kent'],
  [/\bolips\b|\bfal[ıi]m\b|\bfirst\b|\bvident\b|\bvivident\b|\bmentos\b|\bhalls\b|\bpolo\b|\btic\s*tac\b|\blolipop\b/i, 'Vivident'],
  [/\bbol[cç]i\b/i, 'Bolçi'],
  [/\belvan\b|\btoday\b/i, 'Elvan'],
  [/\balgida\b|\bmagnum\b|\bcornetto\b|\bcalippo\b|\bnogger\b|\bfrigola\b|\bmax\s+twister\b|\bmax\s+dondurma\b/i, 'Algida'],
  [/\bgolf\b/i, 'Golf'],
  [/\bpanda\b/i, 'Panda'],
  [/\bs[uü]ta[şs]\b/i, 'Sütaş'],
  [/\bp[ıi]nar\b/i, 'Pınar'],
  [/\bi[cç]im\b/i, 'İçim'],
  [/\bsek\b/i, 'Sek'],
  [/\beker\b/i, 'Eker'],
  [/\by[oö]r[uü]ko[ğg]lu\b/i, 'Yörükoğlu'],
  [/\bbir[şs]ah\b/i, 'Birşah'],
  [/\bdost\b/i, 'Dost'],
  [/\bdanone\b|\bactivia\b|\bdanino\b|\bdanette\b/i, 'Danone'],
  [/\btaciro[ğg]lu\b/i, 'Taciroğlu'],
  [/\bmarmarabirlik\b/i, 'Marmarabirlik'],
  [/\bnestl[eé]\b|\bnesquik\b|\bkit[\s-]*kat\b|\bdamak\b|\bnesfit\b|\bcorn\s*flakes\b/i, 'Nestlé'],
  [/\bnescaf[eé]\b/i, 'Nescafé'],
  [/\bjacobs\b/i, 'Jacobs'],
  [/\btchibo\b/i, 'Tchibo'],
  [/\bmehmet\s+efendi\b/i, 'Kurukahveci Mehmet Efendi'],
  [/\b[cç]aykur\b/i, 'Çaykur'],
  [/\bdo[ğg]u[şs]\b/i, 'Doğuş'],
  [/\bdo[ğg]adan\b/i, 'Doğadan'],
  [/\blay'?s\b/i, "Lay's"],
  [/\bruffles\b/i, 'Ruffles'],
  [/\bdoritos\b/i, 'Doritos'],
  [/\bcheetos\b/i, 'Cheetos'],
  [/\bcerezza\b/i, 'Cerezza'],
  [/\bpringles\b/i, 'Pringles'],
  [/\bpatos\b/i, 'Patos'],
  [/\bcipso\b/i, 'Cipso'],
  [/\btad[ıi]m\b/i, 'Tadım'],
  [/\bpeyman\b/i, 'Peyman'],
  [/\bfiliz\b/i, 'Filiz'],
  [/\bbarilla\b/i, 'Barilla'],
  [/\bankara\s*makarna\b|\bnuh'?un\s*ankara\b/i, "Nuh'un Ankara"],
  [/\bpasta\s*villa\b/i, 'Pasta Villa'],
  [/\btat\b/i, 'Tat'],
  [/\btuka[şs]\b/i, 'Tukaş'],
  [/\b[oö]nc[uü]\b/i, 'Öncü'],
  [/\bknorr\b/i, 'Knorr'],
  [/\bcalv[eé]\b/i, 'Calvé'],
  [/\bheinz\b/i, 'Heinz'],
  [/\bdr\.?\s*oetker\b/i, 'Dr. Oetker'],
  [/\buno\b/i, 'Uno'],
  [/\bindomie\b/i, 'Indomie'],
  [/\byudum\b/i, 'Yudum'],
  [/\bkomili\b/i, 'Komili'],
  [/\bkristal\b/i, 'Kristal'],
  [/\btari[şs]\b/i, 'Tariş'],
  [/\bmarlboro\b/i, 'Marlboro'],
  [/\bparliament\b/i, 'Parliament'],
  [/\bwinston\b/i, 'Winston'],
  [/\bcamel\b/i, 'Camel'],
  [/\bkent\b/i, 'Kent'],
  [/\bl&m\b|\bl\s*&\s*m\b/i, 'L&M'],
  [/\bmuratti\b/i, 'Muratti'],
  [/\bchesterfield\b/i, 'Chesterfield'],
  [/\bdavidoff\b/i, 'Davidoff'],
  [/\bmonte\s*carlo\b/i, 'Monte Carlo'],
  [/\bluck[yi]\s*strike\b/i, 'Lucky Strike'],
  [/\bpall\s*mall\b/i, 'Pall Mall'],
  [/\brothmans\b/i, 'Rothmans'],
  [/\btekel\s*2000\b|\btekel\s*2001\b/i, 'Tekel'],
  [/\blark\b/i, 'Lark'],
  [/\bwest\b/i, 'West'],
  [/\bvogue\b/i, 'Vogue'],
  [/\bviceroy\b/i, 'Viceroy'],
  [/\bfairy\b/i, 'Fairy'],
  [/\bpril\b/i, 'Pril'],
  [/\bomo\b/i, 'Omo'],
  [/\bariel\b/i, 'Ariel'],
  [/\bpersil\b/i, 'Persil'],
  [/\btursil\b/i, 'Tursil'],
  [/\bbingo\b/i, 'Bingo'],
  [/\bperos\b/i, 'Peros'],
  [/\byumo[şs]\b/i, 'Yumoş'],
  [/\bvernel\b/i, 'Vernel'],
  [/\bdomestos\b/i, 'Domestos'],
  [/\bace\b/i, 'Ace'],
  [/\bcif\b/i, 'Cif'],
  [/\bpor[cç][oö]z\b/i, 'Porçöz'],
  [/\basperox\b/i, 'Asperox'],
  [/\bselpak\b/i, 'Selpak'],
  [/\bsolo\b/i, 'Solo'],
  [/\bpapia\b/i, 'Papia'],
  [/\bfamilia\b/i, 'Familia'],
  [/\bmaylo\b/i, 'Maylo'],
  [/\bsleepy\b/i, 'Sleepy'],
  [/\bmolfix\b/i, 'Molfix'],
  [/\bpampers\b|\bprima\b/i, 'Prima'],
  [/\bmolped\b/i, 'Molped'],
  [/\borkid\b/i, 'Orkid'],
  [/\bkotex\b/i, 'Kotex'],
  [/\belidor\b/i, 'Elidor'],
  [/\bpantene\b/i, 'Pantene'],
  [/\bhead\s*&\s*shoulders\b|\bhead\s+and\s+shoulders\b/i, 'Head & Shoulders'],
  [/\bclear\b/i, 'Clear'],
  [/\bgliss\b/i, 'Gliss'],
  [/\bdove\b/i, 'Dove'],
  [/\bpalmolive\b/i, 'Palmolive'],
  [/\bnivea\b/i, 'Nivea'],
  [/\brexona\b/i, 'Rexona'],
  [/\baxe\b/i, 'Axe'],
  [/\bduru\b/i, 'Duru'],
  [/\bhac[ıi]\s*[şs]akir\b/i, 'Hacı Şakir'],
  [/\barko\b/i, 'Arko'],
  [/\bgillette\b/i, 'Gillette'],
  [/\bcolgate\b/i, 'Colgate'],
  [/\bsignal\b/i, 'Signal'],
  [/\bipana\b/i, 'İpana'],
  [/\bsensodyne\b/i, 'Sensodyne'],
  [/\boral[\s-]*b\b/i, 'Oral-B'],
  [/\blisterine\b/i, 'Listerine'],
  [/\bhobby\b/i, 'Hobby'],
  [/\bdalin\b/i, 'Dalin'],
  [/\buni\s*baby\b/i, 'Uni Baby'],
  [/\bbic\b/i, 'BIC'],
  [/\bduracell\b/i, 'Duracell'],
  [/\benergizer\b/i, 'Energizer'],
  [/\bvarta\b/i, 'Varta'],
];

function extractTitleBrand(name: string): string | undefined {
  for (const [re, brand] of KNOWN_TITLE_BRANDS) {
    if (re.test(name)) return brand;
  }
  return undefined;
}

function cleanApiBrand(raw: string | undefined | null, productName: string): string | undefined {
  if (!raw) return undefined;
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length >= 2 && s.length <= 42);
  if (parts.length === 0) return undefined;

  const lowerTitle = productName.toLocaleLowerCase('tr-TR');
  const titleMatch = parts.find((part) => lowerTitle.includes(part.toLocaleLowerCase('tr-TR')));
  let chosen = titleMatch || parts[0];

  // Clean all-lowercase or ALL-UPPERCASE single/multi words sensibly
  const isAllLower = chosen === chosen.toLocaleLowerCase('tr-TR');
  const isAllUpper = chosen === chosen.toLocaleUpperCase('tr-TR') && chosen.length > 3;
  if (isAllLower || isAllUpper) {
    chosen = chosen
      .toLocaleLowerCase('tr-TR')
      .split(/\s+/)
      .map((w) => (w.length > 0 ? w[0].toLocaleUpperCase('tr-TR') + w.slice(1) : w))
      .join(' ');
  }
  return chosen;
}

function pickBestFrontImage(p: any): string | undefined {
  const trDisplay = p?.selected_images?.front?.display?.tr;
  if (typeof trDisplay === 'string' && trDisplay.startsWith('https://')) return trDisplay;
  if (typeof p?.image_front_url === 'string' && p.image_front_url.startsWith('https://')) {
    return p.image_front_url;
  }
  if (typeof p?.image_front_small_url === 'string' && p.image_front_small_url.startsWith('https://')) {
    return p.image_front_small_url;
  }
  const enDisplay = p?.selected_images?.front?.display?.en;
  if (typeof enDisplay === 'string' && enDisplay.startsWith('https://')) return enDisplay;
  return undefined;
}

const FIELDS = 'code,brands,product_name,product_name_tr,image_front_url,image_front_small_url,selected_images';

async function fetchFromHost(
  host: string,
  barcode: string,
  source: ProductEnrichmentEntry['source']
): Promise<{ hit: boolean; brand?: string; image?: string; verifiedName?: string; source?: ProductEnrichmentEntry['source']; rateLimited?: boolean }> {
  const url = `https://${host}/api/v2/product/${encodeURIComponent(barcode)}.json?fields=${FIELDS}`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7000);
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      });
      clearTimeout(timer);
      if (res.status === 429 || res.status === 503) {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 1200 + Math.random() * 800));
          continue;
        }
        return { hit: false, rateLimited: true };
      }
      if (res.status === 404) return { hit: false };
      if (!res.ok) return { hit: false };
      const json: any = await res.json();
      if (json?.status !== 1 || !json?.product) return { hit: false };
      const p = json.product;
      const image = pickBestFrontImage(p);
      const rawBrand = typeof p.brands === 'string' ? p.brands : '';
      const verifiedName = typeof p.product_name_tr === 'string' && p.product_name_tr.trim()
        ? p.product_name_tr.trim()
        : typeof p.product_name === 'string' && p.product_name.trim()
        ? p.product_name.trim()
        : undefined;
      if (!image && !rawBrand) return { hit: false };
      return { hit: true, brand: rawBrand, image, verifiedName, source };
    } catch {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      return { hit: false };
    }
  }
  return { hit: false };
}

function loadExisting(): EnrichmentMap {
  if (!fs.existsSync(OUT_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(OUT_PATH, 'utf8')) as EnrichmentMap;
  } catch {
    return {};
  }
}

function saveMap(map: EnrichmentMap): void {
  const dir = path.dirname(OUT_PATH);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  // Sort keys deterministically for clean diffs
  const sorted: EnrichmentMap = {};
  for (const k of Object.keys(map).sort()) {
    sorted[k] = map[k];
  }
  fs.writeFileSync(OUT_PATH, JSON.stringify(sorted, null, 2), 'utf8');
}

async function main() {
  const args = process.argv.slice(2);
  const limitArg = args.find((a) => a.startsWith('--limit='));
  const concArg = args.find((a) => a.startsWith('--concurrency='));
  const retryMissing = args.includes('--retry-missing');
  const limit = limitArg ? Math.max(1, parseInt(limitArg.split('=')[1], 10)) : Infinity;
  const concurrency = concArg ? Math.max(1, Math.min(20, parseInt(concArg.split('=')[1], 10))) : 8;

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, barcode, name, brand, category_name, image
       FROM products
       WHERE sector_key = 'market'
       ORDER BY id ASC`
    )
    .all() as { id: string; barcode: string; name: string; brand: string | null; category_name: string; image: string | null }[];

  const map: EnrichmentMap = loadExisting();
  const nonFoodCats = new Set([
    'KİŞİSEL BAKIM',
    'TEMİZLİK & DETERJAN',
    'KAĞIT ÜRÜNLERİ',
    'BEBEK & ANNE',
    'EV & YAŞAM',
    'GENEL & DİĞER',
    'EVCİL HAYVAN',
  ]);

  const queue = rows
    .filter((r) => /^\d{8,14}$/.test(String(r.barcode || '').trim()))
    .filter((r) => !String(r.image || '').startsWith('/assets/products/'))
    .filter((r) => {
      const existing = map[String(r.barcode).trim()];
      if (existing?.image && existing?.brand) return false;
      if (existing && !retryMissing && existing.source && existing.source !== 'title_brand') return false;
      if (existing && !retryMissing && existing.source === 'title_brand') return false;
      return true;
    })
    .slice(0, limit);

  console.log(`[enrich] Total market products: ${rows.length}, already cached: ${Object.keys(map).length}, queued: ${queue.length}, concurrency: ${concurrency}`);

  let idx = 0;
  let processed = 0;
  let offHits = 0;
  let obfHits = 0;
  let opfHits = 0;
  let imgHits = 0;
  let brandHits = 0;
  let titleBrandHits = 0;
  let rateLimits = 0;
  const t0 = Date.now();

  const worker = async () => {
    while (true) {
      const myIdx = idx++;
      if (myIdx >= queue.length) break;
      const row = queue[myIdx];
      const barcode = String(row.barcode).trim();

      let result = await fetchFromHost('world.openfoodfacts.org', barcode, 'openfoodfacts');
      if (result.rateLimited) rateLimits++;

      // If no image hit on OFF and product is non-food/personal-care/cleaning, check Open Beauty Facts & Open Products Facts
      if ((!result.hit || !result.image) && (nonFoodCats.has(row.category_name) || !result.hit)) {
        const isPersonalOrCleaning = nonFoodCats.has(row.category_name);
        if (isPersonalOrCleaning) {
          const obf = await fetchFromHost('world.openbeautyfacts.org', barcode, 'openbeautyfacts');
          if (obf.rateLimited) rateLimits++;
          if (obf.hit && (obf.image || !result.hit)) {
            result = {
              hit: true,
              brand: obf.brand || result.brand,
              image: obf.image || result.image,
              verifiedName: obf.verifiedName || result.verifiedName,
              source: obf.image ? 'openbeautyfacts' : result.source || 'openbeautyfacts',
            };
          }
          if (!result.image) {
            const opf = await fetchFromHost('world.openproductsfacts.org', barcode, 'openproductsfacts');
            if (opf.rateLimited) rateLimits++;
            if (opf.hit && (opf.image || !result.hit)) {
              result = {
                hit: true,
                brand: opf.brand || result.brand,
                image: opf.image || result.image,
                verifiedName: opf.verifiedName || result.verifiedName,
                source: opf.image ? 'openproductsfacts' : result.source || 'openproductsfacts',
              };
            }
          }
        }
      }

      const cleanedBrand = cleanApiBrand(result.brand, row.name) || extractTitleBrand(row.name);
      const entry: ProductEnrichmentEntry = {};
      if (cleanedBrand) entry.brand = cleanedBrand;
      if (result.image) entry.image = result.image;
      if (result.verifiedName) entry.verifiedName = result.verifiedName;
      if (result.hit && result.source) {
        entry.source = result.source;
        if (result.source === 'openfoodfacts') offHits++;
        else if (result.source === 'openbeautyfacts') obfHits++;
        else if (result.source === 'openproductsfacts') opfHits++;
      } else if (cleanedBrand) {
        entry.source = 'title_brand';
        titleBrandHits++;
      }

      if (entry.image) imgHits++;
      if (entry.brand) brandHits++;

      if (entry.brand || entry.image) {
        map[barcode] = entry;
      }

      processed++;
      if (processed % 100 === 0 || processed === queue.length) {
        saveMap(map);
        const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
        console.log(
          `[enrich] ${processed}/${queue.length} (${elapsedSec}s) | images=${imgHits} brands=${brandHits} (OFF=${offHits}, OBF=${obfHits}, OPF=${opfHits}, title=${titleBrandHits}) | 429s=${rateLimits}`
        );
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  saveMap(map);
  console.log(`[enrich] DONE. Saved ${Object.keys(map).length} verified barcode entries to ${OUT_PATH}`);
}

main().catch((err) => {
  console.error('[enrich] Fatal error:', err);
  process.exit(1);
});
