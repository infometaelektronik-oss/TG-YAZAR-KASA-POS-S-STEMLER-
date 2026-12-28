export const MARKET_CATEGORIES = [
  'KARMA',
  'FIRIN & EKMEK',
  'SÜT & KAHVALTILIK',
  'ŞARKÜTERİ & ET',
  'MANAV & YEŞİLLİK',
  'TEMEL GIDA & BAKLİYAT',
  'İÇECEK',
  'ÇAY & KAHVE',
  'ATIŞTIRMALIK',
  'KURUYEMİŞ',
  'DONDURMA & DONUK',
  'TEMİZLİK & DETERJAN',
  'KAĞIT ÜRÜNLERİ',
  'KİŞİSEL BAKIM',
  'BEBEK & ANNE',
  'EVCİL HAYVAN',
  'TÜTÜN & ÇAKMAK',
  'EV & YAŞAM',
  'GENEL & DİĞER',
] as const;

export type MarketCategoryKey = (typeof MARKET_CATEGORIES)[number];

/**
 * Turkish-safe lowercase/ASCII folding so 'İ' -> 'i', 'I' -> 'i', 'Ş' -> 's', 'Ğ' -> 'g', etc.
 * Eliminates JS `.toLowerCase()` combining-dot bug ('KİNDER'.toLowerCase() !== 'kinder').
 */
export function foldTurkishSearchText(input: string | null | undefined): string {
  if (!input) return '';
  return String(input)
    .replace(/İ/g, 'i')
    .replace(/I/g, 'ı')
    .toLocaleLowerCase('tr-TR')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBarcodeForMatch(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw).trim().replace(/[\s\r\n\t-]+/g, '').toUpperCase();
}

export function matchBarcodeCandidates(
  targetRaw: string,
  productBarcode: string,
  pluCode?: string,
  manufacturerCode?: string,
  unitConversions?: { packBarcode?: string; boxBarcode?: string }
): boolean {
  const target = normalizeBarcodeForMatch(targetRaw);
  if (!target) return false;

  const targetDigits = target.replace(/^0+/, '') || target;
  const targetNumericOnly = target.replace(/^[A-Z]+/, '');

  const checkOne = (candidateRaw?: string): boolean => {
    if (!candidateRaw) return false;
    const cand = normalizeBarcodeForMatch(candidateRaw);
    if (!cand) return false;
    if (cand === target) return true;

    // Leading-zero normalization (EAN-13 <-> UPC-A 12-digit, short PLU '000001' <-> '1')
    const candDigits = cand.replace(/^0+/, '') || cand;
    if (/^\d+$/.test(cand) && /^\d+$/.test(target) && candDigits === targetDigits) {
      return true;
    }

    // Strip leading non-numeric prefix (e.g., 'A8690536845125' <-> '8690536845125')
    const candNumericOnly = cand.replace(/^[A-Z]+/, '');
    if (
      candNumericOnly.length >= 6 &&
      targetNumericOnly.length >= 6 &&
      candNumericOnly === targetNumericOnly
    ) {
      return true;
    }
    return false;
  };

  return (
    checkOne(productBarcode) ||
    checkOne(pluCode) ||
    checkOne(manufacturerCode) ||
    checkOne(unitConversions?.packBarcode) ||
    checkOne(unitConversions?.boxBarcode)
  );
}

interface ClassificationRule {
  category: MarketCategoryKey;
  patterns: RegExp[];
  exclude?: RegExp;
}

