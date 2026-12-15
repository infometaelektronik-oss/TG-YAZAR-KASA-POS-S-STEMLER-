import { GoogleGenAI, Type } from '@google/genai';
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
  summary: string;
  plannedInstalls: PlannedHardwareInstallItem[];
}

function getSectorBaselineModels(sector: string): MarketHardwareModel[] {
  const s = (sector || 'market').toLowerCase();
  const pick = (id: string) => MARKET_HARDWARE_CATALOG.find((m) => m.id === id);
  const defaults: MarketHardwareModel[] = [];

  // 1. ÖKC / Yazar Kasa baseline
  const okc = pick('okc-beko-300tr') || pick('okc-ingenico-move5000f');
  if (okc) defaults.push(okc);

  // 2. Printer baseline (label printer for barcode-heavy retail, 80mm ESC/POS for POS receipts)
  if (/(tekstil|giyim|butik|ayakkabi|kuyum|telefon|elektronik|eczane)/.test(s)) {
    const labelP = pick('printer-zebra-zd220');
    if (labelP) defaults.push(labelP);
  }
  const receiptP = pick('printer-epson-tmt20iii');
  if (receiptP) defaults.push(receiptP);

  // 3. Scale for weight-based sectors
  if (/(market|manav|kasap|sarkuteri|kuruyemis|bakkal|firin|pastane)/.test(s)) {
    const scale = pick('scale-cas-er-plus');
    if (scale) defaults.push(scale);
  }

  // 4. Barcode scanner
  const scanner = pick('scanner-honeywell-1250g');
  if (scanner) defaults.push(scanner);

  // 5. KDS display for hospitality
  if (/(kafe|restoran|firin|pastane)/.test(s)) {
    const kds = pick('kds-kitchen-display');
    if (kds) defaults.push(kds);
  }

  return defaults;
}

