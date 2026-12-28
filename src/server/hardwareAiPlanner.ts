import { GoogleGenAI } from '@google/genai';
import {
  MARKET_HARDWARE_CATALOG,
  type HardwareCategory,
  type MarketHardwareModel,
} from '../shared/hardwareCatalog.ts';
import type { DiscoveredHardwareEntry } from './hardwareBridge.ts';

export interface PlannedHardwareInstallItem {
  model: MarketHardwareModel;
  portOrAddress: string;
  tcpPort?: number;
  baudRate?: number;
  connectionType: string;
  usbVendorId?: string;
  usbProductId?: string;
  detectionSource: 'auto_scan' | 'browser_usb' | 'browser_serial' | 'lan_probe' | 'catalog_profile';
  connectionStatus: 'live_verified' | 'driver_ready';
  reason: string;
}

export interface AiHardwarePlanResult {
  aiEngineUsed: 'gemini' | 'deterministic_planner';
  aiModelUsed?: string;
  aiWarning?: string;
  summary: string;
  plannedInstalls: PlannedHardwareInstallItem[];
}

function getSectorBaselineModels(sector: string): MarketHardwareModel[] {
  const s = (sector || 'market').toLowerCase();
  const pick = (id: string) => MARKET_HARDWARE_CATALOG.find((m) => m.id === id);
  const defaults: MarketHardwareModel[] = [];

  const okc = pick('okc-beko-300tr') || pick('okc-ingenico-move5000f');
  if (okc) defaults.push(okc);

  if (/(tekstil|giyim|butik|ayakkabi|kuyum|telefon|elektronik|eczane)/.test(s)) {
    const labelP = pick('printer-zebra-zd220');
    if (labelP) defaults.push(labelP);
  }
  const receiptP = pick('printer-epson-tmt20iii');
  if (receiptP) defaults.push(receiptP);

  if (/(market|manav|kasap|sarkuteri|kuruyemis|bakkal|firin|pastane)/.test(s)) {
    const scale = pick('scale-cas-er-plus');
    if (scale) defaults.push(scale);
  }

  const scanner = pick('scanner-honeywell-1250g');
  if (scanner) defaults.push(scanner);

  if (/(kafe|restoran|firin|pastane)/.test(s)) {
    const kds = pick('kds-kitchen-display');
    if (kds) defaults.push(kds);
  }

  return defaults;
}

function buildDefaultAddrForModel(m: MarketHardwareModel): string {
  if (m.category === 'okc_pos') return '192.168.1.150';
  if (m.category === 'printer') return '192.168.1.100';
  if (m.category === 'scale') return m.defaultProtocol === 'ethernet_tcp' ? '192.168.1.50' : 'COM1';
  if (m.category === 'kds') return '192.168.1.160';
  return 'HID-USB';
}

function mapConnectionTypeForModel(m: MarketHardwareModel): string {
  if (
    m.defaultProtocol === 'ethernet_tcp' ||
    m.defaultProtocol === 'gib_gmp3_okc' ||
    m.defaultProtocol === 'zpl_tspl_cpcl' ||
    m.defaultProtocol === 'kds_display'
  ) {
    return 'ethernet_tcp';
  }
  return m.defaultProtocol;
}

function formatGeminiError(err: unknown): string {
  const e = err as { status?: number; message?: string };
  const msg = String(e?.message || err || 'Bilinmeyen AI hatası');
  if (e?.status === 503 || /503|UNAVAILABLE|high demand/i.test(msg)) {
    return 'AI modeli şu anda yoğunluk nedeniyle yanıt vermedi (HTTP 503). Deterministik donanım eşleştirici kullanıldı.';
  }
  if (e?.status === 429 || /429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
    return 'AI kullanım kotası geçici olarak doldu (HTTP 429). Deterministik donanım eşleştirici kullanıldı.';
  }
  if (e?.status === 400 || e?.status === 403 || /API_KEY|PERMISSION_DENIED/i.test(msg)) {
    return 'AI anahtarı doğrulanamadı. Deterministik donanım eşleştirici kullanıldı.';
  }
  return `AI servisine ulaşılamadı (${msg.slice(0, 120)}). Deterministik donanım eşleştirici kullanıldı.`;
}

