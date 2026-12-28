import {
  ScaleConfig,
  ScaleMode,
  ScaleState,
  ScaleTransportType,
  Sale,
  PrinterConfig,
  OkcConfig,
  InstalledHardwareDevice,
} from '../types/pos';
import { parseScaleData, generateMockScaleFrame } from './scaleProtocolParser';
import { audioService } from './audioService';
import { storageService } from './storageService';
import { apiFetch, getAuthToken } from './apiClient';
import type { HardwareCategory, HardwareProtocolId, MarketHardwareModel } from '../shared/hardwareCatalog';

export interface SerialLogEntry {
  id: string;
  timestamp: number;
  direction: 'RX' | 'TX';
  transport?: 'RS232' | 'USB' | 'LAN' | 'BT' | 'SIM' | 'OKC' | 'HID';
  raw: string;
  hex: string;
  parsedWeight?: number;
  isStable?: boolean;
}

export interface BrowserDeviceDescriptor {
  source: 'browser_serial' | 'browser_usb' | 'browser_hid';
  portPath?: string;
  usbVendorId?: string;
  usbProductId?: string;
  manufacturer?: string;
  productName?: string;
}

export interface ScannedHardwareCandidate {
  id: string;
  detectionSource: 'auto_scan' | 'browser_usb' | 'browser_serial' | 'lan_probe';
  connectionType: string;
  portOrAddress: string;
  tcpPort?: number;
  baudRate?: number;
  usbVendorId?: string;
  usbProductId?: string;
  manufacturer?: string;
  productName?: string;
  chipsetLabel?: string;
  confidence: number;
  reason: string;
  recommendedModel?: MarketHardwareModel;
  candidateModels: MarketHardwareModel[];
  isLiveReachable: boolean;
}

export interface HardwareScanResponse {
  ok: boolean;
  scannedAt: number;
  osPlatform: string;
  hostPortsCount: number;
  browserDevicesCount: number;
  lanTargetsProbed: number;
  candidates: ScannedHardwareCandidate[];
}

export interface AutoInstallDeviceRequest {
  modelId?: string;
  category: HardwareCategory;
  brand: string;
  model: string;
  protocol: HardwareProtocolId | string;
  connectionType: string;
  portOrAddress: string;
  tcpPort?: number;
  baudRate?: number;
  usbVid?: string;
  usbPid?: string;
  driverPackage?: string;
  driverVersion?: string;
  detectionSource?: 'auto_scan' | 'browser_usb' | 'browser_serial' | 'lan_probe' | 'catalog_profile';
  connectionStatus?: 'live_verified' | 'driver_ready' | 'offline';
}

const SCALE_STORAGE_KEY = 'tg_pos_scale_config_v1';
const OKC_STORAGE_KEY = 'tg_pos_okc_config_v1';

const DEFAULT_SCALE_CONFIG: ScaleConfig = {
  port: 'COM1',
  baudRate: 9600,
  dataBits: 8,
  stopBits: 1,
  parity: 'none',
  flowControl: 'none',
  protocol: 'CAS',
  unit: 'kg',
  autoTareThreshold: 0.005,
  mode: 'simulator',
  ipAddress: '192.168.1.50',
  tcpPort: 4001,
  pollIntervalMs: 700,
  pollCommand: '',
};

const DEFAULT_OKC_CONFIG: OkcConfig = {
  enabled: false,
  brand: 'Beko',
  model: '220 TR',
  protocol: 'gib_gmp3_okc',
  connectionType: 'ethernet_tcp',
  ipAddress: '192.168.1.150',
  tcpPort: 5000,
  serialPort: 'COM4',
  baudRate: 115200,
  autoSendAmountOnSale: true,
};

type ScaleListener = (state: ScaleState) => void;
type LogListener = (log: SerialLogEntry) => void;

class HardwareManager {
  private scaleConfig: ScaleConfig = this.loadSavedScaleConfig();
  private okcConfig: OkcConfig = this.loadSavedOkcConfig();

  private scaleState: ScaleState = {
    weight: 0.0,
    rawString: 'ST,GS,+000.000kg',
    isStable: true,
    isZero: true,
    isTare: false,
    tareWeight: 0,
    isConnected: this.scaleConfig.mode === 'simulator',
    lastUpdated: Date.now(),
    unit: 'kg',
    connectionLabel:
      this.scaleConfig.mode === 'simulator'
        ? 'SİMÜLATÖR'
        : this.scaleConfig.mode === 'ethernet'
        ? `LAN ${this.scaleConfig.ipAddress}:${this.scaleConfig.tcpPort}`
        : this.scaleConfig.mode === 'bluetooth'
        ? `BT ${this.scaleConfig.bluetoothDeviceName || 'BLUETOOTH'}`
        : this.scaleConfig.mode === 'usb_serial'
        ? 'USB PORT'
        : 'RS-232 COM',
  };

  private scaleListeners: Set<ScaleListener> = new Set();
  private logListeners: Set<LogListener> = new Set();
  private serialLogs: SerialLogEntry[] = [];
  private maxLogs: number = 60;

  // Real Web Serial objects (RS-232 / USB-CDC)
  private serialPort: any = null;
  private serialReader: any = null;
  private isSerialReading: boolean = false;

  // Real Web Bluetooth BLE GATT objects
  private bleDevice: any = null;
  private bleTxChar: any = null;
  private bleRxChar: any = null;
  private bleNotifyHandler: ((ev: any) => void) | null = null;

  // Thermal Printer Web Serial object (RS-232 / USB)
  private printerSerialPort: any = null;

  // Ethernet LAN polling timer
  private lanPollTimer: any = null;
  private isLanConnected: boolean = false;

  // Simulator timer
  private simTimer: any = null;
  private targetWeight: number = 0;
  private isJitterEnabled: boolean = true;

  // Drawer state
  private isDrawerOpen: boolean = false;

  constructor() {
    if (this.scaleConfig.mode === 'simulator') {
      this.startSimulator();
    }
  }

