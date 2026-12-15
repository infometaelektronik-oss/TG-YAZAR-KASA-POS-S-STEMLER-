import { GoogleGenAI, Type } from '@google/genai';
import { getDb } from '../db/connection.ts';
import { getActiveSectorSqlFilter } from '../pos/businessService.ts';
import { normalizeTurkishText } from '../db/seed.ts';

export interface VoiceCheckoutMatchedLine {
  productId: string;
  barcode: string;
  name: string;
  unit: string;
  unitPrice: number;
  quantity: number;
  vatRate: number;
  total: number;
  spokenPhrase: string;
  confidence: number;
}

export interface VoiceCheckoutAmbiguousChoice {
  spokenPhrase: string;
  quantity: number;
  candidates: Array<{
    productId: string;
    barcode: string;
    name: string;
    unit: string;
    unitPrice: number;
    vatRate: number;
    score: number;
  }>;
}

export interface VoiceCheckoutParseResult {
  rawCommand: string;
  matchedLines: VoiceCheckoutMatchedLine[];
  ambiguousItems: VoiceCheckoutAmbiguousChoice[];
  unmatchedTokens: string[];
  estimatedTotal: number;
  engineUsed: 'turkish_nlp' | 'gemini_assisted';
}

const TURKISH_WORD_NUMBERS: Record<string, number> = {
  bir: 1,
  tek: 1,
  iki: 2,
  uc: 3,
  dort: 4,
  bes: 5,
  alti: 6,
  yedi: 7,
  sekiz: 8,
  dokuz: 9,
  on: 10,
  onbir: 11,
  oniki: 12,
  onbes: 15,
  yirmi: 20,
  otuz: 30,
  kirk: 40,
  elli: 50,
  yarim: 0.5,
  ceyrek: 0.25,
};

const QUANTITY_UNIT_WORDS = new Set([
  'adet',
  'tane',
  'paket',
  'kutu',
  'sise',
  'bardak',
  'fincan',
  'porsiyon',
  'dilim',
  'kilo',
  'kilogram',
  'kg',
  'litre',
  'lt',
  'demet',
  'koli',
  'set',
  'cift',
  'metre',
  'm',
]);

const FILLER_PHRASES = [
  /\bhesapla\b/g,
  /\bsepete\s+ekle\b/g,
  /\bekle\b/g,
  /\btoplam[iı]?\s+ne\s+kadar\b/g,
  /\bne\s+kadar\b/g,
  /\btutar[iı]?\b/g,
  /\blutfen\b/g,
  /\balayim\b/g,
  /\bolsun\b/g,
  /\bverir\s+misin\b/g,
  /\bver\b/g,
];

function extractMeasureTokens(normText: string): string[] {
  const matches = normText.match(/\b\d+(?:\.\d+)?\s*(?:gr|gramlik|gram|g|kg|ml|cl|lt|l|gb|tb|watt|w|v)\b/g);
  return (matches || []).map((m) =>
    m
      .replace(/gramlik/g, 'g')
      .replace(/gram/g, 'g')
      .replace(/gr\b/g, 'g')
      .replace(/\s+/g, '')
  );
}