async function runHardwareGeminiInteraction(
  ai: GoogleGenAI,
  prompt: string,
  schema: Record<string, unknown>
): Promise<{ text: string; modelUsed: string }> {
  const candidateModels = ['gemini-4-hydrogen', 'gemini-helium'];
  let lastError: unknown;

  for (const model of candidateModels) {
    try {
      const interaction = await ai.interactions.create({
        model,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema,
        },
      });
      const text = interaction.output_text?.trim();
      if (text) {
        return { text, modelUsed: model };
      }
      lastError = new Error(`${model} boş yanıt döndürdü.`);
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error('Gemini yanıt üretmedi.');
}

export async function planAiHardwareSetup(input: {
  scannedCandidates: DiscoveredHardwareEntry[];
  businessSector: string;
  existingConfigs?: Record<string, unknown>;
  includeSectorBaselineIfEmpty?: boolean;
}): Promise<AiHardwarePlanResult> {
  const allowBaseline = input.includeSectorBaselineIfEmpty === true;
  const plannedByKey = new Map<string, PlannedHardwareInstallItem>();

  // Step 1: Deterministic high-confidence matches from real live ports/USB/LAN
  // Key by modelId + portOrAddress so multiple real devices in the same category are preserved.
  for (const cand of input.scannedCandidates) {
    if (!cand.recommendedModel || cand.confidence < 55) continue;
    const m = cand.recommendedModel;
    const dedupKey = `${m.id}::${cand.portOrAddress}::${cand.tcpPort || ''}`;
    if (!plannedByKey.has(dedupKey)) {
      plannedByKey.set(dedupKey, {
        model: m,
        portOrAddress: cand.portOrAddress,
        tcpPort: cand.tcpPort || m.defaultTcpPort,
        baudRate: cand.baudRate || m.defaultBaudRate,
        connectionType: cand.connectionType,
        usbVendorId: cand.usbVendorId,
        usbProductId: cand.usbProductId,
        detectionSource: cand.detectionSource,
        connectionStatus: cand.isLiveReachable ? 'live_verified' : 'driver_ready',
        reason: cand.reason,
      });
    }
  }

  // Step 2: ONLY if user explicitly opted in to sector baseline templates and nothing live was matched
  if (allowBaseline && plannedByKey.size === 0 && input.scannedCandidates.length === 0) {
    const baseline = getSectorBaselineModels(input.businessSector);
    const seenCategories = new Set<HardwareCategory>();
    for (const m of baseline) {
      if (seenCategories.has(m.category)) continue;
      seenCategories.add(m.category);
      const defaultAddr = buildDefaultAddrForModel(m);
      plannedByKey.set(`${m.id}::${defaultAddr}`, {
        model: m,
        portOrAddress: defaultAddr,
        tcpPort: m.defaultTcpPort,
        baudRate: m.defaultBaudRate,
        connectionType: mapConnectionTypeForModel(m),
        detectionSource: 'catalog_profile',
        connectionStatus: 'driver_ready',
        reason: `${input.businessSector} sektörü için isteğe bağlı hazır sürücü şablonu (fiziksel cihaz algılanmadı)`,
      });
    }
  }

  const deterministicList = Array.from(plannedByKey.values());
  let aiEngineUsed: 'gemini' | 'deterministic_planner' = 'deterministic_planner';
  let aiModelUsed: string | undefined;
  let aiWarning: string | undefined;

  let summary: string;
  if (input.scannedCandidates.length === 0) {
    summary =
      allowBaseline && deterministicList.length > 0
        ? `Fiziksel USB/COM/LAN cihazı algılanmadı. Talebiniz üzerine ${input.businessSector} sektörü için ${deterministicList.length} hazır sürücü şablonu yüklendi (hiçbiri fiziksel bağlı değil).`
        : 'Fiziksel USB/COM/LAN donanım portu algılanmadığı için hiçbir cihaz otomatik kurulmadı. Tarayıcıda USB/HID Yetkilendir butonlarını kullanabilir veya aşağıdan gerçek modelinizi seçebilirsiniz.';
  } else if (deterministicList.length === 0) {
    summary = `${input.scannedCandidates.length} port/cihaz bulundu ancak yüksek güvenli model eşleşmesi oluşmadı. Yanlış sürücü kurmamak için otomatik kurulum yapılmadı; listeden doğru modeli seçebilirsiniz.`;
  } else {
    summary = `${input.scannedCandidates.length} gerçek donanım sinyali analiz edildi ve ${deterministicList.length} doğrulanmış cihaz sürücüsü eşleştirildi.`;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (
    apiKey &&
    apiKey !== 'MY_GEMINI_API_KEY' &&
    apiKey.length > 10 &&
    (input.scannedCandidates.length > 0 || allowBaseline)
  ) {
    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const compactCatalog = MARKET_HARDWARE_CATALOG.map((m) => ({
        id: m.id,
        category: m.category,
        brand: m.brand,
        model: m.model,
        defaultProtocol: m.defaultProtocol,
        defaultTcpPort: m.defaultTcpPort,
        defaultBaudRate: m.defaultBaudRate,
      }));

      const compactSignals = input.scannedCandidates.map((c) => ({
        id: c.id,
        portOrAddress: c.portOrAddress,
        connectionType: c.connectionType,
        tcpPort: c.tcpPort,
        usbVendorId: c.usbVendorId,
        usbProductId: c.usbProductId,
        manufacturer: c.manufacturer,
        productName: c.productName,
        confidence: c.confidence,
        deterministicModelId: c.recommendedModel?.id || null,
      }));

      const prompt = `Sen TG Yazar Kasa POS Donanım Uzmanısın.
İşletme Sektörü: ${input.businessSector}
Mevcut Kayıtlı Ayarlar: ${JSON.stringify(input.existingConfigs || {})}
Algılanan Canlı Sinyaller: ${JSON.stringify(compactSignals)}
İsteğe Bağlı Şablon İzni: ${allowBaseline ? 'EVET' : 'HAYIR'}
Desteklenen Donanım Kataloğu: ${JSON.stringify(compactCatalog)}

Kurallar:
1. Algılanan canlı sinyal varsa yalnızca GERÇEK sinyallerle kesin eşleşen katalog model ID'lerini "matches" dizisinde döndür. Genel USB-Seri dönüştürücü (FTDI/CH340/CP2102/PL2303) için üretici/ürün adı net değilse ASLA tahminle model uydurma.
2. Algılanan sinyal yoksa ve İsteğe Bağlı Şablon İzni "EVET" ise "${input.businessSector}" sektörü için en fazla 4 temel hazır profil ID'si seç ("recommendedModelIds"). İzin "HAYIR" ise "recommendedModelIds" boş dizi olmalı.
3. Türkçe, kısa, net ve dürüst bir "summary" yaz. Bağlı olmayan cihaz için "bağlandı" deme.`;

      const schema = {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          recommendedModelIds: { type: 'array', items: { type: 'string' } },
          matches: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                signalId: { type: 'string' },
                modelId: { type: 'string' },
              },
              required: ['signalId', 'modelId'],
            },
          },
        },
        required: ['summary', 'recommendedModelIds'],
      };

      const { text, modelUsed } = await runHardwareGeminiInteraction(ai, prompt, schema);
      const parsed = JSON.parse(text) as {
        summary?: string;
        recommendedModelIds?: string[];
        matches?: Array<{ signalId: string; modelId: string }>;
      };

      if (parsed.summary?.trim()) {
        summary = parsed.summary.trim();
        aiEngineUsed = 'gemini';
        aiModelUsed = modelUsed;
      }

      if (input.scannedCandidates.length > 0 && Array.isArray(parsed.matches) && parsed.matches.length > 0) {
        const refined = new Map<string, PlannedHardwareInstallItem>();
        for (const item of deterministicList) {
          refined.set(`${item.model.id}::${item.portOrAddress}::${item.tcpPort || ''}`, item);
        }
        for (const mItem of parsed.matches) {
          const cand = input.scannedCandidates.find((c) => c.id === mItem.signalId);
          const model = MARKET_HARDWARE_CATALOG.find((cm) => cm.id === mItem.modelId);
          if (!cand || !model) continue;
          // Guard: only allow AI to attach a model to a real signal if descriptor confidence isn't purely generic unknown UART
          if (cand.confidence < 35 && !cand.manufacturer && !cand.productName) continue;
          const key = `${model.id}::${cand.portOrAddress}::${cand.tcpPort || ''}`;
          if (!refined.has(key)) {
            refined.set(key, {
              model,
              portOrAddress: cand.portOrAddress,
              tcpPort: cand.tcpPort || model.defaultTcpPort,
              baudRate: cand.baudRate || model.defaultBaudRate,
              connectionType: cand.connectionType,
              usbVendorId: cand.usbVendorId,
              usbProductId: cand.usbProductId,
              detectionSource: cand.detectionSource,
              connectionStatus: cand.isLiveReachable ? 'live_verified' : 'driver_ready',
              reason: `${model.brand} ${model.model} (${modelUsed} doğrulaması)`,
            });
          }
        }
        return {
          aiEngineUsed,
          aiModelUsed,
          summary,
          plannedInstalls: Array.from(refined.values()),
        };
      }

      if (
        allowBaseline &&
        input.scannedCandidates.length === 0 &&
        Array.isArray(parsed.recommendedModelIds) &&
        parsed.recommendedModelIds.length > 0
      ) {
        const aiSelectedMap = new Map<HardwareCategory, PlannedHardwareInstallItem>();
        for (const modelId of parsed.recommendedModelIds.slice(0, 5)) {
          const m = MARKET_HARDWARE_CATALOG.find((item) => item.id === modelId);
          if (!m || aiSelectedMap.has(m.category)) continue;
          aiSelectedMap.set(m.category, {
            model: m,
            portOrAddress: buildDefaultAddrForModel(m),
            tcpPort: m.defaultTcpPort,
            baudRate: m.defaultBaudRate,
            connectionType: mapConnectionTypeForModel(m),
            detectionSource: 'catalog_profile',
            connectionStatus: 'driver_ready',
            reason: `TG AI tarafından ${input.businessSector} sektörü için önerilen hazır şablon (fiziksel cihaz algılanmadı)`,
          });
        }
        if (aiSelectedMap.size > 0) {
          return {
            aiEngineUsed,
            aiModelUsed,
            summary,
            plannedInstalls: Array.from(aiSelectedMap.values()),
          };
        }
      }
    } catch (err) {
      aiWarning = formatGeminiError(err);
    }
  }

  return {
    aiEngineUsed,
    aiModelUsed,
    aiWarning,
    summary,
    plannedInstalls: deterministicList,
  };
}
