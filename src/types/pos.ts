export type UnitType = 'kg' | 'g' | 'piece' | 'pack' | 'box' | 'liter' | 'm' | 'm2' | 'set';
export type AppTheme = 'dark' | 'light' | 'navy';
export type UserRole = 'admin' | 'branch_manager' | 'cashier' | 'warehouse' | 'accounting';

export interface Product {
  id: string;
  businessId?: string;
  barcode: string;
  pluCode?: string; // 2-5 digits for fruits, veggies, nuts, deli, butcher
  name: string;
  brand?: string;
  model?: string;
  manufacturerCode?: string;
  category: string;
  sectorKey?: string;
  unit: UnitType;
  price: number; // Sale price per unit
  costPrice: number; // Cost for margin calculation
  vatRate: 1 | 10 | 20; // Standard Turkish retail VAT rates
  stock: number;
  minStockAlert: number;
  expiryDate?: string; // ISO date string YYYY-MM-DD
  isWeighable: boolean; // True for scale products (fruits, vegetables, bulk nuts, deli, butcher)
  favorite?: boolean;
  color?: string;
  emoji?: string;
  image?: string;
  attributes?: Record<string, string>;
  hasSerialImei?: boolean;
  hasLotTracking?: boolean;
  unitConversions?: { packSize?: number; boxSize?: number; packBarcode?: string; boxBarcode?: string };
  updatedAt?: number;
  confidenceScore?: number;
  productSource?: 'stock_card' | 'scraped' | 'manual';
  priorityRank?: number;
  scrapedPrice?: number | null;
  scrapedCostPrice?: number | null;
  scrapedSourceName?: string | null;
  scrapedSourceCount?: number;
  scrapedLastCheckedAt?: number | null;
}

export interface CartItem {
  id: string;
  productId: string;
  barcode: string;
  pluCode?: string;
  serialOrImei?: string;
  variantLabel?: string;
  name: string;
  unit: UnitType;
  unitPrice: number;
  quantity: number;
  vatRate: 1 | 10 | 20;
  discountPercent: number; // 0-100
  total: number;
  isWeighed?: boolean;
  notes?: string;
}

export interface Cart {
  id: string;
  name: string;
  items: CartItem[];
  createdAt: number;
  heldAt?: number;
  customerNote?: string;
}

export type PaymentMethod = 'cash' | 'card' | 'credit' | 'split';

export interface PaymentTender {
  method: 'cash' | 'card' | 'credit';
  amount: number;
  reference?: string;
}

export interface Sale {
  id: string;
  businessId?: string;
  branchId?: string;
  receiptNo: string;
  timestamp: number;
  items: CartItem[];
  subtotal: number;
  vatTotal: number;
  vatBreakdown: {
    rate: number;
    base: number;
    tax: number;
  }[];
  discountTotal: number;
  grandTotal: number;
  tendered: PaymentTender[];
  cashTendered?: number;
  changeDue: number;
  cashier: string;
  customerId?: string;
  status: 'completed' | 'refunded' | 'void';
  syncStatus?: 'synced' | 'pending_offline' | 'conflict';
}

export type ScaleProtocol =
  | 'CAS'
  | 'ACLAS'
  | 'DIGI'
  | 'BIZERBA'
  | 'DIBAL'
  | 'ISHIDA'
  | 'RONGTA'
  | 'METTLER_TOLEDO'
  | 'AVERY_BERKEL'
  | 'DIKOMSAN'
  | 'TEM'
  | 'DESIS'
  | 'BAYKON'
  | 'ESIT'
  | 'EPELSA'
  | 'MARQUES'
  | 'T_SCALE'
  | 'JADEVER'
  | 'OHAUS'
  | 'SARTORIUS'
  | 'KERN'
  | 'DATALOGIC'
  | 'HONEYWELL'
  | 'ZEBRA_SCALE'
  | 'CUSTOM';

export type ScaleMode = 'simulator' | 'real_serial' | 'usb_serial' | 'ethernet' | 'bluetooth';
export type ScaleTransportType =
  | 'ethernet_tcp'
  | 'usb_serial'
  | 'rs232_serial'
  | 'bluetooth_spp'
  | 'bluetooth_ble';
export type PrinterConnectionType = 'browser_print' | 'ethernet_tcp' | 'usb_serial' | 'rs232_serial';

export interface ScaleConfig {
  port: string;
  baudRate: number;
  dataBits: 7 | 8;
  stopBits: 1 | 2;
  parity: 'none' | 'even' | 'odd';
  flowControl?: 'none' | 'hardware';
  protocol: ScaleProtocol;
  customRegex?: string;
  customWeightIndex?: number;
  unit: 'kg' | 'g';
  autoTareThreshold: number;
  mode: ScaleMode;
  ipAddress?: string;
  tcpPort?: number;
  pollIntervalMs?: number;
  pollCommand?: string;
  usbVendorId?: string;
  bluetoothDeviceName?: string;
  bluetoothDeviceId?: string;
}