function parseLeadingQuantity(normClause: string): {
  quantity: number;
  gramWeightKg: number | null;
  remainder: string;
  weightStrippedRemainder: string | null;
} {
  const tokens = normClause.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return { quantity: 1, gramWeightKg: null, remainder: '', weightStrippedRemainder: null };
  }

  let qty: number | null = null;
  let consumed = 0;
  let gramWeightKg: number | null = null;
  let weightStrippedRemainder: string | null = null;

  const first = tokens[0].replace(',', '.');
  const second = (tokens[1] || '').replace(',', '.');

  // Check if leading number is actually a product size like "200g ekmek" or "500 ml su"
  const isSizeToken = /^(?:g|gr|gram|gramlik|ml|cl|lt|l|gb|tb|cm|mm|v|w)$/i.test(second);

  if (!isSizeToken) {
    if (/^\d+(?:\.\d+)?$/.test(first)) {
      qty = parseFloat(first);
      consumed = 1;
      if (second === 'bucuk') {
        qty += 0.5;
        consumed = 2;
      } else if (QUANTITY_UNIT_WORDS.has(second)) {
        consumed = 2;
      }
    } else if (TURKISH_WORD_NUMBERS[first] !== undefined) {
      qty = TURKISH_WORD_NUMBERS[first];
      consumed = 1;
      // Handle "iki bucuk" or "on iki"
      if (second === 'bucuk') {
        qty += 0.5;
        consumed = 2;
      } else if (first === 'on' && TURKISH_WORD_NUMBERS[second] !== undefined && TURKISH_WORD_NUMBERS[second] < 10) {
        qty += TURKISH_WORD_NUMBERS[second];
        consumed = 2;
      }
    }
  }

  // Consume trailing unit indicator (e.g. "iki adet ...", "yarim kilo ...")
  while (consumed < tokens.length && QUANTITY_UNIT_WORDS.has(tokens[consumed])) {
    consumed++;
  }

  // Handle "bir bucuk kilo ..."
  if (tokens[consumed] === 'bucuk' && qty !== null) {
    qty += 0.5;
    consumed++;
    if (tokens[consumed] && QUANTITY_UNIT_WORDS.has(tokens[consumed])) consumed++;
  }

  // Handle spoken weight like "500g domates" or "250 gram kiyma" -> gramWeightKg = 0.5 / 0.25
  const gMatch = tokens[0]?.match(/^(\d+(?:\.\d+)?)g$/);
  if (qty === null && gMatch && tokens.length > 1) {
    const grams = parseFloat(gMatch[1]);
    if (Number.isFinite(grams) && grams > 0 && grams <= 5000) {
      gramWeightKg = Number((grams / 1000).toFixed(3));
      weightStrippedRemainder = tokens.slice(1).join(' ').trim();
    }
  } else if (qty === null && /^\d+(?:\.\d+)?$/.test(first) && (second === 'gram' || second === 'gr' || second === 'g')) {
    const grams = parseFloat(first);
    if (Number.isFinite(grams) && grams > 0 && grams <= 5000 && tokens.length > 2) {
      gramWeightKg = Number((grams / 1000).toFixed(3));
      weightStrippedRemainder = tokens.slice(2).join(' ').trim();
    }
  }

  const remainder = tokens.slice(consumed).join(' ').trim();
  return {
    quantity: qty && qty > 0 ? Number(qty.toFixed(3)) : 1,
    gramWeightKg,
    remainder: remainder || normClause,
    weightStrippedRemainder,
  };
}

function splitSpokenClauses(rawText: string): string[] {
  let clean = normalizeTurkishText(rawText)
    .replace(/\b(\d+)\s+graml[iı]k\b/g, '$1g')
    .replace(/\b(\d+)\s+gram\b/g, '$1g')
    .replace(/\b(\d+)\s+kiloluk\b/g, '$1kg')
    .replace(/\b(\d+)\s+litrelik\b/g, '$1l');

  for (const rx of FILLER_PHRASES) {
    clean = clean.replace(rx, ' ');
  }

  // Split on commas, semicolons, "ve", or boundary before a new numeric/word quantity
  const primaryParts = clean
    .split(/[,;+\n]+|\bve\b/g)
    .map((s) => s.trim())
    .filter(Boolean);

  const numberStarterRx =
    /\s+(?=(?:\d+(?:[.,]\d+)?\s+(?!g\b|kg\b|ml\b|l\b|lt\b)|(?:bir|iki|uc|dort|bes|alti|yedi|sekiz|dokuz|on|yarim)\s+(?!gram|ml|lt)))/g;

  const clauses: string[] = [];
  for (const part of primaryParts) {
    const subParts = part.split(numberStarterRx).map((s) => s.trim()).filter(Boolean);
    clauses.push(...subParts);
  }
  return clauses;
}

