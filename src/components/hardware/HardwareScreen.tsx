import React, { useState, useEffect, useMemo } from 'react';
import {
  ScaleConfig,
  ScaleMode,
  ScaleProtocol,
  ScaleState,
  PrinterConfig,
  PrinterConnectionType,
  OkcConfig,
  InstalledHardwareDevice,
} from '../../types/pos';
import {
  hardwareManager,
  SerialLogEntry,
  HardwareScanResponse,
  ScannedHardwareCandidate,
  BrowserDeviceDescriptor,
} from '../../services/hardwareService';
import {
  HARDWARE_PROTOCOLS,
  MARKET_HARDWARE_CATALOG,
  type HardwareCategory,
  type MarketHardwareModel,
} from '../../shared/hardwareCatalog';
import { storageService } from '../../services/storageService';
import { audioService } from '../../services/audioService';
import { apiFetch, apiJson, getAuthToken } from '../../services/apiClient';
import {
  ALL_SUPPORTED_SYMBOLOGIES,
  BarcodeSymbology,
  ScannerConfig,
  ScannerHardwareType,
  ScannedBarcodeEvent,
  attachUniversalHidScannerListener,
  classifyBarcodeSymbology,
  connectScannerSerialPort,
  disconnectScannerSerialPort,
  loadScannerConfig,
  saveScannerConfig,
  subscribeSerialScans,
} from '../../services/universalScanner';
import { parseScaleData } from '../../services/scaleProtocolParser';
import { PosHeaderBar } from '../layout/PosHeaderBar';
import { CustomerDisplayScreen } from '../pos/CustomerDisplayScreen';
import {
  inspectCustomerScreenCapability,
  launchCustomerScreenToSecondPanel,
  stopCustomerScreenSecondPanel,
  type WebDualScreenInfo,
} from '../../services/customerDisplayBridge';
import {
  Scale,
  Cpu,
  Printer,
  Sliders,
  Terminal,
  DoorOpen,
  AlertTriangle,
  Usb,
  Tv,
  Save,
  Radio,
  CheckCircle2,
  Network,
  Cable,
  Activity,
  ScanLine,
  CreditCard,
  Search,
  Trash2,
  Download,
  RefreshCw,
  ShieldCheck,
  Barcode,
  Layers,
  Sparkles,
  KeyRound,
  Monitor,
  Bluetooth,
} from 'lucide-react';
import { ScaleProgrammingPanel } from './ScaleProgrammingPanel';
import { UsbDisplayAndIniPanel } from './UsbDisplayAndIniPanel';

interface HardwareScreenProps {
  embedded?: boolean;
  focusSection?: 'scale' | 'printer';
  onProductsRefresh?: () => Promise<void> | void;
}

const CATEGORY_LABELS: Record<HardwareCategory, string> = {
  okc_pos: 'ÖKC / Yazar Kasa',
  scale: 'Terazi',
  printer: 'Yazıcı',
  scanner: 'Barkod Okuyucu',
  drawer: 'Para Çekmecesi',
  vfd: 'Müşteri Ekranı',
  kds: 'KDS Mutfak Ekranı',
  rfid_msr: 'NFC / RFID / MSR',
};

const OKC_MODELS = MARKET_HARDWARE_CATALOG.filter((m) => m.category === 'okc_pos');

