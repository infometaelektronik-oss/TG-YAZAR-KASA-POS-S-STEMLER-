import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  AuthUser,
  BusinessProfileState,
  Product,
  AppTheme,
  UserRole,
} from '../../types/pos';
import {
  SYSTEM_MODULES_21,
  SECTOR_DEFINITIONS,
  SECTOR_FEATURE_TOGGLES,
  filterProductsForSectors,
  getDefaultFeatureFlagsForSector,
  getSectorDefinition,
  getCombinedCategoriesForSectors,
  generateValidEan13,
} from '../../shared/sectorRegistry';
import { getSectorTheme } from '../../shared/sectorThemes';
import { getSectorUxProfile } from '../../shared/sectorUxProfiles';
import {
  apiJson,
  getAuthToken,
  getSecurityOverview,
  setupMfa,
  enableMfa,
  disableMfa,
  logoutAllDevices,
  createEncryptedBackup,
  verifyAuditChain,
  exportKvkkCustomer,
  anonymizeKvkkCustomer,
} from '../../services/apiClient';
import { storageService } from '../../services/storageService';
import { restartPosApplication } from '../../services/appRecoveryService';
import { assistantEventBus } from '../../services/assistantEventBus';
import { HardwareScreen } from '../hardware/HardwareScreen';
import { SmartScraperWorkspace } from '../scraper/SmartScraperWorkspace';
import { UpdateCenterPanel } from './UpdateCenterPanel';
import { PosNavKey } from '../layout/PosSidebar';
import {
  loadLastCustomerDisplayState,
  publishCustomerDisplayState,
} from '../pos/CustomerDisplayScreen';
import { AppLang, translate } from '../../shared/i18n';
import {
  Bot,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Database,
  Shield,
  Users,
  Warehouse,
  Truck,
  Tag,
  FileCheck2,
  GitBranch,
  WifiOff,
  Wallet,
  ScrollText,
  Bell,
  Barcode,
  BarChart3,
  Globe,
  Webhook,
  Sliders,
  Lock,
  LogIn,
  RefreshCw,
  ArrowUp,
  ArrowDown,
  Send,
  ShieldAlert,
  RotateCcw,
  Plus,
  Volume2,
  MessageCircle,
  ShoppingCart,
  Sparkles,
  Search,
  ChevronDown,
  ChevronRight,
  X,
} from 'lucide-react';

interface BusinessSettingsHubProps {
  initialModule?: string;
  businessProfile: BusinessProfileState;
  products: Product[];
  currentUser: AuthUser | null;
  onProfileUpdated: (next: BusinessProfileState) => void;
  onProductsRefresh: () => Promise<void>;
  onOpenWizard: () => void;
  onNavigatePos: (nav: PosNavKey) => void;
  onOpenLoginModal: () => void;
  onOfflineSynced: () => void;
  onReplaySplash?: () => void;
  onUserUpdated?: (user: AuthUser) => void;
  onSessionInvalidated?: () => void;
  easyMode?: boolean;
  onToggleEasyMode?: (val: boolean) => void;
  lang?: AppLang;
  onChangeLang?: (lang: AppLang) => void;
}

const SIDEBAR_LABELS: Record<string, string> = {
  pos: 'Satış Ekranı',
  add_product: 'Ürün Ekle',
  product_list: 'Ürün Listesi',
  sales_report: 'Satış Raporu',
  revenue_report: 'Ciro Raporu',
  z_report: 'Z Raporu',
  print_label: 'Etiket Yaz',
  smart_scraper: 'Smart Scraper',
  business_ops: 'AI & Yönetim',
  settings: 'Ayarlar',
};

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin (Tam Yetki)',
  branch_manager: 'Şube Müdürü',
  cashier: 'Kasiyer',
  warehouse: 'Depo Sorumlusu',
  accounting: 'Muhasebe / Finans',
};

const formatTR = (n: number) => Number(n || 0).toFixed(2).replace('.', ',');

interface SettingsGroupDef {
  id: string;
  label: string;
  moduleIds: string[];
}

const SETTINGS_GROUPS: SettingsGroupDef[] = [
  {
    id: 'grp_business',
    label: 'İşletme & Sistem',
    moduleIds: ['mod_general', 'mod_branches', 'mod_offline', 'mod_integrations'],
  },
  {
    id: 'grp_hardware',
    label: 'Kasa, Ödeme & Donanım',
    moduleIds: ['mod_payment', 'mod_scale', 'mod_printer', 'mod_barcode'],
  },
  {
    id: 'grp_inventory_finance',
    label: 'Stok, Tedarik & Finans',
    moduleIds: ['mod_inventory', 'mod_suppliers', 'mod_finance', 'mod_einvoice', 'mod_reports'],
  },
  {
    id: 'grp_growth_ai',
    label: 'Müşteri, Kampanya & AI',
    moduleIds: ['mod_customers', 'mod_campaigns', 'mod_scraper', 'mod_ai_assistant'],
  },
  {
    id: 'grp_security_audit',
    label: 'Güvenlik, Yedek & Denetim',
    moduleIds: ['mod_security', 'mod_database', 'mod_audit', 'mod_notifications'],
  },
];