function scoreProductCandidate(queryNorm: string, product: any, activeSector?: string): number {
  const prodNorm = normalizeTurkishText(
    `${product.name || ''} ${product.brand || ''} ${product.model || ''}`
  )
    .replace(/\b(\d+)\s*(?:gram|gr|g)\b/g, '$1g')
    .replace(/\b(\d+)\s*(?:litre|lt|l)\b/g, '$1l')
    .replace(/\b(\d+)\s*ml\b/g, '$1ml');

  if (!queryNorm || !prodNorm) return 0;
  if (prodNorm === queryNorm) return 100;

  const qMeasures = extractMeasureTokens(queryNorm);
  const pMeasures = extractMeasureTokens(prodNorm);

  // Measure mismatch penalty: "200g ekmek" should NOT silently match "250g ekmek"
  if (qMeasures.length > 0 && pMeasures.length > 0) {
    const hasExactMeasure = qMeasures.some((qm) => pMeasures.includes(qm));
    if (!hasExactMeasure) return 18;
  }

  const normalizeTurkishStem = (tok: string): string => {
    if (tok.length <= 3) return tok;
    if (tok.endsWith('gi') && tok.length >= 5) return `${tok.slice(0, -2)}k`;
    if (tok.endsWith('gu') && tok.length >= 5) return `${tok.slice(0, -2)}k`;
    if (tok.endsWith('du') && tok.length >= 5) return `${tok.slice(0, -2)}t`;
    if (tok.endsWith('si') && tok.length >= 5) return tok.slice(0, -2);
    if (tok.endsWith('yi') && tok.length >= 5) return tok.slice(0, -2);
    if (tok.endsWith('yu') && tok.length >= 5) return tok.slice(0, -2);
    if ((tok.endsWith('i') || tok.endsWith('u')) && tok.length >= 5) return tok.slice(0, -1);
    return tok;
  };

  const qTokens = queryNorm.split(/\s+/).filter((t) => t.length >= 2);
  const pTokens = prodNorm.split(/\s+/).filter((t) => t.length >= 2);
  if (qTokens.length === 0 || pTokens.length === 0) return 0;

  let matchedQueryTokens = 0;
  let partialBoost = 0;

  for (const qt of qTokens) {
    const qtStem = normalizeTurkishStem(qt);
    if (pTokens.includes(qt) || pTokens.some((pt) => normalizeTurkishStem(pt) === qtStem)) {
      matchedQueryTokens += 1;
    } else if (pTokens.some((pt) => pt.startsWith(qt) || qt.startsWith(pt) || pt.includes(qt))) {
      matchedQueryTokens += 0.78;
      partialBoost += 2;
    }
  }

  const queryCoverage = matchedQueryTokens / qTokens.length;
  const prodCoverage = matchedQueryTokens / Math.max(1, pTokens.length);

  if (queryCoverage < 0.45) return Math.round(queryCoverage * 40);

  let score = queryCoverage * 68 + prodCoverage * 24 + partialBoost;
  if (prodNorm.includes(queryNorm)) score += 10;
  if (activeSector && product.sector_key === activeSector) score += 3;
  if (qMeasures.length > 0 && pMeasures.some((pm) => qMeasures.includes(pm))) score += 8;

  return Math.min(99, Math.round(score));
}

async function parseViaGeminiFallback(
  rawCommand: string,
  catalogSample: Array<{ id: string; name: string; price: number; unit: string }>
): Promise<Array<{ productId: string; quantity: number }> | null> {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key.length <= 10) return null;

  try {
    const ai = new GoogleGenAI({
      apiKey: key,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    const resp = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Kasiyer sesli siparişi ayrıştır.
Komut: "${rawCommand}"
Mevcut Ürünler JSON: ${JSON.stringify(catalogSample.slice(0, 80))}
Her eşleşen ürün için productId ve sayısal quantity döndür.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              productId: { type: Type.STRING },
              quantity: { type: Type.NUMBER },
            },
            required: ['productId', 'quantity'],
          },
        },
      },
    });
    const txt = resp.text?.trim();
    if (!txt) return null;
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

