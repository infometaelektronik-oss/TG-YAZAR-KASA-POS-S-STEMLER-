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
  | 'TEM'
  | 'DIKOMSAN'
  | 'DESIS'
  | 'METTLER_TOLEDO'
  | 'AVERY_BERKEL'
  | 'CUSTOM';

export type ScaleMode = 'simulator' | 'real_serial' | 'usb_serial' | 'ethernet';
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
  setupAnswers: Record<string, string | boolean | string[]>;
}

export interface DesktopPlatformInfo {
  isDesktop: boolean;
  platform: string;
  arch: string;
  appVersion: string;
  electronVersion?: string;
}

declare global {
  interface Window {
    tgDesktop?: {
      isDesktop: boolean;
      platform: string;
      arch: string;
      appVersion: string;
      restartApp: () => Promise<{ ok: boolean }>;
      getPlatformInfo: () => Promise<DesktopPlatformInfo>;
    };
  }
}

