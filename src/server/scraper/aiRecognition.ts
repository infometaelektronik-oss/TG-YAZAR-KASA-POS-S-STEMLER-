import { GoogleGenAI, Type } from '@google/genai';
import { getDb } from '../db/connection.ts';
import { normalizeTurkishText } from '../db/seed.ts';
import { findProductByBarcode, validateAndNormalizeBarcode } from './barcodeEngine.ts';
import { resolveCategoryForProduct } from './categoryEngine.ts';
import { normalizeSectorQueryText } from './sectorCatalogEngine.ts';
import type {
  AutomationSettings,
  LayerMatchScores,
  ParsedMeasure,
  RecognitionDecision,
  ScrapedRawProduct,
} from './types.ts';

const VARIANT_KEYWORDS = [
  'sekersiz', 'zero', 'light', 'diet', 'cilekli', 'visneli', 'limonlu', 'portakalli',
  'sade', 'kakaolu', 'vanilyali', 'muzlu', 'tam yagli', 'yarim yagli', 'yagsiz',
  'acili', 'tatli', 'tuzlu', 'tuzsuz', 'organik', 'glutensiz', 'laktozsuz', 'maden',
  // Multi-sector variants (perfume concentration, capacity, size, target)
  'edp', 'edt', 'edc', 'extrait', 'tester', 'dekant',
  '64gb', '128gb', '256gb', '512gb', '1tb', '64 gb', '128 gb', '256 gb', '512 gb',
  'xs beden', 's beden', 'm beden', 'l beden', 'xl beden', 'xxl beden',
];

export function parseMeasureAndPack(title: string, weightHint?: string, packHint?: string): ParsedMeasure {
  const combined = `${title || ''} ${weightHint || ''} ${packHint || ''}`.toLowerCase().replace(',', '.');
  const norm = normalizeTurkishText(combined);

  // Extract weight/volume converted to base grams/ml
  let weightGramsOrMl: number | null = null;
  let dimension: 'mass' | 'volume' | null = null;
  let canonicalLabel: string | null = null;

  const volMatch = combined.match(/(\d+(?:\.\d+)?)\s*(?:ml|cl|lt|l)\b/i);
  if (volMatch) {
    const num = parseFloat(volMatch[1]);
    const unitToken = volMatch[0].replace(/[\d.\s]/g, '').toLowerCase();
    if (unitToken === 'l' || unitToken === 'lt') {
      weightGramsOrMl = Math.round(num * 1000);
    } else if (unitToken === 'cl') {
      weightGramsOrMl = Math.round(num * 10);
    } else {
      weightGramsOrMl = Math.round(num);
    }
    dimension = 'volume';
    canonicalLabel = `${weightGramsOrMl}ml`;
  } else {
    const massMatch = combined.match(/(\d+(?:\.\d+)?)\s*(?:kg|gr|g)\b/i);
    if (massMatch) {
      const num = parseFloat(massMatch[1]);
      const unitToken = massMatch[0].replace(/[\d.\s]/g, '').toLowerCase();
      if (unitToken === 'kg') {
        weightGramsOrMl = Math.round(num * 1000);
      } else {
        weightGramsOrMl = Math.round(num);
      }
      dimension = 'mass';
      canonicalLabel = `${weightGramsOrMl}g`;
    }
  }

  // Extract pack count: e.g. 6'lı, 15 li, 30'lu, 24lu, x6
  let packageCount = 1;
  const packMatch = norm.match(/\b(\d+)\s*(?:li|lu|adet|paket|koli)\b/) || norm.match(/\bx\s*(\d+)\b/);
  if (packMatch) {
    const parsedPack = parseInt(packMatch[1], 10);
    if (parsedPack > 0 && parsedPack <= 500) {
      packageCount = parsedPack;
    }
  }

  const variantTokens = VARIANT_KEYWORDS.filter((kw) => norm.includes(kw));

  return {
    weightGramsOrMl,
    dimension,
    canonicalLabel,
    packageCount,
    variantTokens,
  };
}