export interface ScaleProgrammingSettings {
  barcodeFormat: 'EAN13_27' | 'EAN13_28' | 'EAN13_29' | 'EAN13_20' | 'CUSTOM';
  departmentCode: string;
  currencySymbol: 'TL' | 'TRY' | 'USD' | 'EUR';
  priceDecimals: 2 | 3;
  weightDecimals: 2 | 3;
  defaultTareGrams: number;
  defaultShelfLifeDays: number;
  labelFormatId: number;
  headerLine1: string;
  headerLine2: string;
  footerMessage: string;
  autoPrintLabel: boolean;
  autoZeroOnPowerOn: boolean;
  beepOnKey: boolean;
  autoPriceSync: boolean;
  hotkeyPresetCount: number;
  dateDisplayFormat: 'DD.MM.YYYY' | 'YYYY-MM-DD' | 'DD/MM/YY';
}

export interface ScaleProfileRecord {
  id: string;
  businessId: string;
  name: string;
  brand: string;
  model: string;
  connectionType: ScaleTransportType;
  ipAddress: string;
  tcpPort: number;
  serialPort: string;
  baudRate: number;
  bluetoothAddress: string;
  protocol: ScaleProtocol | string;
  isActive: boolean;
  settings: ScaleProgrammingSettings;
  programmedItemsCount: number;
  lastSyncedAt?: number | null;
  lastStatus?: string | null;
  lastError?: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface ScaleHotkeyAssignment {
  keyNumber: number;
  productId: string;
  pluCode: string;
  productName?: string;
  unitPrice?: number;
  labelOverride?: string;
}

export interface ScaleState {
  weight: number; // in kg
  rawString: string;
  isStable: boolean;
  isZero: boolean;
  isTare: boolean;
  tareWeight: number;
  isConnected: boolean;
  lastUpdated: number;
  unit: 'kg' | 'g';
  connectionLabel?: string;
  latencyMs?: number;
}

export interface PrinterConfig {
  paperWidth: 58 | 80;
  storeName: string;
  storeAddress: string;
  taxNumber: string;
  phone: string;
  headerMessage: string;
  footerMessage: string;
  autoPrintOnSale: boolean;
  openDrawerOnSale: boolean;
  printVatDetails: boolean;
  connectionType?: PrinterConnectionType;
  ipAddress?: string;
  tcpPort?: number;
  serialPort?: string;
  baudRate?: number;
  usbDeviceName?: string;
}

export interface OkcConfig {
  enabled: boolean;
  modelId?: string;
  brand: string;
  model: string;
  protocol: string;
  connectionType: 'ethernet_tcp' | 'rs232_serial' | 'usb_serial' | 'bluetooth_spp';
  ipAddress: string;
  tcpPort: number;
  serialPort: string;
  baudRate: number;
  autoSendAmountOnSale: boolean;
  installedDriver?: string;
}

export interface InstalledHardwareDevice {
  id: string;
  businessId: string;
  deviceId: string;
  category: 'okc_pos' | 'scale' | 'printer' | 'scanner' | 'drawer' | 'vfd' | 'kds' | 'rfid_msr';
  brand: string;
  model: string;
  protocol: string;
  connectionType: string;
  portOrAddress: string;
  tcpPort?: number | null;
  baudRate?: number | null;
  usbVid?: string | null;
  usbPid?: string | null;
  driverPackage: string;
  driverVersion: string;
  detectionSource: 'auto_scan' | 'browser_usb' | 'browser_serial' | 'lan_probe' | 'catalog_profile';
  connectionStatus: 'live_verified' | 'driver_ready' | 'offline';
  isDefault: boolean;
  installedAt: number;
  updatedAt: number;
}

export interface ZReport {
  id: string;
  reportNumber: number;
  startTime: number;
  endTime: number;
  totalSalesCount: number;
  grossSales: number;
  discountTotal: number;
  netSales: number;
  vatBreakdown: {
    rate: number;
    base: number;
    tax: number;
  }[];
  cashTotal: number;
  cardTotal: number;
  creditTotal: number;
  cancelledCount: number;
  cancelledTotal: number;
  cashInDrawerExpected: number;
  cashInDrawerCounted?: number;
  discrepancy?: number;
  startingFloat?: number;
  cashInTotal?: number;
  cashOutTotal?: number;
  cashier: string;
  createdAt: number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address?: string;
  balance: number; // Positive = owes money, negative = deposit
  creditLimit: number;
  loyaltyPoints?: number;
  notes?: string;
}

export interface CashMovement {
  id: string;
  type: 'cash_in' | 'cash_out';
  amount: number;
  reason: string;
  cashier: string;
  timestamp: number;
}

export interface AuthUser {
  id: string;
  businessId: string;
  tenantId?: string;
  licenseId?: string | null;
  username: string;
  fullName: string;
  role: UserRole;
  branchId?: string;
  mfaEnabled?: boolean;
  permissions: {
    canDiscountMax: number;
    canEditPrice: boolean;
    canApproveRefundVoid: boolean;
    canManageUsers: boolean;
    canManageBackups: boolean;
    canRunScraper: boolean;
    canAccessSettings: boolean;
  };
}

export interface LicenseStatusSummary {
  licensed: boolean;
  requiresRegistration: boolean;
  status: 'available' | 'active' | 'suspended' | 'revoked' | 'unregistered';
  licenseId?: string;
  keyHint?: string;
  plan?: 'ENTERPRISE_22' | 'PRO' | 'STANDARD' | 'PRO_SINGLE' | 'PRO_MULTI';
  boundUsername?: string | null;
  boundBusinessId?: string | null;
  activatedAt?: number | null;
  expiresAt?: number | null;
  lastVerifiedAt?: number | null;
  availablePoolCount?: number;
  activeLicensesCount?: number;
}

export interface BusinessProfileState {
  businessId: string;
  businessName: string;
  taxNumber?: string;
  phone?: string;
  address?: string;
  primarySector: string;
  secondarySectors: string[];
  hybridMode: boolean;
  isSetupComplete: boolean;
  theme: AppTheme;
  enabledModules: string[];
  menuOrder: string[];
  hiddenMenus: string[];
  setupAnswers: Record<string, any>;
  featureFlags?: Record<string, boolean>;
}

export interface DesktopDisplayInfo {
  id: number;
  label: string;
  isPrimary: boolean;
  isMainWindowDisplay: boolean;
  isCustomerWindowDisplay: boolean;
  bounds: { x: number; y: number; width: number; height: number };
  scaleFactor: number;
}

export interface DesktopCustomerDisplayStatus {
  isDesktop: boolean;
  autoOpen: boolean;
  preferredDisplayId: number | null;
  active: boolean;
  activeDisplayId: number | null;
  secondaryCount: number;
  displays: DesktopDisplayInfo[];
}

export interface DesktopPlatformInfo {
  isDesktop: boolean;
  isDesktopApp?: boolean;
  platform: string;
  arch: string;
  appVersion: string;
  version?: string;
  electronVersion?: string;
  dataDir?: string;
  logsDir?: string;
  port?: number;
}

export interface DesktopAutoUpdateEvent {
  phase: 'checking' | 'available' | 'up_to_date' | 'downloading' | 'downloaded' | 'error';
  version?: string;
  currentVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  percent?: number;
  message?: string;
  detail?: string;
  timestamp?: number;
}

declare global {
  interface Window {
    tgDesktop?: {
      isDesktop: boolean;
      isDesktopApp?: boolean;
      platform: string;
      arch: string;
      appVersion: string;
      restartApp: () => Promise<{ ok: boolean }>;
      relaunch?: () => Promise<void>;
      retryBoot?: () => Promise<{ ok: boolean; error?: string }>;
      openDataDir?: () => Promise<{ ok: boolean; path: string }>;
      openLogsDir?: () => Promise<{ ok: boolean; path: string }>;
      launchStagedInstaller?: (stagedFilePath: string) => Promise<{ ok: boolean; error?: string }>;
      updaterCheck?: () => Promise<{ ok: boolean; version?: string; phase?: string; message?: string; error?: string }>;
      updaterDownload?: () => Promise<{ ok: boolean; error?: string }>;
      updaterInstall?: () => Promise<{ ok: boolean; error?: string }>;
      onAutoUpdateEvent?: (callback: (payload: DesktopAutoUpdateEvent) => void) => () => void;
      getPlatformInfo: () => Promise<DesktopPlatformInfo>;
      getInfo?: () => Promise<DesktopPlatformInfo>;
      getCustomerDisplayStatus?: () => Promise<DesktopCustomerDisplayStatus>;
      openCustomerDisplay?: (opts?: { displayId?: number | null; forceIfSingle?: boolean }) => Promise<{
        ok: boolean;
        reason?: string;
        activeDisplayId?: number | null;
        displayCount?: number;
      }>;
      closeCustomerDisplay?: () => Promise<{ ok: boolean }>;
      setCustomerDisplayConfig?: (cfg: { autoOpen?: boolean; preferredDisplayId?: number | null }) => Promise<DesktopCustomerDisplayStatus>;
      syncCustomerDisplay?: (payload: any) => void;
      onCustomerDisplayUpdate?: (callback: (payload: any) => void) => () => void;
    };
  }
}

