import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Clock,
  Cpu,
  Edit3,
  Eraser,
  Grid,
  History,
  Network,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Scale,
  Search,
  Send,
  Settings,
  Sliders,
  Trash2,
  Usb,
  Cable,
  AlertTriangle,
  Zap,
} from 'lucide-react';
import type {
  ScaleHotkeyAssignment,
  ScaleProfileRecord,
  ScaleProgrammingSettings,
  ScaleProtocol,
  ScaleTransportType,
} from '../../types/pos';
import { apiJson, getAuthToken } from '../../services/apiClient';
import { hardwareManager } from '../../services/hardwareService';
import { audioService } from '../../services/audioService';
import {
  ALL_SCALE_PROTOCOLS,
  UNIQUE_SCALE_BRANDS,
  UNIVERSAL_SCALE_BRAND_CATALOG,
  findScaleCatalogEntry,
  type ScaleBrandModelSpec,
} from '../../shared/scaleModelsCatalog';

interface ScalePluCatalogItem {
  id: string;
  barcode: string;
  pluCode: string;
  name: string;
  category: string;
  unit: string;
  price: number;
  vatRate: number;
  stock: number;
  isWeighable: boolean;
  tareGrams: number;
  shelfLifeDays: number;
}

interface ScaleSyncResultItem {
  scaleId: string;
  scaleName: string;
  connectionType: ScaleTransportType;
  targetEndpoint: string;
  protocol: string;
  actionType: string;
  success: boolean;
  clientTransportRequired?: boolean;
  hostDirectDelivered?: boolean;
  itemCount: number;
  attempts: number;
  latencyMs: number;
  bytesSent: number;
  payloadText?: string;
  base64Payload?: string;
  hexPreview?: string;
  error?: string;
  recoveryHint?: string;
}

interface ScaleSyncLogRow {
  id: string;
  scale_id: string;
  scale_name: string;
  transport?: string;
  action_type?: string;
  item_count: number;
  bytes_sent?: number;
  status: string;
  attempts: number;
  error_message?: string | null;
  recovery_hint?: string | null;
  created_at: number;
}

interface ScaleProgrammingPanelProps {
  onProductsRefresh?: () => Promise<void> | void;
  onStatusToast?: (msg: string) => void;
}

const DEFAULT_SETTINGS: ScaleProgrammingSettings = {
  barcodeFormat: 'EAN13_27',
  departmentCode: '01',
  currencySymbol: 'TL',
  priceDecimals: 2,
  weightDecimals: 3,
  defaultTareGrams: 0,
  defaultShelfLifeDays: 3,
  labelFormatId: 1,
  headerLine1: 'TG POS PERAKENDE',
  headerLine2: 'TAZE VE KALITELI URUNLER',
  footerMessage: 'TARTILI ETIKET / TESEKKURLER',
  autoPrintLabel: true,
  autoZeroOnPowerOn: true,
  beepOnKey: true,
  autoPriceSync: true,
  hotkeyPresetCount: 56,
  dateDisplayFormat: 'DD.MM.YYYY',
};

const SCALE_CATEGORIES: Array<'ALL' | ScaleBrandModelSpec['categoryGroup']> = [
  'ALL',
  'Etiketli Market Terazisi',
  'Kasa & Barkodsuz Terazi',
  'Kasa Altı Tarayıcı-Terazi',
  'Endüstriyel Baskül & Hassas Terazi',
];

const PROTOCOL_LABELS: Record<ScaleProtocol, string> = {
  CAS: 'CAS (CL5000 / CL3000 / ER Plus)',
  ACLAS: 'Aclas (LS2X / OS2X / PS1X)',
  DIGI: 'Digi / Teraoka (SM-100 / SM-5300 / DS)',
  BIZERBA: 'Bizerba (SC II / XC II / K-Class)',
  DIBAL: 'Dibal (D-900 / G-310 / Mistral)',
  ISHIDA: 'Ishida (Uni-3 / Uni-7 / Astra)',
  RONGTA: 'Rongta (RLS1000 / RLS1100)',
  METTLER_TOLEDO: 'Mettler Toledo (bCom / FreshWay / Ariva)',
  AVERY_BERKEL: 'Avery Berkel (XM / XT / FX / M200)',
  DIKOMSAN: 'Dikomsan (HT / JS / PRO-ET)',
  TEM: 'TEM (EGE / ATA / T-EK)',
  DESIS: 'Desis (H2C / H5B / B5)',
  BAYKON: 'Baykon (BX1 / BX30 / BXR)',
  ESIT: 'Esit (Art / Smart-2 / PWI)',
  EPELSA: 'Epelsa (TouchScale / Jupiter)',
  MARQUES: 'Marques (BM5 / BM500)',
  T_SCALE: 'T-Scale (M8 / QHW / T28)',
  JADEVER: 'Jadever / Hana (JLP / HSB)',
  OHAUS: 'Ohaus (Defender / Ranger / Valor)',
  SARTORIUS: 'Sartorius (Entris II / Midrics)',
  KERN: 'Kern (EOE / IFS / PCB)',
  DATALOGIC: 'Datalogic (Magellan 9300i / 9800i)',
  HONEYWELL: 'Honeywell (Stratos 2400 / 2700)',
  ZEBRA_SCALE: 'Zebra (MP7000 / MP7001)',
  CUSTOM: 'Özel / Evrensel Protokol',
};

const TRANSPORT_LABELS: Record<ScaleTransportType, { short: string; full: string }> = {
  ethernet_tcp: { short: 'IP / LAN', full: 'IP Ethernet (TCP/IP)' },
  usb_serial: { short: 'USB', full: 'USB Port (WebSerial / CDC)' },
  rs232_serial: { short: 'RS-232', full: 'RS-232 Seri COM' },
  bluetooth_ble: { short: 'BT BLE', full: 'Bluetooth Akıllı (BLE GATT)' },
  bluetooth_spp: { short: 'BT SPP', full: 'Bluetooth Klasik (SPP COM)' },
};

const ACTION_LABELS: Record<string, string> = {
  sync_plu: 'PLU Fiyat & Ürün Yükleme',
  push_price: 'Anlık Fiyat Güncelleme',
  sync_settings: 'Terazi Cihaz & Etiket Ayarı',
  sync_hotkeys: 'Hızlı Tuş (Keypad) Yükleme',
  sync_all: 'Tam Programlama (Ayar + Tuş + PLU)',
  clear_plu: 'PLU Hafıza Temizleme',
  sync_clock: 'Tarih / Saat Eşitleme',
  test_label: 'Test Etiketi Yazdırma',
  zero: 'Sıfırlama (Zero)',
  tare: 'Dara Alma (Tare)',
};