// Strict precedence:
// 1. Tobacco & vapes (excluding candy like "kent olips" or "kibrit patates")
// 2. Pet food
// 3. Baby care
// 4. Cleaning & detergents
// 5. Personal care & pharmacy basics
// 6. Cold beverages (before ice cream so "ice tea", "ice break" stay drinks, and before produce!)
// 7. Hot tea & coffee (before paper so "poşet çay", "nescafe poşet" stay tea/coffee!)
// 8. Paper products & disposables
// 9. Snacks, chocolate, biscuits, chips, candy (before bakery/meat/produce so "balık kraker", "hindi cevizi", "lays fırından", "rocco jelly pizza" stay snacks!)
// 10. Ice cream & frozen foods
// 11. Pantry, sauces, oils, pasta, soup, noodles, pickles, vinegar (before produce/meat!)
// 12. Nuts & dried fruit
// 13. Dairy & breakfast
// 14. Deli, meat & seafood
// 15. Bakery & bread
// 16. Fresh produce (fruits, vegetables, greens)
// 17. Home, electronics, stationery, toys & hardware
const CLASSIFICATION_RULES: ClassificationRule[] = [
  {
    category: 'TÜTÜN & ÇAKMAK',
    exclude: /\b(olips|kibrit patates|led\b|ampul|watt|\d+\s?lm\b|e27)\b/,
    patterns: [
      /\b(sigara|tutun|marlboro|parliament|parlement|parliment|winston|camel|lark|kent\b|muratti|chesterfield|pall ?mall|davidoff|rothmans|monte ?carlo|tekel ?2000|tekel ?2001|viceroy|west\b|slims?|slender|touch blue|captain black|midnight|aqua blue|night blue|sky blue|edge\b|acakmak|cakmak|clipper|cricket|kibrit|ocb|sarma kagidi|nargile|kultabag|vozol|vaz0)/,
      /\b(l\.?\s?m\.?|pl midnight|marlo)\b/,
    ],
  },
  {
    category: 'EVCİL HAYVAN',
    patterns: [
      /\b(kedi|kopek|evcil|whiskas|felix|friskies|pedigree|pro ?plan|kus yemi|kusu yemi|muhabbet kusu|balik yemi|kedi kumu|yas mama|odul mama|bona ?cibo|enjoy|champion)\b/,
    ],
  },
  {
    category: 'BEBEK & ANNE',
    patterns: [
      /\b(bebek|bebe\b|prima|molfix|evy ?baby|huggies|canbebe|bebelac|aptamil|hero ?baby|hipp|devam sut|cicibebe|emzik|biberon|pisik|dalin|uni ?baby|cocuk bez|yenidogan|newborn|baby\b)/,
      /\bsleepy\b.*(beb|kulot|bez|isl|havlu|no\b|\d)/,
      /^sleepy$/,
    ],
  },
  {
    category: 'TEMİZLİK & DETERJAN',
    patterns: [
      /\b(deterjan|camasir|bulasik|fairy|pril|finish|mintax|yumusatici|yumos|vernel|ariel|omo|persil|tursil|bingo|alo\b|cif\b|asperox|porcoz|domestos|nilem|asprin\b|ace\b|mr\.? ?muscle|kirec|yag coz|cam ?sil|yuzey|wc ?blok|klozet|lavabo|acici|sunger|suger|bulasik teli|mop\b|vileda|cop\s*(poset|torb)|oda koku|bocek|raid|sinek|hasere|naftalin|leke cikar|calgon|kosla|vanish|perwoll|rinso|abc\b|viking|highgenic|selsil|temizlik|paslanmaz|parlatici|jel kapsul|tablet bulasik|tuz\s*ruhu|mikrofiber|silgi sunger|kuregi|supurge|fare|karinca|bref|air ?wick|glade|febreze|nev sil|ozpak|floppy|lady miss|leyd mis|ayakkabi boya)/,
    ],
  },
  {
    category: 'KİŞİSEL BAKIM',
    patterns: [
      /\b(sampuan|sac krem|sac boya|sac sprey|dus jel|dusak|sabun|sivi sabun|kati sabun|el krem|vucut|losyon|dis macun|dis firca|colgate|signal|ipana|sensodyne|oral-?b|listerine|agiz su|agiz sprey|gargara|deodorant|deo\b|parfum|roll-?on|rexona|axe\b|nivea|dove\b|garnier|loreal|elseve|elidor|pantene|head ?&? ?shoulders|clearman|clear\b|blendax|gliss|bioblas|palette|kolonya|tiras|tras\b|jilet|bicak|gillette|arko|permatik|derby|derbi|mach ?3|blue ?3|orkid|kotex|molped|gunluk ped|hijyenik ped|ped\b|tampon|makyaj|aseton|pamuk|kulak cubuk|kulak pamug|yarabandi|yara band|flaster|vazelin|dudak|lip\b|prezervatif|durex|okey\b|buzzer|agda|tuy dok|veet|jole|wax|briyantin|tarak|toka|tirnak|cimbiz|banyo|kese|eldiven|maske|dezenfektan|oksijen|tendirdiyot|baticon|aspirin|gripin|tylol|novalgin|pastil|vicks|burun|krem\b|merhem|bakim|palmolive|duru\b|haci ?sakir|fax\b|activex|protex|johnsons|bebek yag|cilt|peeling|serum|tonik|neutrogena|gabrini|lux\b|banat\b|osako|ayak|topuk|ponza|kulakl)/,
    ],
  },
  {
    category: 'İÇECEK',
    exclude: /\b(dondurma|algida|magnum|cornetto|karted|carte|twister|calippo|jell|jelibon|haribo|bebeto|sakiz|seker|lolipop|rocco|cikolata|gofret|biskuvi|kek\b|cips|sirk\w*|vefa|salca|tursu|baharat|corba|bulyon|noodle|indomie|eriste|baniddo|garilla)\b/,
    patterns: [
      /\b(ice ?tea|soguk cay|fus\s?tea|fuse ?tea|didi\b|lipton.*(mango|seftali|limon|karpuz|500|330|1 ?l|1\.5|karisik|meyv|cay1l)|soguk kahve|ice break|iced coffee|frappe|coca ?cola|cococala|kola|cola|pepsi|fanta|sprite|yedigun|gazoz|uludag|camlica|fruko|nigde|beypazari|kizilay|sirma|erikli|hayat|damla|pinar su|cobanpinar|avsar|saka\b|fuska|su\b|maden su|soda|meyve su|m\.?\s?nekt|nektar|cappy|capyy|cuppy|dimes|tamek|juss|limonata|salgam|boza|enerji|energy|just power|red ?bull|redbul|monster|burn\b|powerade|gatorade|schweppes|tonik|smoothie|milkshake|capri ?sun|sunny\b|pin\s+(orange|reyhan)|aroma\s+(visne|seftali|portakal|kayisi|karisik|elma)|visne cam|seftali cam|karpuz nane|ice limon|portakalli|0\.?5 ?(l|ml)|1\.?5 ?l|330 ?ml|link\b|tang\b|oralet|toz icecek|serbet|sirup|suy\b|suyu\b|karadut\b)/,
      /\b(ayran|kefir)\b/, // keep overridden to SÜT & KAHVALTILIK below
    ],
  },
  {
    category: 'ÇAY & KAHVE',
    exclude: /\b(ice ?tea|soguk cay|soguk kahve|ice break|kek\b|biskuvi|cikolata|gofret|dondurma)\b/,
    patterns: [
      /\b(cay\b|cayi|caykur|rize|turist|filiz|kamelya|tiryaki|altinbas|dogus|dogadan|earl ?grey|bergamot|yesil cay|bitki cay|ihlamur|adacay|papatya|rezene|kusburnu|nane limon|form cay|lipton|kahve|nescafe|neskafe|neskahve|jacobs|tchibo|mehmet efendi|kurukahveci|turk kahv|hatir\b|filtre kahv|espresso|cappuccino|latte|mocha|macchiato|3u1|3'u 1|2si1|2'si 1|coffee ?mate|kahve krema|salep|sahlep|sicak cikolata|kakao icecek|demlik|sallama|yellow label|dogu karadeniz)/,
    ],
  },
  {
    category: 'KAĞIT ÜRÜNLERİ',
    exclude: /\b(lipton|cay|nescafe|kahve|capyy|meyve su|pipetli)\b/,
    patterns: [
      /\b(tuvalet kagi|kagit havlu|havlu\b|pecete|mendil|islak mendil|cep mendil|kutu mendil|selpak|solo\b|familia|papia|maylo|focus|teno|dolce.*havlu|strec|aluminy|aliminyofolyo|folyo|pisirme kagi|yagli kagit|buzdol|koroplast|koroplst|fermuarli|poset\b|karton bardak|pet bardak|plastik bardak|karton tabak|plastik tabak|plastik catal|pipet\b|kurdan|cop sis|kese kagit|kagit tabak)/,
    ],
  },
  {
    category: 'ATIŞTIRMALIK',
    patterns: [
      /\b(cikolata|ciko|chocolate|gofret|vafer|biskuvi|biskuv|kraker|kek\b|keki|kekstra|kurabiye|cips|cipso|cipss|cipi|cheetos|lay'?s|lays|doritos|ruffles|pringles|patos|cerezza|cerezos|ceraza|sambos|cubuk|sakiz|falim|vivident|mentos|first|nazar|olips|polo\b|seker|sekr|bonbon|bonibon|jelibon|jel\b|jell|jely|jletin|haribo|bebeto|starmix|solucan|lokum|cezerye|pisman|pismaniye|bar\b|nut bar|halley|albeni|metro|snickers|twix|mars|bounty|kitkat|kinder|milka|ulker|ulkeer|eti\b|etii|tutku|negro|nero|burcak|probis|hosbes|popkek|topkek|browni|brovni|luppo|ozmo|biscolata|tadelle|hanimeller|biskrem|cizi|krispi|gong|dido|laviva|cokoprens|cokonat|caramio|carmio|ikram|dankek|olala|benimo|benim o|petibor|petit beurre|petito|crax|toblerone|ferrero|rocher|raffaello|raffello|m&m|skittles|lolipop|lollipop|rocco|chupa|topitop|kakaolu|sutlu cikolata|bitter|beyaz cikolata|beyoglu|patlak|popcorn|aypop|corn\b|keloglan|draje|akide|macun|pamuk seker|karamela|wafers|wafer|cracker|cookie|chips|candy|gum\b|marshmallow|marsmelow|cremo|gofrik|canga|piko|rulokat|9 ?kat|dokuz kat|bifa|solen|tayas|karmen|korsini|patiswiss|alpella|harby|damak|coco ?star|cino\b|cin\b|sosbom|dubai|banido|baniddo|bakibon|bumbum|bom bom|combo|double joy|joytop|toybox|today|kanky|citir|cakil tasi|nello|wacky|stick|dracoola|canpetek|capri\b|keep ?fresh|uzman|utad|tadimca|gorilla|garilla|algon|porotein|protein|tambol|k\.?\s?dunyasi|capy|buble|classics|lezzet bomba|suprix|surpriz|pingu|adios|kibrit patates|kat kat tat|puf\b|bolci|kruvasan|kuruvasan|croissant|intense)\b/,
      /\b(sadece sakiz|tekli sakiz|baklava dessert)\b/,
    ],
  },
  {
    category: 'DONDURMA & DONUK',
    patterns: [
      /\b(dondurma|algida|magnum|cornetto|nogger|carte ?d[`']?or|cartedor|panda\b|golf\b|maras|frigola|frigo\b|buz\b|buzparmak|milfoy|donuk|nugget|kroket|pizza|hamburger kofte|patates dondurulmus|bezelye donuk|ice cream|twister|calippo|solero|bomba dondurma|cin manti|max (duo|gokkusagi|karpi|visi|twister))\b/,
    ],
  },
  {
    category: 'TEMEL GIDA & BAKLİYAT',
    patterns: [
      /\b(pirinc|princ|bulgur|bugday|biugday|mercimek|nohut|fasulye|fasuye|barbunya|borulce|bakliyat|makarna|spagetti|burgu|fiyonk|kalem makarna|sehriye|eriste|kuskus|un\b|unu\b|galet[ea] unu|irmik|nisasta|seker|toz seker|kup seker|esmer seker|pudra seker|tuz\b|tuzluk|billur|iyotlu|kaya tuzu|siviyag|ay ?cicek|zeytinyag|misirozu|kanola|findik yag|salca|tursu|kornison|sos\b|sosu\b|ketcap|mayonez|hardal|sirk\w*|vefa\b|nar eksisi|limon su|limon sos|baharat|karabiber|pul biber|kimyon|kekik|nane\b|tarcin|sumak|isot|zerdecal|kori|susam|corek otu|vanilya|vanilin|kabartma toz|karbonat|maya|bulyon|corba|knor\b|knorr|noodle|indomi|indomie|manti|harc|pane|kizartma|puding toz|krem santi|jole|sarma|yaprak sarma|garnitur|kozlenmis|duru bakliyat|reis|yayla|filiz makarna|barilla|ankara makarna|pastavilla|mutlu makarna|oba makarna|tat\b|tukas|burcu|oncu|yurt|tamek|heinz|calve|hellmann|yudum|komili|kristal|taris|abali|biryag|orkide|turna|sole|soke|sinangil|tellioglu|dr\.? ?oetker|pakmaya|kenton|bagdat|arifoglu|erdinc|vatan\b|besler|goze\b|vinsu|doysev|dogranmis domates|biberiye)\b/,
    ],
  },
  {
    category: 'KURUYEMİŞ',
    patterns: [
      /\b(kuruyemis|cerez|findik|fistik|ceviz|badem|kaju|kaajuu|cekirdek|aycekirdegi|kabak cekirdek|leblebi|kuru uzum|kuru kayisi|kuru incir|hurma|pestil|kome|soslu misir|misir kavrulmus|antep fistik|yer fis|tadim|peyman|papagan|cig badem|kavrulmus|nutmaster|naturel cig|taco citir|vatancinmisir|misir\b)/,
    ],
  },
  {
    category: 'SÜT & KAHVALTILIK',
    patterns: [
      /\b(sut\b|sutu|sutlu tatli|yogurt|yogurd|ayran|kefir|peynir|py\.|kasar|tost pey|bahcivan|bahci|beyaz peynir|tulum|lor\b|labne|ezine|cheddar|mozzarella|krem peynir|ucgen peynir|tel peynir|orgu peynir|hellim|cokelek|dil peynir|koy peynir|tereyag|terem\b|margarin|sana\b|becel|bizim yag|kaymak|krema|yumurta|zeytin|siyah zeytin|yesil zeytin|gemlik|bal\b|bali\b|balparmak|suzme bal|petek bal|recel|seyidoglu|marmelat|pekmez|tahin|helva|findik ezme|fistik ezme|krem cikolata|nutella|sarelle|banada|cokorel|fiskokrem|kahvalti|misir gevregi|gevrek|corn ?flakes|granola|musli|yulaf|nesquik|sut burger|danino|danette|danone|activia|puding|eker\b|profiterol|muhallebi|supangle|tavukgogsu|keskul|kazandibi|sutas|pinar|sek\b|icim|birsah|dost\b|kerem|ekici|tahildar|kahvaltilik|arslan tost)/,
    ],
  },
  {
    category: 'ŞARKÜTERİ & ET',
    patterns: [
      /\b(sucuk|salam|sosis|pastirma|jambon|kavurma|fume|tavuk|pilic|hindi\b(?!stan)|dana|kuzu|kiyma|kofte|biftek|antrikot|bonfile|doner|tantuni|cigkofte|ciger|balik|ton balik|dardanel|hamsi|sardalya|uskumru|palamut|somon|kalamar|karides|midye|acbitir|maret|namet|apikoglu|polonez|ersan|banvit|beypilic|senpilic|erpilic|danet|kangal|kokorec|iskembe|paca|pastirmali|kavurmali|jambonlu|sucuklu|salamli)\b/,
    ],
  },
  {
    category: 'FIRIN & EKMEK',
    patterns: [
      /\b(ekmek|ekmeg|pide|ramazan pide|simit|pogaca|acma|lavas|yufka|bazlama|gozleme|tost ekmek|kepekli|cavdar|tam bugday|sandvic|hamburger ekmek|uno\b|undano|galeta|grissini|peksimet|borek|corek|katmer|kandil|pasta tabani|pandispanya|ekler|pasta\b|baklava|kadayif|kunefe|gullac|revani|sekerpare|tulumba|unlu|firin|hasat|san tatli)\b/,
    ],
  },
  {
    category: 'MANAV & YEŞİLLİK',
    exclude: /\b(sirke|sirk|salca|tursu|pet\b|vefa|meyve soleni)\b/,
    patterns: [
      /\b(domates|salatalik|patates|sogan|biber|carliston|kapya|patlican|kabak|havuc|turp|pancar|brokoli|karnabahar|lahana|ispanak|pirasa|kereviz|enginar|bamya|fasulye taze|barbunya taze|elma|armut|muz|portakal|mandalina|limon|greyfurt|nar\b|ayva|seftali|nektarin|kayisi taze|erik|kiraz|visne|cilek|ahududu|bogurtlen|karpuz|kavun|uzum|incir taze|kivi|ananas|avokado|mango|maydanoz|dereotu|roka|tere|marul|kivircik|iceberg|nane taze|yesil sogan|semizotu|reyhan|feslegen|sarimsak|zencefil taze|mantar|yesillik|sebze|meyve)\b/,
    ],
  },
  {
    category: 'EV & YAŞAM',
    patterns: [
      /\b(pil\b|duracell|varta|energizer|gp\b|ampul|led\b|thorlight|lamba|floresan|bant\b|bandi|koli band|elektrik band|yapistirici|japon|uhu|pattex|silikon|civi|vida|tornavida|pense|anahtar|kilit|semsiye|corap|mujde|dizalti|terlik|bere|atki|oyuncak|plastik top|top\b|balon|kalem|tukenmez|kursun kalem|defter|silgi|kalemtiras|makas|kirtasiye|canta|mum\b|dogum gunu|mangal|komur|masa\b|kupa|cam bardak|tava|tencere|cezve|caydanlik|catal|kasik|kavanoz|saklama kap|kapak|oto\b|cam suy|antifriz|silecek|arac koku|kablo|sarj|priz|uzatma|fener|hesap makine|zarf|dosya|hortum|boya|aski|mandal|kase|sise|termos|suzgec|rende|figur|lol\b|surprise|suprise|stitch|labubu|hello kitty|kablosuz|dvd|kolye|esarp)\b/,
    ],
  },
];

export function classifyMarketProduct(
  name: string,
  brand?: string | null,
  currentCategory?: string | null
): MarketCategoryKey {
  const combined = foldTurkishSearchText(`${name || ''} ${brand || ''}`);
  if (!combined) return 'GENEL & DİĞER';

  // Exact/priority overrides for Turkish retail edge cases
  if (combined === 'ekmek' || combined === 'ramazan pidesi') return 'FIRIN & EKMEK';
  if (combined === 'muhtelif satis') return 'GENEL & DİĞER';
  if (/\bayran\b|\bkefir\b/.test(combined)) return 'SÜT & KAHVALTILIK';
  if (/\bfirindan\b.*\bhasat\b/.test(combined)) return 'ATIŞTIRMALIK';
  if (
    /\bsirk\w*|\bvefa\b/.test(combined) &&
    !/\b(cips|lays|lay's|doritos|ruffles|pringles|patos|kraker)\b/.test(combined)
  ) {
    return 'TEMEL GIDA & BAKLİYAT';
  }

  for (const rule of CLASSIFICATION_RULES) {
    if (rule.exclude && rule.exclude.test(combined)) continue;
    for (const pat of rule.patterns) {
      if (pat.test(combined)) {
        return rule.category;
      }
    }
  }

  // Fallback: keep meaningful existing category if it's already a valid Turkish market category
  const existingUpper = (currentCategory || '').trim().toLocaleUpperCase('tr-TR');
  if (
    existingUpper &&
    existingUpper !== 'GENEL' &&
    existingUpper !== 'KARMA' &&
    existingUpper !== 'MEYVE-2' &&
    (MARKET_CATEGORIES as readonly string[]).includes(existingUpper)
  ) {
    return existingUpper as MarketCategoryKey;
  }

  return 'GENEL & DİĞER';
}