export const BusinessSettingsHub: React.FC<BusinessSettingsHubProps> = ({
  initialModule = 'mod_general',
  businessProfile,
  products: externalProducts,
  currentUser,
  onProfileUpdated,
  onProductsRefresh,
  onOpenWizard,
  onNavigatePos,
  onOpenLoginModal,
  onOfflineSynced,
  onReplaySplash,
  onUserUpdated,
  onSessionInvalidated,
  easyMode = false,
  onToggleEasyMode,
  lang = 'tr',
  onChangeLang,
}) => {
  const products = useMemo(
    () =>
      filterProductsForSectors(
        externalProducts,
        businessProfile.primarySector,
        businessProfile.secondarySectors,
        businessProfile.hybridMode
      ),
    [
      externalProducts,
      businessProfile.primarySector,
      businessProfile.secondarySectors,
      businessProfile.hybridMode,
    ]
  );
  const [activeModule, setActiveModule] = useState<string>(initialModule);
  const [settingsSearch, setSettingsSearch] = useState<string>('');
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const g of SETTINGS_GROUPS) {
      initial[g.id] = g.moduleIds.includes(initialModule) || g.id === 'grp_business' || g.id === 'grp_hardware';
    }
    return initial;
  });
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);

  const showStatus = useCallback((text: string, type: 'ok' | 'err' = 'ok') => {
    setStatusMsg({ text, type });
    setTimeout(() => setStatusMsg((p) => (p?.text === text ? null : p)), 3200);
  }, []);

  useEffect(() => {
    setActiveModule(initialModule);
    const parentGrp = SETTINGS_GROUPS.find((g) => g.moduleIds.includes(initialModule));
    if (parentGrp) {
      setOpenGroups((prev) => ({ ...prev, [parentGrp.id]: true }));
    }
  }, [initialModule]);

  const activeModuleMeta = useMemo(
    () => SYSTEM_MODULES_21.find((m) => m.id === activeModule) || SYSTEM_MODULES_21[0],
    [activeModule]
  );

  const activeGroupMeta = useMemo(
    () => SETTINGS_GROUPS.find((g) => g.moduleIds.includes(activeModule)) || SETTINGS_GROUPS[0],
    [activeModule]
  );

  const primarySectorDef = useMemo(
    () => getSectorDefinition(businessProfile.primarySector),
    [businessProfile.primarySector]
  );

  const sectorTheme = useMemo(
    () => getSectorTheme(businessProfile.primarySector),
    [businessProfile.primarySector]
  );

  const sectorUx = useMemo(
    () => getSectorUxProfile(businessProfile.primarySector),
    [businessProfile.primarySector]
  );

  const moduleMap = useMemo(() => {
    const map = new Map<string, (typeof SYSTEM_MODULES_21)[number]>();
    for (const m of SYSTEM_MODULES_21) map.set(m.id, m);
    return map;
  }, []);

  const filteredSettingsGroups = useMemo(() => {
    const q = settingsSearch.trim().toLowerCase();
    return SETTINGS_GROUPS.map((grp) => {
      const modules = grp.moduleIds
        .map((id) => moduleMap.get(id))
        .filter((m): m is (typeof SYSTEM_MODULES_21)[number] => Boolean(m))
        .filter((m) => {
          if (!q) return true;
          return (
            m.title.toLowerCase().includes(q) ||
            m.shortLabel.toLowerCase().includes(q) ||
            m.description.toLowerCase().includes(q) ||
            grp.label.toLowerCase().includes(q)
          );
        });
      return { ...grp, modules };
    }).filter((grp) => grp.modules.length > 0);
  }, [moduleMap, settingsSearch]);

  const isAuthenticated = Boolean(getAuthToken() && currentUser);

  // Module 1: General & Profile State
  const [bizForm, setBizForm] = useState({
    businessName: businessProfile.businessName,
    taxNumber: businessProfile.taxNumber || '',
    phone: businessProfile.phone || '',
    address: businessProfile.address || '',
    theme: businessProfile.theme,
    menuOrder: businessProfile.menuOrder,
    hiddenMenus: businessProfile.hiddenMenus,
    enabledModules: businessProfile.enabledModules,
    featureFlags:
      businessProfile.featureFlags && Object.keys(businessProfile.featureFlags).length > 0
        ? businessProfile.featureFlags
        : getDefaultFeatureFlagsForSector(businessProfile.primarySector),
  });

  useEffect(() => {
    setBizForm({
      businessName: businessProfile.businessName,
      taxNumber: businessProfile.taxNumber || '',
      phone: businessProfile.phone || '',
      address: businessProfile.address || '',
      theme: businessProfile.theme,
      menuOrder: businessProfile.menuOrder,
      hiddenMenus: businessProfile.hiddenMenus,
      enabledModules: businessProfile.enabledModules,
      featureFlags:
        businessProfile.featureFlags && Object.keys(businessProfile.featureFlags).length > 0
          ? businessProfile.featureFlags
          : getDefaultFeatureFlagsForSector(businessProfile.primarySector),
    });
  }, [businessProfile]);

  const handleSaveGeneralProfile = async () => {
    try {
      const updated = await apiJson<BusinessProfileState>('/api/business/profile', {
        method: 'PUT',
        body: JSON.stringify(bizForm),
      });
      const voiceEnabled = updated.featureFlags?.criticalStockVoice !== false;
      setCriticalStockVoiceEnabled(voiceEnabled);
      assistantEventBus.updatePrefs({ criticalStockVoiceEnabled: voiceEnabled });
      onProfileUpdated(updated);
      // Immediately reflect updated business name on live customer display
      const prevDisplay = loadLastCustomerDisplayState();
      publishCustomerDisplayState({
        businessName: updated.businessName || 'TG POS İşletmem',
        receiptNo: prevDisplay?.receiptNo || '',
        customerName: prevDisplay?.customerName,
        items: prevDisplay?.items || [],
        subtotal: prevDisplay?.subtotal || 0,
        discountTotal: prevDisplay?.discountTotal || 0,
        grandTotal: prevDisplay?.grandTotal || 0,
        lastScannedName: prevDisplay?.lastScannedName,
        lastScannedPrice: prevDisplay?.lastScannedPrice,
        status: prevDisplay?.status || 'idle',
        paidAmount: prevDisplay?.paidAmount,
        changeDue: prevDisplay?.changeDue,
        updatedAt: Date.now(),
      });
      showStatus('İşletme profili, tema ve menü düzeni kaydedildi.');
    } catch (err: any) {
      showStatus(err?.message || 'Profil kaydedilemedi.', 'err');
    }
  };

  const moveMenuOrder = (key: string, dir: -1 | 1) => {
    const arr = [...bizForm.menuOrder];
    const idx = arr.indexOf(key);
    if (idx < 0) return;
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= arr.length) return;
    const [item] = arr.splice(idx, 1);
    arr.splice(nextIdx, 0, item);
    setBizForm((p) => ({ ...p, menuOrder: arr }));
  };

  const toggleHiddenMenu = (key: string) => {
    if (key === 'pos' || key === 'settings') return;
    setBizForm((p) => {
      const exists = p.hiddenMenus.includes(key);
      return {
        ...p,
        hiddenMenus: exists ? p.hiddenMenus.filter((m) => m !== key) : [...p.hiddenMenus, key],
      };
    });
  };

  // Module 4: Barcode Tools
  const [barcodeInput, setBarcodeInput] = useState('8690504011231');
  const [barcodeResult, setBarcodeResult] = useState<any>(null);

  const handleValidateBarcode = async () => {
    try {
      const res = await apiJson('/api/scraper/barcodes/validate', {
        method: 'POST',
        body: JSON.stringify({ barcode: barcodeInput }),
      });
      setBarcodeResult(res);
    } catch (err: any) {
      showStatus(err?.message || 'Barkod doğrulanamadı', 'err');
    }
  };

  // Module 5 & 19: Shifts & Cash Movements
  const [shifts, setShifts] = useState<any[]>([]);
  const [cashMovements, setCashMovements] = useState<any[]>([]);
  const [openingFloatInput, setOpeningFloatInput] = useState('1000');
  const [closingCountedInput, setClosingCountedInput] = useState('1000');
  const [cashMovForm, setCashMovForm] = useState({ type: 'cash_in' as 'cash_in' | 'cash_out', amount: '', reason: '' });

  // Module 6: Warehouses
  const [warehouseData, setWarehouseData] = useState<{ warehouses: any[]; stocks: any[]; movements: any[] }>({
    warehouses: [],
    stocks: [],
    movements: [],
  });
  const [newWarehouse, setNewWarehouse] = useState({ name: '', code: '' });
  const [transferForm, setTransferForm] = useState({
    fromWarehouseId: 'wh-main',
    toWarehouseId: '',
    productId: products[0]?.id || '',
    quantity: '1',
    note: '',
  });
  const [adjustForm, setAdjustForm] = useState({
    productId: products[0]?.id || '',
    type: 'count_adjust' as 'count_adjust' | 'waste',
    quantityDelta: '1',
    note: 'Fiziki sayım düzeltmesi',
  });

  // Module 8: BI
  const [biData, setBiData] = useState<any>(null);

  // Module 9: Users & Roles
  const [usersData, setUsersData] = useState<{ users: any[]; roles: any[] }>({ users: [], roles: [] });
  const [newUserForm, setNewUserForm] = useState({
    username: '',
    fullName: '',
    role: 'cashier' as UserRole,
    password: '',
  });

  // Module 10: Backups
  const [backups, setBackups] = useState<any[]>([]);
  const [verifyBackupInfo, setVerifyBackupInfo] = useState<Record<string, any>>({});
  const [confirmRestoreFile, setConfirmRestoreFile] = useState<string | null>(null);

  // Module 11: Webhooks
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [webhookForm, setWebhookForm] = useState({ name: '', targetUrl: '', eventType: 'sale.completed' });

  // Module 12: Customers
  const [customers, setCustomers] = useState<any[]>([]);
  const [customerForm, setCustomerForm] = useState({ name: '', phone: '', address: '', creditLimit: '2500' });
  const [paymentDraft, setPaymentDraft] = useState<{ customerId: string; amount: string; note: string } | null>(null);

  // Module 13: Suppliers & Purchase Orders
  const [supplierData, setSupplierData] = useState<{ suppliers: any[]; purchaseOrders: any[] }>({
    suppliers: [],
    purchaseOrders: [],
  });
  const [supplierForm, setSupplierForm] = useState({ name: '', contactName: '', phone: '', taxNumber: '' });
  const [poForm, setPoForm] = useState({
    supplierId: '',
    productId: products[0]?.id || '',
    quantity: '10',
    unitCost: '20',
    notes: '',
  });

  // Module 14: Campaigns
  const [campaigns, setCampaigns] = useState<any[]>([]);
  const [campaignForm, setCampaignForm] = useState({
    name: '',
    campaignType: 'category_discount' as 'percent_discount' | 'buy_x_pay_y' | 'category_discount' | 'fixed_bundle',
    targetCategory: 'KARMA',
    discountPercent: '10',
    minMarginPercent: '10',
  });

  // Module 15: E-Invoice Queue
  const [einvoices, setEinvoices] = useState<any[]>([]);
  const [einvoiceForm, setEinvoiceForm] = useState({
    docType: 'e_arsiv' as 'e_fatura' | 'e_arsiv',
    recipientTitle: '',
    recipientVkn: '',
    grandTotal: '100',
  });

  // Module 16: Branches
  const [branches, setBranches] = useState<any[]>([]);
  const [branchForm, setBranchForm] = useState({ name: '', code: '', address: '' });

  // Module 17: Offline Sync
  const [syncLogs, setSyncLogs] = useState<any[]>([]);
  const [pendingOffline, setPendingOffline] = useState(() => storageService.getPendingOfflineSales());

  // Module 18: AI Assistant
  const [aiQuestion, setAiQuestion] = useState('Kritik stoktaki ürünler ve sipariş önerileri nelerdir?');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResponse, setAiResponse] = useState<any>(null);

  // Module 20 & 21: Audit & Notifications
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [auditVerifyResult, setAuditVerifyResult] = useState<{
    intact: boolean;
    checkedCount: number;
    brokenEntryId?: string;
  } | null>(null);
  const [notifications, setNotifications] = useState<any[]>([]);

  // Security, MFA & KVKK State
  const [securityOverview, setSecurityOverview] = useState<any>(null);
  const [mfaDraft, setMfaDraft] = useState<{ secret: string; otpAuthUri: string } | null>(null);
  const [mfaCodeInput, setMfaCodeInput] = useState('');
  const [mfaDisablePassword, setMfaDisablePassword] = useState('');
  const [mfaDisableCode, setMfaDisableCode] = useState('');
  const [kvkkExportData, setKvkkExportData] = useState<any>(null);
  const [confirmAnonCustomerId, setConfirmAnonCustomerId] = useState<string | null>(null);

  // Extended Features State (SQLite-backed Support Session, Voice Alert Toggle, Auto PO, Smart Pricing, Online Orders, Opt-in WhatsApp)
  const [remoteSupportSession, setRemoteSupportSession] = useState<{
    id: string;
    session_code: string;
    scope: string;
    expires_at: number;
  } | null>(null);
  const [supportScope, setSupportScope] = useState<'read_diagnostics' | 'full_assisted'>('read_diagnostics');
  const [controlServerUrl, setControlServerUrl] = useState('');
  const [latestSupportNotice, setLatestSupportNotice] = useState<{
    message: string;
    issuedBy: string;
    createdAt: number;
  } | null>(null);
  const [criticalStockVoiceEnabled, setCriticalStockVoiceEnabled] = useState<boolean>(
    () => assistantEventBus.getSnapshot().prefs.criticalStockVoiceEnabled
  );
  const [poSuggestions, setPoSuggestions] = useState<any[]>([]);
  const [priceSuggestions, setPriceSuggestions] = useState<any[]>([]);
  const [onlineOrders, setOnlineOrders] = useState<any[]>([]);
  const [orderSimForm, setOrderSimForm] = useState({
    platform: 'yemeksepeti' as 'yemeksepeti' | 'trendyol' | 'getir' | 'web',
    customerName: '',
    productId: products[0]?.id || '',
    quantity: '1',
  });
  const [whatsappOutbox, setWhatsappOutbox] = useState<any[]>([]);
  const [waComposer, setWaComposer] = useState({
    customerId: '',
    templateType: 'receipt' as 'receipt' | 'order_update' | 'campaign',
    messageBody: 'Sayın müşterimiz, alışveriş fişiniz ve puan bilginiz hazırlanmıştır.',
  });

  useEffect(() => {
    const firstId = products[0]?.id || '';
    const validIds = new Set(products.map((p) => p.id));
    setTransferForm((prev) =>
      prev.productId && validIds.has(prev.productId) ? prev : { ...prev, productId: firstId }
    );
    setAdjustForm((prev) =>
      prev.productId && validIds.has(prev.productId) ? prev : { ...prev, productId: firstId }
    );
    setPoForm((prev) =>
      prev.productId && validIds.has(prev.productId) ? prev : { ...prev, productId: firstId }
    );
    setOrderSimForm((prev) =>
      prev.productId && validIds.has(prev.productId) ? prev : { ...prev, productId: firstId }
    );
  }, [products]);

  const loadModuleData = useCallback(async () => {
    if (activeModule === 'mod_offline') {
      setPendingOffline(storageService.getPendingOfflineSales());
    }
    if (!getAuthToken()) return;

    try {
      switch (activeModule) {
        case 'mod_general': {
          const [activeSup, supStatus] = await Promise.all([
            apiJson<any>('/api/support/remote-session').catch(() => null),
            apiJson<any>('/api/support/remote-status').catch(() => null),
          ]);
          setRemoteSupportSession(activeSup && activeSup.session_code ? activeSup : null);
          if (supStatus) {
            if (typeof supStatus.controlServerUrl === 'string') setControlServerUrl(supStatus.controlServerUrl);
            setLatestSupportNotice(supStatus.latestNotice || null);
          }
          break;
        }
        case 'mod_payment': {
          const [sh, cm] = await Promise.all([apiJson('/api/shifts'), apiJson('/api/cash-movements')]);
          setShifts(Array.isArray(sh) ? sh : []);
          setCashMovements(Array.isArray(cm) ? cm : []);
          break;
        }
        case 'mod_inventory': {
          const [wh, poSugg] = await Promise.all([
            apiJson('/api/warehouses'),
            apiJson('/api/inventory/po-suggestions').catch(() => []),
          ]);
          setWarehouseData(wh);
          setPoSuggestions(Array.isArray(poSugg) ? poSugg : []);
          break;
        }
        case 'mod_reports': {
          const bi = await apiJson('/api/business/bi');
          setBiData(bi);
          break;
        }
        case 'mod_security': {
          const [u, secOv] = await Promise.all([
            apiJson('/api/users'),
            getSecurityOverview().catch(() => null),
          ]);
          setUsersData(u);
          if (secOv) setSecurityOverview(secOv);
          break;
        }
        case 'mod_database': {
          const b = await apiJson('/api/backups');
          setBackups(Array.isArray(b) ? b : []);
          break;
        }
        case 'mod_integrations': {
          const [w, ord] = await Promise.all([
            apiJson('/api/webhooks'),
            apiJson('/api/orders').catch(() => []),
          ]);
          setWebhooks(Array.isArray(w) ? w : []);
          setOnlineOrders(Array.isArray(ord) ? ord : []);
          break;
        }
        case 'mod_customers': {
          const [c, outbox] = await Promise.all([
            apiJson('/api/customers'),
            apiJson('/api/notifications/whatsapp-outbox').catch(() => []),
          ]);
          setCustomers(Array.isArray(c) ? c : []);
          setWhatsappOutbox(Array.isArray(outbox) ? outbox : []);
          break;
        }
        case 'mod_suppliers': {
          const [s, poSugg] = await Promise.all([
            apiJson('/api/suppliers'),
            apiJson('/api/inventory/po-suggestions').catch(() => []),
          ]);
          setSupplierData(s);
          setPoSuggestions(Array.isArray(poSugg) ? poSugg : []);
          break;
        }
        case 'mod_campaigns': {
          const [cmp, prSugg] = await Promise.all([
            apiJson('/api/campaigns'),
            apiJson('/api/pricing/suggestions').catch(() => []),
          ]);
          setCampaigns(Array.isArray(cmp) ? cmp : []);
          setPriceSuggestions(Array.isArray(prSugg) ? prSugg : []);
          break;
        }
        case 'mod_einvoice': {
          const ei = await apiJson('/api/einvoice/queue');
          setEinvoices(Array.isArray(ei) ? ei : []);
          break;
        }
        case 'mod_branches': {
          const br = await apiJson('/api/branches');
          setBranches(Array.isArray(br) ? br : []);
          break;
        }
        case 'mod_offline': {
          const logs = await apiJson('/api/sync/logs');
          setSyncLogs(Array.isArray(logs) ? logs : []);
          break;
        }
        case 'mod_finance': {
          const [c, cm] = await Promise.all([apiJson('/api/customers'), apiJson('/api/cash-movements')]);
          setCustomers(Array.isArray(c) ? c : []);
          setCashMovements(Array.isArray(cm) ? cm : []);
          break;
        }
        case 'mod_audit': {
          const logs = await apiJson('/api/audit-logs');
          setAuditLogs(Array.isArray(logs) ? logs : []);
          break;
        }
        case 'mod_notifications': {
          const [notifs, custs, outbox] = await Promise.all([
            apiJson('/api/notifications'),
            apiJson('/api/customers').catch(() => []),
            apiJson('/api/notifications/whatsapp-outbox').catch(() => []),
          ]);
          setNotifications(Array.isArray(notifs) ? notifs : []);
          setCustomers(Array.isArray(custs) ? custs : []);
          setWhatsappOutbox(Array.isArray(outbox) ? outbox : []);
          break;
        }
      }
    } catch (err: any) {
      showStatus(err?.message || 'Veri yüklenemedi', 'err');
    }
  }, [activeModule, showStatus]);

  useEffect(() => {
    loadModuleData();
  }, [loadModuleData, isAuthenticated]);

  const askAi = async (customQ?: string) => {
    const q = (customQ || aiQuestion).trim();
    if (!q) return;
    setAiLoading(true);
    try {
      const res = await apiJson('/api/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({ question: q }),
      });
      setAiResponse(res);
    } catch (err: any) {
      showStatus(err?.message || 'AI asistan yanıt veremedi.', 'err');
    } finally {
      setAiLoading(false);
    }
  };

  const syncOfflineNow = async () => {
    const pending = storageService.getPendingOfflineSales();
    if (pending.length === 0) {
      showStatus('Senkronize edilecek bekleyen çevrimdışı fiş yok.');
      return;
    }
    try {
      const res = await apiJson<{ syncedCount: number; deduplicatedCount: number }>('/api/sync/push', {
        method: 'POST',
        body: JSON.stringify({ queuedSales: pending.map((p) => p.payload) }),
      });
      storageService.clearSyncedOfflineSales(pending.map((p) => p.idempotencyKey));
      setPendingOffline([]);
      onOfflineSynced();
      await onProductsRefresh();
      await loadModuleData();
      showStatus(`${res.syncedCount} çevrimdışı fiş senkronize edildi (${res.deduplicatedCount} mükerrer korundu).`);
    } catch (err: any) {
      showStatus(err?.message || 'Çevrimdışı senkronizasyon başarısız.', 'err');
    }
  };

  const PUBLIC_MODULES = new Set(['mod_scale', 'mod_printer', 'mod_barcode', 'mod_offline']);
  const needsAuthPrompt = !isAuthenticated && !PUBLIC_MODULES.has(activeModule);

  const sectorCategories = useMemo(
    () => getCombinedCategoriesForSectors(businessProfile.primarySector, businessProfile.secondarySectors),
    [businessProfile.primarySector, businessProfile.secondarySectors]
  );

  const criticalLocalAlerts = useMemo(
    () => products.filter((p) => p.stock <= p.minStockAlert),
    [products]
  );

  const renderGroupIcon = (groupId: string) => {
    switch (groupId) {
      case 'grp_business':
        return <Building2 className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" />;
      case 'grp_hardware':
        return <Wallet className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />;
      case 'grp_inventory_finance':
        return <Warehouse className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />;
      case 'grp_growth_ai':
        return <Sparkles className="w-3.5 h-3.5 text-purple-400 flex-shrink-0" />;
      default:
        return <Shield className="w-3.5 h-3.5 text-rose-400 flex-shrink-0" />;
    }
  };

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-[#030a18] border border-sky-400/45 rounded-xl shadow-[0_0_26px_rgba(14,165,233,0.16)] text-slate-100">
      {/* Glowing Midnight Navy Settings Top Bar with TG POS Logo */}
      <div className="bg-[linear-gradient(90deg,#08204c_0%,#061634_50%,#040e22_100%)] border-b border-sky-400/40 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap flex-shrink-0 text-white shadow-[0_2px_18px_rgba(14,165,233,0.16)]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-11 w-11 rounded-lg bg-[#041029]/90 border border-sky-400/50 shadow-[0_0_16px_rgba(56,189,248,0.28)] flex items-center justify-center p-1 flex-shrink-0 overflow-hidden">
            <img
              src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
              alt="TG POS"
              className="h-full w-full object-contain"
              draggable={false}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sliders className="w-4 h-4 text-sky-400 flex-shrink-0" />
              <h1 className="text-sm sm:text-base font-black tracking-wide truncate text-white drop-shadow-[0_0_8px_rgba(56,189,248,0.3)]">
                Ayarlar ve Sistem Yönetimi
              </h1>
            </div>
            <p className="text-[11px] sm:text-xs text-sky-200/85 truncate mt-0.5">
              <strong className="text-white font-bold">
                {businessProfile.businessName || 'TG POS İşletmem'}
              </strong>
              <span className="mx-1.5 text-sky-400/60">•</span>
              Aktif Sektör: <strong className="text-emerald-300">{primarySectorDef.name}</strong>
              {businessProfile.secondarySectors.length > 0 && ` (+${businessProfile.secondarySectors.length} ek sektör)`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap flex-shrink-0">
          {/* Quick Top Settings Search */}
          <div className="relative flex items-center w-44 sm:w-52">
            <Search className="w-3.5 h-3.5 text-sky-300/80 absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={settingsSearch}
              onChange={(e) => setSettingsSearch(e.target.value)}
              placeholder="Ayar ara..."
              className="w-full pl-8 pr-7 py-1.5 rounded-lg bg-[#030a18] border border-sky-400/40 text-xs font-medium text-white placeholder-slate-400 focus:outline-none focus:border-sky-300 focus:shadow-[0_0_12px_rgba(56,189,248,0.3)]"
            />
            {settingsSearch && (
              <button
                type="button"
                onClick={() => setSettingsSearch('')}
                title="Aramayı temizle"
                className="absolute right-2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            data-testid="settings-open-update-center-btn"
            onClick={() => {
              setSettingsSearch('');
              setActiveModule('mod_integrations');
              setOpenGroups((prev) => ({ ...prev, grp_business: true }));
            }}
            className="px-3 py-1.5 rounded-lg bg-[#08204a] hover:bg-[#0d306b] border border-sky-400/50 text-sky-100 text-xs font-bold cursor-pointer whitespace-nowrap shadow-[0_0_14px_rgba(56,189,248,0.2)] transition-all"
          >
            Güncelleme &amp; Uyumluluk
          </button>
          <button
            type="button"
            onClick={onOpenWizard}
            className="px-3.5 py-1.5 rounded-lg bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 border border-emerald-300/70 text-slate-950 text-xs font-black cursor-pointer whitespace-nowrap shadow-[0_0_16px_rgba(16,185,129,0.32)] transition-all"
          >
            Sektör Sihirbazı
          </button>
        </div>
      </div>

      {/* Horizontal Glowing Category Pill Tabs (Replaces Side Panel) */}
      <div className="bg-[#040d21] border-b border-sky-400/30 px-3 sm:px-4 pt-2 pb-1.5 flex items-center gap-2 overflow-x-auto flex-shrink-0">
        {SETTINGS_GROUPS.map((grp) => {
          const isGroupActive = activeGroupMeta.id === grp.id && !settingsSearch.trim();
          return (
            <button
              key={grp.id}
              type="button"
              onClick={() => {
                setSettingsSearch('');
                setOpenGroups((prev) => ({ ...prev, [grp.id]: true }));
                if (!grp.moduleIds.includes(activeModule) && grp.moduleIds[0]) {
                  setActiveModule(grp.moduleIds[0]);
                }
              }}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold whitespace-nowrap inline-flex items-center gap-2 cursor-pointer transition-all border ${
                isGroupActive
                  ? 'bg-gradient-to-b from-sky-500 to-blue-700 border-sky-300 text-white shadow-[0_0_16px_rgba(56,189,248,0.45)]'
                  : 'bg-[#071836]/90 hover:bg-[#0b2552] border-sky-400/25 text-sky-100/85 hover:text-white'
              }`}
            >
              {renderGroupIcon(grp.id)}
              <span>{grp.label}</span>
              <span className={`text-[10px] font-mono tabular-nums px-1.5 py-0.2 rounded ${isGroupActive ? 'bg-white/20 text-white' : 'bg-[#040c1d] text-sky-300/80'}`}>
                {grp.moduleIds.length}
              </span>
            </button>
          );
        })}
      </div>

      {/* Compact Horizontal Sub-Module Navigation Strip (Full Width, No Sidebar) */}
      <div className="bg-[#030b1c] border-b border-sky-400/30 px-3 sm:px-4 py-1.5 flex items-center gap-1.5 overflow-x-auto flex-shrink-0">
        {(settingsSearch.trim().length > 0
          ? filteredSettingsGroups.flatMap((g) => g.modules)
          : activeGroupMeta.moduleIds
              .map((id) => moduleMap.get(id))
              .filter((m): m is (typeof SYSTEM_MODULES_21)[number] => Boolean(m))
        ).map((mod) => {
          const isSelected = activeModule === mod.id;
          const isRecommended = sectorUx.priorityModuleIds.includes(mod.id);
          return (
            <button
              key={mod.id}
              type="button"
              onClick={() => setActiveModule(mod.id)}
              title={mod.description}
              className={`px-3 py-1.5 rounded-md text-[11.5px] whitespace-nowrap inline-flex items-center gap-1.5 cursor-pointer transition-all border ${
                isSelected
                  ? 'bg-gradient-to-r from-[#0e397e] to-[#0a2759] border-sky-300 text-white font-extrabold shadow-[0_0_12px_rgba(56,189,248,0.3)]'
                  : 'bg-[#06142e] border-sky-400/20 text-slate-300 hover:bg-[#0a224d] hover:text-white font-semibold'
              }`}
            >
              <span>{mod.shortLabel}</span>
              {isRecommended && (
                <span
                  className={`text-[9px] px-1.5 py-0.2 rounded font-bold flex-shrink-0 ${
                    isSelected
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-emerald-950 text-emerald-300 border border-emerald-500/45'
                  }`}
                >
                  Öneri
                </span>
              )}
            </button>
          );
        })}
        {settingsSearch.trim().length > 0 && filteredSettingsGroups.length === 0 && (
          <span className="text-[11px] text-slate-400 px-2 py-1">
            Aramayla eşleşen ayar bulunamadı.
          </span>
        )}
      </div>

      {/* Inline Status Toast */}
      {statusMsg && (
        <div
          className={`mx-3 mt-2.5 px-3.5 py-2 rounded-lg border text-xs font-bold flex items-center gap-2 flex-shrink-0 shadow-sm ${
            statusMsg.type === 'err'
              ? 'bg-red-950/90 border-red-400 text-red-100'
              : 'bg-emerald-950/90 border-emerald-400 text-emerald-100'
          }`}
        >
          {statusMsg.type === 'err' ? (
            <AlertTriangle className="w-4 h-4 flex-shrink-0 text-red-300" />
          ) : (
            <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-300" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Full-Width Module Content Panel (Zero Side Panel) */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-[radial-gradient(ellipse_at_top,#0a2048_0%,#051128_55%,#030a18_100%)] overflow-hidden">
          {/* Active Category + Module Breadcrumb Header */}
          <div className="px-4 py-2 bg-[#061838]/95 border-b border-sky-400/35 text-white flex items-center justify-between gap-3 flex-shrink-0 shadow-[0_1px_12px_rgba(14,165,233,0.12)]">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-sky-300">
                <span>{activeGroupMeta.label}</span>
                <span className="text-sky-400/55">/</span>
                <span data-testid="settings-sector-spotlight" className="text-emerald-300 truncate">
                  {sectorUx.settingsSpotlightTitle}
                </span>
              </div>
              <div className="text-sm sm:text-[15px] font-black truncate mt-0.5 text-white">
                {activeModuleMeta.title}
              </div>
              <div className="text-[11px] text-sky-100/75 truncate">
                {activeModuleMeta.description}
              </div>
            </div>
            {currentUser && (
              <span className="text-[11px] px-2.5 py-1 bg-[#040e21] border border-sky-400/45 rounded-lg font-mono text-sky-200 flex-shrink-0 shadow-[0_0_10px_rgba(56,189,248,0.16)]">
                {currentUser.username} ({currentUser.role})
              </span>
            )}
          </div>

          {/* Main Scrollable Module Body */}
          <div className="tg-settings-dark flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
        {needsAuthPrompt ? (
          <div className="bg-[#061530]/95 border border-sky-400/45 rounded-xl p-7 text-center space-y-3.5 shadow-[0_0_24px_rgba(14,165,233,0.18)] text-white max-w-lg mx-auto mt-6">
            <Lock className="w-10 h-10 text-sky-400 mx-auto drop-shadow-[0_0_12px_rgba(56,189,248,0.45)]" />
            <h3 className="text-base font-black text-white">Operatör Oturumu Gerekiyor</h3>
            <p className="text-xs text-sky-100/80 max-w-sm mx-auto leading-relaxed">
              Güvenlik ve rol tabanlı erişim (RBAC) gereği <strong className="text-white">{activeModuleMeta.title}</strong> verilerini görüntülemek ve düzenlemek için giriş yapmalısınız.
            </p>
            <button
              type="button"
              onClick={onOpenLoginModal}
              className="px-5 py-2.5 rounded-lg bg-gradient-to-b from-emerald-400 to-emerald-600 hover:from-emerald-300 hover:to-emerald-500 text-slate-950 text-xs font-black border border-emerald-300/70 inline-flex items-center gap-2 cursor-pointer shadow-[0_0_16px_rgba(16,185,129,0.3)]"
            >
              <LogIn className="w-4 h-4" />
              <span>Operatör Girişi Yap</span>
            </button>
          </div>
        ) : (
          <>
            {/* MOD 1: GENEL SİSTEM VE SEKTÖR */}
            {activeModule === 'mod_general' && (
              <div className="space-y-2.5">
                {primarySectorDef.complianceNotice && (
                  <div className="p-2.5 bg-amber-50 border border-amber-500 rounded-sm text-xs text-amber-950 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
                    <span>{primarySectorDef.complianceNotice}</span>
                  </div>
                )}

                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-black flex items-center gap-1.5">
                      <Building2 className="w-4 h-4 text-[#0b238c]" /> İşletme Kimliği & Tema
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {onReplaySplash && (
                        <button
                          type="button"
                          onClick={onReplaySplash}
                          className="px-2.5 py-1 rounded-sm bg-slate-800 hover:bg-slate-900 text-sky-300 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>Açılışı Tekrar Oynat</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="settings-restart-app-btn"
                        onClick={() => restartPosApplication()}
                        className="px-2.5 py-1 rounded-sm bg-amber-900 hover:bg-amber-800 text-amber-100 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>Uygulamayı Yeniden Başlat</span>
                      </button>
                      <button
                        type="button"
                        onClick={onOpenWizard}
                        className="px-2.5 py-1 rounded-sm bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Sektörü Değiştir / Sihirbazı Aç
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    <div>
                      <label className="block font-bold text-slate-700 mb-0.5">İşletme Adı</label>
                      <input
                        type="text"
                        value={bizForm.businessName}
                        onChange={(e) => setBizForm((p) => ({ ...p, businessName: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-400 rounded-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-0.5">VKN / TCKN</label>
                      <input
                        type="text"
                        value={bizForm.taxNumber}
                        onChange={(e) => setBizForm((p) => ({ ...p, taxNumber: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-0.5">Telefon</label>
                      <input
                        type="text"
                        value={bizForm.phone}
                        onChange={(e) => setBizForm((p) => ({ ...p, phone: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-0.5">Uygulama Teması</label>
                      <select
                        value={bizForm.theme}
                        onChange={(e) => setBizForm((p) => ({ ...p, theme: e.target.value as AppTheme }))}
                        className="w-full px-2 py-1.5 border border-slate-400 rounded-sm font-bold bg-white"
                      >
                        <option value="dark">Klasik POS (Yüksek Kontrast)</option>
                        <option value="light">Açık Aydınlık Tema</option>
                        <option value="navy">Lacivert Kurumsal Tema</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block font-bold text-slate-700 mb-0.5">Adres</label>
                      <input
                        type="text"
                        value={bizForm.address}
                        onChange={(e) => setBizForm((p) => ({ ...p, address: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-400 rounded-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Esnaf Kolay Modu, Dil (TR / EN) ve Destek Oturum Kodu */}
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5 text-xs">
                  <div className="font-black flex items-center gap-1.5 text-slate-900">
                    <Globe className="w-4 h-4 text-emerald-700" />
                    <span>Esnaf Kolay Modu, Dil Tercihi &amp; Teknik Destek Kodu</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="p-2.5 bg-slate-50 border border-slate-300 rounded-sm flex items-center justify-between gap-2">
                      <div>
                        <div className="font-black text-slate-900">{translate(lang, 'easy_mode')}</div>
                        <div className="text-[10.5px] text-slate-600">{translate(lang, 'easy_mode_desc')}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleEasyMode?.(!easyMode)}
                        className={`px-3 py-1.5 rounded-sm font-extrabold text-[11px] cursor-pointer flex-shrink-0 ${
                          easyMode ? 'bg-emerald-700 text-white' : 'bg-slate-200 text-slate-800'
                        }`}
                      >
                        {easyMode ? 'AÇIK' : 'KAPALI'}
                      </button>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-300 rounded-sm space-y-1">
                      <div className="font-black text-slate-900">{translate(lang, 'language_label')}</div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => onChangeLang?.('tr')}
                          className={`flex-1 py-1 rounded-sm font-bold text-[11px] cursor-pointer ${
                            lang === 'tr' ? 'bg-[#0b238c] text-white' : 'bg-white border border-slate-300'
                          }`}
                        >
                          Türkçe (TR)
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeLang?.('en')}
                          className={`flex-1 py-1 rounded-sm font-bold text-[11px] cursor-pointer ${
                            lang === 'en' ? 'bg-[#0b238c] text-white' : 'bg-white border border-slate-300'
                          }`}
                        >
                          English (EN)
                        </button>
                      </div>
                    </div>

                    <div className="p-2.5 bg-slate-50 border border-slate-300 rounded-sm space-y-1.5">
                      <div className="font-black text-slate-900 flex items-center justify-between gap-2">
                        <span>Uzaktan Geliştirici Desteği (İzinli Oturum)</span>
                        {bizForm.featureFlags?.remoteSupport === false ? (
                          <span className="text-[9.5px] font-mono bg-amber-100 text-amber-900 px-1.5 py-0.5 rounded border border-amber-300">
                            ÖZELLİK KAPALI
                          </span>
                        ) : remoteSupportSession ? (
                          <span className="text-[9.5px] font-mono bg-emerald-100 text-emerald-900 px-1.5 py-0.5 rounded border border-emerald-300">
                            AKTİF
                          </span>
                        ) : null}
                      </div>
                      {bizForm.featureFlags?.remoteSupport === false ? (
                        <div className="text-[10.5px] text-amber-900 bg-amber-50 border border-amber-300 rounded-sm p-2">
                          Uzaktan destek özelliği 30 Modül Özelliği arasından kapatılmış. Açmak için aşağıdan &ldquo;Geliştirici Uzaktan Destek İzni&rdquo; anahtarını etkinleştirin.
                        </div>
                      ) : !remoteSupportSession ? (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <select
                            value={supportScope}
                            onChange={(e) => setSupportScope(e.target.value as 'read_diagnostics' | 'full_assisted')}
                            className="px-2 py-1 border border-slate-300 rounded-sm bg-white text-[10.5px] font-semibold"
                          >
                            <option value="read_diagnostics">Sadece Teşhis Okuma (60 dk)</option>
                            <option value="full_assisted">Tam Yardımlı Destek (60 dk)</option>
                          </select>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const created = await apiJson<any>('/api/support/remote-session', {
                                  method: 'POST',
                                  body: JSON.stringify({ scope: supportScope, durationMinutes: 60 }),
                                });
                                setRemoteSupportSession(created);
                                showStatus(`Onaylı destek oturumu açıldı: ${created.session_code}`);
                              } catch (err: any) {
                                showStatus(err?.message || 'Destek kodu oluşturulamadı', 'err');
                              }
                            }}
                            className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-sm text-[11px] font-bold cursor-pointer"
                          >
                            İzinli Kod Üret
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-50 border border-emerald-300 rounded-sm p-2">
                          <div>
                            <div className="font-mono font-black text-emerald-950 text-xs">
                              {remoteSupportSession.session_code}
                            </div>
                            <div className="text-[10px] text-emerald-800">
                              Kapsam: {remoteSupportSession.scope === 'full_assisted' ? 'Tam Yardımlı' : 'Teşhis'} • Bitiş:{' '}
                              {new Date(remoteSupportSession.expires_at).toLocaleTimeString('tr-TR')}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiJson(`/api/support/remote-session/${encodeURIComponent(remoteSupportSession.id)}`, {
                                  method: 'DELETE',
                                });
                                setRemoteSupportSession(null);
                                showStatus('Uzaktan destek izni iptal edildi.');
                              } catch (err: any) {
                                showStatus(err?.message || 'Oturum iptal edilemedi', 'err');
                              }
                            }}
                            className="px-2.5 py-1 bg-red-700 hover:bg-red-800 text-white rounded-sm text-[10.5px] font-bold cursor-pointer"
                          >
                            İzni İptal Et
                          </button>
                        </div>
                      )}
                      {latestSupportNotice?.message && (
                        <div className="bg-sky-50 border border-sky-300 rounded-sm p-2 text-[10.5px] text-sky-950">
                          <div className="font-black">Destek Mühendisi Notu ({latestSupportNotice.issuedBy}):</div>
                          <div>{latestSupportNotice.message}</div>
                          <div className="text-[9.5px] text-sky-700 mt-0.5">
                            {new Date(latestSupportNotice.createdAt).toLocaleString('tr-TR')}
                          </div>
                        </div>
                      )}
                      {bizForm.featureFlags?.remoteSupport !== false && (
                        <div className="pt-1 border-t border-slate-200 flex flex-wrap items-center gap-1.5">
                          <input
                            type="url"
                            value={controlServerUrl}
                            onChange={(e) => setControlServerUrl(e.target.value)}
                            placeholder="Merkezi Destek Sunucusu URL (isteğe bağlı, örn: https://...)"
                            className="flex-1 min-w-[200px] px-2 py-1 border border-slate-300 rounded-sm bg-white text-[10.5px] font-mono"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await apiJson<any>('/api/support/control-server', {
                                  method: 'PUT',
                                  body: JSON.stringify({ controlServerUrl }),
                                });
                                setControlServerUrl(res.controlServerUrl || '');
                                showStatus('Merkezi destek sunucusu adresi kaydedildi.');
                              } catch (err: any) {
                                showStatus(err?.message || 'Adres kaydedilemedi', 'err');
                              }
                            }}
                            className="px-2.5 py-1 border border-slate-400 bg-white hover:bg-slate-100 rounded-sm text-[10.5px] font-bold cursor-pointer"
                          >
                            Bağlantıyı Kaydet
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Sidebar Menu Ordering & Visibility */}
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="text-xs font-black text-slate-900">
                    Sol POS Menü Sırası & Görünürlük
                  </div>
                  <div className="space-y-1">
                    {bizForm.menuOrder
                      .filter((key) => key !== 'smart_scraper' && key !== 'business_ops')
                      .map((key, idx) => {
                      const isProtected = key === 'pos' || key === 'settings';
                      const isHidden = !isProtected && bizForm.hiddenMenus.includes(key);
                      return (
                        <div
                          key={key}
                          className="flex items-center justify-between px-2 py-1 bg-slate-50 border border-slate-300 rounded-sm text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10px] text-slate-500">#{idx + 1}</span>
                            <span className={`font-bold ${isHidden ? 'line-through text-slate-400' : 'text-slate-900'}`}>
                              {SIDEBAR_LABELS[key] || key}
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => moveMenuOrder(key, -1)}
                              className="p-1 bg-white border border-slate-300 rounded-sm hover:bg-slate-200 cursor-pointer"
                              title="Yukarı Taşı"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveMenuOrder(key, 1)}
                              className="p-1 bg-white border border-slate-300 rounded-sm hover:bg-slate-200 cursor-pointer"
                              title="Aşağı Taşı"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <label className="flex items-center gap-1 ml-2 text-[11px] font-semibold cursor-pointer">
                              <input
                                type="checkbox"
                                checked={!isHidden}
                                disabled={isProtected}
                                onChange={() => toggleHiddenMenu(key)}
                              />
                              <span>Göster</span>
                            </label>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* 30 Toggleable Features Per Sector */}
                  <div className="pt-2 border-t border-slate-300 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div>
                        <div className="text-xs font-black text-slate-900">
                          Sektörel Özellik Anahtarları ({SECTOR_FEATURE_TOGGLES.length} Modül)
                        </div>
                        <div className="text-[10.5px] text-slate-600">
                          İşletmenize göre istediğiniz özellikleri anında açıp kapatabilirsiniz.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setBizForm((prev) => ({
                            ...prev,
                            featureFlags: getDefaultFeatureFlagsForSector(businessProfile.primarySector),
                          }))
                        }
                        className="px-2 py-1 bg-slate-200 hover:bg-slate-300 text-slate-900 rounded-sm text-[10.5px] font-bold cursor-pointer"
                      >
                        Sektör Varsayılanına Sıfırla
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-64 overflow-y-auto p-1 bg-slate-50 border border-slate-300 rounded-sm">
                      {SECTOR_FEATURE_TOGGLES.map((feat) => {
                        const checked = bizForm.featureFlags?.[feat.key] !== false;
                        return (
                          <label
                            key={feat.key}
                            className={`flex items-start gap-2 p-1.5 rounded-sm border text-[10.5px] cursor-pointer ${
                              checked
                                ? 'bg-white border-emerald-400 text-slate-900'
                                : 'bg-slate-100 border-slate-300 text-slate-500'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setBizForm((prev) => ({
                                  ...prev,
                                  featureFlags: {
                                    ...prev.featureFlags,
                                    [feat.key]: e.target.checked,
                                  },
                                }))
                              }
                              className="mt-0.5 accent-emerald-700"
                            />
                            <div className="min-w-0">
                              <div className="font-bold leading-tight">{feat.label}</div>
                              <div className="text-[9.5px] opacity-75">{feat.group}</div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleSaveGeneralProfile}
                    className="w-full py-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white font-black text-xs border border-emerald-950 cursor-pointer"
                  >
                    Genel Profili, 30 Özelliği ve Menü Düzenini Kaydet
                  </button>
                </div>
              </div>
            )}

            {/* MOD 2 & 3: TERAZİ & YAZICI */}
            {activeModule === 'mod_scale' && (
              <HardwareScreen embedded focusSection="scale" onProductsRefresh={onProductsRefresh} />
            )}
            {activeModule === 'mod_printer' && <HardwareScreen embedded focusSection="printer" />}

            {/* MOD 4: BARKOD & VARYANT */}
            {activeModule === 'mod_barcode' && (
              <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-black flex items-center gap-1.5">
                    <Barcode className="w-4 h-4 text-[#0b238c]" /> GTIN / EAN-13 Barkod Doğrulayıcı & Üretici
                  </span>
                  <button
                    type="button"
                    onClick={() => onNavigatePos('print_label')}
                    className="px-2.5 py-1 rounded-sm bg-[#0b238c] text-white font-bold text-[11px] cursor-pointer"
                  >
                    Etiket Yazdır Ekranına Git
                  </button>
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="EAN-13 / EAN-8 / UPC / PLU girin..."
                    className="flex-1 px-2.5 py-1.5 border border-slate-400 rounded-sm font-mono font-bold"
                  />
                  <button
                    type="button"
                    onClick={handleValidateBarcode}
                    className="px-3 py-1.5 rounded-sm bg-emerald-700 text-white font-extrabold cursor-pointer"
                  >
                    Doğrula
                  </button>
                  <button
                    type="button"
                    onClick={() => setBarcodeInput(generateValidEan13('869'))}
                    className="px-3 py-1.5 rounded-sm bg-slate-800 text-white font-bold cursor-pointer"
                  >
                    869 Üret
                  </button>
                </div>

                {barcodeResult && (
                  <div className={`p-2.5 rounded-sm border ${barcodeResult.isValid ? 'bg-emerald-50 border-emerald-400' : 'bg-red-50 border-red-400'}`}>
                    <div className="font-extrabold">
                      Durum: {barcodeResult.isValid ? 'GEÇERLİ BARKOD' : 'GEÇERSİZ'} ({barcodeResult.format || '-'})
                    </div>
                    <div className="text-[11px] mt-0.5">
                      Normalize: <span className="font-mono">{barcodeResult.cleaned || 'Yok'}</span>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* MOD 5: ÖDEME VE VARDİYA */}
            {activeModule === 'mod_payment' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black text-slate-900">Kasa Vardiyası Aç / Kapat</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex gap-1">
                      <input
                        type="number"
                        value={openingFloatInput}
                        onChange={(e) => setOpeningFloatInput(e.target.value)}
                        className="w-full px-2 py-1.5 border border-slate-400 rounded-sm font-mono font-bold"
                        placeholder="Açılış Nakit"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiJson('/api/shifts/open', {
                              method: 'POST',
                              body: JSON.stringify({ openingFloat: Number(openingFloatInput) || 0 }),
                            });
                            showStatus('Yeni kasa vardiyası açıldı.');
                            loadModuleData();
                          } catch (err: any) {
                            showStatus(err.message, 'err');
                          }
                        }}
                        className="px-2.5 py-1.5 bg-emerald-700 text-white font-extrabold rounded-sm whitespace-nowrap cursor-pointer"
                      >
                        Vardiya Aç
                      </button>
                    </div>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        value={closingCountedInput}
                        onChange={(e) => setClosingCountedInput(e.target.value)}
                        className="w-full px-2 py-1.5 border border-slate-400 rounded-sm font-mono font-bold"
                        placeholder="Sayılan Nakit"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const r = await apiJson<{ expected: number; discrepancy: number }>('/api/shifts/close', {
                              method: 'POST',
                              body: JSON.stringify({ closingCounted: Number(closingCountedInput) || 0 }),
                            });
                            showStatus(`Vardiya kapatıldı. Beklenen: ${formatTR(r.expected)} TL, Fark: ${formatTR(r.discrepancy)} TL`);
                            loadModuleData();
                          } catch (err: any) {
                            showStatus(err.message, 'err');
                          }
                        }}
                        className="px-2.5 py-1.5 bg-red-700 text-white font-extrabold rounded-sm whitespace-nowrap cursor-pointer"
                      >
                        Vardiya Kapat
                      </button>
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-1.5">
                  <div className="font-black">Vardiya Geçmişi ({shifts.length})</div>
                  {shifts.map((s) => (
                    <div key={s.id} className="flex justify-between items-center py-1 border-b border-slate-200 text-[11px]">
                      <div>
                        <span className="font-bold">{s.cashier_name}</span> •{' '}
                        <span className={s.status === 'open' ? 'text-emerald-700 font-bold' : 'text-slate-500'}>
                          {s.status === 'open' ? 'AÇIK' : 'KAPALI'}
                        </span>
                      </div>
                      <div className="font-mono tabular-nums">
                        Açılış: {formatTR(s.opening_float)} TL
                        {s.closing_counted !== null && s.closing_counted !== undefined
                          ? ` | Sayım: ${formatTR(s.closing_counted)} TL`
                          : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MOD 6: STOK VE DEPO */}
            {activeModule === 'mod_inventory' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black flex items-center gap-1.5">
                    <Warehouse className="w-4 h-4 text-[#0b238c]" /> Yeni Depo Tanımla ({warehouseData.warehouses.length})
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      placeholder="Depo Adı (Örn: Arka Depo)"
                      value={newWarehouse.name}
                      onChange={(e) => setNewWarehouse((p) => ({ ...p, name: e.target.value }))}
                      className="col-span-2 px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <div className="flex gap-1">
                      <input
                        type="text"
                        placeholder="Kod"
                        value={newWarehouse.code}
                        onChange={(e) => setNewWarehouse((p) => ({ ...p, code: e.target.value }))}
                        className="w-full px-2 py-1.5 border border-slate-400 rounded-sm font-mono uppercase"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiJson('/api/warehouses', { method: 'POST', body: JSON.stringify(newWarehouse) });
                            setNewWarehouse({ name: '', code: '' });
                            showStatus('Yeni depo eklendi.');
                            loadModuleData();
                          } catch (err: any) {
                            showStatus(err.message, 'err');
                          }
                        }}
                        className="px-2.5 bg-emerald-700 text-white font-bold rounded-sm cursor-pointer"
                      >
                        Ekle
                      </button>
                    </div>
                  </div>
                </div>

                {/* Stock Transfer & Count / Waste */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1.5">
                    <div className="font-black">Depolar Arası Transfer</div>
                    <select
                      value={transferForm.fromWarehouseId}
                      onChange={(e) => setTransferForm((p) => ({ ...p, fromWarehouseId: e.target.value }))}
                      className="w-full px-2 py-1 border border-slate-400 rounded-sm bg-white"
                    >
                      {warehouseData.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>Çıkış: {w.name}</option>
                      ))}
                    </select>
                    <select
                      value={transferForm.toWarehouseId}
                      onChange={(e) => setTransferForm((p) => ({ ...p, toWarehouseId: e.target.value }))}
                      className="w-full px-2 py-1 border border-slate-400 rounded-sm bg-white"
                    >
                      <option value="">Hedef Depo Seçin</option>
                      {warehouseData.warehouses.map((w) => (
                        <option key={w.id} value={w.id}>Hedef: {w.name}</option>
                      ))}
                    </select>
                    <select
                      value={transferForm.productId}
                      onChange={(e) => setTransferForm((p) => ({ ...p, productId: e.target.value }))}
                      className="w-full px-2 py-1 border border-slate-400 rounded-sm bg-white"
                    >
                      {products.slice(0, 60).map((pr) => (
                        <option key={pr.id} value={pr.id}>{pr.name} ({pr.stock})</option>
                      ))}
                    </select>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        value={transferForm.quantity}
                        onChange={(e) => setTransferForm((p) => ({ ...p, quantity: e.target.value }))}
                        className="w-20 px-2 py-1 border border-slate-400 rounded-sm font-mono"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiJson('/api/warehouses/transfer', {
                              method: 'POST',
                              body: JSON.stringify({
                                ...transferForm,
                                quantity: Number(transferForm.quantity) || 1,
                              }),
                            });
                            showStatus('Depo transferi tamamlandı.');
                            loadModuleData();
                          } catch (err: any) {
                            showStatus(err.message, 'err');
                          }
                        }}
                        className="flex-1 py-1 bg-[#0b238c] text-white font-bold rounded-sm cursor-pointer"
                      >
                        Transfer Et
                      </button>
                    </div>
                  </div>

                  <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1.5">
                    <div className="font-black">Sayım Farkı / Fire İşlemi</div>
                    <select
                      value={adjustForm.productId}
                      onChange={(e) => setAdjustForm((p) => ({ ...p, productId: e.target.value }))}
                      className="w-full px-2 py-1 border border-slate-400 rounded-sm bg-white"
                    >
                      {products.slice(0, 60).map((pr) => (
                        <option key={pr.id} value={pr.id}>{pr.name} ({pr.stock})</option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-1">
                      <select
                        value={adjustForm.type}
                        onChange={(e) => setAdjustForm((p) => ({ ...p, type: e.target.value as any }))}
                        className="px-2 py-1 border border-slate-400 rounded-sm bg-white"
                      >
                        <option value="count_adjust">Sayım (+/-)</option>
                        <option value="waste">Fire / Zayiat (-)</option>
                      </select>
                      <input
                        type="number"
                        value={adjustForm.quantityDelta}
                        onChange={(e) => setAdjustForm((p) => ({ ...p, quantityDelta: e.target.value }))}
                        className="px-2 py-1 border border-slate-400 rounded-sm font-mono"
                      />
                    </div>
                    <input
                      type="text"
                      value={adjustForm.note}
                      onChange={(e) => setAdjustForm((p) => ({ ...p, note: e.target.value }))}
                      placeholder="Açıklama"
                      className="w-full px-2 py-1 border border-slate-400 rounded-sm"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiJson('/api/warehouses/adjust', {
                            method: 'POST',
                            body: JSON.stringify({
                              ...adjustForm,
                              quantityDelta: Number(adjustForm.quantityDelta) || 0,
                            }),
                          });
                          showStatus('Stok hareketi kaydedildi.');
                          await onProductsRefresh();
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err.message, 'err');
                        }
                      }}
                      className="w-full py-1.5 bg-amber-700 text-white font-bold rounded-sm cursor-pointer"
                    >
                      Stok Düzeltmesi Kaydet
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* MOD 7: SMART SCRAPER (Embedded strictly inside Settings) */}
            {activeModule === 'mod_scraper' && (
              <SmartScraperWorkspace
                embedded
                businessProfile={businessProfile}
                onCatalogSynced={onProductsRefresh}
                onReturnToPos={() => onNavigatePos('pos')}
              />
            )}

            {/* MOD 8: BI RAPORLAMA */}
            {activeModule === 'mod_reports' && (
              <div className="space-y-2.5 text-xs">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                  <div className="bg-white border border-slate-400 rounded-sm p-2">
                    <div className="text-[10px] text-slate-500 font-bold">TOPLAM CİRO</div>
                    <div className="text-sm font-black text-emerald-700 tabular-nums">
                      {formatTR(biData?.salesStats?.totalRevenue || 0)} TL
                    </div>
                  </div>
                  <div className="bg-white border border-slate-400 rounded-sm p-2">
                    <div className="text-[10px] text-slate-500 font-bold">STOK SATIŞ DEĞERİ</div>
                    <div className="text-sm font-black text-slate-900 tabular-nums">
                      {formatTR(biData?.prodStats?.totalStockSaleValue || 0)} TL
                    </div>
                  </div>
                  <div className="bg-white border border-slate-400 rounded-sm p-2">
                    <div className="text-[10px] text-slate-500 font-bold">KRİTİK STOK</div>
                    <div className="text-sm font-black text-red-700 tabular-nums">
                      {biData?.prodStats?.criticalStockCount || 0} ürün
                    </div>
                  </div>
                  <div className="bg-white border border-slate-400 rounded-sm p-2">
                    <div className="text-[10px] text-slate-500 font-bold">CARİ ALACAK</div>
                    <div className="text-sm font-black text-blue-800 tabular-nums">
                      {formatTR(biData?.customersStats?.totalReceivable || 0)} TL
                    </div>
                  </div>
                </div>

                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1.5">
                  <div className="font-black flex items-center justify-between">
                    <span className="flex items-center gap-1"><BarChart3 className="w-4 h-4 text-[#0b238c]" /> Kategori Stok Dağılımı</span>
                    <button
                      type="button"
                      onClick={() => onNavigatePos('z_report')}
                      className="px-2 py-0.5 bg-slate-800 text-white rounded-sm text-[10px] cursor-pointer"
                    >
                      Z Raporuna Git
                    </button>
                  </div>
                  {(biData?.categoryBreakdown || []).slice(0, 8).map((c: any) => (
                    <div key={c.category} className="flex justify-between border-b border-slate-200 py-1 text-[11px]">
                      <span className="font-bold">{c.category} ({c.productCount} ürün)</span>
                      <span className="font-mono font-bold tabular-nums">{formatTR(c.inventoryValue)} TL</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MOD 9: KULLANICILAR VE GÜVENLİK (RBAC + TENANT + TOTP 2FA) */}
            {activeModule === 'mod_security' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-black flex items-center gap-1.5 text-slate-900">
                      <Shield className="w-4 h-4 text-emerald-700" /> Çoklu Kiracı İzolasyonu &amp; Oturum Güvenliği
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await logoutAllDevices();
                          showStatus('Tüm aktif oturumlar sunucu tarafında iptal edildi.');
                          onSessionInvalidated?.();
                        } catch (err: any) {
                          showStatus(err?.message || 'Oturumlar kapatılamadı.', 'err');
                        }
                      }}
                      className="px-2.5 py-1 rounded-sm bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Tüm Cihazlardan Çıkış Yap
                    </button>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    <div className="p-2 bg-slate-50 border border-slate-300 rounded-sm">
                      <div className="text-[10px] font-bold text-slate-500">AKTİF KİRACI (DB)</div>
                      <div className="font-mono font-black text-[11px] truncate">
                        {securityOverview?.tenantId || currentUser?.tenantId || businessProfile.businessId}
                      </div>
                    </div>
                    <div className="p-2 bg-slate-50 border border-slate-300 rounded-sm">
                      <div className="text-[10px] font-bold text-slate-500">FİZİKSEL İZOLASYON</div>
                      <div className="font-bold text-[11px] text-emerald-800">
                        {securityOverview?.isolatedDatabase ? 'İzole Kiracı DB' : 'Ana Mağaza DB'}
                      </div>
                    </div>
                    <div className="p-2 bg-slate-50 border border-slate-300 rounded-sm">
                      <div className="text-[10px] font-bold text-slate-500">PCI-DSS KART KORUMASI</div>
                      <div className="font-bold text-[11px] text-emerald-800">
                        Sıfır Ham Kart Saklama
                      </div>
                    </div>
                    <div className="p-2 bg-slate-50 border border-slate-300 rounded-sm">
                      <div className="text-[10px] font-bold text-slate-500">TOTP 2FA DURUMU</div>
                      <div className={`font-bold text-[11px] ${(securityOverview?.mfaEnabled ?? currentUser?.mfaEnabled) ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {(securityOverview?.mfaEnabled ?? currentUser?.mfaEnabled) ? 'Aktif (Korumalı)' : 'Pasif'}
                      </div>
                    </div>
                  </div>

                  {/* Active License & Zero-Bypass Lock Status */}
                  <div className="p-2.5 bg-emerald-50 border border-emerald-400 rounded-sm flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="font-black text-emerald-950">
                        Kullanıcı Adı + Şifre + Lisans Doğrulama Kilidi (Zorunlu &amp; Aktif)
                      </div>
                      <div className="text-[11px] text-emerald-900">
                        {securityOverview?.license?.licensed
                          ? `Lisans: ${securityOverview.license.keyHint} • Paket: ${securityOverview.license.plan} • Bağlı Kullanıcı: ${securityOverview.license.boundUsername || currentUser?.username || '-'}`
                          : 'Lisans doğrulaması etkin — lisans ve şifre doğrulaması olmadan sistem modülleri kilitlidir.'}
                      </div>
                      {securityOverview?.localDatabasePath && (
                        <div className="text-[10px] font-mono text-slate-700 mt-0.5 break-all">
                          Yerel SQLite DB (Bulut DB Yok): {securityOverview.localDatabasePath}
                        </div>
                      )}
                    </div>
                    <span className="px-3 py-1.5 rounded-sm bg-emerald-700 text-white font-black text-[11px]">
                      %100 Zorunlu Erişim Kilidi
                    </span>
                  </div>

                  {/* TOTP 2FA Interactive Panel */}
                  <div className="p-2.5 bg-slate-50 border border-slate-300 rounded-sm space-y-2">
                    <div className="font-bold text-slate-900">İki Faktörlü Doğrulama (TOTP Authenticator)</div>
                    {!(securityOverview?.mfaEnabled ?? currentUser?.mfaEnabled) ? (
                      !mfaDraft ? (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const setup = await setupMfa();
                              setMfaDraft({ secret: setup.secret, otpAuthUri: setup.otpAuthUri });
                            } catch (err: any) {
                              showStatus(err?.message || '2FA başlatılamadı.', 'err');
                            }
                          }}
                          className="px-3 py-1.5 rounded-sm bg-[#0b238c] text-white font-bold text-[11px] cursor-pointer"
                        >
                          2FA (TOTP) Kurulumunu Başlat
                        </button>
                      ) : (
                        <div className="space-y-2">
                          <div className="text-[11px] text-slate-700">
                            Authenticator uygulamanıza aşağıdaki Base32 anahtarını ekleyin ve ürettiği 6 haneli kodu doğrulayın:
                          </div>
                          <div className="p-2 bg-white border border-slate-300 rounded-sm font-mono text-[11px] font-black select-all break-all">
                            Anahtar: {mfaDraft.secret}
                          </div>
                          <div className="flex gap-1.5">
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={mfaCodeInput}
                              onChange={(e) => setMfaCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                              placeholder="6 haneli TOTP kodu"
                              className="w-40 px-2 py-1.5 border border-slate-400 rounded-sm font-mono font-bold bg-white"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await enableMfa(mfaCodeInput);
                                  setMfaDraft(null);
                                  setMfaCodeInput('');
                                  if (currentUser && onUserUpdated) {
                                    onUserUpdated({ ...currentUser, mfaEnabled: true });
                                  }
                                  showStatus('2FA (TOTP) hesabınız için aktifleştirildi.');
                                  loadModuleData();
                                } catch (err: any) {
                                  showStatus(err?.message || 'TOTP kodu doğrulanamadı.', 'err');
                                }
                              }}
                              className="px-3 py-1.5 bg-emerald-700 text-white font-bold rounded-sm cursor-pointer"
                            >
                              2FA'yı Aktifleştir
                            </button>
                          </div>
                        </div>
                      )
                    ) : (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <input
                          type="password"
                          value={mfaDisablePassword}
                          onChange={(e) => setMfaDisablePassword(e.target.value)}
                          placeholder="Mevcut şifreniz"
                          className="w-40 px-2 py-1.5 border border-slate-400 rounded-sm font-mono font-bold bg-white"
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          maxLength={6}
                          value={mfaDisableCode}
                          onChange={(e) => setMfaDisableCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                          placeholder="6 haneli TOTP kodu"
                          className="w-44 px-2 py-1.5 border border-slate-400 rounded-sm font-mono font-bold bg-white"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await disableMfa(mfaDisablePassword, mfaDisableCode);
                              setMfaDisablePassword('');
                              setMfaDisableCode('');
                              if (currentUser && onUserUpdated) {
                                onUserUpdated({ ...currentUser, mfaEnabled: false });
                              }
                              showStatus('2FA doğrulaması devre dışı bırakıldı.');
                              loadModuleData();
                            } catch (err: any) {
                              showStatus(err?.message || 'Şifre veya TOTP kodu geçersiz.', 'err');
                            }
                          }}
                          className="px-3 py-1.5 bg-amber-700 text-white font-bold rounded-sm cursor-pointer"
                        >
                          2FA&apos;yı Devre Dışı Bırak
                        </button>
                      </div>
                    )}
                  </div>

                  {Array.isArray(securityOverview?.operationalNotices) && (
                    <div className="p-2 bg-amber-50 border border-amber-400 rounded-sm text-[11px] text-amber-950 space-y-0.5">
                      {securityOverview.operationalNotices.map((notice: string, i: number) => (
                        <div key={i}>• {notice}</div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#0b238c]" /> Yeni Personel / Operatör Oluştur
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      placeholder="Kullanıcı adı (kasiyer1)"
                      value={newUserForm.username}
                      onChange={(e) => setNewUserForm((p) => ({ ...p, username: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <input
                      type="text"
                      placeholder="Ad Soyad"
                      value={newUserForm.fullName}
                      onChange={(e) => setNewUserForm((p) => ({ ...p, fullName: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <select
                      value={newUserForm.role}
                      onChange={(e) => setNewUserForm((p) => ({ ...p, role: e.target.value as UserRole }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white font-bold"
                    >
                      {Object.entries(ROLE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>{lbl}</option>
                      ))}
                    </select>
                    <input
                      type="password"
                      placeholder="Şifre / PIN (en az 4)"
                      value={newUserForm.password}
                      onChange={(e) => setNewUserForm((p) => ({ ...p, password: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiJson('/api/users', { method: 'POST', body: JSON.stringify(newUserForm) });
                        setNewUserForm({ username: '', fullName: '', role: 'cashier', password: '' });
                        showStatus('Personel hesabı oluşturuldu.');
                        loadModuleData();
                      } catch (err: any) {
                        showStatus(err.message, 'err');
                      }
                    }}
                    className="w-full py-1.5 bg-[#0b238c] text-white font-extrabold rounded-sm cursor-pointer"
                  >
                    Kullanıcı Ekle
                  </button>
                </div>

                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1.5">
                  <div className="font-black flex items-center gap-1"><Shield className="w-4 h-4 text-emerald-700" /> Kayıtlı Kullanıcılar ({usersData.users.length})</div>
                  {usersData.users.map((u) => (
                    <div key={u.id} className="flex items-center justify-between py-1 border-b border-slate-200 text-[11px]">
                      <div>
                        <span className="font-bold">{u.full_name}</span>{' '}
                        <span className="font-mono text-slate-500">@{u.username}</span>{' '}
                        <span className="px-1.5 py-0.5 bg-slate-200 rounded-sm text-[10px] font-bold">{u.role}</span>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiJson(`/api/users/${u.id}/toggle`, { method: 'PATCH' });
                            loadModuleData();
                          } catch (err: any) {
                            showStatus(err.message, 'err');
                          }
                        }}
                        className={`px-2 py-0.5 rounded-sm font-bold text-[10px] cursor-pointer ${
                          u.is_active ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-900'
                        }`}
                      >
                        {u.is_active ? 'Aktif' : 'Pasif'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MOD 10: VERİTABANI VE YEDEKLEME */}
            {activeModule === 'mod_database' && (
              <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="font-black flex items-center gap-1.5">
                    <Database className="w-4 h-4 text-[#0b238c]" /> SQLite Yedekleme & Bütünlük Kontrolü
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await createEncryptedBackup();
                          showStatus(`Şifreli AES-256-GCM yedek alındı: ${res.backup?.filename}`);
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err.message, 'err');
                        }
                      }}
                      className="px-3 py-1.5 bg-[#0b238c] text-white font-extrabold rounded-sm cursor-pointer"
                    >
                      + Şifreli Yedek Al (.tgbackup)
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          const res = await apiJson<any>('/api/backups/create', { method: 'POST' });
                          showStatus(`Yedek alındı: ${res.backup?.filename}`);
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err.message, 'err');
                        }
                      }}
                      className="px-3 py-1.5 bg-emerald-700 text-white font-extrabold rounded-sm cursor-pointer"
                    >
                      + Anında Yedek Al
                    </button>
                  </div>
                </div>

                <div className="p-2 bg-emerald-50 border border-emerald-400 rounded-sm text-[11px] text-emerald-950 font-semibold">
                  100% Yerel SQLite Veritabanı: Müşteri kayıtları, ürünler, stoklar ve satış fişleri yalnızca bu bilgisayarın yerel diskinde tutulur (Bulut DB kullanılmaz).
                </div>

                <div className="space-y-1.5">
                  {backups.map((b) => (
                    <div key={b.filename} className="p-2 border border-slate-300 rounded-sm bg-slate-50 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[11px] flex items-center gap-1.5">
                          <span>{b.filename}</span>
                          {b.encrypted && (
                            <span className="px-1.5 py-0.5 bg-blue-900 text-white rounded-sm text-[9px] font-black">
                              AES-256-GCM
                            </span>
                          )}
                        </span>
                        <span className="text-[10px] text-slate-600 tabular-nums">
                          {Math.round(b.sizeBytes / 1024)} KB • {new Date(b.createdAt).toLocaleString('tr-TR')}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const v = await apiJson('/api/backups/verify', {
                                method: 'POST',
                                body: JSON.stringify({ filename: b.filename }),
                              });
                              setVerifyBackupInfo((prev) => ({ ...prev, [b.filename]: v }));
                            } catch (err: any) {
                              showStatus(err.message, 'err');
                            }
                          }}
                          className="px-2 py-1 bg-[#0b238c] text-white text-[10px] font-bold rounded-sm cursor-pointer"
                        >
                          Bütünlük Doğrula
                        </button>
                        {confirmRestoreFile === b.filename ? (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiJson('/api/backups/restore', {
                                  method: 'POST',
                                  body: JSON.stringify({ filename: b.filename }),
                                });
                                setConfirmRestoreFile(null);
                                showStatus(`${b.filename} yedeğine geri dönüldü.`);
                                await onProductsRefresh();
                              } catch (err: any) {
                                showStatus(err.message, 'err');
                              }
                            }}
                            className="px-2 py-1 bg-red-700 text-white text-[10px] font-black rounded-sm cursor-pointer"
                          >
                            Onayla & Geri Yükle
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmRestoreFile(b.filename)}
                            className="px-2 py-1 bg-amber-600 text-white text-[10px] font-bold rounded-sm cursor-pointer"
                          >
                            Geri Yükle
                          </button>
                        )}
                      </div>
                      {verifyBackupInfo[b.filename] && (
                        <div className="text-[10px] font-mono text-emerald-800 font-bold">
                          Sonuç: {verifyBackupInfo[b.filename].integrityResult} ({verifyBackupInfo[b.filename].tableCount} tablo)
                        </div>
                      )}
                    </div>
                  ))}
                  {backups.length === 0 && <div className="text-slate-500 text-center py-4">Henüz yedek dosyası yok.</div>}
                </div>
              </div>
            )}

            {/* MOD 11: GÜNCELLEME MERKEZİ, ONLINE SİPARİŞ & DIŞ API WEBHOOK */}
            {activeModule === 'mod_integrations' && (
              <div className="space-y-3 text-xs">
                <UpdateCenterPanel onStatus={showStatus} />

                {/* Online Orders Channel Sync (Yemeksepeti / Trendyol / Getir / Web) */}
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5 text-xs">
                  <div className="font-black flex items-center justify-between gap-2 flex-wrap">
                    <span className="flex items-center gap-1.5">
                      <ShoppingCart className="w-4 h-4 text-emerald-700" />
                      <span>Online Sipariş Kanalı &amp; Otomatik Stok Düşümü ({onlineOrders.length})</span>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                    <select
                      value={orderSimForm.platform}
                      onChange={(e) => setOrderSimForm((p) => ({ ...p, platform: e.target.value as any }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white font-bold"
                    >
                      <option value="yemeksepeti">Yemeksepeti</option>
                      <option value="trendyol">Trendyol GO</option>
                      <option value="getir">GetirÇarşı</option>
                      <option value="web">Kendi Web Mağazam</option>
                    </select>
                    <input
                      type="text"
                      placeholder="Müşteri Adı"
                      value={orderSimForm.customerName}
                      onChange={(e) => setOrderSimForm((p) => ({ ...p, customerName: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <select
                      value={orderSimForm.productId}
                      onChange={(e) => setOrderSimForm((p) => ({ ...p, productId: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white"
                    >
                      {products.slice(0, 50).map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.name} (Stok: {pr.stock})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min={1}
                      value={orderSimForm.quantity}
                      onChange={(e) => setOrderSimForm((p) => ({ ...p, quantity: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        const prod = products.find((p) => p.id === orderSimForm.productId) || products[0];
                        if (!prod) {
                          showStatus('Sipariş eşleştirmesi için stokta en az 1 ürün olmalıdır.', 'err');
                          return;
                        }
                        try {
                          await apiJson(`/api/orders/ingest/${orderSimForm.platform}`, {
                            method: 'POST',
                            body: JSON.stringify({
                              externalOrderId: `ORD-${Date.now().toString().slice(-6)}`,
                              customerName: orderSimForm.customerName.trim() || 'Online Müşteri',
                              items: [
                                {
                                  productId: prod.id,
                                  barcode: prod.barcode,
                                  name: prod.name,
                                  quantity: Math.max(1, Number(orderSimForm.quantity) || 1),
                                  unitPrice: prod.price,
                                },
                              ],
                            }),
                          });
                          showStatus(`${orderSimForm.platform.toUpperCase()} siparişi alındı ve stok düşüldü.`);
                          await onProductsRefresh();
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err?.message || 'Sipariş aktarılamadı', 'err');
                        }
                      }}
                      className="px-2.5 py-1.5 bg-[#0b238c] text-white font-extrabold rounded-sm cursor-pointer"
                    >
                      Sipariş Test Aktar
                    </button>
                  </div>

                  {onlineOrders.length > 0 && (
                    <div className="space-y-1 max-h-44 overflow-y-auto">
                      {onlineOrders.slice(0, 12).map((ord) => (
                        <div key={ord.id} className="p-2 bg-slate-50 border border-slate-300 rounded-sm flex justify-between text-[11px]">
                          <div>
                            <span className="font-mono font-bold uppercase text-indigo-800">[{ord.platform}]</span>{' '}
                            <span className="font-bold">{ord.external_order_id}</span> • {ord.customer_name || 'Müşteri'}
                          </div>
                          <span className="font-mono font-black text-emerald-800">
                            {formatTR(Number(ord.grand_total || 0))} TL • {ord.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5 text-xs">
                  <div className="font-black flex items-center gap-1.5">
                    <Webhook className="w-4 h-4 text-[#0b238c]" /> Dış API Webhook Tanımları ({webhooks.length})
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      placeholder="Webhook Adı"
                      value={webhookForm.name}
                      onChange={(e) => setWebhookForm((p) => ({ ...p, name: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <input
                      type="url"
                      placeholder="https://erp.ornek.com/hook"
                      value={webhookForm.targetUrl}
                      onChange={(e) => setWebhookForm((p) => ({ ...p, targetUrl: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiJson('/api/webhooks', { method: 'POST', body: JSON.stringify(webhookForm) });
                          setWebhookForm({ name: '', targetUrl: '', eventType: 'sale.completed' });
                          showStatus('Webhook kaydedildi.');
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err.message, 'err');
                        }
                      }}
                      className="px-3 py-1.5 bg-emerald-700 text-white font-bold rounded-sm cursor-pointer"
                    >
                      + Webhook Ekle
                    </button>
                  </div>
                  {webhooks.map((w) => (
                    <div key={w.id} className="p-2 bg-slate-50 border border-slate-300 rounded-sm flex justify-between text-[11px]">
                      <span className="font-bold">{w.name} ({w.event_type})</span>
                      <span className="font-mono text-slate-600 truncate max-w-[200px]">{w.target_url}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MOD 12: MÜŞTERİ & SADAKAT */}
            {activeModule === 'mod_customers' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black">Yeni Müşteri / Cari Kart</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      placeholder="Ad Soyad / Unvan"
                      value={customerForm.name}
                      onChange={(e) => setCustomerForm((p) => ({ ...p, name: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <input
                      type="text"
                      placeholder="Telefon"
                      value={customerForm.phone}
                      onChange={(e) => setCustomerForm((p) => ({ ...p, phone: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiJson('/api/customers', {
                            method: 'POST',
                            body: JSON.stringify({
                              ...customerForm,
                              creditLimit: Number(customerForm.creditLimit) || 1500,
                            }),
                          });
                          setCustomerForm({ name: '', phone: '', address: '', creditLimit: '2500' });
                          showStatus('Müşteri kartı eklendi.');
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err.message, 'err');
                        }
                      }}
                      className="bg-emerald-700 text-white font-bold rounded-sm cursor-pointer"
                    >
                      + Müşteri Ekle
                    </button>
                  </div>
                </div>

                {paymentDraft && (
                  <div className="bg-blue-50 border border-blue-400 rounded-sm p-2.5 flex items-center gap-2">
                    <input
                      type="number"
                      value={paymentDraft.amount}
                      onChange={(e) => setPaymentDraft((p) => (p ? { ...p, amount: e.target.value } : null))}
                      placeholder="Tahsilat TL"
                      className="w-28 px-2 py-1 border border-slate-400 rounded-sm font-mono font-bold bg-white"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiJson(`/api/customers/${paymentDraft.customerId}/payment`, {
                            method: 'POST',
                            body: JSON.stringify({ amount: Number(paymentDraft.amount), note: paymentDraft.note }),
                          });
                          setPaymentDraft(null);
                          showStatus('Cari tahsilat kaydedildi.');
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err.message, 'err');
                        }
                      }}
                      className="px-3 py-1 bg-emerald-700 text-white font-bold rounded-sm cursor-pointer"
                    >
                      Tahsilatı Kaydet
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentDraft(null)}
                      className="px-2 py-1 bg-slate-300 rounded-sm font-bold cursor-pointer"
                    >
                      İptal
                    </button>
                  </div>
                )}

                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1">
                  {customers.map((c) => (
                    <div key={c.id} className="flex items-center justify-between gap-2 py-1.5 border-b border-slate-200 flex-wrap">
                      <div>
                        <div className="font-bold">{c.name}</div>
                        <div className="text-[10px] text-slate-500">
                          {c.phone || 'Telefon yok'} • Puan: {c.loyalty_points || 0}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className={`font-mono font-black tabular-nums ${c.balance > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                          {formatTR(c.balance)} TL
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const nextOpt = !Boolean(c.whatsapp_opt_in);
                              await apiJson(`/api/customers/${c.id}/whatsapp-optin`, {
                                method: 'PATCH',
                                body: JSON.stringify({ optIn: nextOpt }),
                              });
                              showStatus(
                                nextOpt
                                  ? `${c.name} için WhatsApp bildirim izni açıldı.`
                                  : `${c.name} WhatsApp izni kapatıldı.`
                              );
                              loadModuleData();
                            } catch (err: any) {
                              showStatus(err?.message || 'WhatsApp izni güncellenemedi', 'err');
                            }
                          }}
                          className={`px-2 py-0.5 text-[10px] font-bold rounded-sm cursor-pointer ${
                            c.whatsapp_opt_in
                              ? 'bg-emerald-700 text-white'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {c.whatsapp_opt_in ? 'WA Onaylı' : 'WA İzni Ver'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPaymentDraft({ customerId: c.id, amount: String(Math.max(0, c.balance || 100)), note: 'Tahsilat' })}
                          className="px-2 py-0.5 bg-[#0b238c] text-white text-[10px] font-bold rounded-sm cursor-pointer"
                        >
                          Tahsilat Al
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const data = await exportKvkkCustomer(c.id);
                              setKvkkExportData(data);
                              showStatus(`${c.name} için KVKK veri paketi hazırlandı.`);
                            } catch (err: any) {
                              showStatus(err?.message || 'KVKK dışa aktarım hatası', 'err');
                            }
                          }}
                          className="px-2 py-0.5 bg-slate-700 text-white text-[10px] font-bold rounded-sm cursor-pointer"
                        >
                          KVKK Dışa Aktar
                        </button>
                        {confirmAnonCustomerId === c.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await anonymizeKvkkCustomer(c.id);
                                setConfirmAnonCustomerId(null);
                                showStatus('Müşteri kişisel verileri KVKK kapsamında anonimleştirildi.');
                                loadModuleData();
                              } catch (err: any) {
                                showStatus(err?.message || 'Anonimleştirme hatası', 'err');
                              }
                            }}
                            className="px-2 py-0.5 bg-rose-700 text-white text-[10px] font-black rounded-sm cursor-pointer"
                          >
                            Onayla (KVKK Sil)
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmAnonCustomerId(c.id)}
                            className="px-2 py-0.5 bg-amber-600 text-white text-[10px] font-bold rounded-sm cursor-pointer"
                          >
                            Anonimleştir
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {kvkkExportData && (
                  <div className="bg-slate-900 text-emerald-200 border border-slate-700 rounded-sm p-2.5 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[11px] text-white">KVKK Müşteri Veri Dışa Aktarımı (JSON)</span>
                      <button
                        type="button"
                        onClick={() => setKvkkExportData(null)}
                        className="text-[10px] px-2 py-0.5 bg-slate-700 text-white rounded-sm cursor-pointer"
                      >
                        Kapat
                      </button>
                    </div>
                    <pre className="text-[10px] font-mono overflow-x-auto max-h-40 whitespace-pre-wrap">
                      {JSON.stringify(kvkkExportData, null, 2)}
                    </pre>
                  </div>
                )}
              </div>
            )}

            {/* MOD 13: TEDARİKÇİ & MAL KABUL */}
            {activeModule === 'mod_suppliers' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-2">
                  <div className="font-black flex items-center gap-1"><Truck className="w-4 h-4 text-[#0b238c]" /> Yeni Tedarikçi Ekle</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <input
                      type="text"
                      placeholder="Firma Adı"
                      value={supplierForm.name}
                      onChange={(e) => setSupplierForm((p) => ({ ...p, name: e.target.value }))}
                      className="px-2 py-1 border border-slate-400 rounded-sm"
                    />
                    <input
                      type="text"
                      placeholder="Telefon"
                      value={supplierForm.phone}
                      onChange={(e) => setSupplierForm((p) => ({ ...p, phone: e.target.value }))}
                      className="px-2 py-1 border border-slate-400 rounded-sm"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiJson('/api/suppliers', { method: 'POST', body: JSON.stringify(supplierForm) });
                          setSupplierForm({ name: '', contactName: '', phone: '', taxNumber: '' });
                          showStatus('Tedarikçi eklendi.');
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err.message, 'err');
                        }
                      }}
                      className="bg-emerald-700 text-white font-bold rounded-sm cursor-pointer"
                    >
                      + Tedarikçi
                    </button>
                  </div>
                </div>

                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1.5">
                  <div className="font-black">Satın Alma Siparişi Oluştur</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={poForm.supplierId}
                      onChange={(e) => setPoForm((p) => ({ ...p, supplierId: e.target.value }))}
                      className="px-2 py-1 border border-slate-400 rounded-sm bg-white"
                    >
                      <option value="">Tedarikçi Seçin</option>
                      {supplierData.suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.name}</option>
                      ))}
                    </select>
                    <select
                      value={poForm.productId}
                      onChange={(e) => setPoForm((p) => ({ ...p, productId: e.target.value }))}
                      className="px-2 py-1 border border-slate-400 rounded-sm bg-white"
                    >
                      {products.slice(0, 60).map((pr) => (
                        <option key={pr.id} value={pr.id}>{pr.name}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      placeholder="Miktar"
                      value={poForm.quantity}
                      onChange={(e) => setPoForm((p) => ({ ...p, quantity: e.target.value }))}
                      className="px-2 py-1 border border-slate-400 rounded-sm font-mono"
                    />
                    <input
                      type="number"
                      placeholder="Birim Maliyet TL"
                      value={poForm.unitCost}
                      onChange={(e) => setPoForm((p) => ({ ...p, unitCost: e.target.value }))}
                      className="px-2 py-1 border border-slate-400 rounded-sm font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiJson('/api/purchase-orders', {
                          method: 'POST',
                          body: JSON.stringify({
                            supplierId: poForm.supplierId,
                            items: [{ productId: poForm.productId, quantity: Number(poForm.quantity) || 1, unitCost: Number(poForm.unitCost) || 0 }],
                            notes: poForm.notes,
                          }),
                        });
                        showStatus('Satın alma siparişi oluşturuldu.');
                        loadModuleData();
                      } catch (err: any) {
                        showStatus(err.message, 'err');
                      }
                    }}
                    className="w-full py-1.5 bg-[#0b238c] text-white font-bold rounded-sm cursor-pointer"
                  >
                    Sipariş Oluştur
                  </button>
                </div>

                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1">
                  <div className="font-black">Siparişler ({supplierData.purchaseOrders.length})</div>
                  {supplierData.purchaseOrders.map((po) => (
                    <div key={po.id} className="flex items-center justify-between py-1 border-b border-slate-200 text-[11px]">
                      <div>
                        <span className="font-mono font-bold">{po.order_no}</span> • {po.supplier_name} •{' '}
                        <span className="font-mono font-bold">{formatTR(po.total_amount)} TL</span>
                      </div>
                      {po.status === 'received' ? (
                        <span className="px-2 py-0.5 bg-emerald-100 text-emerald-900 font-bold rounded-sm text-[10px]">
                          Mal Kabul Yapıldı
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await apiJson(`/api/purchase-orders/${po.id}/receive`, { method: 'POST' });
                              showStatus(`${po.order_no} depoya mal kabul edildi.`);
                              await onProductsRefresh();
                              loadModuleData();
                            } catch (err: any) {
                              showStatus(err.message, 'err');
                            }
                          }}
                          className="px-2 py-0.5 bg-emerald-700 text-white font-bold rounded-sm text-[10px] cursor-pointer"
                        >
                          Mal Kabul
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                {/* Auto Purchase Order Suggestions */}
                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1.5">
                  <div className="font-black flex items-center gap-1.5 text-amber-800">
                    <Sparkles className="w-4 h-4" /> Otomatik Sipariş Önerileri ({poSuggestions.length})
                  </div>
                  {poSuggestions.length === 0 ? (
                    <div className="text-[11px] text-slate-500">Şu anda kritik seviyede otomatik sipariş önerisi yok.</div>
                  ) : (
                    poSuggestions.slice(0, 10).map((sugg) => (
                      <div
                        key={sugg.productId}
                        className="flex items-center justify-between gap-2 p-2 bg-amber-50/70 border border-amber-300 rounded-sm text-[11px]"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{sugg.name}</div>
                          <div className="text-[10px] text-slate-600">
                            Mevcut: {sugg.currentStock} • Min: {sugg.minStockAlert} • Tahmini Tutar:{' '}
                            <span className="font-mono font-bold">{formatTR(sugg.estimatedOrderCost || 0)} TL</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPoForm((p) => ({
                              ...p,
                              productId: sugg.productId,
                              quantity: String(sugg.suggestedOrderQty || 10),
                              unitCost: String(sugg.unitCost || 0),
                              notes: 'Otomatik kritik stok siparişi',
                            }));
                            showStatus(`${sugg.name} sipariş formuna aktarıldı.`);
                          }}
                          className="px-2.5 py-1 bg-[#0b238c] text-white font-bold rounded-sm text-[10px] cursor-pointer flex-shrink-0"
                        >
                          Forma Aktar ({sugg.suggestedOrderQty} Adet)
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* MOD 14: KAMPANYA VE AKILLI FİYATLANDIRMA */}
            {activeModule === 'mod_campaigns' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5">
                  <div className="font-black flex items-center gap-1"><Tag className="w-4 h-4 text-red-700" /> Yeni Kampanya & Kâr Marjı Koruması</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      placeholder="Kampanya Adı"
                      value={campaignForm.name}
                      onChange={(e) => setCampaignForm((p) => ({ ...p, name: e.target.value }))}
                      className="col-span-2 px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <select
                      value={campaignForm.campaignType}
                      onChange={(e) => setCampaignForm((p) => ({ ...p, campaignType: e.target.value as any }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white"
                    >
                      <option value="category_discount">Kategori İndirimi</option>
                      <option value="percent_discount">Genel Yüzde İndirim</option>
                      <option value="buy_x_pay_y">2 Al 1 Öde</option>
                      <option value="fixed_bundle">Paket / Set Fiyatı</option>
                    </select>
                    <select
                      value={campaignForm.targetCategory}
                      onChange={(e) => setCampaignForm((p) => ({ ...p, targetCategory: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white"
                    >
                      {sectorCategories.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <input
                      type="number"
                      placeholder="İndirim %"
                      value={campaignForm.discountPercent}
                      onChange={(e) => setCampaignForm((p) => ({ ...p, discountPercent: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                    />
                    <input
                      type="number"
                      placeholder="Min. Kâr Marjı %"
                      value={campaignForm.minMarginPercent}
                      onChange={(e) => setCampaignForm((p) => ({ ...p, minMarginPercent: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiJson('/api/campaigns', {
                          method: 'POST',
                          body: JSON.stringify({
                            ...campaignForm,
                            discountPercent: Number(campaignForm.discountPercent) || 0,
                            minMarginPercent: Number(campaignForm.minMarginPercent) || 10,
                          }),
                        });
                        setCampaignForm((p) => ({ ...p, name: '' }));
                        showStatus('Kampanya kuralı kaydedildi.');
                        loadModuleData();
                      } catch (err: any) {
                        showStatus(err.message, 'err');
                      }
                    }}
                    className="w-full py-1.5 bg-red-700 text-white font-extrabold rounded-sm cursor-pointer"
                  >
                    Kampanyayı Aktifleştir
                  </button>
                  <div className="space-y-1 pt-1">
                    {campaigns.map((c) => (
                      <div key={c.id} className="flex justify-between p-1.5 bg-slate-50 border border-slate-300 rounded-sm text-[11px]">
                        <span className="font-bold">{c.name} ({c.target_category})</span>
                        <span className="font-mono font-bold text-red-700">%{c.discount_percent} (Min Marj %{c.min_margin_percent})</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Smart Pricing Suggestions */}
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black flex items-center gap-1.5 text-[#0b238c]">
                    <Sparkles className="w-4 h-4" /> Akıllı Fiyatlandırma &amp; Marj Optimizasyonu ({priceSuggestions.length})
                  </div>
                  {priceSuggestions.length === 0 ? (
                    <div className="text-[11px] text-slate-500">Mevcut ürün fiyatları hedef kâr marjı aralığında.</div>
                  ) : (
                    priceSuggestions.slice(0, 10).map((ps) => (
                      <div
                        key={ps.productId}
                        className="p-2 bg-slate-50 border border-slate-300 rounded-sm flex flex-wrap items-center justify-between gap-2 text-[11px]"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{ps.name}</div>
                          <div className="text-[10px] text-slate-600">
                            Mevcut: {formatTR(ps.currentPrice)} TL • Maliyet: {formatTR(ps.costPrice)} TL • Marj: %{ps.currentMarginPct} • {ps.reason}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const existing = products.find((p) => p.id === ps.productId);
                            if (!existing) return;
                            try {
                              await apiJson('/api/products/upsert', {
                                method: 'POST',
                                body: JSON.stringify({
                                  ...existing,
                                  price: ps.suggestedPrice,
                                }),
                              });
                              showStatus(`${ps.name} fiyatı ${formatTR(ps.suggestedPrice)} TL olarak güncellendi.`);
                              await onProductsRefresh();
                              loadModuleData();
                            } catch (err: any) {
                              showStatus(err?.message || 'Fiyat güncellenemedi', 'err');
                            }
                          }}
                          className="px-2.5 py-1 bg-emerald-700 text-white font-extrabold rounded-sm text-[10.5px] cursor-pointer"
                        >
                          {formatTR(ps.suggestedPrice)} TL Uygula
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* MOD 15: E-FATURA TASLAK KUYRUĞU */}
            {activeModule === 'mod_einvoice' && (
              <div className="space-y-2.5 text-xs">
                <div className="p-2.5 bg-amber-50 border border-amber-500 rounded-sm text-amber-950 font-semibold">
                  Bilgilendirme: Oluşturulan E-Fatura ve E-Arşiv kayıtları lisanslı GİB özel entegratör API anahtarı bağlanana kadar{' '}
                  <span className="font-mono font-bold">draft_pending_integrator</span> taslak kuyruğunda saklanır; sahte GİB onayı üretilmez.
                </div>
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black flex items-center gap-1"><FileCheck2 className="w-4 h-4 text-[#0b238c]" /> Yeni E-Belge Taslağı</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <select
                      value={einvoiceForm.docType}
                      onChange={(e) => setEinvoiceForm((p) => ({ ...p, docType: e.target.value as any }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white"
                    >
                      <option value="e_arsiv">E-Arşiv Fatura</option>
                      <option value="e_fatura">E-Fatura</option>
                    </select>
                    <input
                      type="text"
                      placeholder="VKN / TCKN"
                      value={einvoiceForm.recipientVkn}
                      onChange={(e) => setEinvoiceForm((p) => ({ ...p, recipientVkn: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                    />
                    <input
                      type="text"
                      placeholder="Alıcı Adı / Unvanı"
                      value={einvoiceForm.recipientTitle}
                      onChange={(e) => setEinvoiceForm((p) => ({ ...p, recipientTitle: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <input
                      type="number"
                      placeholder="Tutar TL"
                      value={einvoiceForm.grandTotal}
                      onChange={(e) => setEinvoiceForm((p) => ({ ...p, grandTotal: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiJson('/api/einvoice/queue', {
                          method: 'POST',
                          body: JSON.stringify({
                            ...einvoiceForm,
                            grandTotal: Number(einvoiceForm.grandTotal) || 0,
                          }),
                        });
                        setEinvoiceForm((p) => ({ ...p, recipientTitle: '', recipientVkn: '' }));
                        showStatus('Taslak belge kuyruğa eklendi.');
                        loadModuleData();
                      } catch (err: any) {
                        showStatus(err.message, 'err');
                      }
                    }}
                    className="w-full py-1.5 bg-[#0b238c] text-white font-bold rounded-sm cursor-pointer"
                  >
                    Taslak Kuyruğuna Ekle
                  </button>
                  <div className="space-y-1">
                    {einvoices.map((ev) => (
                      <div key={ev.id} className="p-1.5 bg-slate-50 border border-slate-300 rounded-sm flex justify-between text-[11px]">
                        <span><strong>{ev.recipient_title}</strong> ({ev.doc_type})</span>
                        <span className="font-mono font-bold">{formatTR(ev.grand_total)} TL • {ev.status}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* MOD 16: ÇOKLU ŞUBE */}
            {activeModule === 'mod_branches' && (
              <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5 text-xs">
                <div className="font-black flex items-center gap-1"><GitBranch className="w-4 h-4 text-[#0b238c]" /> Şube Yönetimi ({branches.length})</div>
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="text"
                    placeholder="Şube Adı"
                    value={branchForm.name}
                    onChange={(e) => setBranchForm((p) => ({ ...p, name: e.target.value }))}
                    className="px-2 py-1.5 border border-slate-400 rounded-sm"
                  />
                  <input
                    type="text"
                    placeholder="Kod (BR-02)"
                    value={branchForm.code}
                    onChange={(e) => setBranchForm((p) => ({ ...p, code: e.target.value }))}
                    className="px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await apiJson('/api/branches', { method: 'POST', body: JSON.stringify(branchForm) });
                        setBranchForm({ name: '', code: '', address: '' });
                        showStatus('Şube eklendi.');
                        loadModuleData();
                      } catch (err: any) {
                        showStatus(err.message, 'err');
                      }
                    }}
                    className="bg-emerald-700 text-white font-bold rounded-sm cursor-pointer"
                  >
                    + Şube Ekle
                  </button>
                </div>
                {branches.map((br) => (
                  <div key={br.id} className="p-2 bg-slate-50 border border-slate-300 rounded-sm flex justify-between text-[11px]">
                    <span className="font-bold">{br.name} ({br.code})</span>
                    <span className="text-slate-600">{br.is_main ? 'Merkez Şube' : 'Şube'}</span>
                  </div>
                ))}
              </div>
            )}

            {/* MOD 17: ÇEVRİMDIŞI SENKRONİZASYON */}
            {activeModule === 'mod_offline' && (
              <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-black flex items-center gap-1.5">
                    <WifiOff className="w-4 h-4 text-amber-700" /> Çevrimdışı Satış Kuyruğu ({pendingOffline.length})
                  </span>
                  <button
                    type="button"
                    onClick={syncOfflineNow}
                    className="px-3 py-1.5 bg-emerald-700 text-white font-extrabold rounded-sm flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Şimdi Senkronize Et</span>
                  </button>
                </div>
                <p className="text-[11px] text-slate-600">
                  İnternet veya sunucu erişimi kesildiğinde yapılan satışlar yerel kuyruğa alınır ve idempotency anahtarıyla tekilleştirilerek geri yüklenir.
                </p>
                {syncLogs.length > 0 && (
                  <div className="space-y-1 pt-1">
                    <div className="font-bold">Son Senkron Kayıtları</div>
                    {syncLogs.slice(0, 10).map((lg) => (
                      <div key={lg.id} className="flex justify-between text-[11px] border-b border-slate-200 py-1 font-mono">
                        <span>{lg.detail || lg.idempotency_key}</span>
                        <span>{new Date(lg.synced_at).toLocaleTimeString('tr-TR')}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* MOD 18: YAPAY ZEKÂ İŞLETME ASİSTANI */}
            {activeModule === 'mod_ai_assistant' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black flex items-center gap-1.5">
                    <Bot className="w-4 h-4 text-sky-700" /> SQLite Veriye Dayalı AI İşletme Asistanı
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      'Kritik stoktaki ürünler hangileri?',
                      'Kâr marjı düşük ürünleri analiz et',
                      'En çok ciro getiren ürünler neler?',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setAiQuestion(preset);
                          askAi(preset);
                        }}
                        className="px-2 py-1 bg-sky-50 hover:bg-sky-100 border border-sky-300 text-sky-900 rounded-sm text-[10px] font-bold cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={aiQuestion}
                      onChange={(e) => setAiQuestion(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && askAi()}
                      placeholder="İşletmeniz hakkında soru sorun..."
                      className="flex-1 px-2.5 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <button
                      type="button"
                      disabled={aiLoading}
                      onClick={() => askAi()}
                      className="px-3 py-1.5 bg-[#0b238c] text-white font-extrabold rounded-sm flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{aiLoading ? 'Analiz...' : 'Sor'}</span>
                    </button>
                  </div>
                </div>

                {aiResponse && (
                  <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                      {(aiResponse.highlights || []).map((h: any) => (
                        <div key={h.label} className="p-1.5 bg-slate-100 border border-slate-300 rounded-sm">
                          <div className="text-[9px] text-slate-500 font-bold">{h.label}</div>
                          <div className="text-[11px] font-black tabular-nums">{h.value}</div>
                        </div>
                      ))}
                    </div>
                    <div className="p-2.5 bg-slate-50 border border-slate-300 rounded-sm whitespace-pre-line text-xs leading-relaxed font-medium text-slate-800">
                      {aiResponse.answer}
                    </div>
                    {(aiResponse.suggestedActions || []).length > 0 && (
                      <div className="space-y-1">
                        <div className="font-bold text-[11px]">Önerilen Aksiyonlar:</div>
                        {aiResponse.suggestedActions.map((act: any) => (
                          <button
                            key={act.title}
                            type="button"
                            onClick={() => setActiveModule(act.routeTarget || 'mod_suppliers')}
                            className="w-full text-left p-2 bg-emerald-50 hover:bg-emerald-100 border border-emerald-400 rounded-sm cursor-pointer"
                          >
                            <div className="font-extrabold text-emerald-950">{act.title}</div>
                            <div className="text-[10px] text-emerald-800">{act.detail}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* MOD 19: FİNANS VE CARİ HESAP */}
            {activeModule === 'mod_finance' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-3 space-y-2">
                  <div className="font-black flex items-center gap-1"><Wallet className="w-4 h-4 text-emerald-700" /> Hızlı Kasa Gelir / Gider Kaydı</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <select
                      value={cashMovForm.type}
                      onChange={(e) => setCashMovForm((p) => ({ ...p, type: e.target.value as any }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white font-bold"
                    >
                      <option value="cash_in">Kasa Girişi (+)</option>
                      <option value="cash_out">Gider / Ödeme (-)</option>
                    </select>
                    <input
                      type="number"
                      placeholder="Tutar TL"
                      value={cashMovForm.amount}
                      onChange={(e) => setCashMovForm((p) => ({ ...p, amount: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm font-mono"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiJson('/api/cash-movements', {
                            method: 'POST',
                            body: JSON.stringify({
                              ...cashMovForm,
                              amount: Number(cashMovForm.amount) || 0,
                              reason: cashMovForm.reason || 'Finans hareketi',
                            }),
                          });
                          setCashMovForm((p) => ({ ...p, amount: '', reason: '' }));
                          showStatus('Kasa hareketi kaydedildi.');
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err.message, 'err');
                        }
                      }}
                      className="bg-emerald-700 text-white font-bold rounded-sm cursor-pointer"
                    >
                      Kaydet
                    </button>
                    <input
                      type="text"
                      placeholder="Açıklama (Kira, Fatura, Tedarikçi ödemesi)"
                      value={cashMovForm.reason}
                      onChange={(e) => setCashMovForm((p) => ({ ...p, reason: e.target.value }))}
                      className="col-span-3 px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                  </div>
                </div>

                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1">
                  <div className="font-black">Son Kasa Hareketleri ({cashMovements.length})</div>
                  {cashMovements.slice(0, 15).map((m) => (
                    <div key={m.id} className="flex justify-between py-1 border-b border-slate-200 text-[11px]">
                      <span>{m.reason}</span>
                      <span className={`font-mono font-bold ${m.type === 'cash_in' ? 'text-emerald-700' : 'text-red-700'}`}>
                        {m.type === 'cash_in' ? '+' : '-'}{formatTR(m.amount)} TL
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* MOD 20: DENETİM GÜNLÜĞÜ */}
            {activeModule === 'mod_audit' && (
              <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1.5 text-xs">
                <div className="font-black flex items-center justify-between gap-2 pb-1.5 border-b border-slate-300 flex-wrap">
                  <span className="flex items-center gap-1">
                    <ScrollText className="w-4 h-4 text-[#0b238c]" /> Değiştirilemez Denetim Kayıtları ({auditLogs.length})
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const r = await verifyAuditChain();
                        setAuditVerifyResult(r);
                        showStatus(
                          r.intact
                            ? `Denetim zinciri sağlam: ${r.checkedCount} kayıt SHA-256 doğrulandı.`
                            : `Denetim zinciri ihlali tespit edildi: ${r.brokenEntryId}`,
                          r.intact ? 'ok' : 'err'
                        );
                      } catch (err: any) {
                        showStatus(err?.message || 'Zincir doğrulanamadı', 'err');
                      }
                    }}
                    className="px-2.5 py-1 bg-[#0b238c] text-white text-[10px] font-bold rounded-sm cursor-pointer"
                  >
                    SHA-256 Zincirini Doğrula
                  </button>
                </div>
                {auditVerifyResult && (
                  <div
                    className={`p-2 rounded-sm border text-[11px] font-bold ${
                      auditVerifyResult.intact
                        ? 'bg-emerald-50 border-emerald-400 text-emerald-900'
                        : 'bg-red-50 border-red-400 text-red-900'
                    }`}
                  >
                    {auditVerifyResult.intact
                      ? `Bütünlük Sağlam: ${auditVerifyResult.checkedCount} denetim kaydı SHA-256 hash zinciriyle doğrulandı.`
                      : `Uyarı: Denetim kaydı bütünlüğü bozuldu (${auditVerifyResult.brokenEntryId}).`}
                  </div>
                )}
                {auditLogs.slice(0, 40).map((lg) => (
                  <div key={lg.id} className="flex justify-between items-center py-1 border-b border-slate-200 text-[10px]">
                    <div>
                      <span className="font-mono font-bold text-[#0b238c]">{lg.action}</span> •{' '}
                      <span>{lg.username || 'system'}</span> •{' '}
                      <span className="text-slate-500">{lg.entity_type}</span>
                    </div>
                    <span className="font-mono text-slate-500">{new Date(lg.created_at).toLocaleString('tr-TR')}</span>
                  </div>
                ))}
              </div>
            )}

            {/* MOD 21: BİLDİRİM MERKEZİ, SESLİ STOK/SKT UYARI & WHATSAPP */}
            {activeModule === 'mod_notifications' && (
              <div className="space-y-2.5 text-xs">
                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1.5">
                  <div className="font-black flex items-center justify-between gap-2 text-red-700 flex-wrap">
                    <span className="flex items-center gap-1">
                      <Bell className="w-4 h-4" /> Canlı Kritik Stok &amp; SKT Uyarıları ({criticalLocalAlerts.length})
                    </span>
                    <div className="flex items-center gap-2 flex-wrap">
                      <label className="flex items-center gap-1.5 px-2 py-1 rounded-sm bg-slate-100 border border-slate-300 text-slate-900 text-[10.5px] font-bold cursor-pointer">
                        <input
                          type="checkbox"
                          checked={criticalStockVoiceEnabled}
                          onChange={async (e) => {
                            const nextVal = e.target.checked;
                            setCriticalStockVoiceEnabled(nextVal);
                            assistantEventBus.updatePrefs({ criticalStockVoiceEnabled: nextVal });
                            const nextFlags = {
                              ...(bizForm.featureFlags || {}),
                              criticalStockVoice: nextVal,
                            };
                            setBizForm((p) => ({ ...p, featureFlags: nextFlags }));
                            if (getAuthToken()) {
                              try {
                                const updated = await apiJson<BusinessProfileState>('/api/business/profile', {
                                  method: 'PUT',
                                  body: JSON.stringify({ featureFlags: nextFlags }),
                                });
                                onProfileUpdated(updated);
                              } catch {
                                // keep local assistant preference if offline
                              }
                            }
                            showStatus(
                              nextVal
                                ? 'Kritik stok sesli uyarısı açıldı.'
                                : 'Kritik stok sesli uyarısı kapatıldı.'
                            );
                          }}
                          className="accent-emerald-700"
                        />
                        <span>Kritik Stok Sesli Uyarı</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const text =
                            criticalLocalAlerts.length === 0
                              ? 'Kritik stok uyarısı bulunmuyor, tüm ürünler yeterli.'
                              : `Dikkat: ${criticalLocalAlerts.length} üründe kritik stok seviyesi tespit edildi. İlk ürün ${criticalLocalAlerts[0].name}, kalan stok ${criticalLocalAlerts[0].stock}.`;
                          assistantEventBus.speakText(text, false).catch(() => {});
                          showStatus('Gemini AI sesiyle kritik stok özeti okunuyor.');
                        }}
                        className="px-2.5 py-1 bg-slate-900 text-amber-300 rounded-sm text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>Sesli Oku (TTS)</span>
                      </button>
                    </div>
                  </div>
                  {criticalLocalAlerts.slice(0, 12).map((p) => (
                    <div key={p.id} className="flex justify-between py-1 border-b border-slate-200 text-[11px]">
                      <span className="font-bold">{p.name}</span>
                      <span className="font-mono text-red-700 font-bold">
                        Stok: {p.stock} / Min: {p.minStockAlert}
                        {p.expiryDate ? ` • SKT: ${p.expiryDate}` : ''}
                      </span>
                    </div>
                  ))}
                </div>

                {/* KVKK Opt-In WhatsApp Composer & Outbox */}
                <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-2">
                  <div className="font-black flex items-center gap-1.5 text-emerald-800">
                    <MessageCircle className="w-4 h-4" /> KVKK Onaylı WhatsApp Müşteri Bildirimi
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
                    <select
                      value={waComposer.customerId}
                      onChange={(e) => setWaComposer((p) => ({ ...p, customerId: e.target.value }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white"
                    >
                      <option value="">Müşteri Seçin...</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} {c.whatsapp_opt_in ? '(Onaylı)' : '(İzin Yok)'}
                        </option>
                      ))}
                    </select>
                    <select
                      value={waComposer.templateType}
                      onChange={(e) => setWaComposer((p) => ({ ...p, templateType: e.target.value as any }))}
                      className="px-2 py-1.5 border border-slate-400 rounded-sm bg-white"
                    >
                      <option value="receipt">Dijital Fiş / Bilgi</option>
                      <option value="order_update">Sipariş Durumu</option>
                      <option value="campaign">Kampanya Duyurusu</option>
                    </select>
                    <input
                      type="text"
                      value={waComposer.messageBody}
                      onChange={(e) => setWaComposer((p) => ({ ...p, messageBody: e.target.value }))}
                      placeholder="Mesaj metni..."
                      className="px-2 py-1.5 border border-slate-400 rounded-sm"
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        if (!waComposer.customerId) {
                          showStatus('Lütfen müşteri seçin.', 'err');
                          return;
                        }
                        try {
                          await apiJson('/api/notifications/whatsapp-send', {
                            method: 'POST',
                            body: JSON.stringify(waComposer),
                          });
                          showStatus('Onaylı müşteriye WhatsApp mesajı kuyruğa eklendi.');
                          loadModuleData();
                        } catch (err: any) {
                          showStatus(err?.message || 'WhatsApp mesajı gönderilemedi', 'err');
                        }
                      }}
                      className="px-3 py-1.5 bg-emerald-700 text-white font-extrabold rounded-sm cursor-pointer"
                    >
                      Mesaj Gönder
                    </button>
                  </div>
                  {whatsappOutbox.length > 0 && (
                    <div className="space-y-1 pt-1 max-h-32 overflow-y-auto">
                      {whatsappOutbox.slice(0, 8).map((msg) => (
                        <div key={msg.id} className="flex justify-between text-[10.5px] py-1 border-b border-slate-200">
                          <span className="truncate max-w-[70%]">{msg.message_body}</span>
                          <span className="font-mono text-emerald-800 font-bold">{msg.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {notifications.length > 0 && (
                  <div className="bg-white border border-slate-400 rounded-sm p-2.5 space-y-1">
                    <div className="font-black">Sistem Bildirimleri ({notifications.length})</div>
                    {notifications.map((n) => (
                      <div key={n.id} className="flex justify-between items-center py-1 border-b border-slate-200 text-[11px]">
                        <div>
                          <div className="font-bold">{n.title}</div>
                          <div className="text-[10px] text-slate-500">{n.message}</div>
                        </div>
                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={async () => {
                              await apiJson(`/api/notifications/${n.id}/read`, { method: 'POST' });
                              loadModuleData();
                            }}
                            className="px-2 py-0.5 bg-slate-800 text-white text-[10px] rounded-sm cursor-pointer"
                          >
                            Okundu
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
          </div>
      </div>
    </div>
  );
};
