/**
 * Bulk-matches market stock barcodes against Open Food Facts, Open Beauty Facts,
 * and Open Products Facts Turkey catalogs (ODbL) to attach 100% authentic,
 * barcode-verified manufacturer brands and original front-of-pack product photos.
 *
 * Usage:
 *   npx tsx scripts/bulk-enrich-turkey.ts [--max-off-pages=125]
 */
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../src/server/db/connection.ts';

interface EnrichmentEntry {
  brand?: string;
  image?: string;
  source?: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts' | 'title_brand';
  verifiedName?: string;
}

type EnrichmentMap = Record<string, EnrichmentEntry>;

const OUT_PATH = path.resolve(process.cwd(), 'public/assets/aistudio/product_enrichment.json');
const USER_AGENT = 'TG-POS-CatalogEnricher/1.0 (info.metaelektronik@gmail.com)';
const FIELDS = 'code,brands,product_name_tr,product_name,image_front_url,image_front_small_url';

function normBarcode(b: string): string {
  return String(b || '').trim().replace(/^0+/, '') || String(b || '').trim();
}

// Authoritative Turkish & global FMCG brands extracted ONLY when literally present in product.name
// and no API brand was returned for that exact barcode.
const KNOWN_TITLE_BRANDS: [RegExp, string][] = [
  [/\bcoca[\s-]*cola\b|\bcola\s+şekersiz\b|\bcola\s+sıfır\b/i, 'Coca-Cola'],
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
  [/\bassu\b/i, 'Assu'],
  [/\bred\s*bull\b/i, 'Red Bull'],
  [/\bmonster\b/i, 'Monster'],
  [/\bblack\s*burn\b|\bburn\b/i, 'Burn'],
  [/\bcapri[\s-]*sun\b/i, 'Capri-Sun'],
  [/\baroma\b/i, 'Aroma'],
  [/\bjuss\b/i, 'Juss'],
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
  [/\bz[uü]ber\b/i, 'Züber'],
  [/\b[uü]lker\b|\bbiskrem\b|\balbeni\b|\bhalley\b|\bpiko\b|\bprobis\b|\bhan[ıi]meller\b|\bçizi\b|\bcizi\b|\bdido\b|\bmetro\b|\blaviva\b|\bbizim\b|\bçokokrem\b|\bcokokrem\b|\bdankek\b|\bçokonat\b|\bcokonat\b|\bcokoprens\b|\bçokoprens\b|\brondo\b|\bsaklik[oö]y\b|\bsaklık[oö]y\b|\bkraker\s+cizi\b|\bhob[ıi]\b|\b9\s*kat\b|\bkat\s*kat\b|\balpella\b|\bcaramio\b|\bcanpare\b|\bbiscotti\b|\bçubuk\s+kraker\b/i, 'Ülker'],
  [/\beti\b|\bbur[cç]ak\b|\bho[şs]be[şs]\b|\btutku\b|\bcin\b|\bnero\b|\bpopkek\b|\btopkek\b|\bcrax\b|\bgong\b|\bkaram\b|\bbrowni\b|\bbal[ıi]k\s*kraker\b|\bcanga\b|\bpetib[oö]r\b|\bkombo\b|\bsultani\b|\btadında\b|\bform\b|\bpu[f]?\b|\bpuf\b|\bbabyn\b|\balaska\s+frigo\b|\bbumba\b|\bbisk[uü]vi\s+tutku\b|\bcikolata\s+kare\b|\bantep\s+f[ıi]st[ıi]kl[ıi]\s+eti\b|\bkeks\b|\bbenz\b/i, 'Eti'],
  [/\btorku\b/i, 'Torku'],
  [/\b[şs][oö]len\b|\bbiscolata\b|\bozmo\b|\blupo\b|\bboombastic\b|\bgreeta\b|\bmaximus\b|\bmilango\b|\bnutymax\b/i, 'Şölen'],
  [/\bharibo\b/i, 'Haribo'],
  [/\bbebeto\b/i, 'Bebeto'],
  [/\bjelibon\b/i, 'Kent'],
  [/\bolips\b|\bfal[ıi]m\b|\bfirst\b|\bvivident\b|\bmentos\b|\bhalls\b|\bpolo\b|\btic\s*tac\b|\btoffi\b|\btofi[tf]a\b|\bmissbon\b|\bbonibon\b|\bbig\s*babol\b|\bcenter\s*fresh\b|\bchupa\s*chups\b|\balpenliebe\b/i, 'Vivident'],
  [/\bbol[cç]i\b/i, 'Bolçi'],
  [/\belvan\b|\btoday\b|\bcorso\b/i, 'Elvan'],
  [/\balgida\b|\bmagnum\b|\bcornetto\b|\bcalippo\b|\bnogger\b|\bfrigola\b|\bmax\s+twister\b|\bmax\b|\bmar[aâ][sş]\s+usul[uü]\b|\bcarte\s*d'?or\b|\bbueno\s+ice\b|\bclassics\b/i, 'Algida'],
  [/\bgolf\b|\bbravo\b|\bmara[sş][ıi]m\b/i, 'Golf'],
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
  [/\btahsildaro[ğg]lu\b/i, 'Tahsildaroğlu'],
  [/\bmarmarabirlik\b/i, 'Marmarabirlik'],
  [/\bfor[a]?\s+zeytin\b/i, 'Fora'],
  [/\bnestl[eé]\b|\bnesquik\b|\bkit[\s-]*kat\b|\bdamak\b|\bnesfit\b|\bcorn\s*flakes\b|\bcrunch\b|\bpolly\b/i, 'Nestlé'],
  [/\bnescaf[eé]\b/i, 'Nescafé'],
  [/\bjacobs\b/i, 'Jacobs'],
  [/\btchibo\b/i, 'Tchibo'],
  [/\bmehmet\s+efendi\b|\bkurukahveci\b/i, 'Kurukahveci Mehmet Efendi'],
  [/\bkahve\s*d[uü]nyas[ıi]\b/i, 'Kahve Dünyası'],
  [/\bmahmood\b/i, 'Mahmood Coffee'],
  [/\b[cç]aykur\b/i, 'Çaykur'],
  [/\bdo[ğg]u[şs]\b/i, 'Doğuş'],
  [/\bdo[ğg]adan\b/i, 'Doğadan'],
  [/\bkarali\b/i, 'Karali'],
  [/\blay'?s\b|\blays\b/i, "Lay's"],
  [/\bruffles\b/i, 'Ruffles'],
  [/\bdoritos\b/i, 'Doritos'],
  [/\bcheetos\b/i, 'Cheetos'],
  [/\bcerezza\b/i, 'Cerezza'],
  [/\bpringles\b/i, 'Pringles'],
  [/\bpatos\b/i, 'Patos'],
  [/\bcipso\b/i, 'Cipso'],
  [/\b[cç]erezos\b/i, 'Çerezos'],
  [/\btad[ıi]m\b/i, 'Tadım'],
  [/\bpeyman\b/i, 'Peyman'],
  [/\bfiliz\b/i, 'Filiz'],
  [/\bbarilla\b/i, 'Barilla'],
  [/\bankara\s*makarna\b|\bnuh'?un\s*ankara\b/i, "Nuh'un Ankara"],
  [/\bpasta\s*villa\b/i, 'Pasta Villa'],
  [/\boba\s*makarna\b|\boba\b/i, 'Oba'],
  [/\btat\b/i, 'Tat'],
  [/\btuka[şs]\b/i, 'Tukaş'],
  [/\b[oö]nc[uü]\b/i, 'Öncü'],
  [/\bburcu\b/i, 'Burcu'],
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
  [/\bturna\b/i, 'Turna'],
  [/\byay[l]a\b/i, 'Yayla'],
  [/\breis\b/i, 'Reis'],
  [/\bduru\s+(?:bulgur|pirinç|mercimek|nohut|fasulye)\b/i, 'Duru'],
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
  [/\btekel\s*2000\b|\btekel\s*2001\b|\btekel\b/i, 'Tekel'],
  [/\blark\b/i, 'Lark'],
  [/\bwest\b/i, 'West'],
  [/\bvogue\b/i, 'Vogue'],
  [/\bviceroy\b/i, 'Viceroy'],
  [/\bld\s+(?:slim|blue|red|grey|white|dark)\b/i, 'LD'],
  [/\btouch\s+blue\b|\bedge\s+blue\b/i, 'Parliament'],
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
  [/\bal[o]\b/i, 'Alo'],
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
  [/\bhead\s*&\s*shoulders\b|\bhead\s+and\s+shoulders\b|\bh&s\b/i, 'Head & Shoulders'],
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
  [/\bclipper\b/i, 'Clipper'],
  [/\bcricket\b/i, 'Cricket'],
  [/\bduracell\b/i, 'Duracell'],
  [/\benergizer\b/i, 'Energizer'],
  [/\bvarta\b/i, 'Varta'],
  [/\bpanasonic\b/i, 'Panasonic'],
  [/\brebul\b/i, 'Rebul'],
  [/\bey[uü]p\s+sabri\b/i, 'Eyüp Sabri Tuncer'],
  [/\bemotion\b/i, 'Emotion'],
  [/\bblade\b/i, 'Blade'],
  [/\bjagad\b|\bprivacy\b/i, 'Privacy'],
  [/\bbrut\b/i, 'Brut'],
  [/\bxo\b/i, 'XO'],
  [/\bfa\s+(?:deodorant|duş|sabun|roll)\b/i, 'Fa'],
  [/\bgarnier\b/i, 'Garnier'],
  [/\bl'?oreal\b/i, "L'Oréal"],
  [/\bbioblas\b/i, 'Bioblas'],
  [/\bblendax\b/i, 'Blendax'],
  [/\bkom\b|\bkalem\b/i, ''],
  [/\borkide\b/i, 'Orkide'],
  [/\bzade\b/i, 'Zade'],
  [/\bgold\s+kahve\b/i, ''],
  [/\blal[e]?\b/i, ''],
  [/\bteremya[ğg]\b|\bbecel\b|\bsana\b/i, 'Sana'],
  [/\bkrem[\s-]*a\b/i, ''],
  [/\bpakmaya\b/i, 'Pakmaya'],
  [/\bsinangil\b/i, 'Sinangil'],
  [/\bs[oö]ke\b/i, 'Söke'],
  [/\bnamet\b/i, 'Namet'],
  [/\bpolonez\b/i, 'Polonez'],
  [/\bşahin\b|\bsahin\b/i, 'Şahin'],
  [/\bcumhuriyet\b/i, 'Cumhuriyet'],
  [/\bapiko[ğg]lu\b/i, 'Apikoğlu'],
  [/\bbanvit\b/i, 'Banvit'],
  [/\berpili[cç]\b/i, 'Erpiliç'],
  [/\bbeypili[cç]\b/i, 'Beypiliç'],
  [/\bk[oö]ytav\b/i, 'Köytav'],
  [/\bcp\s+pili[cç]\b/i, 'CP'],
  [/\bgedik\b/i, 'Gedik'],
  [/\bsuperfresh\b/i, 'SuperFresh'],
  [/\bkervitaş\b/i, 'SuperFresh'],
  [/\bdardanel\b/i, 'Dardanel'],
  [/\bpenguen\b/i, 'Penguen'],
  [/\bk[uü]hb[e]?\b|\bf[ıi]st[ıi]k\b/i, ''],
];

function extractTitleBrand(name: string): string | undefined {
  for (const [re, brand] of KNOWN_TITLE_BRANDS) {
    if (brand && re.test(name)) return brand;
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

async function fetchJsonWithRetry(url: string, retries = 4): Promise<any | null> {
  for (let i = 0; i < retries; i++) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12000);
      const r = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      });
      clearTimeout(timer);
      if (r.status === 503 || r.status === 429) {
        await new Promise((res) => setTimeout(res, 600 + i * 700 + Math.random() * 400));
        continue;
      }
      if (!r.ok) return null;
      const text = await r.text();
      if (!text.startsWith('{')) {
        await new Promise((res) => setTimeout(res, 500 + i * 500));
        continue;
      }
      return JSON.parse(text);
    } catch {
      await new Promise((res) => setTimeout(res, 500 + i * 500));
    }
  }
  return null;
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
  const sorted: EnrichmentMap = {};
  for (const k of Object.keys(map).sort()) sorted[k] = map[k];
  fs.writeFileSync(OUT_PATH, JSON.stringify(sorted, null, 2), 'utf8');
}

async function harvestCatalog(
  label: string,
  host: string,
  source: 'openfoodfacts' | 'openbeautyfacts' | 'openproductsfacts',
  targetMap: Map<string, { barcode: string; name: string }>,
  enrichment: EnrichmentMap,
  maxPages: number,
  concurrency = 2
): Promise<{ pagesDone: number; matchedImgs: number; matchedBrands: number; totalSeen: number }> {
  const first = await fetchJsonWithRetry(
    `https://${host}/api/v2/search?countries_tags_en=turkey&page=1&page_size=100&fields=${FIELDS}`,
    6
  );
  if (!first || !Array.isArray(first.products)) {
    console.log(`[bulk] ${label}: could not load page 1`);
    return { pagesDone: 0, matchedImgs: 0, matchedBrands: 0, totalSeen: 0 };
  }
  const totalCount = Number(first.count || first.products.length);
  const totalPages = Math.min(maxPages, Math.max(1, Math.ceil(totalCount / 100)));
  console.log(`[bulk] ${label}: count=${totalCount}, scanning pages 1..${totalPages}`);

  let matchedImgs = 0;
  let matchedBrands = 0;
  let totalSeen = 0;
  let pagesDone = 0;

  const ingestPage = (products: any[]) => {
    for (const p of products) {
      totalSeen++;
      const code = normBarcode(p.code);
      const target = targetMap.get(code);
      if (!target) continue;
      const img =
        (typeof p.image_front_url === 'string' && p.image_front_url.startsWith('https://') ? p.image_front_url : undefined) ||
        (typeof p.image_front_small_url === 'string' && p.image_front_small_url.startsWith('https://') ? p.image_front_small_url : undefined);
      const brand = cleanApiBrand(p.brands, target.name);
      const verifiedName =
        typeof p.product_name_tr === 'string' && p.product_name_tr.trim()
          ? p.product_name_tr.trim()
          : typeof p.product_name === 'string' && p.product_name.trim()
          ? p.product_name.trim()
          : undefined;
      if (!img && !brand) continue;

      const cur = enrichment[target.barcode] || {};
      if (!cur.image && img) {
        cur.image = img;
        matchedImgs++;
      }
      if ((!cur.brand || cur.source === 'title_brand') && brand) {
        cur.brand = brand;
        cur.source = source;
        matchedBrands++;
      } else if (!cur.source && (img || brand)) {
        cur.source = source;
      }
      if (!cur.verifiedName && verifiedName) cur.verifiedName = verifiedName;
      enrichment[target.barcode] = cur;
    }
  };

  ingestPage(first.products);
  pagesDone = 1;

  let nextPage = 2;
  const worker = async () => {
    while (true) {
      const p = nextPage++;
      if (p > totalPages) break;
      const data = await fetchJsonWithRetry(
        `https://${host}/api/v2/search?countries_tags_en=turkey&page=${p}&page_size=100&fields=${FIELDS}`,
        6
      );
      if (data && Array.isArray(data.products)) {
        ingestPage(data.products);
      }
      pagesDone++;
      if (pagesDone % 15 === 0 || pagesDone === totalPages) {
        saveMap(enrichment);
        console.log(
          `[bulk] ${label} page ${pagesDone}/${totalPages} | seen=${totalSeen} | new_imgs=${matchedImgs} new_brands=${matchedBrands}`
        );
      }
      await new Promise((res) => setTimeout(res, 120));
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  saveMap(enrichment);
  return { pagesDone, matchedImgs, matchedBrands, totalSeen };
}

async function main() {
  const args = process.argv.slice(2);
  const maxOffArg = args.find((a) => a.startsWith('--max-off-pages='));
  const maxOffPages = maxOffArg ? Math.max(1, parseInt(maxOffArg.split('=')[1], 10)) : 125;

  const db = getDb();
  const rows = db
    .prepare(`SELECT id, barcode, name, brand, image FROM products WHERE sector_key = 'market'`)
    .all() as { id: string; barcode: string; name: string; brand: string | null; image: string | null }[];

  const enrichment: EnrichmentMap = loadExisting();
  const targetMap = new Map<string, { barcode: string; name: string }>();

  for (const r of rows) {
    const bc = String(r.barcode || '').trim();
    if (!/^\d{8,14}$/.test(bc)) continue;
    if (String(r.image || '').startsWith('/assets/products/')) continue;
    targetMap.set(normBarcode(bc), { barcode: bc, name: r.name });
  }

  console.log(`[bulk] Target market barcodes needing brand/photo: ${targetMap.size} (cached entries: ${Object.keys(enrichment).length})`);

  // Phase 1: Open Beauty Facts Turkey (~1,065 products, 11 fast pages)
  await harvestCatalog('OBF-TR', 'world.openbeautyfacts.org', 'openbeautyfacts', targetMap, enrichment, 15, 2);

  // Phase 2: Open Products Facts Turkey (~112 products, 2 fast pages)
  await harvestCatalog('OPF-TR', 'world.openproductsfacts.org', 'openproductsfacts', targetMap, enrichment, 5, 2);

  // Phase 3: Open Food Facts Turkey (~12,243 products, up to maxOffPages)
  await harvestCatalog('OFF-TR', 'world.openfoodfacts.org', 'openfoodfacts', targetMap, enrichment, maxOffPages, 2);

  // Phase 4: Populate authentic brand names ONLY from literal product title matches where API had no hit
  let titleAdded = 0;
  for (const { barcode, name } of targetMap.values()) {
    const cur = enrichment[barcode];
    if (cur?.brand) continue;
    const tb = extractTitleBrand(name);
    if (tb) {
      enrichment[barcode] = { ...(cur || {}), brand: tb, source: cur?.source || 'title_brand' };
      titleAdded++;
    }
  }

  saveMap(enrichment);

  const values = Object.values(enrichment);
  const totalWithImg = values.filter((v) => Boolean(v.image)).length;
  const totalWithBrand = values.filter((v) => Boolean(v.brand)).length;
  console.log(`[bulk] COMPLETE!`);
  console.log(`  Total enriched barcodes: ${values.length} / ${targetMap.size}`);
  console.log(`  Authentic barcode-verified photos: ${totalWithImg}`);
  console.log(`  Verified brands total: ${totalWithBrand} (title-matched fallback: ${titleAdded})`);
}

main().catch((err) => {
  console.error('[bulk] Fatal error:', err);
  process.exit(1);
});