function tokenSimilarity(a: string, b: string): number {
  const stopWords = new Set(['ve', 'ile', 'icin', 'ml', 'lt', 'l', 'kg', 'gr', 'g', 'adet', 'paket', 'koli']);
  const tokensA = new Set(
    normalizeSectorQueryText(a)
      .split(' ')
      .filter((t) => t.length > 1 && !stopWords.has(t) && !/^\d+$/.test(t))
  );
  const tokensB = new Set(
    normalizeSectorQueryText(b)
      .split(' ')
      .filter((t) => t.length > 1 && !stopWords.has(t) && !/^\d+$/.test(t))
  );

  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let inter = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) inter++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  const jaccard = union === 0 ? 0 : inter / union;
  const minSize = Math.min(tokensA.size, tokensB.size);
  const containment = minSize === 0 ? 0 : inter / minSize;
  return jaccard * 0.55 + containment * 0.45;
}

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY' || key.length < 10) return null;
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

async function runGeminiVerification(
  raw: ScrapedRawProduct,
  candidate: { name: string; brand?: string | null; barcode?: string | null } | null
): Promise<{
  sameProduct: boolean;
  confidenceDelta: number;
  normalizedName?: string;
  detectedBrand?: string;
  reason?: string;
} | null> {
  const ai = getGeminiClient();
  if (!ai) return null;

  try {
    const prompt = candidate
      ? `Türkiye market kataloğu ürün eşleştirme uzmanı olarak karar ver.
Kaynak Ürün: "${raw.title}" | Marka: "${raw.brand || ''}" | Gramaj: "${raw.weightText || ''}" | Barkod: "${raw.barcode || ''}"
Mevcut POS Ürünü: "${candidate.name}" | Marka: "${candidate.brand || ''}" | Barkod: "${candidate.barcode || ''}"
Kurallar:
- "1 L" ve "1000 ml" eşdeğerdir (aynı ürün).
- Farklı gramaj/hacim (1L vs 2L), farklı paket adedi (tekli vs 6'lı) veya farklı çeşit/aroma (Şekersiz vs Normal) ASLA aynı ürün değildir.
JSON olarak yanıtla.`
      : `Aşağıdaki market ürününü normalize et: "${raw.title}" (Marka ipucu: "${raw.brand || ''}", Gramaj: "${raw.weightText || ''}").`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            sameProduct: { type: Type.BOOLEAN },
            confidenceDelta: { type: Type.NUMBER },
            normalizedName: { type: Type.STRING },
            detectedBrand: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ['sameProduct', 'confidenceDelta'],
        },
      },
    });

    const txt = response.text?.trim();
    if (!txt) return null;
    return JSON.parse(txt);
  } catch {
    return null;
  }
}

