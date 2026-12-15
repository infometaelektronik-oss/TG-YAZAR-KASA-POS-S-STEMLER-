import { getDb } from '../db/connection.ts';
import { normalizeTurkishText } from '../db/seed.ts';
import { normalizeSectorQueryText } from './sectorCatalogEngine.ts';

export interface CategoryResolution {
  categoryId: string | null;
  posCategoryName: string;
  confidence: number;
  conflict: boolean;
  reason: string;
}

const KEYWORD_CATEGORY_RULES: { posCategory: string; keywords: string[] }[] = [
  {
    posCategory: 'SEBZE',
    keywords: ['domates', 'salatalik', 'biber', 'patates', 'sogan', 'patlican', 'kabak', 'havuc', 'ispanak'],
  },
  {
    posCategory: 'MEYVE',
    keywords: ['elma', 'armut', 'muz', 'portakal', 'mandalina', 'limon', 'cilek', 'uzum', 'karpuz', 'kavun'],
  },
  {
    posCategory: 'YEŞİLLİK',
    keywords: ['maydanoz', 'dereotu', 'roka', 'nane', 'marul', 'kivircik', 'tere', 'yesillik'],
  },
  {
    posCategory: 'ŞARKÜTERİ',
    keywords: ['sut', 'peynir', 'kasar', 'beyaz peynir', 'yogurt', 'ayran', 'tereyagi', 'yumurta', 'zeytin', 'sucuk', 'salam', 'sosis', 'bal', 'kaymak'],
  },
  {
    posCategory: 'BAKLİYAT',
    keywords: ['mercimek', 'pirinc', 'bulgur', 'nohut', 'fasulye', 'makarna', 'un', 'seker', 'tuz', 'cay', 'kahve', 'yag', 'zeytinyagi', 'aycicek', 'ekmek', 'pide', 'salca'],
  },
  {
    posCategory: 'MEYVE-2',
    keywords: ['cikolata', 'gofret', 'biskuvi', 'kraker', 'sakiz', 'cips', 'kuruyemis', 'findik', 'ceviz', 'fistik', 'badem', 'sekerleme', 'top', 'oyuncak'],
  },
  {
    posCategory: 'TEMİZLİK',
    keywords: [
      'deterjan', 'sabun', 'sampuan', 'kagit havlu', 'tuvalet kagidi', 'pecete', 'camasir suyu', 'yumusatici', 'bulasik',
      'su', 'maden suyu', 'kola', 'cola', 'gazoz', 'fanta', 'sprite', 'meyve suyu', 'soguk cay', 'icecek',
      'bardak', 'cakmak', 'aspirin', 'gripin', 'tylol', 'eczane',
    ],
  },
  {
    posCategory: 'KADIN PARFÜM',
    keywords: ['kadin parfum', 'parfum kadin', 'eau de parfum', 'edp', 'edt', 'koku', 'parfum', 'dekant', 'deodorant'],
  },
  {
    posCategory: 'TELEFON',
    keywords: ['akilli telefon', 'smartphone', 'iphone', 'samsung galaxy', 'cep telefonu'],
  },
  {
    posCategory: 'SES & KULAKLIK',
    keywords: ['kulaklik', 'bluetooth kulaklik', 'anc', 'hoparlor'],
  },
  {
    posCategory: 'ÜST GİYİM',
    keywords: ['tisort', 't-shirt', 'gomlek', 'kazak', 'sweatshirt', 'giyim'],
  },
  {
    posCategory: 'KÖPEK MAMASI',
    keywords: ['kopek mamasi', 'kedi mamasi', 'pet mama'],
  },
  {
    posCategory: 'ELEKTRİKLİ',
    keywords: ['matkap', 'vidalama', 'taslama', 'hirdavat'],
  },
];

export function resolveCategoryForProduct(options: {
  title: string;
  categoryHint?: string;
  allowAutoCreateRootCategory?: boolean;
}): CategoryResolution {
  const db = getDb();
  const normHint = normalizeSectorQueryText(options.categoryHint || '');
  const normTitle = normalizeSectorQueryText(options.title || '');
  const combined = `${normHint} ${normTitle}`.trim();

  const existingCategories = db
    .prepare('SELECT id, name, slug, pos_category_key, synonyms_json FROM product_categories WHERE is_approved = 1')
    .all() as {
      id: string;
      name: string;
      slug: string;
      pos_category_key: string;
      synonyms_json: string;
    }[];

  // 1. Direct match or synonym match from DB categories
  if (normHint) {
    for (const cat of existingCategories) {
      if (normalizeTurkishText(cat.name) === normHint || cat.slug === normHint) {
        return {
          categoryId: cat.id,
          posCategoryName: cat.pos_category_key,
          confidence: 100,
          conflict: false,
          reason: `Doğrudan kategori eşleşmesi: ${cat.pos_category_key}`,
        };
      }
      try {
        const synonyms: string[] = JSON.parse(cat.synonyms_json || '[]');
        if (synonyms.some((s) => normHint.includes(normalizeTurkishText(s)))) {
          return {
            categoryId: cat.id,
            posCategoryName: cat.pos_category_key,
            confidence: 95,
            conflict: false,
            reason: `Eş anlamlı kategori eşleşmesi: ${cat.pos_category_key}`,
          };
        }
      } catch {
        // ignore bad json
      }
    }
  }

  // 2. Keyword rule matching against title & category hint
  for (const rule of KEYWORD_CATEGORY_RULES) {
    if (rule.keywords.some((kw) => combined.includes(kw))) {
      const catRow = existingCategories.find((c) => c.pos_category_key === rule.posCategory);
      return {
        categoryId: catRow?.id || null,
        posCategoryName: rule.posCategory,
        confidence: 90,
        conflict: false,
        reason: `Anahtar kelime kuralı -> ${rule.posCategory}`,
      };
    }
  }

  // 3. Fallback to KARMA (never create silent arbitrary root categories!)
  const karmaCat = existingCategories.find((c) => c.pos_category_key === 'KARMA');
  return {
    categoryId: karmaCat?.id || null,
    posCategoryName: 'KARMA',
    confidence: 70,
    conflict: false,
    reason: 'Varsayılan KARMA kategorisine yerleştirildi (yeni kök kategori izinsiz oluşturulmadı).',
  };
}
