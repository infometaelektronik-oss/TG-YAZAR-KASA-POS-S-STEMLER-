export type SourceType =
  | 'market_chain'
  | 'local_market'
  | 'supermarket_web'
  | 'ecommerce'
  | 'wholesaler'
  | 'manufacturer'
  | 'feed_service';

export type AdapterKind =
  | 'rest_json'
  | 'graphql'
  | 'xml'
  | 'csv'
  | 'json_feed'
  | 'schema_html';

export type PermissionStatus = 'permitted' | 'partner_feed' | 'pending_review' | 'blocked';

export interface ScrapedRawProduct {
  sourceProductId: string;
  sourceUrl: string;
  title: string;
  brand?: string;
  model?: string;
  description?: string;
  barcode?: string | null;
  categoryHint?: string;
  subCategoryHint?: string;
  unit?: string;
  weightText?: string;
  packageText?: string;
  variants?: { name: string; value: string; sku?: string }[];
  attributes?: Record<string, string>;
  competitorPrice?: number | null;
  webPrice?: number | null;
  listPrice?: number | null;
  unitMeasurePrice?: number | null;
  supplierCostPrice?: number | null;
  recommendedPrice?: number | null;
  discountedPrice?: number | null;
  campaignPrice?: number | null;
  vatRate?: number | null;
  currency?: string;
  sourceName?: string;
  inStock?: boolean;
  stockLabel?: string;
  imageUrl?: string | null;
  imageLicense?: string;
}

export interface ParsedMeasure {
  weightGramsOrMl: number | null;
  dimension: 'mass' | 'volume' | null;
  canonicalLabel: string | null;
  packageCount: number;
  variantTokens: string[];
}

export interface LayerMatchScores {
  barcodeScore: number;
  nameScore: number;
  brandScore: number;
  measureScore: number;
  packageScore: number;
  descriptionScore: number;
  imageScore: number;
  aiVerificationUsed: boolean;
}

export interface RecognitionDecision {
  action: 'auto_import_new' | 'auto_merge_existing' | 'quarantine';
  matchedProductId: string | null;
  confidenceScore: number;
  layerScores: LayerMatchScores;
  reason: string;
  conflictType?:
    | 'low_confidence'
    | 'barcode_collision'
    | 'measure_mismatch'
    | 'pack_mismatch'
    | 'variant_mismatch'
    | 'invalid_barcode'
    | 'category_conflict'
    | 'missing_critical_info';
  parsedMeasure: ParsedMeasure;
  resolvedCategory: string;
  normalizedTitle: string;
}

export interface AutomationSettings {
  autoImportMinConfidence: number;
  extraCheckMinConfidence: number;
  autoPriceSyncEnabled: boolean;
  scheduledScanIntervalMin: number;
  autoUpdateExistingStock: boolean;
  autoUpdatePosSalePrice: boolean;
  allowAutoCreateRootCategory: boolean;
  requireBarcodeValidation: boolean;
  enableGeminiAiVerification: boolean;
  maxConcurrentJobs: number;
}