export async function parseVoiceCheckoutCommand(options: {
  command: string;
  businessId?: string;
  sectorKey?: string;
  useAiFallback?: boolean;
}): Promise<VoiceCheckoutParseResult> {
  const businessId = options.businessId || 'biz-default';
  const rawCommand = String(options.command || '').trim();
  if (!rawCommand) {
    return {
      rawCommand,
      matchedLines: [],
      ambiguousItems: [],
      unmatchedTokens: [],
      estimatedTotal: 0,
      engineUsed: 'turkish_nlp',
    };
  }

  const db = getDb();
  const sectorFilter = getActiveSectorSqlFilter(businessId);
  const reqSector = options.sectorKey?.trim();
  const allowedSectors = reqSector
    ? reqSector === 'market'
      ? Array.from(new Set(['market', ...sectorFilter.activeSectors]))
      : Array.from(new Set([reqSector, ...sectorFilter.activeSectors.filter((s) => s !== 'market')]))
    : sectorFilter.activeSectors;
  const placeholders = allowedSectors.map(() => '?').join(',');
  const products = db
    .prepare(
      `SELECT id, barcode, name, brand, model, unit, price, vat_rate, sector_key, is_weighable
       FROM products
       WHERE business_id = ? AND status = 'active' AND COALESCE(NULLIF(TRIM(sector_key), ''), 'market') IN (${placeholders})`
    )
    .all(businessId, ...allowedSectors) as any[];

  const clauses = splitSpokenClauses(rawCommand);
  const matchedMap = new Map<string, VoiceCheckoutMatchedLine>();
  const ambiguousItems: VoiceCheckoutAmbiguousChoice[] = [];
  const unmatchedTokens: string[] = [];

  for (const clause of clauses) {
    const { quantity, gramWeightKg, remainder, weightStrippedRemainder } = parseLeadingQuantity(clause);
    if (!remainder || remainder.length < 2) continue;

    const scored = products
      .map((p) => {
        const baseScore = scoreProductCandidate(remainder, p, options.sectorKey);
        const weighable = p.is_weighable === 1 || p.unit === 'kg';
        const strippedScore =
          weighable && weightStrippedRemainder
            ? scoreProductCandidate(weightStrippedRemainder, p, options.sectorKey)
            : 0;
        return {
          product: p,
          score: Math.max(baseScore, strippedScore),
        };
      })
      .filter((s) => s.score >= 45)
      .sort((a, b) => b.score - a.score);

    if (scored.length === 0) {
      unmatchedTokens.push(clause);
      continue;
    }

    const top = scored[0];
    const second = scored[1];
    const effectiveClauseQty =
      gramWeightKg !== null && (top.product.is_weighable === 1 || top.product.unit === 'kg')
        ? gramWeightKg
        : quantity;

    // Check ambiguity: either top score is mid-confidence (<72) with runner-up OR runner-up is within 7 pts
    const isNearTie = Boolean(second && top.score - second.score <= 7 && top.score < 94);
    if (isNearTie || top.score < 64) {
      ambiguousItems.push({
        spokenPhrase: clause,
        quantity: effectiveClauseQty,
        candidates: scored.slice(0, 4).map((c) => ({
          productId: c.product.id,
          barcode: c.product.barcode,
          name: c.product.name,
          unit: c.product.unit || 'piece',
          unitPrice: Number(c.product.price || 0),
          vatRate: Number(c.product.vat_rate || 10),
          score: c.score,
        })),
      });
      continue;
    }

    const p = top.product;
    const prev = matchedMap.get(p.id);
    const nextQty = Number(((prev?.quantity || 0) + effectiveClauseQty).toFixed(3));
    const unitPrice = Number(p.price || 0);
    matchedMap.set(p.id, {
      productId: p.id,
      barcode: p.barcode,
      name: p.name,
      unit: p.unit || 'piece',
      unitPrice,
      quantity: nextQty,
      vatRate: Number(p.vat_rate || 10),
      total: Number((nextQty * unitPrice).toFixed(2)),
      spokenPhrase: clause,
      confidence: top.score,
    });
  }

  let engineUsed: 'turkish_nlp' | 'gemini_assisted' = 'turkish_nlp';
  if (options.useAiFallback && unmatchedTokens.length > 0) {
    const aiLines = await parseViaGeminiFallback(
      unmatchedTokens.join(', '),
      products.map((p) => ({ id: p.id, name: p.name, price: p.price, unit: p.unit }))
    );
    if (aiLines && aiLines.length > 0) {
      engineUsed = 'gemini_assisted';
      const byId = new Map(products.map((p) => [p.id, p]));
      let addedFromAi = 0;
      for (const al of aiLines) {
        const p = byId.get(al.productId);
        if (!p || !Number.isFinite(al.quantity) || al.quantity <= 0) continue;
        const prev = matchedMap.get(p.id);
        const qty = Number(((prev?.quantity || 0) + al.quantity).toFixed(3));
        const unitPrice = Number(p.price || 0);
        matchedMap.set(p.id, {
          productId: p.id,
          barcode: p.barcode,
          name: p.name,
          unit: p.unit || 'piece',
          unitPrice,
          quantity: qty,
          vatRate: Number(p.vat_rate || 10),
          total: Number((qty * unitPrice).toFixed(2)),
          spokenPhrase: unmatchedTokens.join(', '),
          confidence: 88,
        });
        addedFromAi++;
      }
      if (addedFromAi > 0) {
        unmatchedTokens.length = 0;
      }
    }
  }

  const matchedLines = Array.from(matchedMap.values());
  const estimatedTotal = Number(
    matchedLines.reduce((sum, l) => sum + l.total, 0).toFixed(2)
  );

  return {
    rawCommand,
    matchedLines,
    ambiguousItems,
    unmatchedTokens,
    estimatedTotal,
    engineUsed,
  };
}