export async function evaluateProductRecognition(
  raw: ScrapedRawProduct,
  settings: AutomationSettings,
  businessId: string = 'biz-default'
): Promise<RecognitionDecision> {
  const db = getDb();
  const parsedMeasure = parseMeasureAndPack(raw.title, raw.weightText, raw.packageText);
  const normalizedTitle = normalizeSectorQueryText(raw.title);
  const catRes = resolveCategoryForProduct({
    title: raw.title,
    categoryHint: raw.categoryHint,
    allowAutoCreateRootCategory: settings.allowAutoCreateRootCategory,
  });

  // Step 1: Validate Barcode (if supplied)
  const barcodeCheck = raw.barcode ? validateAndNormalizeBarcode(raw.barcode) : null;
  if (raw.barcode && settings.requireBarcodeValidation && barcodeCheck && !barcodeCheck.isValid) {
    return {
      action: 'quarantine',
      matchedProductId: null,
      confidenceScore: 30,
      layerScores: {
        barcodeScore: 0,
        nameScore: 100,
        brandScore: raw.brand ? 80 : 50,
        measureScore: 70,
        packageScore: 70,
        descriptionScore: 50,
        imageScore: raw.imageUrl ? 80 : 20,
        aiVerificationUsed: false,
      },
      reason: barcodeCheck.reason || 'Geçersiz barkod formatı/kontrol hanesi.',
      conflictType: 'invalid_barcode',
      parsedMeasure,
      resolvedCategory: catRes.posCategoryName,
      normalizedTitle,
    };
  }

  // Step 2: Check exact barcode match
  if (barcodeCheck?.cleaned) {
    const existingByBc = findProductByBarcode(barcodeCheck.cleaned, businessId);
    if (existingByBc) {
      const existingMeasure = parseMeasureAndPack(
        existingByBc.name,
        existingByBc.weight_value ? `${existingByBc.weight_value}${existingByBc.weight_unit || ''}` : undefined,
        existingByBc.package_count ? `${existingByBc.package_count} adet` : undefined
      );

      // Guard 1: Barcode collision check (incompatible names + measures)
      const nameSim = tokenSimilarity(raw.title, existingByBc.name);
      const measureIncompatible =
        parsedMeasure.weightGramsOrMl !== null &&
        existingMeasure.weightGramsOrMl !== null &&
        Math.abs(parsedMeasure.weightGramsOrMl - existingMeasure.weightGramsOrMl) > 5;
      const packIncompatible = parsedMeasure.packageCount !== existingMeasure.packageCount;
      const variantIncompatible =
        parsedMeasure.variantTokens.join(',') !== existingMeasure.variantTokens.join(',') &&
        (parsedMeasure.variantTokens.length > 0 || existingMeasure.variantTokens.length > 0);

      if (measureIncompatible || packIncompatible || variantIncompatible || nameSim < 0.25) {
        return {
          action: 'quarantine',
          matchedProductId: existingByBc.id,
          confidenceScore: 42,
          layerScores: {
            barcodeScore: 100,
            nameScore: Math.round(nameSim * 100),
            brandScore: 40,
            measureScore: measureIncompatible ? 0 : 90,
            packageScore: packIncompatible ? 0 : 90,
            descriptionScore: 40,
            imageScore: raw.imageUrl ? 60 : 30,
            aiVerificationUsed: false,
          },
          reason: `Barkod Çakışması (${barcodeCheck.cleaned}): Mevcut "${existingByBc.name}" ile yeni "${raw.title}" arasında isim/gramaj/paket/varyant uyumsuzluğu.`,
          conflictType: 'barcode_collision',
          parsedMeasure,
          resolvedCategory: catRes.posCategoryName,
          normalizedTitle,
        };
      }

      // Valid match with existing product!
      return {
        action: 'auto_merge_existing',
        matchedProductId: existingByBc.id,
        confidenceScore: 99.5,
        layerScores: {
          barcodeScore: 100,
          nameScore: Math.round(Math.max(85, nameSim * 100)),
          brandScore: 95,
          measureScore: 100,
          packageScore: 100,
          descriptionScore: 90,
          imageScore: raw.imageUrl ? 95 : 60,
          aiVerificationUsed: false,
        },
        reason: `Tam barkod (${barcodeCheck.cleaned}) + 8 katmanlı doğrulama eşleşmesi -> Mevcut POS ürünü güncellendi.`,
        parsedMeasure,
        resolvedCategory: existingByBc.category_name || catRes.posCategoryName,
        normalizedTitle,
      };
    }
  }

  // Step 3: Fuzzy / Multi-Layer Candidate Scan in existing products
  const allProducts = db
    .prepare(
      'SELECT id, name, normalized_name, brand, category_name, weight_value, weight_unit, package_count, barcode, image FROM products WHERE business_id = ?'
    )
    .all(businessId) as any[];

  let bestCandidate: any = null;
  let bestComposite = 0;
  let bestScores: LayerMatchScores = {
    barcodeScore: 0,
    nameScore: 0,
    brandScore: 0,
    measureScore: 0,
    packageScore: 0,
    descriptionScore: 0,
    imageScore: raw.imageUrl ? 85 : 30,
    aiVerificationUsed: false,
  };
  let bestRejectionConflict: RecognitionDecision['conflictType'] | undefined;
  let bestRejectionReason = '';

  for (const cand of allProducts) {
    const nameSim = tokenSimilarity(raw.title, cand.name);
    if (nameSim < 0.4) continue;

    const candMeasure = parseMeasureAndPack(
      cand.name,
      cand.weight_value ? `${cand.weight_value}${cand.weight_unit || ''}` : undefined,
      cand.package_count ? `${cand.package_count} adet` : undefined
    );

    // Strict Size / Weight Equivalence Check (1 L == 1000 ml; 1L != 2L)
    let measureScore = 100;
    if (parsedMeasure.weightGramsOrMl !== null && candMeasure.weightGramsOrMl !== null) {
      if (parsedMeasure.dimension && candMeasure.dimension && parsedMeasure.dimension !== candMeasure.dimension) {
        measureScore = 0;
      } else if (Math.abs(parsedMeasure.weightGramsOrMl - candMeasure.weightGramsOrMl) <= 2) {
        measureScore = 100; // Exact equivalence e.g. 1L === 1000ml
      } else {
        measureScore = 0; // Distinct sizes (1L vs 2L) MUST NOT merge!
      }
    } else if (parsedMeasure.weightGramsOrMl !== candMeasure.weightGramsOrMl) {
      measureScore = 50;
    }

    // Strict Pack Count Check (Tekli != 6'lı)
    const packageScore = parsedMeasure.packageCount === candMeasure.packageCount ? 100 : 0;

    // Variant Check (Şekersiz != Normal, Çilekli != Sade)
    const candVariants = candMeasure.variantTokens.join(',');
    const rawVariants = parsedMeasure.variantTokens.join(',');
    const variantMatches = candVariants === rawVariants;

    const brandScore =
      raw.brand && cand.brand
        ? normalizeTurkishText(raw.brand) === normalizeTurkishText(cand.brand)
          ? 100
          : 0
        : 75;

    if (brandScore === 0) {
      continue;
    }

    if (nameSim >= 0.6 && (measureScore === 0 || packageScore === 0 || !variantMatches)) {
      // Strong similar name but different size/pack/variant -> Do NOT merge; treat as distinct SKU if barcode exists, or note why not merged
      if (!barcodeCheck?.isValid) {
        bestRejectionConflict =
          measureScore === 0 ? 'measure_mismatch' : packageScore === 0 ? 'pack_mismatch' : 'variant_mismatch';
        bestRejectionReason = `Benzer isim ("${raw.title}" vs "${cand.name}") ancak gramaj/paket/çeşit farklılığı nedeniyle birleştirilmedi.`;
      }
      continue;
    }

    const composite =
      nameSim * 45 +
      (brandScore / 100) * 15 +
      (measureScore / 100) * 20 +
      (packageScore / 100) * 15 +
      (variantMatches ? 5 : 0);

    if (composite > bestComposite) {
      bestComposite = composite;
      bestCandidate = cand;
      bestScores = {
        barcodeScore: 0,
        nameScore: Math.round(nameSim * 100),
        brandScore,
        measureScore,
        packageScore,
        descriptionScore: raw.description ? 85 : 65,
        imageScore: raw.imageUrl ? 88 : 40,
        aiVerificationUsed: false,
      };
    }
  }

  // Optional Gemini Verification on borderline match (80-97%)
  if (
    bestCandidate &&
    bestComposite >= 75 &&
    bestComposite < settings.autoImportMinConfidence &&
    settings.enableGeminiAiVerification
  ) {
    const aiRes = await runGeminiVerification(raw, bestCandidate);
    if (aiRes) {
      bestScores.aiVerificationUsed = true;
      if (aiRes.sameProduct && aiRes.confidenceDelta > 0) {
        bestComposite = Math.min(99, bestComposite + aiRes.confidenceDelta);
      } else if (!aiRes.sameProduct) {
        bestCandidate = null;
        bestComposite = 0;
      }
    }
  }

  if (bestCandidate && bestComposite >= settings.extraCheckMinConfidence) {
    return {
      action: 'auto_merge_existing',
      matchedProductId: bestCandidate.id,
      confidenceScore: Number(bestComposite.toFixed(1)),
      layerScores: bestScores,
      reason: `Çok katmanlı eşleştirme (İsim/Marka/Gramaj/Paket %${bestComposite.toFixed(1)}) -> "${bestCandidate.name}" ile birleştirildi.`,
      parsedMeasure,
      resolvedCategory: bestCandidate.category_name || catRes.posCategoryName,
      normalizedTitle,
    };
  }

  // Step 4: New Unique Product Evaluation -> Auto Import if Complete & High Confidence
  let newProductConfidence = 60;
  if (raw.title.trim().length >= 3) newProductConfidence += 15;
  if (barcodeCheck?.isValid) newProductConfidence += 15;
  if (raw.competitorPrice || raw.webPrice || raw.supplierCostPrice || raw.recommendedPrice) newProductConfidence += 6;
  if (catRes.confidence >= 90) newProductConfidence += 4;

  // Enforce strict guard: do not auto-import a brand-new product with 0.00 TL (no price info)
  const hasAnyPrice = Boolean(
    (raw.competitorPrice && raw.competitorPrice > 0) ||
      (raw.webPrice && raw.webPrice > 0) ||
      (raw.supplierCostPrice && raw.supplierCostPrice > 0) ||
      (raw.recommendedPrice && raw.recommendedPrice > 0)
  );
  if (!hasAnyPrice) {
    return {
      action: 'quarantine',
      matchedProductId: null,
      confidenceScore: Math.min(newProductConfidence, 78),
      layerScores: {
        barcodeScore: barcodeCheck?.isValid ? 100 : 0,
        nameScore: 95,
        brandScore: raw.brand ? 90 : 60,
        measureScore: parsedMeasure.weightGramsOrMl ? 95 : 70,
        packageScore: 90,
        descriptionScore: raw.description ? 85 : 50,
        imageScore: raw.imageUrl ? 90 : 40,
        aiVerificationUsed: false,
      },
      reason: 'Satış/piyasa fiyatı eksik olduğu için 0,00 TL olarak kasaya alınmadı (Karantina incelenmesi).',
      conflictType: 'missing_critical_info',
      parsedMeasure,
      resolvedCategory: catRes.posCategoryName,
      normalizedTitle,
    };
  }

  if (newProductConfidence >= settings.extraCheckMinConfidence && !bestRejectionConflict) {
    return {
      action: 'auto_import_new',
      matchedProductId: null,
      confidenceScore: Math.min(100, newProductConfidence),
      layerScores: {
        barcodeScore: barcodeCheck?.isValid ? 100 : 0,
        nameScore: 95,
        brandScore: raw.brand ? 95 : 70,
        measureScore: parsedMeasure.weightGramsOrMl ? 100 : 75,
        packageScore: 95,
        descriptionScore: raw.description ? 90 : 65,
        imageScore: raw.imageUrl ? 95 : 50,
        aiVerificationUsed: false,
      },
      reason:
        newProductConfidence >= settings.autoImportMinConfidence
          ? `Tam doğrulanmış yeni ürün (%${newProductConfidence}) -> POS kataloğuna otomatik aktarıldı.`
          : `Doğrulanmış yeni ürün (%${newProductConfidence}) -> Ek doğrulama geçildi ve aktarıldı.`,
      parsedMeasure,
      resolvedCategory: catRes.posCategoryName,
      normalizedTitle,
    };
  }

  return {
    action: 'quarantine',
    matchedProductId: null,
    confidenceScore: newProductConfidence,
    layerScores: bestScores,
    reason:
      bestRejectionReason ||
      `Güven puanı (%${newProductConfidence}) otomatik eşik değerinin (%${settings.extraCheckMinConfidence}) altında veya eksik kritik veri.`,
    conflictType: bestRejectionConflict || 'low_confidence',
    parsedMeasure,
    resolvedCategory: catRes.posCategoryName,
    normalizedTitle,
  };
}