  private loadSavedScaleConfig(): ScaleConfig {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(SCALE_STORAGE_KEY);
        if (raw) {
          return { ...DEFAULT_SCALE_CONFIG, ...JSON.parse(raw) };
        }
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_SCALE_CONFIG };
  }

  private saveLocalScaleConfig(cfg: ScaleConfig): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(SCALE_STORAGE_KEY, JSON.stringify(cfg));
      }
    } catch {
      // ignore
    }
  }

  private loadSavedOkcConfig(): OkcConfig {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(OKC_STORAGE_KEY);
        if (raw) {
          return { ...DEFAULT_OKC_CONFIG, ...JSON.parse(raw) };
        }
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_OKC_CONFIG };
  }

  private saveLocalOkcConfig(cfg: OkcConfig): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(OKC_STORAGE_KEY, JSON.stringify(cfg));
      }
    } catch {
      // ignore
    }
  }

  public getConfig(): ScaleConfig {
    return { ...this.scaleConfig };
  }

  public getOkcConfig(): OkcConfig {
    return { ...this.okcConfig };
  }

  public getState(): ScaleState {
    return { ...this.scaleState };
  }

  public getLogs(): SerialLogEntry[] {
    return [...this.serialLogs];
  }

  public isDrawerCurrentlyOpen(): boolean {
    return this.isDrawerOpen;
  }

  public subscribeScale(listener: ScaleListener): () => void {
    this.scaleListeners.add(listener);
    listener(this.scaleState);
    return () => {
      this.scaleListeners.delete(listener);
    };
  }

  public subscribeLogs(listener: LogListener): () => void {
    this.logListeners.add(listener);
    return () => {
      this.logListeners.delete(listener);
    };
  }

  private notifyScale(): void {
    for (const listener of this.scaleListeners) {
      try {
        listener(this.scaleState);
      } catch {
        // ignore
      }
    }
  }

  public addLog(entry: Omit<SerialLogEntry, 'id'>): void {
    const fullEntry: SerialLogEntry = {
      ...entry,
      id: Math.random().toString(36).substring(2, 9),
    };
    this.serialLogs.unshift(fullEntry);
    if (this.serialLogs.length > this.maxLogs) {
      this.serialLogs.pop();
    }
    for (const listener of this.logListeners) {
      try {
        listener(fullEntry);
      } catch {
        // ignore
      }
    }
  }

  public async hydrateFromServer(): Promise<{
    configs: Record<string, any>;
    devices: InstalledHardwareDevice[];
  }> {
    try {
      const [cfgRes, devRes] = await Promise.all([
        apiFetch('/api/hardware/config'),
        apiFetch('/api/hardware/devices'),
      ]);
      const configs = cfgRes.ok ? await cfgRes.json() : {};
      const devPayload = devRes.ok ? await devRes.json() : { devices: [] };
      const devices: InstalledHardwareDevice[] = Array.isArray(devPayload?.devices) ? devPayload.devices : [];

      if (configs?.scale && typeof configs.scale === 'object') {
        this.applyScaleConfigLocally(configs.scale);
      }
      if (configs?.printer && typeof configs.printer === 'object') {
        storageService.savePrinterConfig({
          ...storageService.getPrinterConfig(),
          ...configs.printer,
        });
      }
      if (configs?.okc && typeof configs.okc === 'object') {
        this.okcConfig = { ...this.okcConfig, ...configs.okc };
        this.saveLocalOkcConfig(this.okcConfig);
      }

      return { configs, devices };
    } catch {
      return { configs: {}, devices: [] };
    }
  }

  private applyScaleConfigLocally(newConfig: Partial<ScaleConfig>): void {
    const oldMode = this.scaleConfig.mode;
    this.scaleConfig = { ...this.scaleConfig, ...newConfig };
    this.saveLocalScaleConfig(this.scaleConfig);

    if (newConfig.mode && newConfig.mode !== oldMode) {
      this.stopSimulator();
      this.stopEthernetPolling();
      if (oldMode === 'real_serial' || oldMode === 'usb_serial') {
        this.disconnectSerial();
      }
      if (oldMode === 'bluetooth') {
        this.disconnectBluetoothScale();
      }
      if (newConfig.mode === 'simulator') {
        this.scaleState.connectionLabel = 'SİMÜLATÖR';
        this.startSimulator();
      } else if (newConfig.mode === 'ethernet') {
        this.scaleState.isConnected = false;
        this.scaleState.connectionLabel = `LAN ${this.scaleConfig.ipAddress}:${this.scaleConfig.tcpPort}`;
      } else if (newConfig.mode === 'bluetooth') {
        this.scaleState.isConnected = Boolean(this.bleDevice?.gatt?.connected);
        this.scaleState.connectionLabel = `BT ${this.scaleConfig.bluetoothDeviceName || 'TERAZİ'}`;
      } else {
        this.scaleState.isConnected = false;
        this.scaleState.connectionLabel = newConfig.mode === 'usb_serial' ? 'USB PORT' : 'RS-232 COM';
      }
    } else if (this.scaleConfig.mode === 'ethernet' && (newConfig.ipAddress || newConfig.tcpPort)) {
      this.scaleState.connectionLabel = `LAN ${this.scaleConfig.ipAddress}:${this.scaleConfig.tcpPort}`;
    }
    this.notifyScale();
  }

  public updateConfig(newConfig: Partial<ScaleConfig>): void {
    this.applyScaleConfigLocally(newConfig);

    if (getAuthToken()) {
      apiFetch('/api/hardware/config', {
        method: 'POST',
        body: JSON.stringify({ key: 'scale', config: this.scaleConfig }),
      }).catch(() => {});
    }
  }

  public updateOkcConfig(newConfig: Partial<OkcConfig>): OkcConfig {
    this.okcConfig = { ...this.okcConfig, ...newConfig };
    this.saveLocalOkcConfig(this.okcConfig);

    if (getAuthToken()) {
      apiFetch('/api/hardware/config', {
        method: 'POST',
        body: JSON.stringify({ key: 'okc', config: this.okcConfig }),
      }).catch(() => {});
    }
    return { ...this.okcConfig };
  }

  // --- Browser Capability Checks ---
  public isWebSerialSupported(): boolean {
    return typeof navigator !== 'undefined' && 'serial' in navigator;
  }

  public isWebUsbSupported(): boolean {
    return typeof navigator !== 'undefined' && 'usb' in navigator;
  }

  public isWebHidSupported(): boolean {
    return typeof navigator !== 'undefined' && 'hid' in navigator;
  }

  public isWebBluetoothSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  public async collectBrowserGrantedDescriptors(): Promise<BrowserDeviceDescriptor[]> {
    const collected: BrowserDeviceDescriptor[] = [];

    try {
      if (this.isWebSerialSupported() && (navigator as any).serial.getPorts) {
        const ports = await (navigator as any).serial.getPorts();
        for (let i = 0; i < ports.length; i++) {
          const info = ports[i]?.getInfo ? ports[i].getInfo() : {};
          collected.push({
            source: 'browser_serial',
            portPath: `WebSerial-${i + 1}`,
            usbVendorId: info.usbVendorId ? info.usbVendorId.toString(16).padStart(4, '0') : undefined,
            usbProductId: info.usbProductId ? info.usbProductId.toString(16).padStart(4, '0') : undefined,
          });
        }
      }
    } catch {
      // ignore permission errors
    }

    try {
      if (this.isWebUsbSupported() && (navigator as any).usb.getDevices) {
        const devices = await (navigator as any).usb.getDevices();
        for (const dev of devices) {
          collected.push({
            source: 'browser_usb',
            usbVendorId: dev.vendorId ? dev.vendorId.toString(16).padStart(4, '0') : undefined,
            usbProductId: dev.productId ? dev.productId.toString(16).padStart(4, '0') : undefined,
            manufacturer: dev.manufacturerName || undefined,
            productName: dev.productName || undefined,
          });
        }
      }
    } catch {
      // ignore
    }

    try {
      if (this.isWebHidSupported() && (navigator as any).hid.getDevices) {
        const hidDevices = await (navigator as any).hid.getDevices();
        for (const dev of hidDevices) {
          collected.push({
            source: 'browser_hid',
            usbVendorId: dev.vendorId ? dev.vendorId.toString(16).padStart(4, '0') : undefined,
            usbProductId: dev.productId ? dev.productId.toString(16).padStart(4, '0') : undefined,
            productName: dev.productName || undefined,
          });
        }
      }
    } catch {
      // ignore
    }

    return collected;
  }

  public async requestBrowserUsbDevice(): Promise<{
    success: boolean;
    device?: BrowserDeviceDescriptor;
    error?: string;
  }> {
    if (!this.isWebUsbSupported()) {
      return {
        success: false,
        error: 'Tarayıcı WebUSB desteklemiyor (Chrome/Edge HTTPS veya localhost gerektirir).',
      };
    }
    try {
      const dev = await (navigator as any).usb.requestDevice({ filters: [] });
      const desc: BrowserDeviceDescriptor = {
        source: 'browser_usb',
        usbVendorId: dev.vendorId ? dev.vendorId.toString(16).padStart(4, '0') : undefined,
        usbProductId: dev.productId ? dev.productId.toString(16).padStart(4, '0') : undefined,
        manufacturer: dev.manufacturerName || undefined,
        productName: dev.productName || undefined,
      };
      this.addLog({
        timestamp: Date.now(),
        direction: 'RX',
        transport: 'USB',
        raw: `WebUSB Yetkilendirildi: ${desc.manufacturer || ''} ${desc.productName || ''} VID:${desc.usbVendorId || '-'}`,
        hex: desc.usbVendorId || 'USB',
      });
      return { success: true, device: desc };
    } catch (err: any) {
      return { success: false, error: err?.message || 'USB cihaz seçimi iptal edildi.' };
    }
  }

  public async requestBrowserHidDevice(): Promise<{
    success: boolean;
    device?: BrowserDeviceDescriptor;
    error?: string;
  }> {
    if (!this.isWebHidSupported()) {
      return {
        success: false,
        error: 'Tarayıcı WebHID desteklemiyor. Barkod okuyucular Klavye Emülasyonu (HID Wedge) ile yine otomatik çalışır.',
      };
    }
    try {
      const devices = await (navigator as any).hid.requestDevice({ filters: [] });
      const dev = Array.isArray(devices) ? devices[0] : devices;
      if (!dev) {
        return { success: false, error: 'HID cihaz seçilmedi.' };
      }
      const desc: BrowserDeviceDescriptor = {
        source: 'browser_hid',
        usbVendorId: dev.vendorId ? dev.vendorId.toString(16).padStart(4, '0') : undefined,
        usbProductId: dev.productId ? dev.productId.toString(16).padStart(4, '0') : undefined,
        productName: dev.productName || undefined,
      };
      this.addLog({
        timestamp: Date.now(),
        direction: 'RX',
        transport: 'HID',
        raw: `WebHID Yetkilendirildi: ${desc.productName || 'HID Cihaz'} VID:${desc.usbVendorId || '-'}`,
        hex: desc.usbVendorId || 'HID',
      });
      return { success: true, device: desc };
    } catch (err: any) {
      return { success: false, error: err?.message || 'HID cihaz seçimi iptal edildi.' };
    }
  }

  // --- Universal Hardware Scanner & Auto-Driver Installer ---
  public async scanAllHardware(options?: {
    lanTargets?: Array<{ ipAddress: string; tcpPort: number }>;
    extraBrowserDevices?: BrowserDeviceDescriptor[];
  }): Promise<HardwareScanResponse> {
    const browserGranted = await this.collectBrowserGrantedDescriptors();
    const browserDevices = [...browserGranted, ...(options?.extraBrowserDevices || [])];

    const resp = await apiFetch('/api/hardware/scan', {
      method: 'POST',
      body: JSON.stringify({
        browserDevices,
        lanTargets: options?.lanTargets || [],
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Donanım taraması başarısız oldu.');
    }
    return data as HardwareScanResponse;
  }

  public async autoInstallDevices(devices: AutoInstallDeviceRequest[]): Promise<{
    ok: boolean;
    installedCount: number;
    devices: InstalledHardwareDevice[];
    configs: Record<string, any>;
  }> {
    const resp = await apiFetch('/api/hardware/auto-install', {
      method: 'POST',
      body: JSON.stringify({ devices }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'Sürücü otomatik kurulumu başarısız oldu.');
    }

    if (data.configs?.scale) {
      this.applyScaleConfigLocally(data.configs.scale);
    }
    if (data.configs?.printer) {
      storageService.savePrinterConfig({
        ...storageService.getPrinterConfig(),
        ...data.configs.printer,
      });
    }
    if (data.configs?.okc) {
      this.okcConfig = { ...this.okcConfig, ...data.configs.okc };
      this.saveLocalOkcConfig(this.okcConfig);
    }

    this.addLog({
      timestamp: Date.now(),
      direction: 'TX',
      transport: 'USB',
      raw: `AUTO-DRIVER KURULUMU TAMAMLANDI (${data.installedCount || devices.length} cihaz)`,
      hex: '4F 4B',
    });

    return data;
  }

  public async aiAutoScanAndSetup(options?: {
    lanTargets?: Array<{ ipAddress: string; tcpPort: number }>;
    extraBrowserDevices?: BrowserDeviceDescriptor[];
    includeSectorBaselineIfEmpty?: boolean;
  }): Promise<{
    ok: boolean;
    aiEngineUsed: 'gemini' | 'deterministic_planner';
    aiModelUsed?: string;
    aiWarning?: string;
    summary: string;
    osPlatform: string;
    hostPortsCount: number;
    browserDevicesCount: number;
    lanTargetsProbed: number;
    candidates: ScannedHardwareCandidate[];
    installedCount: number;
    devices: InstalledHardwareDevice[];
    configs: Record<string, any>;
  }> {
    const browserGranted = await this.collectBrowserGrantedDescriptors();
    const browserDevices = [...browserGranted, ...(options?.extraBrowserDevices || [])];

    const resp = await apiFetch('/api/hardware/ai-auto-setup', {
      method: 'POST',
      body: JSON.stringify({
        browserDevices,
        lanTargets: options?.lanTargets || [],
        includeSectorBaselineIfEmpty: options?.includeSectorBaselineIfEmpty === true,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      throw new Error(data?.error || 'AI donanım tarama & otomatik kurulumu başarısız oldu.');
    }

    if (data.configs?.scale) {
      this.applyScaleConfigLocally(data.configs.scale);
    }
    if (data.configs?.printer) {
      storageService.savePrinterConfig({
        ...storageService.getPrinterConfig(),
        ...data.configs.printer,
      });
    }
    if (data.configs?.okc) {
      this.okcConfig = { ...this.okcConfig, ...data.configs.okc };
      this.saveLocalOkcConfig(this.okcConfig);
    }

    this.addLog({
      timestamp: Date.now(),
      direction: 'TX',
      transport: 'USB',
      raw: `TG AI AUTO-SETUP (${data.installedCount || 0} cihaz • ${data.aiEngineUsed || 'ai'}): ${data.summary || ''}`,
      hex: '41 49 4F 4B',
    });

    return data;
  }

  public async deleteInstalledDevice(deviceId: string): Promise<void> {
    const resp = await apiFetch(`/api/hardware/devices/${encodeURIComponent(deviceId)}`, {
      method: 'DELETE',
    });
    if (!resp.ok) {
      const data = await resp.json().catch(() => ({}));
      throw new Error(data?.error || 'Cihaz kaldırılamadı.');
    }
  }

  public async testOkcTcp(options: {
    ipAddress: string;
    tcpPort: number;
    brand?: string;
  }): Promise<{
    success: boolean;
    ipAddress: string;
    tcpPort: number;
    latencyMs: number;
    protocol: string;
    message?: string;
    error?: string;
  }> {
    this.addLog({
      timestamp: Date.now(),
      direction: 'TX',
      transport: 'OKC',
      raw: `GMP3 ÖKC TCP PING -> ${options.ipAddress}:${options.tcpPort} (${options.brand || 'ÖKC'})`,
      hex: '02 47 4D 50 33 03',
    });

    const resp = await apiFetch('/api/hardware/okc/test-tcp', {
      method: 'POST',
      body: JSON.stringify(options),
    });
    const data = await resp.json().catch(() => ({}));

    this.addLog({
      timestamp: Date.now(),
      direction: 'RX',
      transport: 'OKC',
      raw: data.success
        ? `OKC HAZIR (${data.latencyMs} ms): ${data.message || 'TCP el sıkışma başarılı'}`
        : `OKC HATA: ${data.error || 'Bağlanılamadı'}`,
      hex: data.success ? '06 4F 4B' : '15 45 52',
    });

    return data;
  }

  // --- Real Web Serial API Methods (RS-232 & USB) ---
  public async connectWebSerial(targetMode: 'real_serial' | 'usb_serial' = 'real_serial'): Promise<{
    success: boolean;
    error?: string;
    portInfo?: string;
    usbVendorId?: string;
    usbProductId?: string;
  }> {
    if (!this.isWebSerialSupported()) {
      return {
        success: false,
        error: 'Tarayıcı Web Serial API desteklemiyor (Chrome/Edge HTTPS veya localhost gerektirir).',
      };
    }

    try {
      this.stopSimulator();
      this.stopEthernetPolling();
      const port = await (navigator as any).serial.requestPort();
      await port.open({
        baudRate: this.scaleConfig.baudRate,
        dataBits: this.scaleConfig.dataBits,
        stopBits: this.scaleConfig.stopBits,
        parity: this.scaleConfig.parity,
        flowControl: this.scaleConfig.flowControl || 'none',
      });

      const info = port.getInfo ? port.getInfo() : {};
      const vidHex = info.usbVendorId ? info.usbVendorId.toString(16).toUpperCase().padStart(4, '0') : undefined;
      const pidHex = info.usbProductId ? info.usbProductId.toString(16).toUpperCase().padStart(4, '0') : undefined;
      const portLabel = vidHex ? `USB VID:${vidHex} PID:${pidHex || '0000'}` : this.scaleConfig.port;

      this.serialPort = port;
      this.scaleConfig.mode = targetMode;
      this.scaleConfig.usbVendorId = vidHex;
      this.saveLocalScaleConfig(this.scaleConfig);
      this.scaleState.isConnected = true;
      this.scaleState.connectionLabel = targetMode === 'usb_serial' ? `USB (${portLabel})` : `RS-232 (${portLabel})`;
      this.readSerialLoop(targetMode === 'usb_serial' ? 'USB' : 'RS232');
      this.notifyScale();
      return { success: true, portInfo: portLabel, usbVendorId: vidHex, usbProductId: pidHex };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Seri port açılamadı' };
    }
  }

  public async disconnectSerial(): Promise<void> {
    try {
      this.isSerialReading = false;
      if (this.serialReader) {
        await this.serialReader.cancel();
        this.serialReader.releaseLock();
        this.serialReader = null;
      }
      if (this.serialPort) {
        await this.serialPort.close();
        this.serialPort = null;
      }
    } catch {
      // ignore
    } finally {
      this.scaleState.isConnected = false;
      this.notifyScale();
    }
  }

  // --- Real Web Bluetooth BLE GATT Scale Bridge ---
  public async connectBluetoothScale(): Promise<{
    success: boolean;
    deviceName?: string;
    deviceId?: string;
    hasWritableCharacteristic?: boolean;
    error?: string;
  }> {
    if (!this.isWebBluetoothSupported()) {
      return {
        success: false,
        error:
          'Tarayıcı Web Bluetooth desteklemiyor (Chrome/Edge HTTPS veya localhost gerektirir; Klasik Bluetooth SPP teraziler için işletim sistemi COM portunu "Bluetooth SPP / USB" ile bağlayabilirsiniz).',
      };
    }

    const BLE_UART_SERVICES = [
      '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART Service (NUS)
      '0000ffe0-0000-1000-8000-00805f9b34fb', // HM-10 / AT-09 BLE UART
      '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip ISSC Transparent UART
      '0000181d-0000-1000-8000-00805f9b34fb', // Weight Scale GATT
      '0000fff0-0000-1000-8000-00805f9b34fb', // Generic Scale UART
    ];

    try {
      this.stopSimulator();
      this.stopEthernetPolling();
      await this.disconnectBluetoothScale();

      const device = await (navigator as any).bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: BLE_UART_SERVICES,
      });

      const server = await device.gatt.connect();
      const services = await server.getPrimaryServices();

      let txChar: any = null;
      let rxChar: any = null;
      for (const svc of services) {
        const chars = await svc.getCharacteristics();
        for (const ch of chars) {
          if (!txChar && (ch.properties?.write || ch.properties?.writeWithoutResponse)) {
            txChar = ch;
          }
          if (!rxChar && (ch.properties?.notify || ch.properties?.indicate)) {
            rxChar = ch;
          }
        }
      }

      if (rxChar) {
        await rxChar.startNotifications();
        let bleBuffer = '';
        const decoder = new TextDecoder();
        this.bleNotifyHandler = (event: any) => {
          const chunk = decoder.decode(event?.target?.value);
          bleBuffer += chunk;
          const lines = bleBuffer.split(/[\r\n]+/);
          bleBuffer = lines.pop() || '';
          for (const ln of lines) {
            if (ln.trim()) {
              this.handleIncomingRawLine(ln, 'BT');
            }
          }
        };
        rxChar.addEventListener('characteristicvaluechanged', this.bleNotifyHandler);
      }

      const devName = device.name || `BLE Terazi (${String(device.id || '').slice(0, 6)})`;
      this.bleDevice = device;
      this.bleTxChar = txChar;
      this.bleRxChar = rxChar;
      this.scaleConfig.mode = 'bluetooth';
      this.scaleConfig.bluetoothDeviceId = device.id;
      this.scaleConfig.bluetoothDeviceName = devName;
      this.saveLocalScaleConfig(this.scaleConfig);

      this.scaleState.isConnected = true;
      this.scaleState.connectionLabel = `BT (${devName})`;
      this.notifyScale();

      this.addLog({
        timestamp: Date.now(),
        direction: 'RX',
        transport: 'BT',
        raw: `BLE BAĞLANDI: ${devName} (${txChar ? 'Yazma + ' : ''}Okuma Aktif)`,
        hex: '42 54 4F 4B',
      });

      return {
        success: true,
        deviceName: devName,
        deviceId: device.id,
        hasWritableCharacteristic: Boolean(txChar),
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Bluetooth terazi eşleştirme/bağlantısı iptal edildi veya başarısız oldu.',
      };
    }
  }

  public async disconnectBluetoothScale(): Promise<void> {
    try {
      if (this.bleRxChar && this.bleNotifyHandler) {
        this.bleRxChar.removeEventListener('characteristicvaluechanged', this.bleNotifyHandler);
        await this.bleRxChar.stopNotifications().catch(() => {});
      }
      if (this.bleDevice?.gatt?.connected) {
        this.bleDevice.gatt.disconnect();
      }
    } catch {
      // ignore
    } finally {
      this.bleDevice = null;
      this.bleTxChar = null;
      this.bleRxChar = null;
      this.bleNotifyHandler = null;
      if (this.scaleConfig.mode === 'bluetooth') {
        this.scaleState.isConnected = false;
        this.notifyScale();
      }
    }
  }

  public async programScaleOverClientTransport(options: {
    connectionType: ScaleTransportType;
    baudRate?: number;
    scaleName: string;
    payloadText?: string;
    base64Payload?: string;
    itemCount?: number;
    actionLabel?: string;
  }): Promise<{
    success: boolean;
    bytesSent: number;
    endpointLabel?: string;
    error?: string;
  }> {
    let bytes: Uint8Array;
    if (options.base64Payload) {
      const bin = atob(options.base64Payload);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      bytes = new TextEncoder().encode(options.payloadText || '');
    }

    const hexPreview = Array.from(bytes.slice(0, 18))
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ');
    const actionTxt = options.actionLabel || 'PROGRAM';

    if (options.connectionType === 'bluetooth_ble') {
      if (!this.bleTxChar) {
        const conn = await this.connectBluetoothScale();
        if (!conn.success) {
          return { success: false, bytesSent: 0, error: conn.error };
        }
        if (!this.bleTxChar) {
          return {
            success: false,
            bytesSent: 0,
            error: 'Seçilen Bluetooth cihazında yazılabilir GATT UART karakteristiği bulunamadı. Klasik Bluetooth teraziler için Bluetooth SPP (COM) modunu seçin.',
          };
        }
      }

      try {
        const CHUNK_SIZE = 20;
        for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
          const slice = bytes.slice(offset, offset + CHUNK_SIZE);
          if (this.bleTxChar.properties?.writeWithoutResponse && this.bleTxChar.writeValueWithoutResponse) {
            await this.bleTxChar.writeValueWithoutResponse(slice);
          } else {
            await this.bleTxChar.writeValue(slice);
          }
        }
        this.addLog({
          timestamp: Date.now(),
          direction: 'TX',
          transport: 'BT',
          raw: `BLE ${actionTxt} -> ${options.scaleName} (${bytes.length} B)`,
          hex: hexPreview,
        });
        return {
          success: true,
          bytesSent: bytes.length,
          endpointLabel: this.scaleConfig.bluetoothDeviceName || options.scaleName,
        };
      } catch (err: any) {
        return {
          success: false,
          bytesSent: 0,
          error: err?.message || 'Bluetooth BLE yazma hatası.',
        };
      }
    }

    // USB Serial, RS-232 Serial, or Bluetooth SPP COM port via Web Serial
    if (!this.isWebSerialSupported()) {
      return {
        success: false,
        bytesSent: 0,
        error: 'Tarayıcı Web Serial API desteklemiyor. USB/Bluetooth COM portu üzerinden doğrudan yazmak için Chrome veya Edge kullanın.',
      };
    }

    let portToUse = this.serialPort;
    let openedTemporarily = false;

    try {
      if (!portToUse || !portToUse.writable) {
        portToUse = await (navigator as any).serial.requestPort();
        await portToUse.open({
          baudRate: options.baudRate || this.scaleConfig.baudRate || 9600,
          dataBits: 8,
          stopBits: 1,
          parity: 'none',
        });
        openedTemporarily = true;
      }

      const writer = portToUse.writable.getWriter();
      try {
        await writer.write(bytes);
      } finally {
        writer.releaseLock();
      }

      const transportTag: SerialLogEntry['transport'] =
        options.connectionType === 'bluetooth_spp'
          ? 'BT'
          : options.connectionType === 'usb_serial'
          ? 'USB'
          : 'RS232';

      this.addLog({
        timestamp: Date.now(),
        direction: 'TX',
        transport: transportTag,
        raw: `${transportTag} ${actionTxt} -> ${options.scaleName} (${bytes.length} B)`,
        hex: hexPreview,
      });

      return {
        success: true,
        bytesSent: bytes.length,
        endpointLabel: `${transportTag} @ ${options.baudRate || 9600}`,
      };
    } catch (err: any) {
      return {
        success: false,
        bytesSent: 0,
        error: err?.message || 'USB / Seri / Bluetooth SPP portuna yazma başarısız oldu.',
      };
    } finally {
      if (openedTemporarily && portToUse) {
        await portToUse.close().catch(() => {});
      }
    }
  }

  public async disconnectAllStreams(): Promise<void> {
    this.stopSimulator();
    this.stopEthernetPolling();
    await this.disconnectSerial();
    await this.disconnectBluetoothScale();
    try {
      if (this.printerSerialPort) {
        await this.printerSerialPort.close();
        this.printerSerialPort = null;
      }
    } catch {
      // ignore
    }
  }

  private async readSerialLoop(transport: 'RS232' | 'USB'): Promise<void> {
    if (!this.serialPort) return;
    this.isSerialReading = true;

    try {
      const textDecoder = new TextDecoderStream();
      this.serialPort.readable.pipeTo(textDecoder.writable);
      const reader = textDecoder.readable.getReader();
      this.serialReader = reader;

      let buffer = '';

      while (this.isSerialReading) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          buffer += value;
          const lines = buffer.split(/[\r\n]+/);
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.trim()) {
              this.handleIncomingRawLine(line, transport);
            }
          }
        }
      }
    } catch (err) {
      console.error('Serial read loop ended:', err);
      this.scaleState.isConnected = false;
      this.notifyScale();
    }
  }

  // --- Ethernet / LAN TCP Bridge Methods ---
  public async testEthernetScale(): Promise<{
    success: boolean;
    latencyMs: number;
    rawAscii?: string;
    parsedWeight?: number;
    error?: string;
  }> {
    const ipAddress = this.scaleConfig.ipAddress || '192.168.1.50';
    const tcpPort = Number(this.scaleConfig.tcpPort || 4001);

    const effectivePollLabel =
      this.scaleConfig.pollCommand ||
      (this.scaleConfig.protocol === 'ACLAS' ? 'W\\r\\n' : 'ENQ 0x05');
    const effectiveHex =
      this.scaleConfig.pollCommand || this.scaleConfig.protocol === 'ACLAS'
        ? '57 0D 0A'
        : '05';

    this.addLog({
      timestamp: Date.now(),
      direction: 'TX',
      transport: 'LAN',
      raw: `TCP CONNECT ${ipAddress}:${tcpPort} (Poll: ${effectivePollLabel})`,
      hex: effectiveHex,
    });

    const resp = await apiFetch('/api/hardware/scale/test-tcp', {
      method: 'POST',
      body: JSON.stringify({
        ipAddress,
        tcpPort,
        protocol: this.scaleConfig.protocol,
        pollCommand: this.scaleConfig.pollCommand || undefined,
        customRegex: this.scaleConfig.customRegex || undefined,
      }),
    });
    const data = await resp.json().catch(() => ({
      success: false,
      latencyMs: 0,
      error: `Sunucu yanıtı okunamadı (${resp.status})`,
    }));

    if (data.success && data.rawAscii) {
      this.handleIncomingRawLine(data.rawAscii, 'LAN', data.latencyMs);
    } else if (data.error) {
      this.addLog({
        timestamp: Date.now(),
        direction: 'RX',
        transport: 'LAN',
        raw: `ERR: ${data.error}`,
        hex: '--',
      });
    }

    return data;
  }

  public startEthernetPolling(): void {
    this.stopSimulator();
    this.stopEthernetPolling();
    this.isLanConnected = true;
    this.scaleConfig.mode = 'ethernet';
    this.saveLocalScaleConfig(this.scaleConfig);
    this.scaleState.isConnected = true;
    this.scaleState.connectionLabel = `LAN ${this.scaleConfig.ipAddress}:${this.scaleConfig.tcpPort}`;
    this.notifyScale();

    const intervalMs = Math.max(300, Number(this.scaleConfig.pollIntervalMs || 700));
    const pollOnce = async () => {
      if (!this.isLanConnected) return;
      try {
        const resp = await apiFetch('/api/hardware/scale/test-tcp', {
          method: 'POST',
          body: JSON.stringify({
            ipAddress: this.scaleConfig.ipAddress || '192.168.1.50',
            tcpPort: Number(this.scaleConfig.tcpPort || 4001),
            protocol: this.scaleConfig.protocol,
            pollCommand: this.scaleConfig.pollCommand || undefined,
            customRegex: this.scaleConfig.customRegex || undefined,
          }),
        });
        const data = await resp.json().catch(() => ({ success: false }));
        if (data.success && data.rawAscii) {
          this.handleIncomingRawLine(data.rawAscii, 'LAN', data.latencyMs);
        } else {
          this.scaleState.isConnected = false;
          this.notifyScale();
        }
      } catch {
        this.scaleState.isConnected = false;
        this.notifyScale();
      }
    };

    pollOnce();
    this.lanPollTimer = setInterval(pollOnce, intervalMs);
  }

  public stopEthernetPolling(): void {
    this.isLanConnected = false;
    if (this.lanPollTimer) {
      clearInterval(this.lanPollTimer);
      this.lanPollTimer = null;
    }
    if (this.scaleConfig.mode === 'ethernet') {
      this.scaleState.isConnected = false;
      this.notifyScale();
    }
  }

  private handleIncomingRawLine(
    line: string,
    transport: 'RS232' | 'USB' | 'LAN' | 'BT' | 'SIM' = 'RS232',
    latencyMs?: number
  ): void {
    const parsed = parseScaleData(
      line,
      this.scaleConfig.protocol,
      this.scaleConfig.customRegex,
      this.scaleConfig.customWeightIndex || 1
    );

    const hex = Array.from(new TextEncoder().encode(line))
      .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
      .join(' ');

    this.addLog({
      timestamp: Date.now(),
      direction: 'RX',
      transport,
      raw: line,
      hex,
      parsedWeight: parsed.weight,
      isStable: parsed.isStable,
    });

    if (parsed.isValid) {
      const netWeight = Math.max(0, Number((parsed.weight - this.scaleState.tareWeight).toFixed(3)));
      const isZero = netWeight < 0.002;

      if (parsed.isStable && !this.scaleState.isStable && netWeight > 0.02) {
        audioService.beepScaleLock();
      }

      this.scaleState = {
        ...this.scaleState,
        weight: netWeight,
        rawString: line,
        isStable: parsed.isStable,
        isZero,
        isTare: this.scaleState.tareWeight > 0,
        isConnected: true,
        latencyMs,
        lastUpdated: Date.now(),
      };
      this.notifyScale();
    }
  }

  // --- Simulator Engine ---
  private startSimulator(): void {
    if (this.simTimer) clearInterval(this.simTimer);
    this.scaleState.isConnected = true;
    this.scaleState.connectionLabel = 'SİMÜLATÖR';

    this.simTimer = setInterval(() => {
      let currentVal = this.targetWeight;
      let isStable = true;

      if (this.isJitterEnabled && currentVal > 0) {
        if (Math.random() < 0.15) {
          currentVal += (Math.random() - 0.5) * 0.006;
          isStable = false;
        }
      }

      const gross = Math.max(0, currentVal);
      const net = Math.max(0, Number((gross - this.scaleState.tareWeight).toFixed(3)));
      const rawString = generateMockScaleFrame(
        this.scaleConfig.protocol,
        gross,
        isStable,
        this.scaleState.tareWeight > 0
      );

      const hex = Array.from(new TextEncoder().encode(rawString))
        .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
        .join(' ');

      this.addLog({
        timestamp: Date.now(),
        direction: 'RX',
        transport: 'SIM',
        raw: rawString.trim(),
        hex,
        parsedWeight: net,
        isStable,
      });

      this.scaleState = {
        ...this.scaleState,
        weight: net,
        rawString: rawString.trim(),
        isStable,
        isZero: net < 0.002,
        isTare: this.scaleState.tareWeight > 0,
        lastUpdated: Date.now(),
      };
      this.notifyScale();
    }, 700);
  }

  private stopSimulator(): void {
    if (this.simTimer) {
      clearInterval(this.simTimer);
      this.simTimer = null;
    }
  }

  public setSimulatedWeight(kg: number, triggerAudio: boolean = true): void {
    this.targetWeight = Math.max(0, Number(kg.toFixed(3)));
    if (triggerAudio && this.targetWeight > 0) {
      audioService.beepScaleLock();
    }
    const net = Math.max(0, Number((this.targetWeight - this.scaleState.tareWeight).toFixed(3)));
    this.scaleState.weight = net;
    this.scaleState.isZero = net < 0.002;
    this.scaleState.isStable = true;
    this.notifyScale();
  }

  public setTare(): void {
    this.scaleState.tareWeight = this.targetWeight || this.scaleState.weight;
    this.scaleState.weight = 0;
    this.scaleState.isTare = true;
    this.scaleState.isZero = true;
    audioService.clickKey();
    this.notifyScale();
  }

  public clearZero(): void {
    this.targetWeight = 0;
    this.scaleState.tareWeight = 0;
    this.scaleState.weight = 0;
    this.scaleState.isTare = false;
    this.scaleState.isZero = true;
    audioService.clickKey();
    this.notifyScale();
  }

  public toggleJitter(enabled: boolean): void {
    this.isJitterEnabled = enabled;
  }

  // --- ESC/POS Printer & Cash Drawer (Ethernet TCP + Serial/USB + Browser) ---
  public async connectPrinterSerial(baudRate = 9600): Promise<{ success: boolean; error?: string }> {
    if (!this.isWebSerialSupported()) {
      return { success: false, error: 'Tarayıcı Web Serial API desteklemiyor.' };
    }
    try {
      const port = await (navigator as any).serial.requestPort();
      await port.open({ baudRate, dataBits: 8, stopBits: 1, parity: 'none' });
      this.printerSerialPort = port;
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Yazıcı portu açılamadı.' };
    }
  }

  public async sendPrinterBytes(options: {
    config: PrinterConfig;
    receiptText?: string;
    openDrawer?: boolean;
  }): Promise<{ success: boolean; error?: string; latencyMs?: number; bytesSent?: number }> {
    const conn = options.config.connectionType || 'browser_print';

    if (conn === 'ethernet_tcp') {
      const ipAddress = options.config.ipAddress || '192.168.1.100';
      const tcpPort = Number(options.config.tcpPort || 9100);
      this.addLog({
        timestamp: Date.now(),
        direction: 'TX',
        transport: 'LAN',
        raw: `ESC/POS TCP -> ${ipAddress}:${tcpPort}${options.openDrawer ? ' + RJ11 KICK' : ''}`,
        hex: '1B 40 ... 1B 70 00 19 FA',
      });
      const resp = await apiFetch('/api/hardware/printer/send-tcp', {
        method: 'POST',
        body: JSON.stringify({
          ipAddress,
          tcpPort,
          receiptText: options.receiptText,
          openDrawer: options.openDrawer,
        }),
      });
      return await resp.json().catch(() => ({
        success: false,
        error: `Sunucu yanıtı okunamadı (${resp.status})`,
      }));
    }

    if ((conn === 'rs232_serial' || conn === 'usb_serial') && this.printerSerialPort?.writable) {
      const writer = this.printerSerialPort.writable.getWriter();
      try {
        const encoder = new TextEncoder();
        const bytes: number[] = [0x1b, 0x40];
        if (options.receiptText) {
          bytes.push(...Array.from(encoder.encode(options.receiptText + '\n')));
          bytes.push(0x1d, 0x56, 0x42, 0x00);
        }
        if (options.openDrawer) {
          bytes.push(0x1b, 0x70, 0x00, 0x19, 0xfa);
        }
        const buf = new Uint8Array(bytes);
        await writer.write(buf);
        this.addLog({
          timestamp: Date.now(),
          direction: 'TX',
          transport: conn === 'usb_serial' ? 'USB' : 'RS232',
          raw: `ESC/POS ${conn === 'usb_serial' ? 'USB' : 'COM'} (${buf.length} bytes)`,
          hex: Array.from(buf.slice(0, 16))
            .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
            .join(' '),
        });
        return { success: true, bytesSent: buf.length };
      } catch (err: any) {
        return { success: false, error: err?.message || 'Seri/USB yazıcıya yazma hatası.' };
      } finally {
        writer.releaseLock();
      }
    }

    // Fallback browser print
    return { success: true, bytesSent: (options.receiptText || '').length };
  }

  public openCashDrawer(): void {
    this.isDrawerOpen = true;
    audioService.chimeCashDrawer();
    const cfg = storageService.getPrinterConfig();
    const transport =
      cfg.connectionType === 'ethernet_tcp'
        ? 'LAN'
        : cfg.connectionType === 'usb_serial'
        ? 'USB'
        : 'RS232';

    this.addLog({
      timestamp: Date.now(),
      direction: 'TX',
      transport,
      raw: `ESC p 0 25 250 (RJ11 Kick Pulse -> ${
        cfg.connectionType === 'ethernet_tcp'
          ? `${cfg.ipAddress || '192.168.1.100'}:${cfg.tcpPort || 9100}`
          : cfg.serialPort || 'Lokal Port'
      })`,
      hex: '1B 70 00 19 FA',
    });

    if (
      cfg.connectionType === 'ethernet_tcp' ||
      cfg.connectionType === 'rs232_serial' ||
      cfg.connectionType === 'usb_serial'
    ) {
      this.sendPrinterBytes({ config: cfg, openDrawer: true }).catch(() => {});
    }

    setTimeout(() => {
      this.isDrawerOpen = false;
    }, 3000);
  }

  public generateEscPosReceiptText(sale: Sale, config: PrinterConfig): string {
    const width = config.paperWidth === 80 ? 42 : 32;
    const divider = '-'.repeat(width);
    const doubleDivider = '='.repeat(width);

    const padBoth = (str: string) => {
      const spaces = Math.max(0, width - str.length);
      const left = Math.floor(spaces / 2);
      const right = spaces - left;
      return ' '.repeat(left) + str + ' '.repeat(right);
    };

    const padRow = (left: string, right: string) => {
      const space = Math.max(1, width - left.length - right.length);
      return left + ' '.repeat(space) + right;
    };

    const dateStr = new Date(sale.timestamp).toLocaleString('tr-TR', {
      dateStyle: 'short',
      timeStyle: 'short',
    });

    const lines: string[] = [
      padBoth(config.storeName || 'SÜPERMARKET VE MANAV'),
      padBoth(config.storeAddress || 'Merkez Mah. Atatürk Cad. No:12'),
      padBoth(`TEL: ${config.phone || '0212 555 0101'}`),
      padBoth(`VKN: ${config.taxNumber || '1234567890'}`),
      doubleDivider,
      padRow(`Fiş No: ${sale.receiptNo}`, `Tarih: ${dateStr}`),
      padRow(`Kasiyer: ${sale.cashier}`, `Durum: ${sale.status.toUpperCase()}`),
      divider,
      padRow('ÜRÜN / MİKTAR', 'TUTAR (TL)'),
      divider,
    ];

    for (const item of sale.items) {
      const qtyStr =
        item.unit === 'kg'
          ? `${item.quantity.toFixed(3)} kg x ${item.unitPrice.toFixed(2)} ₺`
          : `${item.quantity} ${item.unit} x ${item.unitPrice.toFixed(2)} ₺`;

      lines.push(item.name.toUpperCase().slice(0, width));
      lines.push(padRow(` ${qtyStr}`, `${item.total.toFixed(2)} ₺`));
      if (item.discountPercent > 0) {
        lines.push(padRow(`  İndirim (%${item.discountPercent})`, `-%${item.discountPercent}`));
      }
    }

    lines.push(divider);
    lines.push(padRow('ARA TOPLAM:', `${sale.subtotal.toFixed(2)} ₺`));

    if (sale.discountTotal > 0) {
      lines.push(padRow('TOPLAM İNDİRİM:', `-${sale.discountTotal.toFixed(2)} ₺`));
    }

    if (config.printVatDetails && sale.vatBreakdown.length > 0) {
      lines.push(divider);
      lines.push(padBoth('KDV DETAYLARI'));
      for (const vat of sale.vatBreakdown) {
        lines.push(
          padRow(`  KDV %${vat.rate} (Matrah: ${vat.base.toFixed(2)}₺)`, `${vat.tax.toFixed(2)} ₺`)
        );
      }
      lines.push(padRow('TOPLAM KDV:', `${sale.vatTotal.toFixed(2)} ₺`));
    }

    lines.push(doubleDivider);
    lines.push(padRow('GENEL TOPLAM:', `${sale.grandTotal.toFixed(2)} ₺`));
    lines.push(doubleDivider);

    lines.push(padBoth('ÖDEME DETAYI'));
    for (const tender of sale.tendered) {
      const methodLabel =
        tender.method === 'cash' ? 'NAKİT' : tender.method === 'card' ? 'KREDİ KARTI' : 'CARİ HESAP';
      lines.push(padRow(`  ${methodLabel}:`, `${tender.amount.toFixed(2)} ₺`));
    }

    if (sale.cashTendered && sale.cashTendered > 0) {
      lines.push(padRow('  Alınan Nakit:', `${sale.cashTendered.toFixed(2)} ₺`));
      lines.push(padRow('  Para Üstü:', `${sale.changeDue.toFixed(2)} ₺`));
    }

    lines.push(divider);
    lines.push(padBoth(config.footerMessage || 'BİZİ TERCİH ETTİĞİNİZ İÇİN TEŞEKKÜRLER!'));
    lines.push(padBoth('MALİ DEĞERİ YOKTUR / BİLGİ FİŞİ'));
    lines.push('\n\n\n');

    return lines.join('\n');
  }

  public attachHotplugWatchers(
    onChange: (eventType: 'serial' | 'usb', action: 'connect' | 'disconnect') => void
  ): () => void {
    if (typeof navigator === 'undefined') return () => {};
    const serial = (navigator as any).serial;
    const usb = (navigator as any).usb;

    const onSerialConnect = () => onChange('serial', 'connect');
    const onSerialDisconnect = () => onChange('serial', 'disconnect');
    const onUsbConnect = () => onChange('usb', 'connect');
    const onUsbDisconnect = () => onChange('usb', 'disconnect');

    try {
      serial?.addEventListener?.('connect', onSerialConnect);
      serial?.addEventListener?.('disconnect', onSerialDisconnect);
    } catch {
      // ignore unsupported browser event target
    }
    try {
      usb?.addEventListener?.('connect', onUsbConnect);
      usb?.addEventListener?.('disconnect', onUsbDisconnect);
    } catch {
      // ignore
    }

    return () => {
      try {
        serial?.removeEventListener?.('connect', onSerialConnect);
        serial?.removeEventListener?.('disconnect', onSerialDisconnect);
      } catch {
        // ignore
      }
      try {
        usb?.removeEventListener?.('connect', onUsbConnect);
        usb?.removeEventListener?.('disconnect', onUsbDisconnect);
      } catch {
        // ignore
      }
    };
  }
}

export const hardwareManager = new HardwareManager();