export const HardwareScreen: React.FC<HardwareScreenProps> = ({
  embedded = false,
  focusSection,
  onProductsRefresh,
}) => {
  const printerCardRef = React.useRef<HTMLDivElement>(null);
  const [scaleConfig, setScaleConfig] = useState<ScaleConfig>(hardwareManager.getConfig());
  const [scaleState, setScaleState] = useState<ScaleState>(hardwareManager.getState());
  const [logs, setLogs] = useState<SerialLogEntry[]>(hardwareManager.getLogs());
  const [printerConfig, setPrinterConfig] = useState<PrinterConfig>(() => ({
    connectionType: 'ethernet_tcp',
    ipAddress: '192.168.1.100',
    tcpPort: 9100,
    serialPort: 'COM3',
    baudRate: 9600,
    ...storageService.getPrinterConfig(),
  }));
  const [okcConfig, setOkcConfig] = useState<OkcConfig>(() => hardwareManager.getOkcConfig());
  const [dualScreenInfo, setDualScreenInfo] = useState<WebDualScreenInfo | null>(null);
  const [dualScreenBusy, setDualScreenBusy] = useState(false);

  useEffect(() => {
    inspectCustomerScreenCapability().then(setDualScreenInfo).catch(() => {});
  }, []);

  // Auto-Discovery, Driver Registry & Universal Catalog state
  const [installedDevices, setInstalledDevices] = useState<InstalledHardwareDevice[]>([]);
  const [scanResult, setScanResult] = useState<HardwareScanResponse | null>(null);
  const [extraBrowserDevices, setExtraBrowserDevices] = useState<BrowserDeviceDescriptor[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [isAiSettingUp, setIsAiSettingUp] = useState(false);
  const [includeSectorTemplates, setIncludeSectorTemplates] = useState(false);
  const [aiSetupSummary, setAiSetupSummary] = useState<{
    engine: string;
    text: string;
    installedCount: number;
    warning?: string;
  } | null>(null);
  const [isInstallingId, setIsInstallingId] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [lanScanIps, setLanScanIps] = useState<string>('192.168.1.150, 192.168.1.100, 192.168.1.50');
  const [catalogCategory, setCatalogCategory] = useState<'all' | HardwareCategory>('all');
  const [catalogQuery, setCatalogQuery] = useState<string>('');
  const [showProtocolsDrawer, setShowProtocolsDrawer] = useState<boolean>(false);

  // HID Keyboard Wedge & Universal Barcode Scanner Settings + Live Test
  const [hidTestValue, setHidTestValue] = useState<string>('');
  const [lastScannedBarcode, setLastScannedBarcode] = useState<string | null>(null);
  const [scannerConfig, setScannerConfig] = useState<ScannerConfig>(() => loadScannerConfig());
  const [lastHidEvent, setLastHidEvent] = useState<ScannedBarcodeEvent | null>(null);
  const [scannerSerialLabel, setScannerSerialLabel] = useState<string | null>(null);
  const [scannerSerialError, setScannerSerialError] = useState<string | null>(null);

  // OS Privilege Elevation Guide state
  const [privilegePlatform, setPrivilegePlatform] = useState<'win32' | 'darwin' | 'linux'>(() => {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent.toLowerCase() : '';
    if (ua.includes('win')) return 'win32';
    if (ua.includes('mac')) return 'darwin';
    return 'linux';
  });
  const [privilegeGuide, setPrivilegeGuide] = useState<any>(null);

  // OKC Test state
  const [okcTestStatus, setOkcTestStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [isTestingOkc, setIsTestingOkc] = useState(false);

  // Custom regex tester state
  const [testRegexInput, setTestRegexInput] = useState<string>(
    scaleConfig.customRegex || '([+-]?\\d+\\.\\d{3})'
  );
  const [sampleFrameInput, setSampleFrameInput] = useState<string>('ST,GS,+001.450kg');
  const [testRegexResult, setTestRegexResult] = useState<string>('');

  // Serial / USB / Ethernet connection UI state
  const [connecting, setConnecting] = useState(false);
  const [connError, setConnError] = useState<string | null>(null);
  const [lanStatusMsg, setLanStatusMsg] = useState<string | null>(null);
  const [printerTestStatus, setPrinterTestStatus] = useState<string | null>(null);

  // Simulated weight slider
  const [sliderWeight, setSliderWeight] = useState<number>(scaleState.weight);

  // Non-blocking toast
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((prev) => (prev === msg ? null : prev)), 2800);
  };

  const refreshPrivileges = async (targetPlatform: string = privilegePlatform) => {
    if (!getAuthToken()) return;
    try {
      const priv = await apiJson<any>(
        `/api/system/privilege-helper?platform=${encodeURIComponent(targetPlatform)}`
      ).catch(() => null);
      if (priv) setPrivilegeGuide(priv);
    } catch {
      // ignore offline
    }
  };

  const refreshServerHardware = async () => {
    const res = await hardwareManager.hydrateFromServer();
    setInstalledDevices(res.devices || []);
    setScaleConfig(hardwareManager.getConfig());
    setOkcConfig(hardwareManager.getOkcConfig());
    setPrinterConfig((prev) => ({ ...prev, ...storageService.getPrinterConfig() }));
    await refreshPrivileges();
  };

  useEffect(() => {
    refreshServerHardware().catch(() => {});
    const unsubScale = hardwareManager.subscribeScale((state) => {
      setScaleState({ ...state });
    });
    const unsubLogs = hardwareManager.subscribeLogs((log) => {
      setLogs((prev) => [log, ...prev.slice(0, 59)]);
    });
    const detachHid = attachUniversalHidScannerListener({
      allowInsideInputs: true,
      shouldInterceptInput: (el) => el?.getAttribute('data-scanner-test') === 'true',
      onScan: (evt) => {
        setLastHidEvent(evt);
        setLastScannedBarcode(evt.code);
        audioService.beepBarcode();
        showToast(`Okuyucu Testi (${evt.symbology}): ${evt.code}`);
      },
    });
    const unsubSerialScan = subscribeSerialScans((evt) => {
      setLastHidEvent(evt);
      setLastScannedBarcode(evt.code);
      audioService.beepBarcode();
    });
    const detachHotplug = hardwareManager.attachHotplugWatchers((eventType, action) => {
      const label = eventType === 'usb' ? 'USB' : 'COM / Seri Port';
      showToast(
        action === 'connect'
          ? `Yeni ${label} donanım takıldı — otomatik taranıyor...`
          : `${label} donanım çıkarıldı.`
      );
      if (action === 'connect' && getAuthToken()) {
        handleUniversalAutoScan(true).catch(() => {});
      }
    });
    return () => {
      unsubScale();
      unsubLogs();
      detachHid();
      unsubSerialScan();
      detachHotplug();
    };
  }, []);

  useEffect(() => {
    if (!getAuthToken()) return;
    apiJson<any>(`/api/system/privilege-helper?platform=${encodeURIComponent(privilegePlatform)}`)
      .then((priv) => setPrivilegeGuide(priv))
      .catch(() => {});
  }, [privilegePlatform]);

  useEffect(() => {
    if (focusSection === 'printer') {
      printerCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [focusSection]);

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    return MARKET_HARDWARE_CATALOG.filter((item) => {
      if (catalogCategory !== 'all' && item.category !== catalogCategory) return false;
      if (!q) return true;
      return (
        item.brand.toLowerCase().includes(q) ||
        item.model.toLowerCase().includes(q) ||
        item.displayName.toLowerCase().includes(q) ||
        item.driverPackageName.toLowerCase().includes(q) ||
        item.supportedProtocols.some((p) => p.toLowerCase().includes(q))
      );
    });
  }, [catalogCategory, catalogQuery]);

  const handleUniversalAutoScan = async (autoInstallMatches: boolean) => {
    if (!getAuthToken()) {
      setScanError('Donanım tarama ve otomatik sürücü kurulumu için lütfen yetkili oturum açın.');
      return;
    }
    setIsScanning(true);
    setScanError(null);
    try {
      audioService.clickKey();
      const rawHosts = lanScanIps
        .split(/[,\s;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 7);

      const commonPorts = [9100, 5000, 4100, 4444, 4001, 5002];
      const lanTargets: Array<{ ipAddress: string; tcpPort: number }> = [];
      for (const host of rawHosts.slice(0, 4)) {
        for (const tcpPort of commonPorts) {
          lanTargets.push({ ipAddress: host, tcpPort });
        }
      }

      const result = await hardwareManager.scanAllHardware({
        lanTargets: lanTargets.slice(0, 24),
        extraBrowserDevices,
      });
      setScanResult(result);

      if (autoInstallMatches && result.candidates.length > 0) {
        const toInstall = result.candidates
          .filter((c) => c.recommendedModel)
          .map((c) => {
            const m = c.recommendedModel!;
            return {
              modelId: m.id,
              category: m.category,
              brand: m.brand,
              model: m.model,
              protocol: m.defaultProtocol,
              connectionType: c.connectionType,
              portOrAddress: c.portOrAddress,
              tcpPort: c.tcpPort || m.defaultTcpPort,
              baudRate: c.baudRate || m.defaultBaudRate,
              usbVid: c.usbVendorId,
              usbPid: c.usbProductId,
              driverPackage: m.driverPackageName,
              driverVersion: m.driverVersion,
              detectionSource: c.detectionSource,
              connectionStatus: 'live_verified' as const,
            };
          });

        if (toInstall.length > 0) {
          const installResp = await hardwareManager.autoInstallDevices(toInstall);
          setInstalledDevices(installResp.devices);
          setScaleConfig(hardwareManager.getConfig());
          setOkcConfig(hardwareManager.getOkcConfig());
          setPrinterConfig((prev) => ({ ...prev, ...storageService.getPrinterConfig() }));
          showToast(`${installResp.installedCount} algılanan cihazın sürücüsü otomatik kuruldu`);
        } else {
          showToast(`${result.candidates.length} port bulundu; aşağıdan model seçip kurabilirsiniz`);
        }
      } else if (result.candidates.length === 0) {
        showToast('Tarama tamamlandı: Harici USB/COM/LAN cihazı algılanmadı');
      } else {
        showToast(`${result.candidates.length} donanım adayı algılandı`);
      }
    } catch (err: any) {
      setScanError(err?.message || 'Donanım taraması başarısız oldu.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleAiHardwareAutoSetup = async () => {
    if (!getAuthToken()) {
      setScanError('AI ile otomatik donanım kurulumu için lütfen yetkili oturum açın.');
      return;
    }
    setIsAiSettingUp(true);
    setScanError(null);
    try {
      audioService.clickKey();
      const rawHosts = lanScanIps
        .split(/[,\s;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 7);

      const commonPorts = [9100, 5000, 4100, 4444, 4001, 5002];
      const lanTargets: Array<{ ipAddress: string; tcpPort: number }> = [];
      for (const host of rawHosts.slice(0, 4)) {
        for (const tcpPort of commonPorts) {
          lanTargets.push({ ipAddress: host, tcpPort });
        }
      }

      const res = await hardwareManager.aiAutoScanAndSetup({
        lanTargets: lanTargets.slice(0, 24),
        extraBrowserDevices,
        includeSectorBaselineIfEmpty: includeSectorTemplates,
      });

      setScanResult({
        ok: res.ok,
        scannedAt: Date.now(),
        osPlatform: res.osPlatform,
        hostPortsCount: res.hostPortsCount,
        browserDevicesCount: res.browserDevicesCount,
        lanTargetsProbed: res.lanTargetsProbed,
        candidates: res.candidates,
      });
      setInstalledDevices(res.devices);
      setScaleConfig(hardwareManager.getConfig());
      setOkcConfig(hardwareManager.getOkcConfig());
      setPrinterConfig((prev) => ({ ...prev, ...storageService.getPrinterConfig() }));
      setAiSetupSummary({
        engine:
          res.aiEngineUsed === 'gemini'
            ? `TG Gemini AI${res.aiModelUsed ? ` (${res.aiModelUsed})` : ''}`
            : 'TG Donanım Eşleştirici',
        text: res.summary,
        installedCount: res.installedCount,
        warning: res.aiWarning,
      });
      showToast(
        res.installedCount > 0
          ? `Tarama Tamamlandı: ${res.installedCount} sürücü kuruldu`
          : 'Tarama tamamlandı: Otomatik kurulacak doğrulanmış cihaz bulunamadı'
      );
    } catch (err: any) {
      setScanError(err?.message || 'AI otomatik donanım kurulumu başarısız oldu.');
    } finally {
      setIsAiSettingUp(false);
    }
  };

  const handleInstallCatalogModel = async (
    model: MarketHardwareModel,
    overrides?: {
      portOrAddress?: string;
      tcpPort?: number;
      baudRate?: number;
      connectionType?: string;
      usbVid?: string;
      usbPid?: string;
      detectionSource?: 'auto_scan' | 'browser_usb' | 'browser_serial' | 'lan_probe' | 'catalog_profile';
      connectionStatus?: 'live_verified' | 'driver_ready';
    }
  ) => {
    if (!getAuthToken()) {
      setScanError('Sürücü profili kaydetmek için lütfen oturum açın.');
      return;
    }
    setIsInstallingId(model.id);
    setScanError(null);
    try {
      audioService.clickKey();
      const defaultAddr =
        overrides?.portOrAddress ||
        (model.category === 'okc_pos'
          ? okcConfig.ipAddress || '192.168.1.150'
          : model.category === 'printer'
          ? printerConfig.ipAddress || '192.168.1.100'
          : model.category === 'scale'
          ? model.defaultProtocol === 'ethernet_tcp'
            ? scaleConfig.ipAddress || '192.168.1.50'
            : scaleConfig.port || 'COM1'
          : 'HID-USB');

      const connType =
        overrides?.connectionType ||
        (model.defaultProtocol === 'ethernet_tcp' ||
        model.defaultProtocol === 'gib_gmp3_okc' ||
        model.defaultProtocol === 'zpl_tspl_cpcl'
          ? 'ethernet_tcp'
          : model.defaultProtocol);

      const resp = await hardwareManager.autoInstallDevices([
        {
          modelId: model.id,
          category: model.category,
          brand: model.brand,
          model: model.model,
          protocol: model.defaultProtocol,
          connectionType: connType,
          portOrAddress: defaultAddr,
          tcpPort: overrides?.tcpPort || model.defaultTcpPort,
          baudRate: overrides?.baudRate || model.defaultBaudRate,
          usbVid: overrides?.usbVid,
          usbPid: overrides?.usbPid,
          driverPackage: model.driverPackageName,
          driverVersion: model.driverVersion,
          detectionSource: overrides?.detectionSource || 'catalog_profile',
          connectionStatus: overrides?.connectionStatus || 'driver_ready',
        },
      ]);

      setInstalledDevices(resp.devices);
      setScaleConfig(hardwareManager.getConfig());
      setOkcConfig(hardwareManager.getOkcConfig());
      setPrinterConfig((prev) => ({ ...prev, ...storageService.getPrinterConfig() }));
      showToast(`${model.brand} ${model.model} sürücüsü kuruldu ve aktifleştirildi`);
    } catch (err: any) {
      setScanError(err?.message || 'Sürücü kurulumu sırasında hata oluştu.');
    } finally {
      setIsInstallingId(null);
    }
  };

  const handleInstallCandidate = async (candidate: ScannedHardwareCandidate, model: MarketHardwareModel) => {
    await handleInstallCatalogModel(model, {
      portOrAddress: candidate.portOrAddress,
      tcpPort: candidate.tcpPort,
      baudRate: candidate.baudRate,
      connectionType: candidate.connectionType,
      usbVid: candidate.usbVendorId,
      usbPid: candidate.usbProductId,
      detectionSource: candidate.detectionSource,
      connectionStatus: 'live_verified',
    });
  };

  const handleRemoveInstalledDevice = async (deviceId: string) => {
    try {
      await hardwareManager.deleteInstalledDevice(deviceId);
      setInstalledDevices((prev) => prev.filter((d) => d.id !== deviceId));
      audioService.clickKey();
      showToast('Donanım kaydı kaldırıldı');
    } catch (err: any) {
      setScanError(err?.message || 'Cihaz kaldırılamadı.');
    }
  };

  const handleAuthorizeBrowserUsb = async () => {
    const res = await hardwareManager.requestBrowserUsbDevice();
    if (res.success && res.device) {
      setExtraBrowserDevices((prev) => [...prev, res.device!]);
      showToast('USB cihaz tarayıcıya yetkilendirildi; şimdi Tara butonuna basın');
    } else if (res.error) {
      setScanError(res.error);
    }
  };

  const handleAuthorizeBrowserHid = async () => {
    const res = await hardwareManager.requestBrowserHidDevice();
    if (res.success && res.device) {
      setExtraBrowserDevices((prev) => [...prev, res.device!]);
      showToast('HID okuyucu tarayıcıya yetkilendirildi; şimdi Tara butonuna basın');
    } else if (res.error) {
      setScanError(res.error);
    }
  };

  const handleOkcSaveAndInstall = async () => {
    const saved = hardwareManager.updateOkcConfig({ ...okcConfig, enabled: true });
    setOkcConfig(saved);
    const matchingModel =
      OKC_MODELS.find((m) => m.id === saved.modelId) ||
      OKC_MODELS.find((m) => m.brand === saved.brand) ||
      OKC_MODELS[0];

    if (matchingModel && getAuthToken()) {
      await handleInstallCatalogModel(matchingModel, {
        portOrAddress:
          saved.connectionType === 'ethernet_tcp'
            ? saved.ipAddress || '192.168.1.150'
            : saved.serialPort || 'COM4',
        tcpPort: saved.tcpPort,
        baudRate: saved.baudRate,
        connectionType: saved.connectionType,
        detectionSource: 'catalog_profile',
        connectionStatus: 'driver_ready',
      });
    } else {
      audioService.clickKey();
      showToast('ÖKC yazar kasa ayarları kaydedildi');
    }
  };

  const handleTestOkcTcp = async () => {
    if (!getAuthToken()) {
      setOkcTestStatus({ ok: false, text: 'ÖKC TCP testi için lütfen oturum açın.' });
      return;
    }
    setIsTestingOkc(true);
    setOkcTestStatus(null);
    try {
      const res = await hardwareManager.testOkcTcp({
        ipAddress: okcConfig.ipAddress || '192.168.1.150',
        tcpPort: Number(okcConfig.tcpPort || 5000),
        brand: `${okcConfig.brand} ${okcConfig.model}`,
      });
      if (res.success) {
        setOkcTestStatus({
          ok: true,
          text: `${res.message} (${res.latencyMs} ms)`,
        });
        showToast(`ÖKC bağlantısı doğrulandı (${res.latencyMs} ms)`);
      } else {
        setOkcTestStatus({
          ok: false,
          text: res.error || 'ÖKC TCP portuna ulaşılamadı.',
        });
      }
    } catch {
      setOkcTestStatus({ ok: false, text: 'ÖKC test isteği gönderilemedi.' });
    } finally {
      setIsTestingOkc(false);
    }
  };

  const updateScaleField = <K extends keyof ScaleConfig>(key: K, value: ScaleConfig[K]) => {
    const updated: ScaleConfig = { ...scaleConfig, [key]: value };
    setScaleConfig(updated);
    hardwareManager.updateConfig(updated);
  };

  const handleModeChange = (mode: ScaleMode) => {
    setConnError(null);
    setLanStatusMsg(null);
    updateScaleField('mode', mode);
  };

  const handleConnectWebSerial = async (mode: 'real_serial' | 'usb_serial') => {
    setConnecting(true);
    setConnError(null);
    const res = await hardwareManager.connectWebSerial(mode);
    setConnecting(false);
    if (!res.success) {
      setConnError(res.error || 'Port bağlantısı açılamadı');
    } else {
      setScaleConfig(hardwareManager.getConfig());
      showToast(`${mode === 'usb_serial' ? 'USB' : 'RS-232'} port bağlantısı açıldı`);
    }
  };

  const handleDisconnectSerial = async () => {
    await hardwareManager.disconnectSerial();
    setScaleConfig(hardwareManager.getConfig());
    showToast('Terazi port bağlantısı kapatıldı');
  };

  const handleConnectBluetoothScale = async () => {
    setConnecting(true);
    setConnError(null);
    const res = await hardwareManager.connectBluetoothScale();
    setConnecting(false);
    if (!res.success) {
      setConnError(res.error || 'Bluetooth terazi bağlanamadı');
    } else {
      setScaleConfig(hardwareManager.getConfig());
      showToast(`Bluetooth terazi bağlandı: ${res.deviceName}`);
    }
  };

  const handleDisconnectBluetoothScale = async () => {
    await hardwareManager.disconnectBluetoothScale();
    setScaleConfig(hardwareManager.getConfig());
    showToast('Bluetooth terazi bağlantısı kesildi');
  };

  const handleTestEthernetScale = async () => {
    setConnecting(true);
    setConnError(null);
    setLanStatusMsg(null);
    try {
      const res = await hardwareManager.testEthernetScale();
      if (res.success) {
        setLanStatusMsg(
          `Bağlantı başarılı (${res.latencyMs} ms)${
            res.parsedWeight !== undefined ? ` • Okunan: ${res.parsedWeight.toFixed(3)} kg` : ''
          }`
        );
        showToast(`LAN Terazi yanıt verdi (${res.latencyMs} ms)`);
      } else {
        setConnError(res.error || 'LAN teraziye bağlanılamadı');
      }
    } catch {
      setConnError('Sunucu TCP köprüsüne ulaşılamadı.');
    } finally {
      setConnecting(false);
    }
  };

  const handleToggleLanStream = () => {
    if (scaleState.isConnected && scaleConfig.mode === 'ethernet') {
      hardwareManager.stopEthernetPolling();
      showToast('LAN terazi veri akışı durduruldu');
    } else {
      hardwareManager.startEthernetPolling();
      showToast('LAN terazi canlı veri dinlemesi başlatıldı');
    }
  };

  const handleSavePrinterConfig = () => {
    storageService.savePrinterConfig(printerConfig);
    if (getAuthToken()) {
      apiFetch('/api/hardware/config', {
        method: 'POST',
        body: JSON.stringify({ key: 'printer', config: printerConfig }),
      }).catch(() => {});
    }
    audioService.clickKey();
    showToast('Yazıcı, port ve mağaza ayarları kaydedildi');
  };

  const handleTestPrinterPort = async () => {
    setPrinterTestStatus(null);
    const conn = printerConfig.connectionType || 'browser_print';
    if (conn === 'ethernet_tcp') {
      try {
        const res = await hardwareManager.sendPrinterBytes({
          config: printerConfig,
          receiptText: `${printerConfig.storeName}\nTG POS LAN YAZICI TESTI OK\nIP: ${printerConfig.ipAddress}:${printerConfig.tcpPort}\n`,
        });
        if (res.success) {
          setPrinterTestStatus(
            `TCP ${printerConfig.ipAddress}:${printerConfig.tcpPort} OK (${res.bytesSent} B, ${res.latencyMs} ms)`
          );
          showToast('Ağ yazıcısına test fişi gönderildi');
        } else {
          setPrinterTestStatus(`Hata: ${res.error}`);
        }
      } catch {
        setPrinterTestStatus('TCP yazıcı köprüsüne ulaşılamadı.');
      }
      return;
    }

    if (conn === 'rs232_serial' || conn === 'usb_serial') {
      const connRes = await hardwareManager.connectPrinterSerial(printerConfig.baudRate || 9600);
      if (!connRes.success) {
        setPrinterTestStatus(`Port Hatası: ${connRes.error}`);
        return;
      }
      const sendRes = await hardwareManager.sendPrinterBytes({
        config: printerConfig,
        receiptText: `${printerConfig.storeName}\nTG POS ${conn === 'usb_serial' ? 'USB' : 'RS-232'} TEST OK\n`,
      });
      setPrinterTestStatus(
        sendRes.success ? `Test çıktısı gönderildi (${sendRes.bytesSent} B)` : `Hata: ${sendRes.error}`
      );
      return;
    }

    window.print();
    setPrinterTestStatus('Tarayıcı yazdırma penceresi tetiklendi.');
  };

  const handleTestRegex = () => {
    try {
      const res = parseScaleData(sampleFrameInput, 'CUSTOM', testRegexInput, 1);
      if (res.isValid) {
        setTestRegexResult(`Geçerli! Yakalanan Ağırlık: ${res.weight} kg`);
      } else {
        setTestRegexResult('Eşleşme bulunamadı veya ağırlık okunamadı.');
      }
    } catch (err: any) {
      setTestRegexResult(`Regex Hatası: ${err.message}`);
    }
  };

  const updateScannerField = <K extends keyof ScannerConfig>(key: K, value: ScannerConfig[K]) => {
    const saved = saveScannerConfig({ [key]: value });
    setScannerConfig(saved);
  };

  const toggleScannerSymbology = (sym: BarcodeSymbology) => {
    const exists = scannerConfig.enabledSymbologies.includes(sym);
    const next = exists
      ? scannerConfig.enabledSymbologies.filter((s) => s !== sym)
      : [...scannerConfig.enabledSymbologies, sym];
    if (next.length === 0) return;
    updateScannerField('enabledSymbologies', next);
  };

  const handleConnectScannerSerial = async () => {
    setScannerSerialError(null);
    const res = await connectScannerSerialPort();
    if (!res.success) {
      setScannerSerialError(res.error || 'Seri/Bluetooth okuyucu açılamadı.');
    } else {
      setScannerSerialLabel(res.portLabel || 'Seri Okuyucu Aktif');
      showToast(`${res.portLabel || 'Seri port okuyucu'} bağlandı`);
    }
  };

  const handleDisconnectScannerSerial = async () => {
    await disconnectScannerSerialPort();
    setScannerSerialLabel(null);
    showToast('Seri/COM okuyucu bağlantısı kesildi');
  };

  const handleHidScannerKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && hidTestValue.trim()) {
      e.preventDefault();
      const code = hidTestValue.trim();
      const sym = classifyBarcodeSymbology(code);
      setLastScannedBarcode(code);
      setLastHidEvent({
        raw: code,
        code,
        symbology: sym,
        source: 'test_panel',
        timestamp: Date.now(),
      });
      setHidTestValue('');
      audioService.beepBarcode();
      hardwareManager.addLog({
        timestamp: Date.now(),
        direction: 'RX',
        transport: 'HID',
        raw: `HID KLAVYE BARKOD (${sym}): ${code}`,
        hex: Array.from(new TextEncoder().encode(code))
          .slice(0, 16)
          .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
          .join(' '),
      });
      showToast(`Barkod okuyucu doğrulandı (${sym}): ${code}`);
    }
  };

  const modeBadgeLabel: Record<ScaleMode, string> = {
    simulator: 'SİMÜLATÖR',
    real_serial: 'RS-232 COM',
    usb_serial: 'USB PORT',
    ethernet: 'ETHERNET / LAN',
    bluetooth: 'BLUETOOTH',
  };

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-[#d4d4d8] text-slate-900 relative">
      {!embedded && (
        <PosHeaderBar
          leftContent={
            <span className="flex items-center gap-1.5">
              <Cpu className="w-4 h-4" />
              <span>Evrensel Donanım, ÖKC POS, Terazi & Otomatik Sürücü Merkezi</span>
            </span>
          }
        />
      )}

      {toastMsg && (
        <div className="fixed top-10 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded shadow-lg border bg-emerald-700 text-white border-emerald-400 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{toastMsg}</span>
        </div>
      )}

      <div className={`flex-1 overflow-y-auto ${embedded ? 'p-1.5 sm:p-2 space-y-2.5' : 'p-3 space-y-3'}`}>
        {/* Top Banner Card with Live Scale LED Readout */}
        <div className="bg-white border border-slate-400 rounded-sm shadow-sm p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
              <Cpu className="w-4 h-4 text-red-600" />
              <span>EVRENSEL DONANIM, ÖKC YAZAR KASA & OTOMATİK SÜRÜCÜ KURULUMU</span>
            </h1>
            <p className="text-[11px] text-slate-600 mt-0.5">
              RS-232, USB CDC, WebUSB/HID, Ethernet TCP/IP, Bluetooth BLE/SPP, GİB GMP3, ESC/POS & ZPL/TSPL tam protokol desteği
            </p>
          </div>

          <div className="flex items-stretch rounded-sm overflow-hidden border border-slate-600 shadow-sm flex-shrink-0">
            <div className="bg-gradient-to-b from-[#fb923c] to-[#c2410c] text-white text-[10px] font-extrabold px-2.5 flex flex-col justify-center">
              <span>TERAZİ</span>
              <span className="text-[9px] opacity-95">
                {scaleState.isStable ? 'SABİT' : 'HAREKETLİ'}
              </span>
            </div>
            <div className="bg-[#090d0a] text-[#22c55e] px-3 py-1 flex items-baseline gap-1 font-mono">
              <span className="text-xl font-black tabular-nums">
                {scaleState.weight.toFixed(3).replace('.', ',')}
              </span>
              <span className="text-[10px] font-bold">KG</span>
            </div>
          </div>
        </div>

        {/* Full Scale Programming & Multi-Transport Center (IP / USB / Bluetooth) */}
        {focusSection !== 'printer' && (
          <ScaleProgrammingPanel
            onProductsRefresh={onProductsRefresh}
            onStatusToast={showToast}
          />
        )}

        {/* =================================================================== */}
        {/* AUTO-SCAN, DRIVER AUTO-INSTALLER & INSTALLED DEVICES PANEL          */}
        {/* =================================================================== */}
        <div className="bg-white rounded-sm border border-slate-400 shadow-sm overflow-hidden">
          <div className="bg-[#0b1325] text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <ScanLine className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-extrabold tracking-wide">
                OTOMATİK DONANIM TARAMA & SÜRÜCÜ KURULUM MERKEZİ
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowProtocolsDrawer((v) => !v)}
                className="px-2.5 py-1 rounded-sm bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold text-slate-200 flex items-center gap-1 cursor-pointer"
              >
                <Layers className="w-3.5 h-3.5 text-sky-400" />
                <span>{HARDWARE_PROTOCOLS.length} Protokolü Gör</span>
              </button>
              <button
                type="button"
                onClick={handleAuthorizeBrowserUsb}
                className="px-2.5 py-1 rounded-sm bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold text-amber-200 flex items-center gap-1 cursor-pointer"
              >
                <Usb className="w-3.5 h-3.5" />
                <span>USB Yetkilendir</span>
              </button>
              <button
                type="button"
                onClick={handleAuthorizeBrowserHid}
                className="px-2.5 py-1 rounded-sm bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold text-purple-200 flex items-center gap-1 cursor-pointer"
              >
                <Barcode className="w-3.5 h-3.5" />
                <span>HID Okuyucu Seç</span>
              </button>
              <button
                type="button"
                disabled={isScanning}
                onClick={() => handleUniversalAutoScan(true)}
                className="px-3 py-1 rounded-sm bg-emerald-600 hover:bg-emerald-500 border border-emerald-400 text-[11px] font-extrabold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                <span>{isScanning ? 'Donanım Taranıyor...' : 'Donanımı Tara & Otomatik Kur'}</span>
              </button>
              <button
                type="button"
                data-testid="ai-hardware-auto-setup-btn"
                disabled={isAiSettingUp}
                onClick={handleAiHardwareAutoSetup}
                className="px-3 py-1 rounded-sm bg-cyan-600 hover:bg-cyan-500 border border-cyan-300 text-[11px] font-extrabold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Sparkles className={`w-3.5 h-3.5 ${isAiSettingUp ? 'animate-spin' : ''}`} />
                <span>{isAiSettingUp ? 'AI Analiz Ediyor...' : 'AI ile Tara & Otomatik Kur'}</span>
              </button>
            </div>
          </div>

          <div className="p-3 space-y-3 text-xs">
            {/* LAN Probe Input + HID Keyboard Scanner Test */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
              <div className="p-2.5 rounded-sm bg-slate-50 border border-slate-300 space-y-1.5">
                <label className="block text-[11px] font-extrabold text-slate-800">
                  Ağ (LAN) Cihaz IP Taraması (ÖKC 5000/4100/4444 • Yazıcı 9100 • Terazi 4001/5002):
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={lanScanIps}
                    onChange={(e) => setLanScanIps(e.target.value)}
                    placeholder="192.168.1.150, 192.168.1.100, 192.168.1.50"
                    className="flex-1 py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono text-[11px] font-bold text-slate-900"
                  />
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={() => handleUniversalAutoScan(false)}
                    className="px-3 py-1.5 rounded-sm bg-slate-800 hover:bg-slate-900 text-white text-[11px] font-extrabold cursor-pointer flex-shrink-0"
                  >
                    Sadece Tara
                  </button>
                </div>
              </div>

              <div className="p-2.5 rounded-sm bg-slate-50 border border-slate-300 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-extrabold text-slate-800 flex items-center gap-1">
                    <Barcode className="w-3.5 h-3.5 text-indigo-700" />
                    <span>HID Klavye Barkod Okuyucu Hızlı Doğrulama:</span>
                  </label>
                  {lastScannedBarcode && (
                    <span className="text-[10px] font-mono font-extrabold text-emerald-700">
                      SON OKUNAN: {lastScannedBarcode}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  value={hidTestValue}
                  onChange={(e) => setHidTestValue(e.target.value)}
                  onKeyDown={handleHidScannerKeyDown}
                  placeholder="İmleci buraya tıklayıp barkod okutun + Enter..."
                  className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono text-[11px] text-slate-900"
                />
              </div>
            </div>

            {scanError && (
              <div className="p-2 rounded-sm bg-red-50 border border-red-400 text-red-800 font-bold text-[11px] flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                <span>{scanError}</span>
              </div>
            )}

            <label className="flex items-center gap-2 text-[11px] text-slate-700 font-semibold cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeSectorTemplates}
                onChange={(e) => setIncludeSectorTemplates(e.target.checked)}
                className="accent-cyan-700 cursor-pointer"
              />
              <span>Bağlı fiziksel cihaz bulunamazsa sektör sürücü şablonlarını (hazır bekleme profili) yükle</span>
            </label>

            {aiSetupSummary && (
              <div
                data-testid="ai-hardware-summary-banner"
                className={`p-2.5 rounded-sm border text-[11px] flex items-start gap-2 ${
                  aiSetupSummary.warning
                    ? 'bg-amber-50 border-amber-500 text-amber-950'
                    : 'bg-cyan-50 border-cyan-500 text-cyan-950'
                }`}
              >
                <Sparkles className={`w-4 h-4 flex-shrink-0 mt-0.5 ${aiSetupSummary.warning ? 'text-amber-700' : 'text-cyan-700'}`} />
                <div>
                  <div className="font-black uppercase">
                    {aiSetupSummary.engine} • {aiSetupSummary.installedCount} Sürücü Aktifleştirildi
                  </div>
                  <div className="text-slate-800 mt-0.5">{aiSetupSummary.text}</div>
                  {aiSetupSummary.warning && (
                    <div className="text-amber-900 font-bold mt-1">
                      Not: {aiSetupSummary.warning}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Protocol Overview Drawer */}
            {showProtocolsDrawer && (
              <div className="border border-slate-300 rounded-sm bg-slate-50 p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-900 uppercase">
                    Sistemde Aktif {HARDWARE_PROTOCOLS.length} Evrensel Haberleşme Protokolü
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowProtocolsDrawer(false)}
                    className="text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
                  >
                    Kapat
                  </button>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2">
                  {HARDWARE_PROTOCOLS.map((proto) => (
                    <div
                      key={proto.id}
                      className="bg-white border border-slate-300 rounded-sm p-2 space-y-0.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-extrabold text-[11px] text-slate-900">{proto.name}</span>
                        <span className="font-mono text-[10px] px-1.5 py-0.5 bg-slate-100 border border-slate-300 font-bold text-slate-700">
                          {proto.shortLabel}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-emerald-800 font-bold">
                        {proto.transportLayer} • {proto.defaultPorts}
                      </div>
                      <p className="text-[10px] text-slate-600 leading-snug">{proto.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Scan Results */}
            {scanResult && (
              <div className="border border-emerald-400 bg-emerald-50/70 rounded-sm p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-black text-emerald-950">
                    TARAMA SONUCU ({scanResult.osPlatform.toUpperCase()}) • OS Port: {scanResult.hostPortsCount} • Tarayıcı USB/HID: {scanResult.browserDevicesCount} • LAN Hedef: {scanResult.lanTargetsProbed}
                  </span>
                  <span className="font-mono text-[10px] text-emerald-800 font-bold">
                    {new Date(scanResult.scannedAt).toLocaleTimeString('tr-TR')}
                  </span>
                </div>

                {scanResult.candidates.length === 0 ? (
                  <p className="text-[11px] text-slate-700">
                    Bağlı fiziksel COM/USB/LAN donanım portu tespit edilemedi.
                    {scanResult.hostPortsCount === 0 && (
                      <> Tarayıcı/bulut önizleme modunda sunucu kendi boş portlarını görür; kendi bilgisayarınızdaki cihazları tanıtmak için yukarıdan <strong>USB Yetkilendir</strong> veya <strong>HID Okuyucu Seç</strong> ile tarayıcıya izin verin (tam otomatik yerel port taraması Masaüstü Electron sürümünde çalışır).</>
                    )}{' '}
                    Dilerseniz aşağıdaki katalogdan gerçek marka/modelinizi manuel seçip kurabilirsiniz.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {scanResult.candidates.map((cand) => (
                      <div
                        key={cand.id}
                        className="bg-white border border-emerald-300 rounded-sm p-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-black text-[11px] text-slate-900">
                              {cand.portOrAddress}
                              {cand.tcpPort ? `:${cand.tcpPort}` : ''}
                            </span>
                            <span className="text-[10px] px-1.5 py-0.5 bg-emerald-100 border border-emerald-400 text-emerald-900 font-bold">
                              CANLI PORT ALGILANDI
                            </span>
                            {cand.usbVendorId && (
                              <span className="text-[10px] font-mono bg-slate-100 px-1.5 py-0.5 border border-slate-300">
                                VID:{cand.usbVendorId} PID:{cand.usbProductId || '0000'}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-700 font-semibold">
                            {cand.reason}
                            {cand.chipsetLabel ? ` (${cand.chipsetLabel})` : ''}
                          </div>
                        </div>

                        {cand.recommendedModel && (
                          <button
                            type="button"
                            disabled={isInstallingId === cand.recommendedModel.id}
                            onClick={() => handleInstallCandidate(cand, cand.recommendedModel!)}
                            className="px-2.5 py-1.5 rounded-sm bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer flex-shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>
                              {cand.recommendedModel.brand} {cand.recommendedModel.model} Sürücüsünü Kur
                            </span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Installed Devices & Active Driver Profiles Registry */}
            <div className="border border-slate-300 rounded-sm overflow-hidden">
              <div className="bg-slate-100 px-2.5 py-1.5 border-b border-slate-300 flex items-center justify-between">
                <span className="text-[11px] font-black text-slate-900 flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  <span>KURULU CİHAZ SÜRÜCÜLERİ & AKTİF DONANIM PROFİLLERİ ({installedDevices.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => refreshServerHardware()}
                  className="text-[10px] font-bold text-slate-700 hover:text-slate-900 cursor-pointer flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Yenile</span>
                </button>
              </div>

              {installedDevices.length === 0 ? (
                <div className="p-3 text-[11px] text-slate-600 bg-white">
                  Henüz veritabanına kayıtlı cihaz sürücüsü yok. Yukarıdan <strong>Donanımı Tara & Otomatik Kur</strong> butonuna basın veya aşağıdaki piyasa kataloğundan cihazınızı seçip tek tıkla kurun.
                </div>
              ) : (
                <div className="overflow-x-auto bg-white">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-300 text-slate-700 font-extrabold">
                        <th className="py-1.5 px-2">Kategori</th>
                        <th className="py-1.5 px-2">Marka / Model</th>
                        <th className="py-1.5 px-2">Protokol / Bağlantı</th>
                        <th className="py-1.5 px-2">Port / IP</th>
                        <th className="py-1.5 px-2">Sürücü Paketi</th>
                        <th className="py-1.5 px-2">Durum</th>
                        <th className="py-1.5 px-2 text-right">İşlem</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {installedDevices.map((dev) => (
                        <tr key={dev.id} className="hover:bg-slate-50">
                          <td className="py-1.5 px-2 font-bold text-slate-800">
                            {CATEGORY_LABELS[dev.category] || dev.category}
                          </td>
                          <td className="py-1.5 px-2 font-extrabold text-slate-900">
                            {dev.brand} {dev.model}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-slate-700">
                            {dev.protocol} ({dev.connectionType})
                          </td>
                          <td className="py-1.5 px-2 font-mono font-bold text-slate-900 tabular-nums">
                            {dev.portOrAddress}
                            {dev.tcpPort ? `:${dev.tcpPort}` : ''}
                            {dev.baudRate && !dev.tcpPort ? ` @ ${dev.baudRate}` : ''}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-slate-700">
                            {dev.driverPackage} v{dev.driverVersion}
                          </td>
                          <td className="py-1.5 px-2">
                            <span
                              className={`inline-block px-1.5 py-0.5 rounded-sm text-[10px] font-extrabold border ${
                                dev.connectionStatus === 'live_verified'
                                  ? 'bg-emerald-100 text-emerald-900 border-emerald-400'
                                  : 'bg-sky-100 text-sky-900 border-sky-400'
                              }`}
                            >
                              {dev.connectionStatus === 'live_verified'
                                ? 'CANLI BAĞLI'
                                : 'SÜRÜCÜ HAZIR'}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-right">
                            <button
                              type="button"
                              onClick={() => handleRemoveInstalledDevice(dev.id)}
                              className="p-1 text-red-700 hover:bg-red-50 rounded-sm cursor-pointer"
                              title="Kaldır"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* =================================================================== */}
        {/* MAIN HARDWARE CARDS GRID                                            */}
        {/* =================================================================== */}
        <div className={`grid gap-2 ${embedded ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2 gap-3'}`}>
          {/* Card 0: YENİ NESİL ÖKC / YAZAR KASA POS BAĞLANTISI (GİB GMP3 / TCP / COM) */}
          <div className="bg-white rounded-sm border border-slate-400 shadow-sm overflow-hidden flex flex-col">
            <div className="bg-gradient-to-b from-[#0f172a] to-[#020617] text-white px-3 py-2 flex items-center justify-between border-b border-slate-900">
              <h2 className="text-xs font-extrabold flex items-center gap-1.5">
                <CreditCard className="w-4 h-4 text-emerald-400" />
                <span>YENİ NESİL ÖKC / YAZAR KASA POS ENTEGRASYONU (GİB GMP3)</span>
              </h2>
              <span className="text-[10px] bg-emerald-700 text-white px-2 py-0.5 rounded-sm font-mono font-bold">
                {okcConfig.enabled ? `${okcConfig.brand} ${okcConfig.model}` : 'PASİF'}
              </span>
            </div>

            <div className="p-3.5 space-y-2.5 text-xs flex-1">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">ÖKC Marka / Model:</label>
                  <select
                    value={okcConfig.modelId || 'okc-beko-220tr'}
                    onChange={(e) => {
                      const found = OKC_MODELS.find((m) => m.id === e.target.value);
                      if (found) {
                        setOkcConfig({
                          ...okcConfig,
                          modelId: found.id,
                          brand: found.brand,
                          model: found.model,
                          protocol: found.defaultProtocol,
                          tcpPort: found.defaultTcpPort || 5000,
                          baudRate: found.defaultBaudRate || 115200,
                        });
                      }
                    }}
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                  >
                    {OKC_MODELS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.brand} {m.model}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Bağlantı Arayüzü:</label>
                  <select
                    value={okcConfig.connectionType}
                    onChange={(e) =>
                      setOkcConfig({
                        ...okcConfig,
                        connectionType: e.target.value as OkcConfig['connectionType'],
                      })
                    }
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                  >
                    <option value="ethernet_tcp">Ethernet / Wi-Fi TCP (GMP3)</option>
                    <option value="usb_serial">USB CDC / Sanal COM</option>
                    <option value="rs232_serial">RS-232 DB9 Seri Port</option>
                    <option value="bluetooth_spp">Bluetooth SPP Seri Köprü</option>
                  </select>
                </div>
              </div>

              {okcConfig.connectionType === 'ethernet_tcp' ? (
                <div className="grid grid-cols-3 gap-2 p-2.5 bg-slate-50 border border-slate-300 rounded-sm">
                  <div className="col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      ÖKC IP Adresi:
                    </label>
                    <input
                      type="text"
                      value={okcConfig.ipAddress || ''}
                      onChange={(e) => setOkcConfig({ ...okcConfig, ipAddress: e.target.value })}
                      placeholder="192.168.1.150"
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      GMP3 Port:
                    </label>
                    <input
                      type="number"
                      value={okcConfig.tcpPort || 5000}
                      onChange={(e) =>
                        setOkcConfig({ ...okcConfig, tcpPort: parseInt(e.target.value, 10) || 5000 })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 p-2.5 bg-slate-50 border border-slate-300 rounded-sm">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      Seri / USB Port:
                    </label>
                    <input
                      type="text"
                      value={okcConfig.serialPort || 'COM4'}
                      onChange={(e) => setOkcConfig({ ...okcConfig, serialPort: e.target.value })}
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      Baud Rate:
                    </label>
                    <select
                      value={okcConfig.baudRate || 115200}
                      onChange={(e) =>
                        setOkcConfig({ ...okcConfig, baudRate: parseInt(e.target.value, 10) || 115200 })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    >
                      {[9600, 19200, 38400, 57600, 115200].map((b) => (
                        <option key={b} value={b}>
                          {b} bps
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={okcConfig.autoSendAmountOnSale}
                  onChange={(e) =>
                    setOkcConfig({ ...okcConfig, autoSendAmountOnSale: e.target.checked })
                  }
                  className="w-4 h-4 accent-emerald-700"
                />
                <span>Kart / Parçalı ödeme anında tutarı otomatik ÖKC cihaza gönder</span>
              </label>

              {okcTestStatus && (
                <div
                  className={`p-2 rounded-sm border font-mono text-[11px] font-bold ${
                    okcTestStatus.ok
                      ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                      : 'bg-red-50 border-red-400 text-red-800'
                  }`}
                >
                  {okcTestStatus.text}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={isTestingOkc}
                  onClick={handleTestOkcTcp}
                  className="py-2 rounded-sm bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white text-xs font-extrabold border border-blue-950 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Activity className="w-3.5 h-3.5" />
                  <span>{isTestingOkc ? 'Test Ediliyor...' : 'ÖKC TCP Bağlantı Testi'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleOkcSaveAndInstall}
                  className="py-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white text-xs font-extrabold border border-emerald-950 flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>ÖKC Kaydet & Sürücü Kur</span>
                </button>
              </div>
            </div>
          </div>

          {/* Card 1: Multi-Port Scale Config (RS232 + USB + Ethernet + Simulator) */}
          <div className="bg-white rounded-sm border border-slate-400 shadow-sm overflow-hidden flex flex-col">
            <div className="bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white px-3 py-2 flex items-center justify-between border-b border-blue-950">
              <h2 className="text-xs font-extrabold flex items-center gap-1.5">
                <Scale className="w-4 h-4" />
                <span>TERAZİ PORTU & PROTOKOL (RS-232 / USB / LAN)</span>
              </h2>
              <span className="text-[10px] bg-white/20 px-2 py-0.5 rounded-sm font-mono font-bold">
                {modeBadgeLabel[scaleConfig.mode]}
              </span>
            </div>

            <div className="p-3.5 space-y-3 flex-1">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-1 bg-slate-200 p-1 rounded-sm border border-slate-400">
                <button
                  type="button"
                  onClick={() => handleModeChange('ethernet')}
                  className={`py-1.5 px-1 rounded-sm text-[11px] font-extrabold cursor-pointer flex items-center justify-center gap-1 transition-all ${
                    scaleConfig.mode === 'ethernet'
                      ? 'bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white shadow border border-emerald-950'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <Network className="w-3.5 h-3.5" />
                  <span>Ethernet / IP</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('real_serial')}
                  className={`py-1.5 px-1 rounded-sm text-[11px] font-extrabold cursor-pointer flex items-center justify-center gap-1 transition-all ${
                    scaleConfig.mode === 'real_serial'
                      ? 'bg-gradient-to-b from-[#1d9bf0] to-[#0265b8] text-white shadow border border-sky-900'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <Cable className="w-3.5 h-3.5" />
                  <span>RS-232 COM</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('usb_serial')}
                  className={`py-1.5 px-1 rounded-sm text-[11px] font-extrabold cursor-pointer flex items-center justify-center gap-1 transition-all ${
                    scaleConfig.mode === 'usb_serial'
                      ? 'bg-gradient-to-b from-[#fb923c] to-[#c2410c] text-white shadow border border-orange-950'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <Usb className="w-3.5 h-3.5" />
                  <span>USB Port</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('bluetooth')}
                  className={`py-1.5 px-1 rounded-sm text-[11px] font-extrabold cursor-pointer flex items-center justify-center gap-1 transition-all ${
                    scaleConfig.mode === 'bluetooth'
                      ? 'bg-gradient-to-b from-[#0891b2] to-[#164e63] text-white shadow border border-cyan-950'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <Bluetooth className="w-3.5 h-3.5" />
                  <span>Bluetooth</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleModeChange('simulator')}
                  className={`py-1.5 px-1 rounded-sm text-[11px] font-extrabold cursor-pointer flex items-center justify-center gap-1 transition-all ${
                    scaleConfig.mode === 'simulator'
                      ? 'bg-gradient-to-b from-[#c084fc] to-[#7e22ce] text-white shadow border border-purple-950'
                      : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Simülatör</span>
                </button>
              </div>

              {scaleConfig.mode === 'ethernet' && (
                <div className="p-3 bg-emerald-50 border border-emerald-500 rounded-sm space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                      <Network className="w-4 h-4 text-emerald-700" /> Ethernet Ağ Kartı (TCP/IP Soket)
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-sm font-mono font-extrabold ${
                        scaleState.isConnected ? 'bg-emerald-700 text-white' : 'bg-slate-300 text-slate-800'
                      }`}
                    >
                      {scaleState.isConnected ? 'TCP AKIŞ AKTİF' : 'BEKLEMEDE'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                        Terazi / LAN Dönüştürücü IP Adresi:
                      </label>
                      <input
                        type="text"
                        value={scaleConfig.ipAddress || ''}
                        onChange={(e) => updateScaleField('ipAddress', e.target.value)}
                        placeholder="192.168.1.50"
                        className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                        TCP Port:
                      </label>
                      <input
                        type="number"
                        value={scaleConfig.tcpPort || 4001}
                        onChange={(e) => updateScaleField('tcpPort', parseInt(e.target.value, 10) || 4001)}
                        className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                        Sorgu Aralığı (ms):
                      </label>
                      <input
                        type="number"
                        min={300}
                        max={5000}
                        step={100}
                        value={scaleConfig.pollIntervalMs || 700}
                        onChange={(e) =>
                          updateScaleField('pollIntervalMs', parseInt(e.target.value, 10) || 700)
                        }
                        className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                        Tetik Komutu (Opsiyonel):
                      </label>
                      <input
                        type="text"
                        value={scaleConfig.pollCommand || ''}
                        onChange={(e) => updateScaleField('pollCommand', e.target.value)}
                        placeholder="Örn: W\r\n veya boş"
                        className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                      />
                    </div>
                  </div>

                  {connError && (
                    <div className="text-[11px] text-red-700 font-bold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{connError}</span>
                    </div>
                  )}
                  {lanStatusMsg && (
                    <div className="text-[11px] text-emerald-800 font-bold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{lanStatusMsg}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={handleTestEthernetScale}
                      disabled={connecting}
                      className="py-2 rounded-sm bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white text-xs font-extrabold border border-blue-950 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      <span>{connecting ? 'Test Ediliyor...' : 'TCP Bağlantı Testi'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleToggleLanStream}
                      className={`py-2 rounded-sm text-white text-xs font-extrabold border flex items-center justify-center gap-1.5 cursor-pointer ${
                        scaleState.isConnected
                          ? 'bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] border-red-950'
                          : 'bg-gradient-to-b from-[#16a34a] to-[#052e16] border-emerald-950'
                      }`}
                    >
                      <Network className="w-3.5 h-3.5" />
                      <span>{scaleState.isConnected ? 'LAN Akışı Durdur' : 'Canlı LAN Başlat'}</span>
                    </button>
                  </div>
                </div>
              )}

              {(scaleConfig.mode === 'real_serial' || scaleConfig.mode === 'usb_serial') && (
                <div className="p-3 bg-sky-50 border border-sky-400 rounded-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-sky-950 flex items-center gap-1.5">
                      {scaleConfig.mode === 'usb_serial' ? (
                        <Usb className="w-4 h-4 text-orange-700" />
                      ) : (
                        <Cable className="w-4 h-4 text-blue-700" />
                      )}
                      {scaleConfig.mode === 'usb_serial'
                        ? 'USB Port / USB-to-Serial Adaptör'
                        : 'RS-232 Seri COM Port Bağlantısı'}
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-sm font-mono font-extrabold ${
                        scaleState.isConnected ? 'bg-emerald-700 text-white' : 'bg-slate-300 text-slate-800'
                      }`}
                    >
                      {scaleState.isConnected ? 'BAĞLI' : 'BAĞLANTI YOK'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700">
                    {scaleConfig.mode === 'usb_serial'
                      ? 'USB kablolu terazi veya FTDI/CH340/CP2102 USB-Seri dönüştürücü üzerinden doğrudan veri okur.'
                      : 'DB9 RS-232 kablosuyla COM1/COM2/ttyS0 portundan sürekli ağırlık verisi dinler.'}
                  </p>
                  {connError && (
                    <div className="text-[11px] text-red-700 font-bold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{connError}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    {!scaleState.isConnected ? (
                      <button
                        type="button"
                        onClick={() =>
                          handleConnectWebSerial(
                            scaleConfig.mode === 'usb_serial' ? 'usb_serial' : 'real_serial'
                          )
                        }
                        disabled={connecting}
                        className="flex-1 py-2 rounded-sm bg-gradient-to-b from-[#1d9bf0] to-[#0265b8] text-white text-xs font-extrabold border border-sky-900 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Usb className="w-3.5 h-3.5" />
                        <span>
                          {connecting
                            ? 'Port Açılıyor...'
                            : scaleConfig.mode === 'usb_serial'
                            ? 'USB Terazi Portu Seç'
                            : `RS-232 Port Aç (${scaleConfig.port})`}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleDisconnectSerial}
                        className="flex-1 py-2 rounded-sm bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] text-white text-xs font-extrabold border border-red-950 cursor-pointer"
                      >
                        Port Bağlantısını Kes
                      </button>
                    )}
                  </div>
                </div>
              )}

              {scaleConfig.mode === 'bluetooth' && (
                <div className="p-3 bg-cyan-50 border border-cyan-500 rounded-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-cyan-950 flex items-center gap-1.5">
                      <Bluetooth className="w-4 h-4 text-cyan-700" />
                      Bluetooth Kablosuz Terazi (BLE GATT / SPP)
                    </span>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-sm font-mono font-extrabold ${
                        scaleState.isConnected ? 'bg-emerald-700 text-white' : 'bg-slate-300 text-slate-800'
                      }`}
                    >
                      {scaleState.isConnected ? 'BT BAĞLI' : 'BEKLEMEDE'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700">
                    Bluetooth teraziyi doğrudan eşleştirip canlı tartım ve programlama verisi akışı sağlar.
                    {scaleConfig.bluetoothDeviceName ? ` Son cihaz: ${scaleConfig.bluetoothDeviceName}` : ''}
                  </p>
                  {connError && (
                    <div className="text-[11px] text-red-700 font-bold flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                      <span>{connError}</span>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    {!scaleState.isConnected ? (
                      <button
                        type="button"
                        onClick={handleConnectBluetoothScale}
                        disabled={connecting}
                        className="flex-1 py-2 rounded-sm bg-gradient-to-b from-[#0891b2] to-[#164e63] text-white text-xs font-extrabold border border-cyan-950 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Bluetooth className="w-3.5 h-3.5" />
                        <span>{connecting ? 'Eşleştiriliyor...' : 'Bluetooth Terazi Tara & Bağla'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleDisconnectBluetoothScale}
                        className="flex-1 py-2 rounded-sm bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] text-white text-xs font-extrabold border border-red-950 cursor-pointer"
                      >
                        Bluetooth Bağlantısını Kes
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Terazi Protokolü:</label>
                  <select
                    value={scaleConfig.protocol}
                    onChange={(e) => updateScaleField('protocol', e.target.value as ScaleProtocol)}
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                  >
                    <optgroup label="Etiketli Market & Şarküteri Terazileri">
                      <option value="CAS">CAS (CL5000 / CL3000 / ER-Plus)</option>
                      <option value="ACLAS">Aclas (LS2X / OS2X / PS1X)</option>
                      <option value="DIGI">Digi / Teraoka (SM-100 / SM-5300 / DS)</option>
                      <option value="BIZERBA">Bizerba (SC II / XC II / K-Class)</option>
                      <option value="DIBAL">Dibal (D-900 / G-310 / Mistral)</option>
                      <option value="ISHIDA">Ishida (Uni-3 / Uni-7 / Astra)</option>
                      <option value="METTLER_TOLEDO">Mettler Toledo (bPlus / FreshWay / 8217)</option>
                      <option value="AVERY_BERKEL">Avery Berkel (XM / XT / FX / M200)</option>
                      <option value="RONGTA">Rongta (RLS1000 / RLS1100)</option>
                      <option value="EPELSA">Epelsa (TouchScale / Jupiter)</option>
                      <option value="MARQUES">Marques (BM5 / BM500)</option>
                    </optgroup>
                    <optgroup label="Kasa & Ticari Teraziler">
                      <option value="TEM">TEM (EGE / ATA / T-EK)</option>
                      <option value="DIKOMSAN">Dikomsan (HT / JS / PRO-ET)</option>
                      <option value="DESIS">Desis (H2C / H5B / B5)</option>
                      <option value="T_SCALE">T-Scale (M8 / QHW / T28)</option>
                      <option value="JADEVER">Jadever / Hana (JLP / HSB)</option>
                    </optgroup>
                    <optgroup label="Kasa Altı Tarayıcı-Terazi Sistemleri">
                      <option value="DATALOGIC">Datalogic Magellan (9300i / 9800i)</option>
                      <option value="HONEYWELL">Honeywell Stratos (2400 / 2700)</option>
                      <option value="ZEBRA_SCALE">Zebra MP7000 / MP7001</option>
                    </optgroup>
                    <optgroup label="Endüstriyel Baskül & Hassas Teraziler">
                      <option value="BAYKON">Baykon (BX1 / BX30 / BXR)</option>
                      <option value="ESIT">Esit (Art / Smart-2 / PWI)</option>
                      <option value="OHAUS">Ohaus (Defender / Ranger / Valor)</option>
                      <option value="SARTORIUS">Sartorius (Entris II / Midrics)</option>
                      <option value="KERN">Kern (EOE / IFS / PCB)</option>
                    </optgroup>
                    <option value="CUSTOM">Özel / Evrensel Protokol (Custom Regex)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Baud Rate / COM:</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={scaleConfig.port}
                      onChange={(e) => updateScaleField('port', e.target.value)}
                      className="py-1.5 px-1.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold font-mono"
                    >
                      {['COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'USB0', '/dev/ttyUSB0'].map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                    <select
                      value={scaleConfig.baudRate}
                      onChange={(e) => updateScaleField('baudRate', Number(e.target.value))}
                      className="py-1.5 px-1.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold font-mono"
                    >
                      {[2400, 4800, 9600, 19200, 38400, 57600, 115200].map((b) => (
                        <option key={b} value={b}>
                          {b}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Data Bits / Parity:</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={scaleConfig.dataBits}
                      onChange={(e) => updateScaleField('dataBits', Number(e.target.value) as 7 | 8)}
                      className="py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                    >
                      <option value={8}>8 Bit</option>
                      <option value={7}>7 Bit</option>
                    </select>
                    <select
                      value={scaleConfig.parity}
                      onChange={(e) =>
                        updateScaleField('parity', e.target.value as 'none' | 'even' | 'odd')
                      }
                      className="py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                    >
                      <option value="none">None</option>
                      <option value="even">Even</option>
                      <option value="odd">Odd</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Stop Bits / Akış:</label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={scaleConfig.stopBits}
                      onChange={(e) => updateScaleField('stopBits', Number(e.target.value) as 1 | 2)}
                      className="py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                    >
                      <option value={1}>1 Stop</option>
                      <option value={2}>2 Stop</option>
                    </select>
                    <select
                      value={scaleConfig.flowControl || 'none'}
                      onChange={(e) =>
                        updateScaleField('flowControl', e.target.value as 'none' | 'hardware')
                      }
                      className="py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                    >
                      <option value="none">Akış Yok</option>
                      <option value="hardware">RTS/CTS</option>
                    </select>
                  </div>
                </div>
              </div>

              {scaleConfig.mode === 'simulator' && (
                <div className="bg-purple-50 rounded-sm p-3 border border-purple-400 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-purple-900 flex items-center gap-1.5">
                      <Sliders className="w-4 h-4" /> Simülatör Ağırlık Kontrolü
                    </span>
                    <span className="text-xs font-mono font-black text-purple-950">
                      {sliderWeight.toFixed(3)} KG
                    </span>
                  </div>

                  <input
                    type="range"
                    min="0"
                    max="15"
                    step="0.05"
                    value={sliderWeight}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setSliderWeight(val);
                      hardwareManager.setSimulatedWeight(val, false);
                    }}
                    className="w-full accent-purple-700 cursor-pointer"
                  />

                  <div className="flex flex-wrap gap-1.5">
                    {[0.25, 0.5, 0.85, 1.25, 1.45, 2.5, 5.0].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => {
                          setSliderWeight(w);
                          hardwareManager.setSimulatedWeight(w, true);
                        }}
                        className="px-2.5 py-1 rounded-sm bg-white hover:bg-purple-100 text-[11px] font-mono font-bold border border-purple-400 text-purple-900 cursor-pointer"
                      >
                        {w.toFixed(2)} kg
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {scaleConfig.protocol === 'CUSTOM' && (
                <div className="bg-amber-50 rounded-sm p-3 border border-amber-400 space-y-2 text-xs">
                  <span className="block font-extrabold text-amber-950">
                    Özel Protokol Regex Tanımlayıcı
                  </span>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Regex Deseni (1. Grup Ağırlık):</label>
                    <input
                      type="text"
                      value={testRegexInput}
                      onChange={(e) => setTestRegexInput(e.target.value)}
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Örnek Seri Veri Satırı:</label>
                    <input
                      type="text"
                      value={sampleFrameInput}
                      onChange={(e) => setSampleFrameInput(e.target.value)}
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                    />
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleTestRegex}
                      className="px-3 py-1.5 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] text-white text-xs font-extrabold border border-orange-900 cursor-pointer"
                    >
                      Test Et & Doğrula
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        updateScaleField('customRegex', testRegexInput);
                        audioService.clickKey();
                        showToast('Özel terazi protokolü kaydedildi');
                      }}
                      className="px-3 py-1.5 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white font-extrabold text-xs border border-emerald-950 cursor-pointer"
                    >
                      Protokolü Kaydet
                    </button>
                  </div>
                  {testRegexResult && (
                    <div className="p-2 rounded-sm bg-white text-xs font-mono font-bold text-amber-900 border border-amber-400">
                      {testRegexResult}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Card 2: Scale & Printer & OKC Packet Monitor */}
          <div className="bg-white rounded-sm border border-slate-400 shadow-sm overflow-hidden flex flex-col">
            <div className="bg-gradient-to-b from-[#e11d48] via-[#dc2626] to-[#991b1b] text-white px-3 py-2 flex items-center justify-between border-b border-red-900">
              <h2 className="text-xs font-extrabold flex items-center gap-1.5">
                <Terminal className="w-4 h-4" />
                <span>DONANIM PAKET MONİTÖRÜ (ÖKC / RS-232 / USB / LAN)</span>
              </h2>
              <button
                type="button"
                onClick={() => setLogs([])}
                className="text-[11px] px-2 py-0.5 rounded-sm bg-black/30 hover:bg-black/50 text-white font-bold cursor-pointer"
              >
                TEMİZLE
              </button>
            </div>

            <div className="p-3.5 space-y-2 flex-1 flex flex-col">
              <p className="text-xs text-slate-600 font-medium">
                ÖKC, terazi, barkod okuyucu ve ESC/POS yazıcı portlarından akan canlı ASCII ve HEX paketleri:
              </p>

              <div className="flex-1 bg-[#090d0a] rounded-sm border-2 border-slate-700 p-3 font-mono text-[11px] overflow-y-auto max-h-[340px] space-y-1.5">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    className="leading-tight flex flex-col gap-0.5 border-b border-slate-800 pb-1"
                  >
                    <div className="flex items-center justify-between text-slate-400">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`px-1 rounded-sm text-[9px] font-bold ${
                            log.direction === 'RX'
                              ? 'bg-emerald-900 text-emerald-300'
                              : 'bg-blue-900 text-blue-300'
                          }`}
                        >
                          {log.direction}
                        </span>
                        {log.transport && (
                          <span className="px-1 rounded-sm text-[9px] font-bold bg-slate-800 text-amber-300">
                            {log.transport}
                          </span>
                        )}
                        <span>
                          {new Date(log.timestamp).toLocaleTimeString('tr-TR')}.
                          {String(log.timestamp).slice(-3)}
                        </span>
                      </span>
                      {log.parsedWeight !== undefined && (
                        <span className="text-[#22c55e] font-bold">
                          {log.parsedWeight.toFixed(3)} kg ({log.isStable ? 'ST' : 'US'})
                        </span>
                      )}
                    </div>
                    <div className="text-slate-200 break-all pl-2">
                      <span className="text-slate-500">ASCII: </span>
                      {log.raw}
                    </div>
                    <div className="text-slate-500 text-[10px] break-all pl-2">
                      <span>HEX: </span>
                      {log.hex}
                    </div>
                  </div>
                ))}

                {logs.length === 0 && (
                  <div className="text-slate-500 text-center py-12">
                    Henüz port paket akışı bulunmuyor...
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Card 3: ESC/POS Thermal Printer & Cash Drawer (Ethernet / USB / RS-232) */}
          <div
            ref={printerCardRef}
            className={`bg-white rounded-sm border shadow-sm overflow-hidden flex flex-col ${
              focusSection === 'printer' ? 'border-emerald-600 ring-2 ring-emerald-500/30' : 'border-slate-400'
            }`}
          >
            <div className="bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white px-3 py-2 flex items-center justify-between border-b border-emerald-950">
              <h2 className="text-xs font-extrabold flex items-center gap-1.5">
                <Printer className="w-4 h-4" />
                <span>TERMAL YAZICI & ÇEKMECE (ETHERNET / USB / RS-232)</span>
              </h2>
              <button
                type="button"
                onClick={handleSavePrinterConfig}
                className="px-2.5 py-1 rounded-sm bg-white text-emerald-900 hover:bg-emerald-50 font-extrabold text-[11px] flex items-center gap-1 shadow cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>KAYDET</span>
              </button>
            </div>

            <div className="p-3.5 space-y-3 text-xs">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Yazıcı Port Arayüzü:</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-slate-200 p-1 rounded-sm border border-slate-400">
                  {[
                    { key: 'ethernet_tcp', label: 'Ethernet (9100)' },
                    { key: 'usb_serial', label: 'USB Port' },
                    { key: 'rs232_serial', label: 'RS-232 COM' },
                    { key: 'browser_print', label: 'Tarayıcı / PDF' },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        setPrinterConfig({
                          ...printerConfig,
                          connectionType: opt.key as PrinterConnectionType,
                        })
                      }
                      className={`py-1.5 px-1 rounded-sm text-[11px] font-extrabold cursor-pointer transition-all ${
                        (printerConfig.connectionType || 'ethernet_tcp') === opt.key
                          ? 'bg-emerald-700 text-white shadow'
                          : 'text-slate-700 hover:bg-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {(printerConfig.connectionType || 'ethernet_tcp') === 'ethernet_tcp' && (
                <div className="grid grid-cols-3 gap-2 p-2.5 bg-emerald-50 border border-emerald-400 rounded-sm">
                  <div className="col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      Yazıcı Ethernet IP Adresi:
                    </label>
                    <input
                      type="text"
                      value={printerConfig.ipAddress || '192.168.1.100'}
                      onChange={(e) =>
                        setPrinterConfig({ ...printerConfig, ipAddress: e.target.value })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      RAW Port:
                    </label>
                    <input
                      type="number"
                      value={printerConfig.tcpPort || 9100}
                      onChange={(e) =>
                        setPrinterConfig({
                          ...printerConfig,
                          tcpPort: parseInt(e.target.value, 10) || 9100,
                        })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    />
                  </div>
                </div>
              )}

              {(printerConfig.connectionType === 'rs232_serial' ||
                printerConfig.connectionType === 'usb_serial') && (
                <div className="grid grid-cols-2 gap-2 p-2.5 bg-sky-50 border border-sky-400 rounded-sm">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      Yazıcı Portu:
                    </label>
                    <input
                      type="text"
                      value={printerConfig.serialPort || 'COM3'}
                      onChange={(e) =>
                        setPrinterConfig({ ...printerConfig, serialPort: e.target.value })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                      Baud Rate:
                    </label>
                    <select
                      value={printerConfig.baudRate || 9600}
                      onChange={(e) =>
                        setPrinterConfig({
                          ...printerConfig,
                          baudRate: parseInt(e.target.value, 10) || 9600,
                        })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    >
                      {[9600, 19200, 38400, 57600, 115200].map((b) => (
                        <option key={b} value={b}>
                          {b} bps
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Mağaza Adı:</label>
                  <input
                    type="text"
                    value={printerConfig.storeName}
                    onChange={(e) =>
                      setPrinterConfig({ ...printerConfig, storeName: e.target.value })
                    }
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Kağıt Genişliği:</label>
                  <select
                    value={printerConfig.paperWidth}
                    onChange={(e) =>
                      setPrinterConfig({
                        ...printerConfig,
                        paperWidth: Number(e.target.value) as 58 | 80,
                      })
                    }
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                  >
                    <option value={80}>80 mm Standart Termal</option>
                    <option value={58}>58 mm Kompakt Termal</option>
                  </select>
                </div>

                <div className="col-span-2">
                  <label className="block text-slate-700 font-bold mb-1">Mağaza Adresi:</label>
                  <input
                    type="text"
                    value={printerConfig.storeAddress}
                    onChange={(e) =>
                      setPrinterConfig({ ...printerConfig, storeAddress: e.target.value })
                    }
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-semibold"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Vergi Kimlik No (VKN):</label>
                  <input
                    type="text"
                    value={printerConfig.taxNumber}
                    onChange={(e) =>
                      setPrinterConfig({ ...printerConfig, taxNumber: e.target.value })
                    }
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Telefon:</label>
                  <input
                    type="text"
                    value={printerConfig.phone}
                    onChange={(e) => setPrinterConfig({ ...printerConfig, phone: e.target.value })}
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1.5 pt-2 border-t border-slate-300">
                <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={printerConfig.autoPrintOnSale}
                    onChange={(e) =>
                      setPrinterConfig({ ...printerConfig, autoPrintOnSale: e.target.checked })
                    }
                    className="w-4 h-4 accent-emerald-700"
                  />
                  <span>Satış tamamlandığında otomatik fiş yazdır</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={printerConfig.openDrawerOnSale}
                    onChange={(e) =>
                      setPrinterConfig({ ...printerConfig, openDrawerOnSale: e.target.checked })
                    }
                    className="w-4 h-4 accent-emerald-700"
                  />
                  <span>Nakit satışta RJ11 çekmece darbesi gönder</span>
                </label>
              </div>

              {printerTestStatus && (
                <div className="p-2 rounded-sm bg-slate-100 border border-slate-400 font-mono text-[11px] font-bold text-slate-800">
                  {printerTestStatus}
                </div>
              )}

              <div className="grid grid-cols-3 gap-1.5 pt-1">
                <button
                  type="button"
                  onClick={handleTestPrinterPort}
                  className="py-2 px-2 rounded-sm bg-gradient-to-b from-[#0b238c] to-[#040e47] hover:brightness-110 text-white text-[11px] font-extrabold border border-blue-950 flex items-center justify-center gap-1 shadow cursor-pointer"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>YAZICI TEST</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hardwareManager.openCashDrawer();
                    showToast('RJ11 çekmece darbesi gönderildi');
                  }}
                  className="py-2 px-2 rounded-sm bg-gradient-to-b from-[#c084fc] to-[#7e22ce] hover:brightness-110 text-white text-[11px] font-extrabold border border-purple-950 flex items-center justify-center gap-1 shadow cursor-pointer"
                >
                  <DoorOpen className="w-3.5 h-3.5" />
                  <span>ÇEKMECE AÇ</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    audioService.beepBarcode();
                    showToast('Barkod bip sesi test edildi');
                  }}
                  className="py-2 px-2 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] hover:brightness-110 text-white text-[11px] font-extrabold border border-orange-900 flex items-center justify-center gap-1 shadow cursor-pointer"
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>SES TEST</span>
                </button>
              </div>
            </div>
          </div>

          {/* Card 4: Customer Pole Display & Automatic Second Screen */}
          <div className="bg-white rounded-sm border border-slate-400 shadow-sm overflow-hidden flex flex-col">
            <div className="bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white px-3 py-2 flex items-center justify-between border-b border-blue-950 gap-2 flex-wrap">
              <h2 className="text-xs font-extrabold flex items-center gap-1.5">
                <Tv className="w-4 h-4" />
                <span>MÜŞTERİ EKRANI (OTOMATİK 2. PANEL &amp; VFD)</span>
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={dualScreenBusy}
                  onClick={async () => {
                    setDualScreenBusy(true);
                    try {
                      const res = await launchCustomerScreenToSecondPanel({ forceIfSingle: false });
                      showToast(res.message);
                      const info = await inspectCustomerScreenCapability();
                      setDualScreenInfo(info);
                    } finally {
                      setDualScreenBusy(false);
                    }
                  }}
                  className="text-[10px] bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white px-2.5 py-0.5 rounded-sm font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Monitor className="w-3 h-3" />
                  <span>{dualScreenBusy ? 'Açılıyor...' : '2. Panele Yansıt'}</span>
                </button>
                {dualScreenInfo?.presentationConnected && (
                  <button
                    type="button"
                    onClick={async () => {
                      await stopCustomerScreenSecondPanel();
                      const info = await inspectCustomerScreenCapability();
                      setDualScreenInfo(info);
                      showToast('İkinci panel müşteri ekranı kapatıldı');
                    }}
                    className="text-[10px] bg-slate-700 hover:bg-slate-600 text-white px-2 py-0.5 rounded-sm font-bold cursor-pointer"
                  >
                    Kapat
                  </button>
                )}
              </div>
            </div>

            <div className="p-3 space-y-2.5 flex-1">
              {dualScreenInfo?.isDesktop && dualScreenInfo.desktopStatus && (
                <div className="bg-blue-50/80 border border-blue-200 rounded-sm p-2.5 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dualScreenInfo.desktopStatus.autoOpen}
                        onChange={async (e) => {
                          if (!window.tgDesktop?.setCustomerDisplayConfig) return;
                          const updated = await window.tgDesktop.setCustomerDisplayConfig({
                            autoOpen: e.target.checked,
                          });
                          setDualScreenInfo((prev) =>
                            prev ? { ...prev, desktopStatus: updated, presentationConnected: updated.active } : prev
                          );
                          showToast(
                            e.target.checked
                              ? 'Müşteri ekranı program açılışında 2. panele otomatik yansıtılacak'
                              : 'Otomatik 2. panel açılışı kapatıldı'
                          );
                        }}
                      />
                      <span>Program açılışında 2. panele otomatik yansıt</span>
                    </label>
                    <span
                      className={`px-2 py-0.5 rounded-sm font-mono font-bold text-[10px] ${
                        dualScreenInfo.desktopStatus.active
                          ? 'bg-emerald-600 text-white'
                          : dualScreenInfo.desktopStatus.secondaryCount > 0
                          ? 'bg-amber-500 text-white'
                          : 'bg-slate-600 text-white'
                      }`}
                    >
                      {dualScreenInfo.desktopStatus.active
                        ? '2. PANEL AKTİF'
                        : dualScreenInfo.desktopStatus.secondaryCount > 0
                        ? '2. EKRAN HAZIR'
                        : 'TEK EKRAN'}
                    </span>
                  </div>

                  {dualScreenInfo.desktopStatus.displays.length > 1 && (
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-slate-700 whitespace-nowrap">Hedef Monitör:</span>
                      <select
                        value={dualScreenInfo.desktopStatus.preferredDisplayId ?? ''}
                        onChange={async (e) => {
                          if (!window.tgDesktop?.setCustomerDisplayConfig) return;
                          const val = e.target.value ? Number(e.target.value) : null;
                          const updated = await window.tgDesktop.setCustomerDisplayConfig({
                            preferredDisplayId: val,
                          });
                          setDualScreenInfo((prev) =>
                            prev ? { ...prev, desktopStatus: updated, presentationConnected: updated.active } : prev
                          );
                        }}
                        className="flex-1 bg-white border border-slate-300 rounded-sm px-2 py-1 text-[11px] font-semibold"
                      >
                        <option value="">Otomatik (İkincil Monitör)</option>
                        {dualScreenInfo.desktopStatus.displays
                          .filter((d) => !d.isMainWindowDisplay)
                          .map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.label}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <CustomerDisplayScreen embedded />

              <UsbDisplayAndIniPanel
                installedDevices={installedDevices}
                onRefreshHardware={refreshServerHardware}
                onToast={showToast}
              />

              <div className="bg-slate-50 border border-slate-300 rounded-sm p-2.5 text-[11px] text-slate-700 space-y-1 font-medium">
                <p>• Satış ekranında okutulan her ürün ve toplam anlık olarak müşteri ekranına yansır.</p>
                <p>• Çift monitörlü kasalarda program açıldığında ikinci panel otomatik algılanır ve tam ekran müşteri ekranı doğrudan 2. monitöre atılır.</p>
                <p>• MusteriEkran.ini sütun ayarları ve USB 2. ekran sürücü profilleri (DisplayLink, FL2000, SMI, MS912x, MCT) yukarıdan yönetilir.</p>
              </div>
            </div>
          </div>
        </div>

        {/* =================================================================== */}
        {/* EVRENSEL BARKOD OKUYUCU, ETHERNET PLU TERAZİ & İŞLETİM SİSTEMİ İZİN  */}
        {/* =================================================================== */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
          {/* Card A: Universal Barcode Scanner Settings & Live HID/COM Test */}
          <div className="bg-white rounded-sm border border-slate-400 shadow-sm overflow-hidden flex flex-col">
            <div className="bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white px-3 py-2 flex items-center justify-between border-b border-blue-950">
              <h2 className="text-xs font-extrabold flex items-center gap-1.5">
                <Barcode className="w-4 h-4 text-emerald-300" />
                <span>EVRENSEL BARKOD OKUYUCU AYARLARI &amp; CANLI TEST</span>
              </h2>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-sm bg-emerald-600 text-white">
                {scannerSerialLabel ? 'COM/BT BAĞLI' : 'HID HAZIR'}
              </span>
            </div>

            <div className="p-3 space-y-2.5 text-xs flex-1">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="col-span-2">
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-0.5">
                    Okuyucu Türü
                  </label>
                  <select
                    data-testid="scanner-type-select"
                    value={scannerConfig.scannerType}
                    onChange={(e) => updateScannerField('scannerType', e.target.value as ScannerHardwareType)}
                    className="w-full py-1.5 px-2 rounded-sm border border-slate-400 bg-white font-bold"
                  >
                    <option value="usb_hid">USB El Tipi Okuyucu (HID Klavye)</option>
                    <option value="serial_com">Seri Port (COM / RS-232)</option>
                    <option value="bluetooth">Bluetooth Kablosuz Okuyucu</option>
                    <option value="counter_fixed">Masaüstü Sabit Okuyucu</option>
                    <option value="laser_ccd_2d">Lazer / CCD / 2D &amp; QR Okuyucu</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-0.5">Ön Ek (Prefix)</label>
                  <input
                    type="text"
                    value={scannerConfig.prefix}
                    onChange={(e) => updateScannerField('prefix', e.target.value)}
                    placeholder="Opsiyonel"
                    className="w-full py-1.5 px-2 rounded-sm border border-slate-400 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-0.5">Son Ek (Suffix)</label>
                  <select
                    value={scannerConfig.suffix}
                    onChange={(e) => updateScannerField('suffix', e.target.value)}
                    className="w-full py-1.5 px-2 rounded-sm border border-slate-400 bg-white font-mono font-bold"
                  >
                    <option value="ENTER">ENTER</option>
                    <option value="TAB">TAB</option>
                    <option value="CRLF">CRLF</option>
                    <option value="NONE">YOK</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-0.5">
                    HID Hız Eşiği (ms)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={150}
                    value={scannerConfig.speedThresholdMs}
                    onChange={(e) => updateScannerField('speedThresholdMs', Number(e.target.value) || 65)}
                    className="w-full py-1 px-2 rounded-sm border border-slate-400 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-0.5">
                    COM Baud Hızı
                  </label>
                  <select
                    value={scannerConfig.baudRate}
                    onChange={(e) => updateScannerField('baudRate', Number(e.target.value) || 9600)}
                    className="w-full py-1 px-2 rounded-sm border border-slate-400 bg-white font-mono font-bold"
                  >
                    <option value={9600}>9600 bps</option>
                    <option value={19200}>19200 bps</option>
                    <option value={38400}>38400 bps</option>
                    <option value={115200}>115200 bps</option>
                  </select>
                </div>
                <div className="flex items-end">
                  {scannerSerialLabel ? (
                    <button
                      type="button"
                      onClick={handleDisconnectScannerSerial}
                      className="w-full py-1.5 px-2 rounded-sm bg-red-700 hover:bg-red-800 text-white font-extrabold text-[11px] cursor-pointer"
                    >
                      COM Bağlantısını Kes
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleConnectScannerSerial}
                      className="w-full py-1.5 px-2 rounded-sm bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-[11px] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Cable className="w-3.5 h-3.5 text-sky-300" />
                      <span>Seri/COM Okuyucu Bağla</span>
                    </button>
                  )}
                </div>
              </div>

              {scannerSerialError && (
                <div className="p-2 bg-red-50 border border-red-300 text-red-800 rounded-sm text-[11px] font-bold">
                  {scannerSerialError}
                </div>
              )}

              <div>
                <div className="text-[11px] font-extrabold text-slate-700 mb-1">
                  Desteklenen Barkod Türleri (8 Standart)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {ALL_SUPPORTED_SYMBOLOGIES.map((sym) => {
                    const active = scannerConfig.enabledSymbologies.includes(sym);
                    return (
                      <label
                        key={sym}
                        className={`px-2 py-1 rounded-sm border text-[10.5px] font-bold flex items-center gap-1 cursor-pointer ${
                          active
                            ? 'bg-emerald-50 border-emerald-500 text-emerald-900'
                            : 'bg-slate-100 border-slate-300 text-slate-500'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={active}
                          onChange={() => toggleScannerSymbology(sym)}
                        />
                        <span>{sym}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="p-2.5 bg-slate-50 border border-slate-300 rounded-sm space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-extrabold text-slate-800">Canlı Okuyucu Test Alanı</span>
                  {lastHidEvent && (
                    <span className="font-mono font-black text-emerald-700">
                      {lastHidEvent.symbology} • {lastHidEvent.code}
                      {lastHidEvent.avgKeystrokeMs !== undefined ? ` (${lastHidEvent.avgKeystrokeMs}ms)` : ''}
                    </span>
                  )}
                </div>
                <input
                  type="text"
                  data-scanner-test="true"
                  value={hidTestValue}
                  onChange={(e) => setHidTestValue(e.target.value)}
                  onKeyDown={handleHidScannerKeyDown}
                  placeholder="Barkod veya QR okutun (otomatik tür algılama + hızlı HID testi)..."
                  className="w-full py-1.5 px-2.5 rounded-sm border border-slate-400 bg-white font-mono text-xs"
                />
              </div>
            </div>
          </div>

          {/* Card B: OS Privilege Elevation & Driver Guide */}
          <div className="space-y-3 flex flex-col">
            <div className="bg-white rounded-sm border border-slate-400 shadow-sm overflow-hidden">
              <div className="bg-slate-900 text-white px-3 py-2 flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-amber-300" />
                  <span>İŞLETİM SİSTEMİ DONANIM İZİN &amp; SÜRÜCÜ REHBERİ</span>
                </span>
                <div className="flex gap-1">
                  {(['win32', 'darwin', 'linux'] as const).map((plat) => (
                    <button
                      key={plat}
                      type="button"
                      onClick={() => setPrivilegePlatform(plat)}
                      className={`px-2 py-0.5 rounded-sm text-[10px] font-bold cursor-pointer ${
                        privilegePlatform === plat
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-700 text-slate-300 hover:bg-slate-600'
                      }`}
                    >
                      {plat === 'win32' ? 'Windows' : plat === 'darwin' ? 'macOS' : 'Linux'}
                    </button>
                  ))}
                </div>
              </div>
              {privilegeGuide && (
                <div className="p-2.5 text-[11px] space-y-1.5">
                  <div className="font-bold text-slate-900">
                    Yetki Mekanizması: <span className="text-indigo-800">{privilegeGuide.mechanism}</span>
                  </div>
                  <p className="text-slate-700">{privilegeGuide.plainTurkishSummary}</p>
                  {Array.isArray(privilegeGuide.requiresRootOrAdminFor) && (
                    <div className="flex flex-wrap gap-1">
                      {privilegeGuide.requiresRootOrAdminFor.map((req: string) => (
                        <span
                          key={req}
                          className="px-1.5 py-0.5 bg-slate-100 border border-slate-300 rounded-sm text-[10px] font-semibold"
                        >
                          {req}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="p-1.5 bg-slate-950 text-emerald-300 rounded-sm font-mono text-[10px] break-all">
                    {privilegeGuide.recommendedCommand}
                  </div>
                  {privilegeGuide.udevRuleHint && (
                    <div className="p-1.5 bg-amber-50 border border-amber-300 text-amber-950 rounded-sm font-mono text-[10px]">
                      udev: {privilegeGuide.udevRuleHint}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* =================================================================== */}
        {/* PİYASA MARKA / MODEL KATALOĞU & TEK TIKLA SÜRÜCÜ KURULUMU          */}
        {/* =================================================================== */}
        <div className="bg-white rounded-sm border border-slate-400 shadow-sm overflow-hidden">
          <div className="bg-slate-900 text-white px-3 py-2 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800">
            <div>
              <h2 className="text-xs font-extrabold">
                PİYASA DONANIM KATALOĞU ({MARKET_HARDWARE_CATALOG.length} MARKA & MODEL • TEK TIKLA SÜRÜCÜ KURULUMU)
              </h2>
              <p className="text-[10px] text-slate-300">
                Müşterinin kullandığı cihazı arayın; tek tıkla sürücü profilini ve port ayarlarını otomatik kurun.
              </p>
            </div>
            <div className="relative min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Beko, Ingenico, Aclas, CAS, Epson..."
                className="w-full pl-7 pr-2 py-1 rounded-sm bg-slate-800 border border-slate-600 text-white text-[11px] placeholder:text-slate-400"
              />
            </div>
          </div>

          {/* Category Filter Strip */}
          <div className="bg-slate-100 border-b border-slate-300 px-3 py-1.5 flex flex-wrap gap-1.5">
            {(
              [
                { id: 'all', label: `Tümü (${MARKET_HARDWARE_CATALOG.length})` },
                { id: 'okc_pos', label: 'ÖKC / Yazar Kasa' },
                { id: 'scale', label: 'Teraziler' },
                { id: 'printer', label: 'Fiş & Etiket Yazıcı' },
                { id: 'scanner', label: 'Barkod Okuyucu' },
                { id: 'rfid_msr', label: 'NFC / RFID / MSR' },
                { id: 'kds', label: 'KDS Mutfak Ekranı' },
                { id: 'drawer', label: 'Para Çekmecesi' },
                { id: 'vfd', label: 'Müşteri Ekranı' },
              ] as Array<{ id: 'all' | HardwareCategory; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCatalogCategory(tab.id)}
                className={`px-2.5 py-1 rounded-sm text-[11px] font-extrabold border cursor-pointer ${
                  catalogCategory === tab.id
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="p-3 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {filteredCatalog.map((item) => {
              const alreadyInstalled = installedDevices.some(
                (d) =>
                  d.deviceId === item.id ||
                  (d.brand === item.brand && d.model === item.model)
              );
              return (
                <div
                  key={item.id}
                  className={`border rounded-sm p-2.5 flex flex-col justify-between gap-2 ${
                    alreadyInstalled
                      ? 'bg-emerald-50/60 border-emerald-400'
                      : 'bg-slate-50/70 border-slate-300'
                  }`}
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-slate-500">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                        <h3 className="text-xs font-black text-slate-900 leading-snug">
                          {item.brand} {item.model}
                        </h3>
                      </div>
                      <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 bg-white border border-slate-300 text-slate-700 flex-shrink-0">
                        {item.defaultTcpPort
                          ? `TCP:${item.defaultTcpPort}`
                          : item.defaultBaudRate
                          ? `${item.defaultBaudRate} bps`
                          : 'HID'}
                      </span>
                    </div>

                    <div className="text-[10px] font-mono text-indigo-800 font-bold">
                      {item.driverPackageName} v{item.driverVersion}
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">{item.notes}</p>
                  </div>

                  <div className="flex items-center justify-between pt-1.5 border-t border-slate-200 gap-2">
                    <span className="text-[10px] font-mono text-slate-500 truncate">
                      {item.supportedProtocols.slice(0, 3).join(' • ')}
                    </span>
                    <button
                      type="button"
                      disabled={isInstallingId === item.id}
                      onClick={() => handleInstallCatalogModel(item)}
                      className={`px-2.5 py-1 rounded-sm text-[11px] font-extrabold flex items-center gap-1 cursor-pointer flex-shrink-0 border ${
                        alreadyInstalled
                          ? 'bg-white text-emerald-800 border-emerald-500 hover:bg-emerald-50'
                          : 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                      }`}
                    >
                      <Download className="w-3 h-3" />
                      <span>
                        {isInstallingId === item.id
                          ? 'Kuruluyor...'
                          : alreadyInstalled
                          ? 'Kurulu (Yeniden Kur)'
                          : 'Sürücüyü Kur'}
                      </span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