export const ScaleProgrammingPanel: React.FC<ScaleProgrammingPanelProps> = ({
  onProductsRefresh,
  onStatusToast,
}) => {
  const [subTab, setSubTab] = useState<'plu_price' | 'settings' | 'hotkeys' | 'commands' | 'logs'>('plu_price');
  const [scales, setScales] = useState<ScaleProfileRecord[]>([]);
  const [selectedScaleId, setSelectedScaleId] = useState<string>('');
  const [catalog, setCatalog] = useState<ScalePluCatalogItem[]>([]);
  const [logs, setLogs] = useState<ScaleSyncLogRow[]>([]);
  const [hotkeys, setHotkeys] = useState<ScaleHotkeyAssignment[]>([]);

  // Product edits buffered per row: productId -> { price, pluCode, tareGrams, shelfLifeDays, isWeighable }
  const [rowDrafts, setRowDrafts] = useState<
    Record<string, { price: string; pluCode: string; tareGrams: string; shelfLifeDays: string; isWeighable: boolean }>
  >({});
  const [catalogSearch, setCatalogSearch] = useState('');
  const [showWeighableOnly, setShowWeighableOnly] = useState(false);

  // Settings draft for selected scale
  const [settingsDraft, setSettingsDraft] = useState<ScaleProgrammingSettings>({ ...DEFAULT_SETTINGS });

  // Hotkeys draft: keyNumber -> { productId, pluCode, labelOverride }
  const [hotkeyDrafts, setHotkeyDrafts] = useState<
    Record<number, { productId: string; pluCode: string; labelOverride: string }>
  >({});
  const [hotkeyPage, setHotkeyPage] = useState<0 | 1>(0); // 0: 1..56, 1: 57..112

  // Add / Edit scale form drawer
  const [showScaleForm, setShowScaleForm] = useState(false);
  const [editingScaleId, setEditingScaleId] = useState<string | null>(null);
  const [scaleCategoryFilter, setScaleCategoryFilter] = useState<'ALL' | ScaleBrandModelSpec['categoryGroup']>('ALL');
  const [selectedModelId, setSelectedModelId] = useState<string>(UNIVERSAL_SCALE_BRAND_CATALOG[0].id);
  const [scaleForm, setScaleForm] = useState<{
    name: string;
    brand: string;
    model: string;
    connectionType: ScaleTransportType;
    ipAddress: string;
    tcpPort: string;
    serialPort: string;
    baudRate: string;
    bluetoothAddress: string;
    protocol: ScaleProtocol;
  }>({
    name: '',
    brand: UNIVERSAL_SCALE_BRAND_CATALOG[0].brand,
    model: UNIVERSAL_SCALE_BRAND_CATALOG[0].model,
    connectionType: UNIVERSAL_SCALE_BRAND_CATALOG[0].defaultTransport,
    ipAddress: '192.168.1.50',
    tcpPort: String(UNIVERSAL_SCALE_BRAND_CATALOG[0].defaultTcpPort),
    serialPort: 'COM3',
    baudRate: String(UNIVERSAL_SCALE_BRAND_CATALOG[0].defaultBaudRate),
    bluetoothAddress: '',
    protocol: UNIVERSAL_SCALE_BRAND_CATALOG[0].protocol,
  });

  // Transmission & feedback state
  const [isLoading, setIsLoading] = useState(false);
  const [isProgramming, setIsProgramming] = useState(false);
  const [busyProductId, setBusyProductId] = useState<string | null>(null);
  const [lastResults, setLastResults] = useState<ScaleSyncResultItem[]>([]);
  const [bannerMsg, setBannerMsg] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  const notify = (msg: string, type: 'ok' | 'warn' | 'err' = 'ok') => {
    setBannerMsg({ type, text: msg });
    onStatusToast?.(msg);
  };

  const selectedScale = useMemo(
    () => scales.find((s) => s.id === selectedScaleId) || scales[0] || null,
    [scales, selectedScaleId]
  );

  const loadAll = useCallback(async () => {
    if (!getAuthToken()) return;
    setIsLoading(true);
    try {
      const [scalesData, catData, logsData] = await Promise.all([
        apiJson<ScaleProfileRecord[]>('/api/hardware/scales').catch(() => []),
        apiJson<{ items: ScalePluCatalogItem[]; defaultSettings?: ScaleProgrammingSettings }>(
          '/api/hardware/scales/plu-catalog'
        ).catch(() => ({ items: [] })),
        apiJson<ScaleSyncLogRow[]>('/api/hardware/scales/logs').catch(() => []),
      ]);

      const safeScales = Array.isArray(scalesData) ? scalesData : [];
      setScales(safeScales);
      setLogs(Array.isArray(logsData) ? logsData : []);

      if (safeScales.length > 0) {
        setSelectedScaleId((prev) =>
          prev && safeScales.some((s) => s.id === prev) ? prev : safeScales[0].id
        );
      } else {
        setShowScaleForm(true);
      }

      const items = Array.isArray(catData?.items) ? catData.items : [];
      setCatalog(items);
      const nextDrafts: typeof rowDrafts = {};
      for (const it of items) {
        nextDrafts[it.id] = {
          price: String(it.price.toFixed(2)),
          pluCode: it.pluCode,
          tareGrams: String(it.tareGrams ?? 0),
          shelfLifeDays: String(it.shelfLifeDays ?? 3),
          isWeighable: it.isWeighable,
        };
      }
      setRowDrafts(nextDrafts);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll().catch(() => {});
  }, [loadAll]);

  // Hydrate settings & hotkeys when selected scale changes
  useEffect(() => {
    if (!selectedScale) return;
    setSettingsDraft({ ...DEFAULT_SETTINGS, ...(selectedScale.settings || {}) });
    if (!getAuthToken()) return;
    apiJson<{ scaleId: string; hotkeys: ScaleHotkeyAssignment[] }>(
      `/api/hardware/scales/${encodeURIComponent(selectedScale.id)}/hotkeys`
    )
      .then((res) => {
        const list = Array.isArray(res?.hotkeys) ? res.hotkeys : [];
        setHotkeys(list);
        const map: typeof hotkeyDrafts = {};
        for (const h of list) {
          map[h.keyNumber] = {
            productId: h.productId,
            pluCode: h.pluCode,
            labelOverride: h.labelOverride || '',
          };
        }
        setHotkeyDrafts(map);
      })
      .catch(() => {});
  }, [selectedScale?.id]);

  // Execute any USB / Bluetooth client-side delivery required by server response
  const completeClientTransportsIfNeeded = async (
    results: ScaleSyncResultItem[],
    actionType: string
  ): Promise<ScaleSyncResultItem[]> => {
    const finalized: ScaleSyncResultItem[] = [];
    for (const res of results) {
      if (!res.clientTransportRequired) {
        finalized.push(res);
        continue;
      }
      const matchedScale = scales.find((s) => s.id === res.scaleId);
      const clientRes = await hardwareManager.programScaleOverClientTransport({
        connectionType: res.connectionType,
        baudRate: matchedScale?.baudRate || 9600,
        scaleName: res.scaleName,
        payloadText: res.payloadText,
        base64Payload: res.base64Payload,
        itemCount: res.itemCount,
        actionLabel: ACTION_LABELS[actionType] || actionType.toUpperCase(),
      });

      await apiJson(`/api/hardware/scales/${encodeURIComponent(res.scaleId)}/client-sync-report`, {
        method: 'POST',
        body: JSON.stringify({
          transport: res.connectionType,
          actionType,
          itemCount: res.itemCount,
          bytesSent: clientRes.bytesSent || res.bytesSent,
          success: clientRes.success,
          errorMessage: clientRes.error,
        }),
      }).catch(() => {});

      finalized.push({
        ...res,
        success: clientRes.success,
        bytesSent: clientRes.bytesSent || res.bytesSent,
        targetEndpoint: clientRes.endpointLabel || res.targetEndpoint,
        error: clientRes.error,
        recoveryHint: clientRes.success
          ? `${TRANSPORT_LABELS[res.connectionType]?.short || res.connectionType} üzerinden teraziye doğrudan yazıldı.`
          : res.recoveryHint,
      });
    }
    return finalized;
  };

  const runScaleProgramAction = async (
    action:
      | 'sync_plu'
      | 'push_price'
      | 'sync_settings'
      | 'sync_hotkeys'
      | 'sync_all'
      | 'clear_plu'
      | 'sync_clock'
      | 'test_label'
      | 'zero'
      | 'tare',
    options?: {
      scaleIds?: string[];
      productIds?: string[];
      weighableOnly?: boolean;
    }
  ) => {
    if (!getAuthToken()) {
      notify('Terazi programlama için lütfen yetkili oturum açın.', 'err');
      return;
    }
    setIsProgramming(true);
    try {
      audioService.clickKey();
      const resp = await apiJson<{
        actionType: string;
        totalScales: number;
        successCount: number;
        failedCount: number;
        pendingClientCount: number;
        results: ScaleSyncResultItem[];
      }>('/api/hardware/scales/program', {
        method: 'POST',
        body: JSON.stringify({
          action,
          scaleIds: options?.scaleIds,
          productIds: options?.productIds,
          weighableOnly: options?.weighableOnly ?? false,
        }),
      });

      if (!resp.results || resp.results.length === 0) {
        notify('Aktif kayıtlı terazi bulunamadı. Önce yukarıdan bir IP, USB veya Bluetooth terazi ekleyin.', 'warn');
        setLastResults([]);
        return;
      }

      const finalized = await completeClientTransportsIfNeeded(resp.results, action);
      setLastResults(finalized);

      const okCount = finalized.filter((r) => r.success).length;
      if (okCount === finalized.length) {
        notify(`${ACTION_LABELS[action] || action}: ${okCount}/${finalized.length} teraziye başarıyla gönderildi.`, 'ok');
      } else if (okCount > 0) {
        notify(
          `${ACTION_LABELS[action] || action}: ${okCount}/${finalized.length} terazi güncellendi; diğer terazide bağlantı uyarısı var.`,
          'warn'
        );
      } else {
        notify(
          finalized[0]?.error || 'Teraziye ulaşılamadı; IP/USB/Bluetooth bağlantısını kontrol edin.',
          'err'
        );
      }
      await loadAll();
    } catch (err: any) {
      notify(err?.message || 'Terazi programlama komutu başarısız oldu.', 'err');
    } finally {
      setIsProgramming(false);
    }
  };

  const filteredBrandsForCategory = useMemo(() => {
    const items =
      scaleCategoryFilter === 'ALL'
        ? UNIVERSAL_SCALE_BRAND_CATALOG
        : UNIVERSAL_SCALE_BRAND_CATALOG.filter((m) => m.categoryGroup === scaleCategoryFilter);
    return Array.from(new Set(items.map((m) => m.brand)));
  }, [scaleCategoryFilter]);

  const modelsForSelectedBrand = useMemo(() => {
    const byBrand = UNIVERSAL_SCALE_BRAND_CATALOG.filter(
      (m) => m.brand.toLowerCase() === scaleForm.brand.toLowerCase()
    );
    if (scaleCategoryFilter === 'ALL') return byBrand;
    const filtered = byBrand.filter((m) => m.categoryGroup === scaleCategoryFilter);
    return filtered.length > 0 ? filtered : byBrand;
  }, [scaleForm.brand, scaleCategoryFilter]);

  const applyCatalogPreset = (entry: ScaleBrandModelSpec) => {
    setSelectedModelId(entry.id);
    setScaleForm((prev) => ({
      ...prev,
      brand: entry.brand,
      model: entry.model,
      protocol: entry.protocol,
      connectionType: entry.defaultTransport,
      tcpPort: String(entry.defaultTcpPort),
      baudRate: String(entry.defaultBaudRate),
    }));
  };

  const handleOpenAddScale = () => {
    const first = UNIVERSAL_SCALE_BRAND_CATALOG[0];
    setEditingScaleId(null);
    setScaleCategoryFilter('ALL');
    setSelectedModelId(first.id);
    setScaleForm({
      name: '',
      brand: first.brand,
      model: first.model,
      connectionType: first.defaultTransport,
      ipAddress: '192.168.1.50',
      tcpPort: String(first.defaultTcpPort),
      serialPort: 'COM3',
      baudRate: String(first.defaultBaudRate),
      bluetoothAddress: '',
      protocol: first.protocol,
    });
    setShowScaleForm(true);
  };

  const handleOpenEditScale = (scl: ScaleProfileRecord) => {
    const matched = findScaleCatalogEntry(scl.brand, scl.model, scl.protocol as ScaleProtocol);
    setEditingScaleId(scl.id);
    setScaleCategoryFilter('ALL');
    setSelectedModelId(matched.id);
    setScaleForm({
      name: scl.name,
      brand: scl.brand,
      model: scl.model,
      connectionType: scl.connectionType,
      ipAddress: scl.ipAddress || '192.168.1.50',
      tcpPort: String(scl.tcpPort || 4001),
      serialPort: scl.serialPort || 'COM3',
      baudRate: String(scl.baudRate || 9600),
      bluetoothAddress: scl.bluetoothAddress || '',
      protocol: (scl.protocol as ScaleProtocol) || 'CAS',
    });
    setShowScaleForm(true);
  };

  const handleSaveScaleProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scaleForm.name.trim()) {
      notify('Lütfen teraziye bir ad verin (örn. Şarküteri Terazisi).', 'warn');
      return;
    }
    if (scaleForm.connectionType === 'ethernet_tcp' && !scaleForm.ipAddress.trim()) {
      notify('IP Ethernet bağlantısı için terazi IP adresi zorunludur.', 'warn');
      return;
    }

    try {
      const endpoint = editingScaleId
        ? `/api/hardware/scales/${encodeURIComponent(editingScaleId)}`
        : '/api/hardware/scales';
      const res = await apiJson<{ ok: boolean; id: string; scale?: ScaleProfileRecord }>(endpoint, {
        method: editingScaleId ? 'PUT' : 'POST',
        body: JSON.stringify({
          id: editingScaleId || undefined,
          name: scaleForm.name.trim(),
          brand: scaleForm.brand.trim() || 'Aclas',
          model: scaleForm.model.trim() || 'Etiket Terazisi',
          connectionType: scaleForm.connectionType,
          ipAddress: scaleForm.ipAddress.trim() || '192.168.1.50',
          tcpPort: Number(scaleForm.tcpPort) || 4001,
          serialPort: scaleForm.serialPort.trim() || 'COM3',
          baudRate: Number(scaleForm.baudRate) || 9600,
          bluetoothAddress: scaleForm.bluetoothAddress.trim(),
          protocol: scaleForm.protocol,
          isActive: true,
        }),
      });
      setShowScaleForm(false);
      setEditingScaleId(null);
      await loadAll();
      if (res?.id) setSelectedScaleId(res.id);
      notify(editingScaleId ? 'Terazi profili güncellendi.' : 'Yeni terazi profili eklendi.');
    } catch (err: any) {
      notify(err?.message || 'Terazi profili kaydedilemedi.', 'err');
    }
  };

  const handleDeleteScale = async (id: string) => {
    try {
      await apiJson(`/api/hardware/scales/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadAll();
      notify('Terazi profili kaldırıldı.');
    } catch (err: any) {
      notify(err?.message || 'Terazi silinemedi.', 'err');
    }
  };

  const handlePairClientBluetoothForProfile = async () => {
    const conn = await hardwareManager.connectBluetoothScale();
    if (!conn.success) {
      notify(conn.error || 'Bluetooth eşleştirme tamamlanamadı.', 'err');
      return;
    }
    setScaleForm((prev) => ({
      ...prev,
      connectionType: 'bluetooth_ble',
      bluetoothAddress: conn.deviceName || conn.deviceId || 'BLE Terazi',
      name: prev.name || conn.deviceName || 'Bluetooth Terazi',
    }));
    notify(`Bluetooth terazi eşleştirildi: ${conn.deviceName}`);
  };

  const handlePairClientUsbForProfile = async () => {
    const conn = await hardwareManager.connectWebSerial('usb_serial');
    if (!conn.success) {
      notify(conn.error || 'USB seri portu açılamadı.', 'err');
      return;
    }
    setScaleForm((prev) => ({
      ...prev,
      connectionType: 'usb_serial',
      serialPort: conn.portInfo || prev.serialPort,
    }));
    notify(`USB terazi portu yetkilendirildi: ${conn.portInfo || 'USB'}`);
  };

  const handlePushSingleProductPrice = async (item: ScalePluCatalogItem) => {
    const draft = rowDrafts[item.id];
    if (!draft) return;
    const numericPrice = Number(String(draft.price).replace(',', '.'));
    if (!Number.isFinite(numericPrice) || numericPrice <= 0) {
      notify(`"${item.name}" için geçerli bir fiyat girin.`, 'warn');
      return;
    }

    setBusyProductId(item.id);
    try {
      audioService.clickKey();
      const resp = await apiJson<{
        updatedCount: number;
        syncSummary: {
          results: ScaleSyncResultItem[];
        };
      }>('/api/hardware/scales/quick-price', {
        method: 'POST',
        body: JSON.stringify({
          updates: [
            {
              productId: item.id,
              price: numericPrice,
              pluCode: draft.pluCode.trim(),
              tareGrams: Number(draft.tareGrams) || 0,
              shelfLifeDays: Number(draft.shelfLifeDays) || 0,
              isWeighable: draft.isWeighable,
            },
          ],
          scaleIds: selectedScale ? [selectedScale.id] : undefined,
        }),
      });

      const finalized = await completeClientTransportsIfNeeded(
        resp.syncSummary?.results || [],
        'push_price'
      );
      setLastResults(finalized);

      if (onProductsRefresh) {
        await Promise.resolve(onProductsRefresh());
      }
      await loadAll();

      if (finalized.length === 0) {
        notify(`"${item.name}" fiyatı ${numericPrice.toFixed(2)} TL olarak POS'a kaydedildi (Aktif terazi eklenmedi).`, 'warn');
      } else if (finalized.every((r) => r.success)) {
        notify(`"${item.name}" (${numericPrice.toFixed(2)} TL) kaydedildi ve teraziye programlandı.`, 'ok');
      } else {
        notify(
          `POS fiyatı ${numericPrice.toFixed(2)} TL kaydedildi; terazi iletim uyarısı: ${finalized[0]?.error || 'Bağlantı yok'}`,
          'warn'
        );
      }
    } catch (err: any) {
      notify(err?.message || 'Fiyat güncelleme ve terazi gönderimi başarısız oldu.', 'err');
    } finally {
      setBusyProductId(null);
    }
  };

  const dirtyProducts = useMemo(() => {
    return catalog.filter((item) => {
      const d = rowDrafts[item.id];
      if (!d) return false;
      const draftPrice = Number(String(d.price).replace(',', '.'));
      return (
        Math.abs(draftPrice - item.price) > 0.001 ||
        d.pluCode !== item.pluCode ||
        Number(d.tareGrams) !== item.tareGrams ||
        Number(d.shelfLifeDays) !== item.shelfLifeDays ||
        d.isWeighable !== item.isWeighable
      );
    });
  }, [catalog, rowDrafts]);

  const handleBatchSaveAndPushDirty = async () => {
    if (dirtyProducts.length === 0) {
      await runScaleProgramAction('sync_plu', {
        scaleIds: selectedScale ? [selectedScale.id] : undefined,
        weighableOnly: showWeighableOnly,
      });
      return;
    }

    setIsProgramming(true);
    try {
      const updates = dirtyProducts
        .map((item) => {
          const d = rowDrafts[item.id];
          const numPrice = Number(String(d.price).replace(',', '.'));
          if (!Number.isFinite(numPrice) || numPrice <= 0) return null;
          return {
            productId: item.id,
            price: numPrice,
            pluCode: d.pluCode.trim(),
            tareGrams: Number(d.tareGrams) || 0,
            shelfLifeDays: Number(d.shelfLifeDays) || 0,
            isWeighable: d.isWeighable,
          };
        })
        .filter(Boolean);

      if (updates.length === 0) {
        notify('Değiştirilen satırlarda geçerli fiyat bulunamadı.', 'warn');
        return;
      }

      const resp = await apiJson<{
        updatedCount: number;
        syncSummary: { results: ScaleSyncResultItem[] };
      }>('/api/hardware/scales/quick-price', {
        method: 'POST',
        body: JSON.stringify({
          updates,
          scaleIds: selectedScale ? [selectedScale.id] : undefined,
        }),
      });

      const finalized = await completeClientTransportsIfNeeded(
        resp.syncSummary?.results || [],
        'push_price'
      );
      setLastResults(finalized);
      if (onProductsRefresh) {
        await Promise.resolve(onProductsRefresh());
      }
      await loadAll();
      notify(`${updates.length} ürün fiyatı güncellendi ve teraziye gönderildi.`);
    } catch (err: any) {
      notify(err?.message || 'Toplu fiyat gönderimi başarısız oldu.', 'err');
    } finally {
      setIsProgramming(false);
    }
  };

  const handleSaveScaleSettings = async (pushToScaleAfter: boolean) => {
    if (!selectedScale) {
      notify('Ayar kaydetmek için önce en az bir terazi profili ekleyin.', 'warn');
      return;
    }
    setIsProgramming(true);
    try {
      await apiJson(`/api/hardware/scales/${encodeURIComponent(selectedScale.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          id: selectedScale.id,
          name: selectedScale.name,
          brand: selectedScale.brand,
          model: selectedScale.model,
          connectionType: selectedScale.connectionType,
          ipAddress: selectedScale.ipAddress,
          tcpPort: selectedScale.tcpPort,
          serialPort: selectedScale.serialPort,
          baudRate: selectedScale.baudRate,
          bluetoothAddress: selectedScale.bluetoothAddress,
          protocol: selectedScale.protocol,
          isActive: selectedScale.isActive,
          settings: settingsDraft,
        }),
      });

      if (pushToScaleAfter) {
        await runScaleProgramAction('sync_settings', { scaleIds: [selectedScale.id] });
      } else {
        await loadAll();
        notify('Terazi cihaz ve etiket ayarları kaydedildi.');
      }
    } catch (err: any) {
      notify(err?.message || 'Terazi ayarları kaydedilemedi.', 'err');
    } finally {
      setIsProgramming(false);
    }
  };

  const handleSaveHotkeys = async (pushToScaleAfter: boolean) => {
    if (!selectedScale) {
      notify('Hızlı tuş atamak için önce bir terazi seçin.', 'warn');
      return;
    }
    setIsProgramming(true);
    try {
      const assignments = Object.entries(hotkeyDrafts)
        .filter(([, val]) => Boolean(val.productId))
        .map(([keyStr, val]) => ({
          keyNumber: Number(keyStr),
          productId: val.productId,
          pluCode: val.pluCode || '0001',
          labelOverride: val.labelOverride || undefined,
        }));

      await apiJson(`/api/hardware/scales/${encodeURIComponent(selectedScale.id)}/hotkeys`, {
        method: 'PUT',
        body: JSON.stringify({ assignments }),
      });

      if (pushToScaleAfter) {
        await runScaleProgramAction('sync_hotkeys', { scaleIds: [selectedScale.id] });
      } else {
        notify(`${assignments.length} hızlı tuş ataması kaydedildi.`);
      }
    } catch (err: any) {
      notify(err?.message || 'Hızlı tuşlar kaydedilemedi.', 'err');
    } finally {
      setIsProgramming(false);
    }
  };

  const handleAutoAssignHotkeys = () => {
    const sourceItems = catalog.filter((c) => c.isWeighable).length > 0
      ? catalog.filter((c) => c.isWeighable)
      : catalog;
    const next: typeof hotkeyDrafts = {};
    sourceItems.slice(0, 56).forEach((item, idx) => {
      next[idx + 1] = {
        productId: item.id,
        pluCode: item.pluCode,
        labelOverride: item.name.slice(0, 18),
      };
    });
    setHotkeyDrafts(next);
    notify(`${Math.min(56, sourceItems.length)} ürün otomatik olarak 1-${Math.min(56, sourceItems.length)} tuşlarına yerleştirildi.`);
  };

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return catalog.filter((item) => {
      if (showWeighableOnly && !item.isWeighable) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.barcode.toLowerCase().includes(q) ||
        item.pluCode.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [catalog, catalogSearch, showWeighableOnly]);

  const hotkeyNumbers = useMemo(() => {
    const start = hotkeyPage === 0 ? 1 : 57;
    return Array.from({ length: 56 }, (_, i) => start + i);
  }, [hotkeyPage]);

  return (
    <section
      data-testid="scale-programming-center"
      className="bg-[#051024] text-slate-100 border border-[#153b75] rounded-sm overflow-hidden shadow-md"
    >
      {/* Header Bar */}
      <div className="bg-[#030a18] px-3.5 py-2.5 border-b border-[#153b75] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-sm bg-[#0b238c] border border-sky-500/40 flex items-center justify-center flex-shrink-0">
            <Scale className="w-4 h-4 text-sky-300" />
          </div>
          <div>
            <h2 className="text-xs sm:text-sm font-black tracking-wide text-white uppercase">
              EVRENSEL TERAZİ PROGRAMLAMA &amp; ANLIK FİYAT MERKEZİ
            </h2>
            <p className="text-[11px] text-slate-400">
              {UNIQUE_SCALE_BRANDS.length}+ Marka / {UNIVERSAL_SCALE_BRAND_CATALOG.length}+ Model (CAS, Aclas, Digi, Bizerba, Dibal, Ishida, Mettler Toledo, Avery Berkel, Rongta, Dikomsan, TEM, Desis, Baykon, Esit, Epelsa, Marques, T-Scale, Jadever, Ohaus, Sartorius, Kern, Datalogic, Honeywell, Zebra ve Diğerleri) • IP, USB, RS-232 ve Bluetooth
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={handleOpenAddScale}
            className="px-2.5 py-1.5 rounded-sm bg-[#071836] hover:bg-[#0d2754] border border-[#1e4a8a] text-sky-200 text-[11px] font-extrabold flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Yeni Terazi Ekle</span>
          </button>
          <button
            type="button"
            disabled={isProgramming || !selectedScale}
            onClick={() =>
              runScaleProgramAction('sync_all', {
                scaleIds: selectedScale ? [selectedScale.id] : undefined,
                weighableOnly: false,
              })
            }
            data-testid="scale-program-all-btn"
            className="px-3 py-1.5 rounded-sm bg-emerald-600 hover:bg-emerald-500 border border-emerald-400 text-white text-[11px] font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <Zap className={`w-3.5 h-3.5 ${isProgramming ? 'animate-spin' : ''}`} />
            <span>{isProgramming ? 'Programlanıyor...' : 'Seçili Teraziyi Tam Programla'}</span>
          </button>
        </div>
      </div>

      {/* Connected Scale Selector Strip */}
      <div className="px-3.5 py-2 bg-[#040d1e] border-b border-[#153b75] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-400 mr-1">Hedef Terazi:</span>
          {scales.length === 0 ? (
            <span className="text-[11px] text-amber-300 font-semibold">
              Kayıtlı terazi yok — aşağıdan IP, USB veya Bluetooth terazisi ekleyin
            </span>
          ) : (
            scales.map((scl) => {
              const isSel = selectedScale?.id === scl.id;
              const tInfo = TRANSPORT_LABELS[scl.connectionType] || TRANSPORT_LABELS.ethernet_tcp;
              const endpoint =
                scl.connectionType === 'ethernet_tcp'
                  ? `${scl.ipAddress}:${scl.tcpPort}`
                  : scl.connectionType.startsWith('bluetooth')
                  ? scl.bluetoothAddress || scl.serialPort || 'BT'
                  : `${scl.serialPort} @ ${scl.baudRate}`;
              return (
                <div key={scl.id} className="inline-flex items-center">
                  <button
                    type="button"
                    onClick={() => setSelectedScaleId(scl.id)}
                    className={`px-2.5 py-1 rounded-l-sm border text-[11px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isSel
                        ? 'bg-[#0b238c] border-sky-400 text-white'
                        : 'bg-[#071836] border-[#153b75] text-slate-300 hover:bg-[#0d2754]'
                    }`}
                  >
                    <span className="font-mono text-[10px] text-sky-300">{tInfo.short}</span>
                    <span>{scl.name}</span>
                    <span className="font-mono text-[10px] text-slate-400 tabular-nums">({endpoint})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenEditScale(scl)}
                    title="Terazi Bağlantısını Düzenle"
                    className="px-1.5 py-1 bg-[#071836] hover:bg-[#0d2754] border-y border-r border-[#153b75] text-slate-300 cursor-pointer"
                  >
                    <Edit3 className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteScale(scl.id)}
                    title="Terazi Profilini Sil"
                    className="px-1.5 py-1 rounded-r-sm bg-[#071836] hover:bg-red-950 border-y border-r border-[#153b75] text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <button
          type="button"
          onClick={() => loadAll()}
          disabled={isLoading}
          className="text-[11px] font-bold text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
        >
          <RefreshCw className={`w-3 h-3 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Yenile</span>
        </button>
      </div>

      {/* Add / Edit Scale Form Drawer */}
      {showScaleForm && (
        <form
          onSubmit={handleSaveScaleProfile}
          className="p-3.5 bg-[#071836] border-b border-[#153b75] space-y-3 text-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-black text-white uppercase tracking-wide block">
                {editingScaleId ? 'Terazi Bağlantı Profilini Düzenle' : 'Yeni Terazi Ekle — Piyasadaki Tüm Marka & Modeller'}
              </span>
              <span className="text-[11px] text-slate-300">
                Kategori seçin veya tüm markalardan doğrudan terazi markası, modeli ve iletişim protokolünü belirleyin.
              </span>
            </div>
            {scales.length > 0 && (
              <button
                type="button"
                onClick={() => setShowScaleForm(false)}
                className="text-[11px] font-bold text-slate-400 hover:text-white cursor-pointer"
              >
                Kapat
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {SCALE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setScaleCategoryFilter(cat);
                  if (cat !== 'ALL') {
                    const firstInCat = UNIVERSAL_SCALE_BRAND_CATALOG.find((m) => m.categoryGroup === cat);
                    if (firstInCat) applyCatalogPreset(firstInCat);
                  }
                }}
                className={`px-2.5 py-1 rounded-sm text-[11px] font-bold border cursor-pointer ${
                  scaleCategoryFilter === cat
                    ? 'bg-[#0b238c] border-sky-400 text-white'
                    : 'bg-[#030a18] border-[#153b75] text-slate-300 hover:text-white'
                }`}
              >
                {cat === 'ALL' ? `Tüm Teraziler (${UNIVERSAL_SCALE_BRAND_CATALOG.length})` : cat}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Terazi Adı *</label>
              <input
                type="text"
                value={scaleForm.name}
                onChange={(e) => setScaleForm((p) => ({ ...p, name: e.target.value }))}
                placeholder="Örn. Manav Terazisi 1"
                className="w-full px-2.5 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-semibold"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Marka ({filteredBrandsForCategory.length})</label>
              <select
                value={filteredBrandsForCategory.includes(scaleForm.brand) ? scaleForm.brand : '__custom__'}
                onChange={(e) => {
                  const chosenBrand = e.target.value;
                  if (chosenBrand === '__custom__') {
                    const customEntry = UNIVERSAL_SCALE_BRAND_CATALOG.find((m) => m.protocol === 'CUSTOM');
                    if (customEntry) applyCatalogPreset(customEntry);
                    return;
                  }
                  const entry = UNIVERSAL_SCALE_BRAND_CATALOG.find(
                    (m) =>
                      m.brand === chosenBrand &&
                      (scaleCategoryFilter === 'ALL' || m.categoryGroup === scaleCategoryFilter)
                  ) || UNIVERSAL_SCALE_BRAND_CATALOG.find((m) => m.brand === chosenBrand);
                  if (entry) applyCatalogPreset(entry);
                }}
                className="w-full px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
              >
                {filteredBrandsForCategory.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
                <option value="__custom__">Diğer / Özel Marka</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Seri / Model</label>
              <select
                value={modelsForSelectedBrand.some((m) => m.id === selectedModelId) ? selectedModelId : '__manual__'}
                onChange={(e) => {
                  const id = e.target.value;
                  if (id === '__manual__') {
                    setSelectedModelId('__manual__');
                    return;
                  }
                  const found = UNIVERSAL_SCALE_BRAND_CATALOG.find((m) => m.id === id);
                  if (found) applyCatalogPreset(found);
                }}
                className="w-full px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
              >
                {modelsForSelectedBrand.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.model}
                  </option>
                ))}
                <option value="__manual__">Özel Model Yaz</option>
              </select>
              {selectedModelId === '__manual__' && (
                <input
                  type="text"
                  value={scaleForm.model}
                  onChange={(e) => setScaleForm((p) => ({ ...p, model: e.target.value }))}
                  placeholder="Tam model adını girin"
                  className="mt-1.5 w-full px-2 py-1 rounded-sm bg-[#030a18] border border-sky-500 text-white text-[11px]"
                />
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Protokol Sürücüsü</label>
              <select
                value={scaleForm.protocol}
                onChange={(e) => setScaleForm((p) => ({ ...p, protocol: e.target.value as ScaleProtocol }))}
                className="w-full px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
              >
                {ALL_SCALE_PROTOCOLS.map((proto) => (
                  <option key={proto} value={proto}>
                    {PROTOCOL_LABELS[proto] || proto}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Bağlantı Yöntemi *</label>
              <select
                value={scaleForm.connectionType}
                onChange={(e) =>
                  setScaleForm((p) => ({ ...p, connectionType: e.target.value as ScaleTransportType }))
                }
                className="w-full px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
              >
                <option value="ethernet_tcp">IP / Ethernet (TCP/IP Ağ)</option>
                <option value="usb_serial">USB Kablo (USB-Seri / CDC)</option>
                <option value="bluetooth_ble">Bluetooth Akıllı (BLE GATT)</option>
                <option value="bluetooth_spp">Bluetooth Klasik (SPP COM)</option>
                <option value="rs232_serial">RS-232 DB9 Seri Port</option>
              </select>
            </div>
          </div>

          {(() => {
            const matchedSpec = UNIVERSAL_SCALE_BRAND_CATALOG.find((m) => m.id === selectedModelId);
            if (!matchedSpec) return null;
            return (
              <div className="px-2.5 py-1.5 rounded-sm bg-[#030a18]/80 border border-[#153b75] text-[11px] text-sky-200 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-white">{matchedSpec.brand} {matchedSpec.model}:</strong> {matchedSpec.notes}
                </span>
                <span className="font-mono text-[10px] text-slate-300">
                  Varsayılan: {matchedSpec.dataBits}{matchedSpec.parity === 'none' ? 'N' : matchedSpec.parity[0].toUpperCase()}{matchedSpec.stopBits} • {matchedSpec.defaultBaudRate} bps • TCP {matchedSpec.defaultTcpPort}
                </span>
              </div>
            );
          })()}

          {/* Transport-specific parameters */}
          {scaleForm.connectionType === 'ethernet_tcp' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-2.5 rounded-sm bg-[#030a18] border border-[#153b75]">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-sky-300 mb-1">
                  Terazi Yerel Ağ IP Adresi
                </label>
                <input
                  type="text"
                  value={scaleForm.ipAddress}
                  onChange={(e) => setScaleForm((p) => ({ ...p, ipAddress: e.target.value }))}
                  placeholder="192.168.1.50"
                  className="w-full px-2.5 py-1.5 rounded-sm bg-[#051024] border border-[#1e4a8a] font-mono text-white font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-sky-300 mb-1">TCP Programlama Portu</label>
                <input
                  type="number"
                  value={scaleForm.tcpPort}
                  onChange={(e) => setScaleForm((p) => ({ ...p, tcpPort: e.target.value }))}
                  placeholder="4001"
                  className="w-full px-2.5 py-1.5 rounded-sm bg-[#051024] border border-[#1e4a8a] font-mono text-white font-bold tabular-nums"
                />
              </div>
            </div>
          )}

          {(scaleForm.connectionType === 'usb_serial' || scaleForm.connectionType === 'rs232_serial') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-2.5 rounded-sm bg-[#030a18] border border-[#153b75] items-end">
              <div>
                <label className="block text-[11px] font-bold text-amber-300 mb-1">
                  Port Adı (COM / /dev/ttyUSB0)
                </label>
                <input
                  type="text"
                  value={scaleForm.serialPort}
                  onChange={(e) => setScaleForm((p) => ({ ...p, serialPort: e.target.value }))}
                  placeholder="COM3 veya /dev/ttyUSB0"
                  className="w-full px-2.5 py-1.5 rounded-sm bg-[#051024] border border-[#1e4a8a] font-mono text-white font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-amber-300 mb-1">Baud Rate</label>
                <select
                  value={scaleForm.baudRate}
                  onChange={(e) => setScaleForm((p) => ({ ...p, baudRate: e.target.value }))}
                  className="w-full px-2 py-1.5 rounded-sm bg-[#051024] border border-[#1e4a8a] font-mono text-white font-bold"
                >
                  {[2400, 4800, 9600, 19200, 38400, 57600, 115200].map((b) => (
                    <option key={b} value={b}>
                      {b} bps
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={handlePairClientUsbForProfile}
                className="px-3 py-1.5 rounded-sm bg-amber-600 hover:bg-amber-500 text-white font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Usb className="w-3.5 h-3.5" />
                <span>Tarayıcıdan USB Port Seç</span>
              </button>
            </div>
          )}

          {(scaleForm.connectionType === 'bluetooth_ble' || scaleForm.connectionType === 'bluetooth_spp') && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-2.5 rounded-sm bg-[#030a18] border border-[#153b75] items-end">
              <div>
                <label className="block text-[11px] font-bold text-cyan-300 mb-1">
                  Bluetooth Cihaz Adı / MAC / RFCOMM
                </label>
                <input
                  type="text"
                  value={scaleForm.bluetoothAddress}
                  onChange={(e) => setScaleForm((p) => ({ ...p, bluetoothAddress: e.target.value }))}
                  placeholder="Aclas-BT veya /dev/rfcomm0"
                  className="w-full px-2.5 py-1.5 rounded-sm bg-[#051024] border border-[#1e4a8a] font-mono text-white font-bold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-cyan-300 mb-1">
                  SPP COM Port / Baud (Opsiyonel)
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={scaleForm.serialPort}
                    onChange={(e) => setScaleForm((p) => ({ ...p, serialPort: e.target.value }))}
                    placeholder="COM6"
                    className="px-2 py-1.5 rounded-sm bg-[#051024] border border-[#1e4a8a] font-mono text-white"
                  />
                  <select
                    value={scaleForm.baudRate}
                    onChange={(e) => setScaleForm((p) => ({ ...p, baudRate: e.target.value }))}
                    className="px-1.5 py-1.5 rounded-sm bg-[#051024] border border-[#1e4a8a] font-mono text-white"
                  >
                    {[9600, 19200, 38400, 115200].map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="button"
                onClick={handlePairClientBluetoothForProfile}
                className="px-3 py-1.5 rounded-sm bg-cyan-600 hover:bg-cyan-500 text-white font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Bluetooth className="w-3.5 h-3.5" />
                <span>Bluetooth Teraziyi Eşleştir</span>
              </button>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            {scales.length > 0 && (
              <button
                type="button"
                onClick={() => setShowScaleForm(false)}
                className="px-3 py-1.5 rounded-sm bg-[#030a18] border border-slate-600 text-slate-300 font-bold cursor-pointer"
              >
                Vazgeç
              </button>
            )}
            <button
              type="submit"
              className="px-4 py-1.5 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-white font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{editingScaleId ? 'Terazi Profilini Güncelle' : 'Teraziyi Kaydet'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Feedback Banner */}
      {bannerMsg && (
        <div
          className={`px-3.5 py-2 border-b text-xs font-bold flex items-center justify-between gap-2 ${
            bannerMsg.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-700/60 text-emerald-200'
              : bannerMsg.type === 'warn'
              ? 'bg-amber-950/60 border-amber-700/60 text-amber-200'
              : 'bg-red-950/70 border-red-700/70 text-red-200'
          }`}
        >
          <span className="flex items-center gap-1.5">
            {bannerMsg.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            )}
            <span>{bannerMsg.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setBannerMsg(null)}
            className="text-[11px] opacity-80 hover:opacity-100 cursor-pointer"
          >
            Kapat
          </button>
        </div>
      )}

      {/* Sub-Navigation Tabs */}
      <div className="px-3.5 pt-2 bg-[#030a18] border-b border-[#153b75] flex flex-wrap gap-1">
        {[
          { id: 'plu_price', label: 'Anlık Fiyat & PLU Programlama', icon: Scale },
          { id: 'settings', label: 'Terazi Cihaz & Etiket Ayarları', icon: Settings },
          { id: 'hotkeys', label: 'Hızlı Tuş (Keypad) Atama', icon: Grid },
          { id: 'commands', label: 'Bağlantı (IP / USB / BT) & Komutlar', icon: Sliders },
          { id: 'logs', label: 'Paket Önizleme & Geçmiş', icon: History },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as typeof subTab)}
              className={`px-3 py-2 text-[11px] font-extrabold border-t border-x rounded-t-sm flex items-center gap-1.5 cursor-pointer transition-colors ${
                active
                  ? 'bg-[#051024] border-[#153b75] text-white -mb-px pb-[9px]'
                  : 'bg-[#030a18] border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5 text-sky-400" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ANLIK FİYAT & PLU PROGRAMLAMA */}
      {subTab === 'plu_price' && (
        <div className="p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Ürün adı, barkod veya PLU kodu ara..."
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white text-xs"
                />
              </div>
              <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showWeighableOnly}
                  onChange={(e) => setShowWeighableOnly(e.target.checked)}
                  className="accent-sky-500"
                />
                <span>Sadece Tartılı (KG) Ürünler</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={isProgramming}
                onClick={handleBatchSaveAndPushDirty}
                data-testid="scale-push-dirty-btn"
                className="px-3 py-1.5 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-white font-black text-[11px] flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {dirtyProducts.length > 0
                    ? `${dirtyProducts.length} Değişimi Kaydet & Teraziye Gönder`
                    : 'Tümünü Teraziye Programla'}
                </span>
              </button>
              <button
                type="button"
                disabled={isProgramming}
                onClick={() =>
                  runScaleProgramAction('sync_plu', {
                    scaleIds: selectedScale ? [selectedScale.id] : undefined,
                    weighableOnly: false,
                  })
                }
                className="px-3 py-1.5 rounded-sm bg-[#0b238c] hover:bg-[#1333b8] border border-sky-500/40 text-white font-extrabold text-[11px] cursor-pointer disabled:opacity-50"
              >
                Tüm Kataloğu Gönder ({catalog.length})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#153b75] rounded-sm">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead>
                <tr className="bg-[#030a18] text-slate-300 border-b border-[#153b75] font-extrabold uppercase">
                  <th className="py-2 px-2.5">PLU</th>
                  <th className="py-2 px-2.5">Ürün &amp; Barkod</th>
                  <th className="py-2 px-2.5 text-center">Tartılı</th>
                  <th className="py-2 px-2.5">Fiyat (TL)</th>
                  <th className="py-2 px-2.5">Dara (g)</th>
                  <th className="py-2 px-2.5">Raf Ömrü (Gün)</th>
                  <th className="py-2 px-2.5 text-right">Teraziye İlet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#112d59]">
                {filteredCatalog.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      Aramaya uyan ürün bulunamadı.
                    </td>
                  </tr>
                ) : (
                  filteredCatalog.map((item) => {
                    const draft = rowDrafts[item.id] || {
                      price: String(item.price.toFixed(2)),
                      pluCode: item.pluCode,
                      tareGrams: String(item.tareGrams ?? 0),
                      shelfLifeDays: String(item.shelfLifeDays ?? 3),
                      isWeighable: item.isWeighable,
                    };
                    const isDirty = Math.abs(Number(draft.price.replace(',', '.')) - item.price) > 0.001 ||
                      draft.pluCode !== item.pluCode ||
                      Number(draft.tareGrams) !== item.tareGrams ||
                      Number(draft.shelfLifeDays) !== item.shelfLifeDays ||
                      draft.isWeighable !== item.isWeighable;

                    return (
                      <tr
                        key={item.id}
                        className={isDirty ? 'bg-amber-950/25' : 'hover:bg-[#071836]/70'}
                      >
                        <td className="py-1.5 px-2.5 w-24">
                          <input
                            type="text"
                            value={draft.pluCode}
                            onChange={(e) =>
                              setRowDrafts((p) => ({
                                ...p,
                                [item.id]: { ...draft, pluCode: e.target.value },
                              }))
                            }
                            className="w-20 px-1.5 py-1 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono font-bold text-sky-300 tabular-nums"
                          />
                        </td>
                        <td className="py-1.5 px-2.5">
                          <div className="font-extrabold text-white leading-tight">{item.name}</div>
                          <div className="text-[10px] font-mono text-slate-400">
                            {item.barcode} • {item.category} • {item.unit.toUpperCase()}
                          </div>
                        </td>
                        <td className="py-1.5 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={draft.isWeighable}
                            onChange={(e) =>
                              setRowDrafts((p) => ({
                                ...p,
                                [item.id]: { ...draft, isWeighable: e.target.checked },
                              }))
                            }
                            className="accent-emerald-500 w-3.5 h-3.5 cursor-pointer"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 w-32">
                          <input
                            type="number"
                            step="0.01"
                            min="0.01"
                            value={draft.price}
                            onChange={(e) =>
                              setRowDrafts((p) => ({
                                ...p,
                                [item.id]: { ...draft, price: e.target.value },
                              }))
                            }
                            data-testid={`scale-price-input-${item.id}`}
                            className="w-28 px-2 py-1 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono font-black text-emerald-300 tabular-nums text-right"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 w-24">
                          <input
                            type="number"
                            min="0"
                            max="9999"
                            value={draft.tareGrams}
                            onChange={(e) =>
                              setRowDrafts((p) => ({
                                ...p,
                                [item.id]: { ...draft, tareGrams: e.target.value },
                              }))
                            }
                            className="w-20 px-1.5 py-1 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono text-slate-200 tabular-nums text-right"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 w-24">
                          <input
                            type="number"
                            min="0"
                            max="3650"
                            value={draft.shelfLifeDays}
                            onChange={(e) =>
                              setRowDrafts((p) => ({
                                ...p,
                                [item.id]: { ...draft, shelfLifeDays: e.target.value },
                              }))
                            }
                            className="w-20 px-1.5 py-1 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono text-slate-200 tabular-nums text-right"
                          />
                        </td>
                        <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busyProductId === item.id || isProgramming}
                            onClick={() => handlePushSingleProductPrice(item)}
                            data-testid={`scale-push-btn-${item.id}`}
                            className="px-2.5 py-1 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[10.5px] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                          >
                            <Send className="w-3 h-3" />
                            <span>
                              {busyProductId === item.id ? 'Gönderiliyor...' : 'Kaydet & Teraziye Yolla'}
                            </span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: TERAZİ CİHAZ & ETİKET AYARLARI */}
      {subTab === 'settings' && (
        <div className="p-3.5 space-y-3 text-xs">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Tartılı Barkod Ön Eki (EAN-13)</label>
              <select
                value={settingsDraft.barcodeFormat}
                onChange={(e) =>
                  setSettingsDraft((p) => ({
                    ...p,
                    barcodeFormat: e.target.value as ScaleProgrammingSettings['barcodeFormat'],
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
              >
                <option value="EAN13_27">27 + PLU + Ağırlık (Standart Türkiye Market)</option>
                <option value="EAN13_28">28 + PLU + Tutar</option>
                <option value="EAN13_29">29 + PLU + Ağırlık</option>
                <option value="EAN13_20">20 + Özel Mağaza İçi</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Departman Kodu</label>
              <input
                type="text"
                maxLength={4}
                value={settingsDraft.departmentCode}
                onChange={(e) => setSettingsDraft((p) => ({ ...p, departmentCode: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono text-white font-bold"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Para Birimi &amp; Tarih Formatı</label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={settingsDraft.currencySymbol}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({
                      ...p,
                      currencySymbol: e.target.value as ScaleProgrammingSettings['currencySymbol'],
                    }))
                  }
                  className="px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
                >
                  <option value="TL">TL</option>
                  <option value="TRY">TRY</option>
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                </select>
                <select
                  value={settingsDraft.dateDisplayFormat}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({
                      ...p,
                      dateDisplayFormat: e.target.value as ScaleProgrammingSettings['dateDisplayFormat'],
                    }))
                  }
                  className="px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
                >
                  <option value="DD.MM.YYYY">GG.AA.YYYY</option>
                  <option value="YYYY-MM-DD">YYYY-AA-GG</option>
                  <option value="DD/MM/YY">GG/AA/YY</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Fiyat &amp; Ağırlık Ondalık Hanesi</label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={settingsDraft.priceDecimals}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({ ...p, priceDecimals: Number(e.target.value) as 2 | 3 }))
                  }
                  className="px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
                >
                  <option value={2}>Fiyat: 2 Hane (0,00)</option>
                  <option value={3}>Fiyat: 3 Hane (0,000)</option>
                </select>
                <select
                  value={settingsDraft.weightDecimals}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({ ...p, weightDecimals: Number(e.target.value) as 2 | 3 }))
                  }
                  className="px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-bold"
                >
                  <option value={3}>Ağırlık: 3 Hane (kg)</option>
                  <option value={2}>Ağırlık: 2 Hane (10g)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">
                Varsayılan Dara (g) / Raf Ömrü (Gün)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  max={9999}
                  value={settingsDraft.defaultTareGrams}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({ ...p, defaultTareGrams: Number(e.target.value) || 0 }))
                  }
                  className="px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono text-white tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  max={3650}
                  value={settingsDraft.defaultShelfLifeDays}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({ ...p, defaultShelfLifeDays: Number(e.target.value) || 0 }))
                  }
                  className="px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono text-white tabular-nums"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Etiket Şablon No &amp; Tuş Sayısı</label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={settingsDraft.labelFormatId}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({ ...p, labelFormatId: Number(e.target.value) || 1 }))
                  }
                  className="px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono text-white tabular-nums"
                />
                <select
                  value={settingsDraft.hotkeyPresetCount}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({ ...p, hotkeyPresetCount: Number(e.target.value) || 56 }))
                  }
                  className="px-2 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] font-mono text-white font-bold"
                >
                  <option value={28}>28 Tuş</option>
                  <option value={56}>56 Tuş</option>
                  <option value={84}>84 Tuş</option>
                  <option value={112}>112 Tuş</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Etiket Üst Başlık 1</label>
              <input
                type="text"
                maxLength={48}
                value={settingsDraft.headerLine1}
                onChange={(e) => setSettingsDraft((p) => ({ ...p, headerLine1: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white font-semibold"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Etiket Üst Başlık 2</label>
              <input
                type="text"
                maxLength={48}
                value={settingsDraft.headerLine2}
                onChange={(e) => setSettingsDraft((p) => ({ ...p, headerLine2: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">Etiket Alt Mesaj</label>
              <input
                type="text"
                maxLength={64}
                value={settingsDraft.footerMessage}
                onChange={(e) => setSettingsDraft((p) => ({ ...p, footerMessage: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 p-2.5 rounded-sm bg-[#030a18] border border-[#153b75]">
            {[
              { key: 'autoPrintLabel', label: 'Tartım sabitlenince otomatik etiket bas' },
              { key: 'autoZeroOnPowerOn', label: 'Terazi açılışında otomatik sıfırla' },
              { key: 'beepOnKey', label: 'Terazi tuş takımında bip sesi' },
              { key: 'autoPriceSync', label: 'POS fiyat değişince otomatik teraziye ilet' },
            ].map((chk) => (
              <label key={chk.key} className="flex items-center gap-2 text-[11px] font-bold text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean((settingsDraft as any)[chk.key])}
                  onChange={(e) =>
                    setSettingsDraft((p) => ({ ...p, [chk.key]: e.target.checked }))
                  }
                  className="accent-emerald-500 w-3.5 h-3.5"
                />
                <span>{chk.label}</span>
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={isProgramming}
              onClick={() => handleSaveScaleSettings(false)}
              className="px-3 py-1.5 rounded-sm bg-[#071836] hover:bg-[#0d2754] border border-[#1e4a8a] text-white font-extrabold flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Ayarları Kaydet</span>
            </button>
            <button
              type="button"
              disabled={isProgramming}
              onClick={() => handleSaveScaleSettings(true)}
              className="px-4 py-1.5 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-white font-black flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Kaydet ve Teraziye Programla</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: HIZLI TUŞ (KEYPAD) ATAMA */}
      {subTab === 'hotkeys' && (
        <div className="p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setHotkeyPage(0)}
                className={`px-2.5 py-1 rounded-sm font-bold text-[11px] border cursor-pointer ${
                  hotkeyPage === 0
                    ? 'bg-[#0b238c] border-sky-400 text-white'
                    : 'bg-[#030a18] border-[#153b75] text-slate-300'
                }`}
              >
                Tuş 1 – 56
              </button>
              <button
                type="button"
                onClick={() => setHotkeyPage(1)}
                className={`px-2.5 py-1 rounded-sm font-bold text-[11px] border cursor-pointer ${
                  hotkeyPage === 1
                    ? 'bg-[#0b238c] border-sky-400 text-white'
                    : 'bg-[#030a18] border-[#153b75] text-slate-300'
                }`}
              >
                Tuş 57 – 112
              </button>
              <button
                type="button"
                onClick={handleAutoAssignHotkeys}
                className="px-2.5 py-1 rounded-sm bg-[#071836] hover:bg-[#0d2754] border border-[#1e4a8a] text-sky-300 font-bold text-[11px] cursor-pointer"
              >
                Ürünleri Otomatik Diz
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={isProgramming}
                onClick={() => handleSaveHotkeys(false)}
                className="px-3 py-1.5 rounded-sm bg-[#071836] hover:bg-[#0d2754] border border-[#1e4a8a] text-white font-extrabold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Tuşları Kaydet</span>
              </button>
              <button
                type="button"
                disabled={isProgramming}
                onClick={() => handleSaveHotkeys(true)}
                className="px-3.5 py-1.5 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-white font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kaydet ve Teraziye Yükle</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
            {hotkeyNumbers.map((keyNum) => {
              const slot = hotkeyDrafts[keyNum];
              return (
                <div
                  key={keyNum}
                  className={`p-2 rounded-sm border space-y-1.5 ${
                    slot?.productId
                      ? 'bg-[#071836] border-sky-500/60'
                      : 'bg-[#030a18] border-[#153b75]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono">
                    <span className="font-black text-sky-300">TUŞ #{keyNum}</span>
                    {slot?.pluCode && <span className="text-emerald-300">PLU {slot.pluCode}</span>}
                  </div>
                  <select
                    value={slot?.productId || ''}
                    onChange={(e) => {
                      const prodId = e.target.value;
                      const prod = catalog.find((c) => c.id === prodId);
                      setHotkeyDrafts((prev) => {
                        if (!prodId) {
                          const copy = { ...prev };
                          delete copy[keyNum];
                          return copy;
                        }
                        return {
                          ...prev,
                          [keyNum]: {
                            productId: prodId,
                            pluCode: prod?.pluCode || String(keyNum).padStart(4, '0'),
                            labelOverride: prod?.name.slice(0, 18) || '',
                          },
                        };
                      });
                    }}
                    className="w-full px-1.5 py-1 rounded-sm bg-[#030a18] border border-[#1e4a8a] text-[10.5px] text-white font-semibold"
                  >
                    <option value="">— Boş —</option>
                    {catalog.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.pluCode} • {c.name} ({c.price.toFixed(2)} TL)
                      </option>
                    ))}
                  </select>
                </div>
              );
            })}
          </div>
          {hotkeys.length > 0 && (
            <div className="text-[11px] text-slate-400">
              Kayıtlı tuş ataması: <strong className="text-slate-200">{hotkeys.length}</strong> adet
            </div>
          )}
        </div>
      )}

      {/* TAB 4: BAĞLANTI (IP / USB / BT) & KOMUTLAR */}
      {subTab === 'commands' && (
        <div className="p-3.5 space-y-3 text-xs">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <div className="p-3 rounded-sm bg-[#030a18] border border-[#153b75] space-y-2">
              <div className="font-black text-sky-300 flex items-center gap-1.5">
                <Network className="w-4 h-4" />
                <span>IP Ethernet (TCP/IP) Bağlantısı</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Ağ üzerindeki tüm marka ve model terazilere (CAS, Aclas, Digi, Bizerba, Dibal, Ishida, Mettler Toledo, Avery Berkel, Rongta, Dikomsan, TEM, Desis, Baykon, Esit, Epelsa, Marques vb.) doğrudan TCP soket üzerinden PLU, ayar ve komut gönderir.
              </p>
              <button
                type="button"
                disabled={!selectedScale || isProgramming}
                onClick={() =>
                  runScaleProgramAction('sync_all', {
                    scaleIds: selectedScale ? [selectedScale.id] : undefined,
                  })
                }
                className="w-full py-1.5 rounded-sm bg-[#0b238c] hover:bg-[#1333b8] text-white font-bold cursor-pointer disabled:opacity-50"
              >
                Tam Paket Programlama Gönder
              </button>
            </div>

            <div className="p-3 rounded-sm bg-[#030a18] border border-[#153b75] space-y-2">
              <div className="font-black text-amber-300 flex items-center gap-1.5">
                <Usb className="w-4 h-4" />
                <span>USB / RS-232 Seri Port Bağlantısı</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                USB kablo veya FTDI/CH340/PL2303 seri dönüştürücü ile bağlı teraziyi tarayıcıdan yetkilendirip anında programlayın.
              </p>
              <button
                type="button"
                onClick={() => hardwareManager.connectWebSerial('usb_serial')}
                className="w-full py-1.5 rounded-sm bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer"
              >
                USB / Seri Port Yetkilendir &amp; Bağlan
              </button>
            </div>

            <div className="p-3 rounded-sm bg-[#030a18] border border-[#153b75] space-y-2">
              <div className="font-black text-cyan-300 flex items-center gap-1.5">
                <Bluetooth className="w-4 h-4" />
                <span>Bluetooth (BLE GATT &amp; SPP COM)</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Kablosuz Bluetooth terazileri tarayıcıdan eşleştirin; klasik Bluetooth SPP teraziler için eşleşmiş COM portunu seçin.
              </p>
              <button
                type="button"
                onClick={() => hardwareManager.connectBluetoothScale()}
                className="w-full py-1.5 rounded-sm bg-cyan-600 hover:bg-cyan-500 text-white font-bold cursor-pointer"
              >
                Bluetooth Terazi Tara &amp; Eşleştir
              </button>
            </div>
          </div>

          <div className="p-3 rounded-sm bg-[#030a18] border border-[#153b75] space-y-2.5">
            <div className="font-black text-white flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-emerald-400" />
              <span>Terazi Bakım &amp; Uzaktan Kontrol Komutları</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
              <button
                type="button"
                disabled={isProgramming}
                onClick={() =>
                  runScaleProgramAction('sync_clock', {
                    scaleIds: selectedScale ? [selectedScale.id] : undefined,
                  })
                }
                className="py-2 px-2.5 rounded-sm bg-[#071836] hover:bg-[#0d2754] border border-[#1e4a8a] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5 text-sky-400" />
                <span>Saat / Tarih Eşitle</span>
              </button>
              <button
                type="button"
                disabled={isProgramming}
                onClick={() =>
                  runScaleProgramAction('zero', {
                    scaleIds: selectedScale ? [selectedScale.id] : undefined,
                  })
                }
                className="py-2 px-2.5 rounded-sm bg-[#071836] hover:bg-[#0d2754] border border-[#1e4a8a] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Scale className="w-3.5 h-3.5 text-emerald-400" />
                <span>Teraziyi Sıfırla (Zero)</span>
              </button>
              <button
                type="button"
                disabled={isProgramming}
                onClick={() =>
                  runScaleProgramAction('tare', {
                    scaleIds: selectedScale ? [selectedScale.id] : undefined,
                  })
                }
                className="py-2 px-2.5 rounded-sm bg-[#071836] hover:bg-[#0d2754] border border-[#1e4a8a] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Cable className="w-3.5 h-3.5 text-amber-400" />
                <span>Dara Al (Tare)</span>
              </button>
              <button
                type="button"
                disabled={isProgramming}
                onClick={() =>
                  runScaleProgramAction('test_label', {
                    scaleIds: selectedScale ? [selectedScale.id] : undefined,
                  })
                }
                className="py-2 px-2.5 rounded-sm bg-[#071836] hover:bg-[#0d2754] border border-[#1e4a8a] text-white font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-purple-400" />
                <span>Test Etiketi Bas</span>
              </button>
              <button
                type="button"
                disabled={isProgramming}
                onClick={() =>
                  runScaleProgramAction('clear_plu', {
                    scaleIds: selectedScale ? [selectedScale.id] : undefined,
                  })
                }
                className="py-2 px-2.5 rounded-sm bg-red-950/70 hover:bg-red-900 border border-red-700 text-red-100 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Eraser className="w-3.5 h-3.5 text-red-300" />
                <span>PLU Hafızasını Sil</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: PAKET ÖNİZLEME & İŞLEM GEÇMİŞİ */}
      {subTab === 'logs' && (
        <div className="p-3.5 space-y-3 text-xs">
          {lastResults.length > 0 && (
            <div className="space-y-2">
              <div className="font-black text-sky-300 uppercase text-[11px]">
                Son Gönderilen Programlama Paketleri
              </div>
              {lastResults.map((res) => (
                <div
                  key={res.scaleId}
                  className={`p-2.5 rounded-sm border space-y-1.5 ${
                    res.success
                      ? 'bg-emerald-950/30 border-emerald-700/60'
                      : 'bg-red-950/30 border-red-700/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                    <span>
                      {res.scaleName} ({res.targetEndpoint}) • {res.protocol}
                    </span>
                    <span className="font-mono tabular-nums">
                      {res.success ? 'BAŞARILI' : 'HATA'} • {res.itemCount} kayıt • {res.bytesSent} B
                    </span>
                  </div>
                  {res.error && <div className="text-red-300 font-semibold">{res.error}</div>}
                  {res.recoveryHint && <div className="text-slate-300 text-[11px]">{res.recoveryHint}</div>}
                  {res.payloadText && (
                    <pre className="p-2 rounded-sm bg-[#020612] border border-[#153b75] font-mono text-[10.5px] text-emerald-300 overflow-x-auto max-h-36">
                      {res.payloadText}
                    </pre>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <div className="font-black text-slate-300 uppercase text-[11px]">
              Terazi Programlama Geçmişi ({logs.length})
            </div>
            <div className="overflow-x-auto border border-[#153b75] rounded-sm">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-[#030a18] border-b border-[#153b75] text-slate-400 font-bold">
                    <th className="py-1.5 px-2">Zaman</th>
                    <th className="py-1.5 px-2">Terazi</th>
                    <th className="py-1.5 px-2">Yöntem</th>
                    <th className="py-1.5 px-2">İşlem</th>
                    <th className="py-1.5 px-2 text-right">Kayıt / Bayt</th>
                    <th className="py-1.5 px-2">Durum</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#112d59]">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-slate-400">
                        Henüz terazi programlama kaydı yok.
                      </td>
                    </tr>
                  ) : (
                    logs.map((lg) => (
                      <tr key={lg.id} className="hover:bg-[#071836]/70">
                        <td className="py-1.5 px-2 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                          {new Date(lg.created_at).toLocaleString('tr-TR')}
                        </td>
                        <td className="py-1.5 px-2 font-bold text-white">{lg.scale_name}</td>
                        <td className="py-1.5 px-2 font-mono text-sky-300">{lg.transport || 'ethernet_tcp'}</td>
                        <td className="py-1.5 px-2 text-slate-200">
                          {ACTION_LABELS[lg.action_type || 'sync_plu'] || lg.action_type}
                        </td>
                        <td className="py-1.5 px-2 font-mono text-right tabular-nums text-slate-300">
                          {lg.item_count} / {lg.bytes_sent || 0} B
                        </td>
                        <td className="py-1.5 px-2">
                          <span
                            className={`font-bold ${
                              lg.status === 'success' ? 'text-emerald-400' : 'text-red-400'
                            }`}
                          >
                            {lg.status === 'success' ? 'Başarılı' : lg.error_message || 'Başarısız'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