export async function planAiHardwareSetup(input: {
  scannedCandidates: DiscoveredHardwareEntry[];
  businessSector: string;
  existingConfigs?: Record<string, unknown>;
  includeSectorBaselineIfEmpty?: boolean;
}): Promise<AiHardwarePlanResult> {
  const plannedMap = new Map<HardwareCategory, PlannedHardwareInstallItem>();

  // Step 1: Deterministic high-confidence matches from real live ports/USB/LAN
  for (const cand of input.scannedCandidates) {
    if (!cand.recommendedModel) continue;
    const m = cand.recommendedModel;
    if (!plannedMap.has(m.category)) {
      plannedMap.set(m.category, {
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

  // Step 2: Fill essential sector driver profiles if requested and no live device filled that category
  if (input.includeSectorBaselineIfEmpty !== false && plannedMap.size === 0) {
    const baseline = getSectorBaselineModels(input.businessSector);
    for (const m of baseline) {
      if (!plannedMap.has(m.category)) {
        const defaultAddr =
          m.category === 'okc_pos'
            ? '192.168.1.150'
            : m.category === 'printer'
            ? '192.168.1.100'
            : m.category === 'scale'
            ? m.defaultProtocol === 'ethernet_tcp'
              ? '192.168.1.50'
              : 'COM1'
            : m.category === 'kds'
            ? '192.168.1.160'
            : 'HID-USB';

        plannedMap.set(m.category, {
          model: m,
          portOrAddress: defaultAddr,
          tcpPort: m.defaultTcpPort,
          baudRate: m.defaultBaudRate,
          connectionType:
            m.defaultProtocol === 'ethernet_tcp' ||
            m.defaultProtocol === 'gib_gmp3_okc' ||
            m.defaultProtocol === 'zpl_tspl_cpcl' ||
            m.defaultProtocol === 'kds_display'
              ? 'ethernet_tcp'
              : m.defaultProtocol,
          detectionSource: 'catalog_profile',
          connectionStatus: 'driver_ready',
          reason: `${input.businessSector} sektörü için önerilen standart sürücü profili`,
        });
      }
    }
  }

  const deterministicList = Array.from(plannedMap.values());
  let aiEngineUsed: 'gemini' | 'deterministic_planner' = 'deterministic_planner';
  let summary =
    input.scannedCandidates.length > 0
      ? `${input.scannedCandidates.length} fiziksel/ağ portu analiz edildi ve ${deterministicList.length} cihaz sürücüsü eşleştirildi.`
      : `${input.businessSector} sektörü analiz edilerek ${deterministicList.length} temel POS sürücü profili hazırlandı (fiziksel port algılanmadığı için sürücüler hazır bekleme modunda kuruldu).`;

  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.length > 10) {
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
        portOrAddress: c.portOrAddress,
        connectionType: c.connectionType,
        tcpPort: c.tcpPort,
        usbVendorId: c.usbVendorId,
        usbProductId: c.usbProductId,
        manufacturer: c.manufacturer,
        productName: c.productName,
        recommendedModelId: c.recommendedModel?.id,
      }));

      const resp = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Sen TG Yazar Kasa POS Donanım Uzmanısın.
İşletme Sektörü: ${input.businessSector}
Algılanan Canlı Sinyaller: ${JSON.stringify(compactSignals)}
Desteklenen Donanım Kataloğu: ${JSON.stringify(compactCatalog)}

Görev:
1. Algılanan donanım sinyalleri varsa öncelikle onları katalogdaki en doğru model ID'leriyle eşleştir.
2. Algılanan sinyal yoksa, "${input.businessSector}" sektörü için mağazada mutlaka hazır bulunması gereken temel sürücü profillerini seç (maksimum 4 cihaz, her kategoriden en fazla 1 tane).
3. Kullanıcıya Türkçe, kısa ve net bir teknik özet ("summary") yaz. Asla bağlı olmayan bir cihaz için "fiziksel bağlantı kuruldu" deme; sürücü hazır profili olduğunu açıkça belirt.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              recommendedModelIds: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
            required: ['summary', 'recommendedModelIds'],
          },
        },
      });

      if (resp.text) {
        const parsed = JSON.parse(resp.text) as {
          summary?: string;
          recommendedModelIds?: string[];
        };
        if (parsed.summary?.trim()) {
          summary = parsed.summary.trim();
          aiEngineUsed = 'gemini';
        }
        if (Array.isArray(parsed.recommendedModelIds) && parsed.recommendedModelIds.length > 0 && input.scannedCandidates.length === 0) {
          const aiSelectedMap = new Map<HardwareCategory, PlannedHardwareInstallItem>();
          for (const modelId of parsed.recommendedModelIds.slice(0, 5)) {
            const m = MARKET_HARDWARE_CATALOG.find((item) => item.id === modelId);
            if (!m || aiSelectedMap.has(m.category)) continue;
            const defaultAddr =
              m.category === 'okc_pos'
                ? '192.168.1.150'
                : m.category === 'printer'
                ? '192.168.1.100'
                : m.category === 'scale'
                ? m.defaultProtocol === 'ethernet_tcp'
                  ? '192.168.1.50'
                  : 'COM1'
                : m.category === 'kds'
                ? '192.168.1.160'
                : 'HID-USB';
            aiSelectedMap.set(m.category, {
              model: m,
              portOrAddress: defaultAddr,
              tcpPort: m.defaultTcpPort,
              baudRate: m.defaultBaudRate,
              connectionType:
                m.defaultProtocol === 'ethernet_tcp' ||
                m.defaultProtocol === 'gib_gmp3_okc' ||
                m.defaultProtocol === 'zpl_tspl_cpcl' ||
                m.defaultProtocol === 'kds_display'
                  ? 'ethernet_tcp'
                  : m.defaultProtocol,
              detectionSource: 'catalog_profile',
              connectionStatus: 'driver_ready',
              reason: `TG AI tarafından ${input.businessSector} sektörü için önerildi`,
            });
          }
          if (aiSelectedMap.size > 0) {
            return {
              aiEngineUsed,
              summary,
              plannedInstalls: Array.from(aiSelectedMap.values()),
            };
          }
        }
      }
    } catch {
      // keep deterministic plan seamlessly
    }
  }

  return {
    aiEngineUsed,
    summary,
    plannedInstalls: deterministicList,
  };
}
