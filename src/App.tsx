import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { PosSidebar, PosNavKey } from './components/layout/PosSidebar';
import { PosHeaderBar } from './components/layout/PosHeaderBar';
import { CheckoutScreen } from './components/pos/CheckoutScreen';
import { InventoryScreen } from './components/inventory/InventoryScreen';
import { ReportsScreen } from './components/reports/ReportsScreen';
import { LabelPrintScreen } from './components/inventory/LabelPrintScreen';
import { PosCatalogPanel, PosCategoryKey } from './components/pos/PosCatalogPanel';
import { SectorSetupWizard } from './components/onboarding/SectorSetupWizard';
import { SplashScreen } from './components/onboarding/SplashScreen';
import { WelcomeScreen } from './components/onboarding/WelcomeScreen';
import { LoginModal } from './components/auth/LoginModal';
import { LicenseActivationGate } from './components/auth/LicenseActivationGate';
import { BusinessSettingsHub } from './components/settings/BusinessSettingsHub';
import { storageService, normalizeProductAssetImages } from './services/storageService';
import { hardwareManager } from './services/hardwareService';
import { restartPosApplication } from './services/appRecoveryService';
import { assistantEventBus } from './services/assistantEventBus';
import { TgAiAssistantOverlay } from './components/assistant/TgAiAssistantOverlay';
import { AdminLicenseConsole } from './components/admin/AdminLicenseConsole';
import { DigitalReceiptView } from './components/pos/DigitalReceiptView';
import { CustomerDisplayScreen, publishCustomerDisplayState } from './components/pos/CustomerDisplayScreen';
import { AppLang, getStoredLang, setStoredLang } from './shared/i18n';
import { APP_VERSION } from './shared/appVersion';
import { DesktopAutoUpdateEvent } from './types/pos';
import {
  apiFetch,
  apiJson,
  clearAuthSession,
  getAuthToken,
  getLicenseStatus,
  logoutSession,
  registerUnauthorizedHandler,
  setAuthSession,
} from './services/apiClient';
import {
  DEFAULT_SIDEBAR_ORDER,
  SYSTEM_MODULES_21,
  filterProductsForSectors,
  getActiveSectorsForProfile,
  getCombinedCategoriesForSectors,
  getSectorDefinition,
} from './shared/sectorRegistry';
import { getSectorTheme } from './shared/sectorThemes';
import { getSectorUxProfile } from './shared/sectorUxProfiles';
import { AuthUser, BusinessProfileState, LicenseStatusSummary, Product } from './types/pos';
import {
  Lock,
  RotateCcw,
  RefreshCw,
  ShoppingBag,
  Search,
  UserCheck,
  CheckCircle2,
  Layers,
  LogIn,
  WifiOff,
  KeyRound,
} from 'lucide-react';

const NAV_TITLES: Record<PosNavKey, string> = {
  pos: 'Satış Ekranı',
  add_product: 'Ürün Ekle',
  product_list: 'Ürün Listesi',
  sales_report: 'Satış Raporu',
  revenue_report: 'Ciro Raporu',
  z_report: 'Gün Sonu Z Raporu',
  print_label: 'Etiket Yaz',
  smart_scraper: 'TG Smart Scraper (AI Katalog)',
  business_ops: 'AI & Yönetim Merkezi',
  settings: 'Donanım & 21 Modül Ayarları',
};

const DEFAULT_BUSINESS_PROFILE: BusinessProfileState = {
  businessId: 'biz-default',
  businessName: 'TG PERAKENDE & TİCARET',
  taxNumber: '',
  phone: '',
  address: '',
  primarySector: 'market',
  secondarySectors: [],
  hybridMode: false,
  isSetupComplete: false,
  theme: 'dark',
  enabledModules: SYSTEM_MODULES_21.map((m) => m.id),
  menuOrder: DEFAULT_SIDEBAR_ORDER,
  hiddenMenus: [],
  featureFlags: {},
  setupAnswers: {},
};

function isAdminConsoleRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname;
  const h = window.location.hash;
  const q = new URLSearchParams(window.location.search);
  return (
    p === '/admin-console' ||
    p === '/admin-console/' ||
    h === '#/admin-console' ||
    h === '#admin-console' ||
    q.get('mode') === 'admin-console' ||
    q.get('page') === 'admin-console' ||
    q.get('admin') === '1'
  );
}

export default function App() {
  const [routeTick, setRouteTick] = useState(0);

  useEffect(() => {
    const bump = () => setRouteTick((t) => t + 1);
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.altKey && (e.code === 'KeyA' || e.key.toLowerCase() === 'a')) {
        e.preventDefault();
        window.location.hash = '#/admin-console';
        bump();
      }
    };
    window.addEventListener('hashchange', bump);
    window.addEventListener('popstate', bump);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('hashchange', bump);
      window.removeEventListener('popstate', bump);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  void routeTick;
  if (isAdminConsoleRoute()) {
    return (
      <AdminLicenseConsole
        renderPosPreview={({
          previewKey,
          initialLicenseKey,
          externalAuthSession,
          onDirectAdminTestEnter,
          directAdminTestBusy,
          onAdminRegisterFallback,
        }) => (
          <PosShellApp
            key={previewKey}
            embedded
            initialSkipSplash
            initialLicenseKey={initialLicenseKey}
            externalAuthSession={externalAuthSession}
            onDirectAdminTestEnter={onDirectAdminTestEnter}
            directAdminTestBusy={directAdminTestBusy}
            onAdminRegisterFallback={onAdminRegisterFallback}
          />
        )}
      />
    );
  }

  const currentPath = typeof window !== 'undefined' ? window.location.pathname : '/';
  const currentHash = typeof window !== 'undefined' ? window.location.hash : '';
  if (
    currentPath === '/customer-display' ||
    currentPath === '/customer-display/' ||
    currentHash === '#/customer-display' ||
    currentHash === '#customer-display'
  ) {
    return <CustomerDisplayScreen />;
  }
  const receiptRaw = currentHash.startsWith('#/r/')
    ? currentHash.slice(4)
    : currentPath.startsWith('/r/')
    ? currentPath.slice(3)
    : '';
  if (receiptRaw.length > 0) {
    const token = decodeURIComponent(receiptRaw.split(/[/?#]/)[0] || '');
    if (token) {
      return <DigitalReceiptView token={token} />;
    }
  }
  return <PosShellApp />;
}

export function PosShellApp({
  embedded = false,
  initialSkipSplash = false,
  initialLicenseKey = null,
  externalAuthSession = null,
  onDirectAdminTestEnter,
  directAdminTestBusy = false,
  onAdminRegisterFallback,
}: {
  embedded?: boolean;
  initialSkipSplash?: boolean;
  initialLicenseKey?: string | null;
  externalAuthSession?: { token: string; user: AuthUser; license: LicenseStatusSummary } | null;
  onDirectAdminTestEnter?: () => Promise<void> | void;
  directAdminTestBusy?: boolean;
  onAdminRegisterFallback?: (payload: {
    username: string;
    fullName: string;
    password: string;
    licenseKey: string;
    businessName?: string;
  }) => Promise<{ token: string; user: AuthUser; license: LicenseStatusSummary }>;
} = {}) {
  const [activeNav, setActiveNav] = useState<PosNavKey>('pos');
  const [settingsInitialModule, setSettingsInitialModule] = useState<string>('mod_scale');
  const [isLocked, setIsLocked] = useState(false);

  // Splash Screen, Mandatory License Gate, Pre-Setup Welcome & Auth State
  const [showSplash, setShowSplash] = useState(() => {
    if (initialSkipSplash) return false;
    try {
      return !(typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('pos_preview') === '1');
    } catch {
      return true;
    }
  });
  const [showWelcomeGate, setShowWelcomeGate] = useState(true);
  const [splashRunKey, setSplashRunKey] = useState(0);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatusSummary | null>(null);
  const [requiresAdminSetup, setRequiresAdminSetup] = useState(true);
  const [businessProfile, setBusinessProfile] = useState<BusinessProfileState>(
    DEFAULT_BUSINESS_PROFILE
  );
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [isWizardReconfigure, setIsWizardReconfigure] = useState(false);
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(
    () => storageService.getPendingOfflineSales().length
  );

  // Shared product catalog (strictly empty until user+password+license verification passes)
  const [products, setProducts] = useState<Product[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<PosCategoryKey>('KARMA');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [mobileSection, setMobileSection] = useState<'left' | 'catalog'>('left');

  // Register live metadata synced from always-mounted CheckoutScreen
  const [registerMeta, setRegisterMeta] = useState<{
    invoiceNo: number;
    customerName?: string;
    grandTotal: number;
  }>({ invoiceNo: 1, grandTotal: 0 });

  // Bridge ref so clicking a right-side product card calls live CheckoutScreen addProductToCart
  const addProductToCartRef = useRef<((p: Product) => void) | null>(null);

  // Cross-menu selection bridges
  const [productToEdit, setProductToEdit] = useState<Product | null>(null);
  const [photoToUseInAdd, setPhotoToUseInAdd] = useState<string | null>(null);
  const [prefilledBarcode, setPrefilledBarcode] = useState<string | null>(null);
  const [productForLabel, setProductForLabel] = useState<Product | null>(null);
  const [easyMode, setEasyMode] = useState<boolean>(() => {
    try {
      return typeof localStorage !== 'undefined' && localStorage.getItem('tg_pos_easy_mode_v1') === '1';
    } catch {
      return false;
    }
  });
  const [lang, setLang] = useState<AppLang>(() => getStoredLang());

  // Non-blocking quick toast
  const [quickToast, setQuickToast] = useState<string | null>(null);
  const showQuickToast = useCallback((msg: string) => {
    setQuickToast(msg);
    setTimeout(() => setQuickToast((prev) => (prev === msg ? null : prev)), 2400);
  }, []);

  // Desktop auto-update prompt (never interrupts active cart sale without confirmation)
  const [autoUpdateEvt, setAutoUpdateEvt] = useState<DesktopAutoUpdateEvent | null>(null);
  const [autoUpdateDismissed, setAutoUpdateDismissed] = useState(false);
  const [serverUpdateNotice, setServerUpdateNotice] = useState<{
    version: string;
    compatible: boolean;
    message: string;
    busy?: boolean;
  } | null>(null);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = `TG POS Yazar Kasa v ${APP_VERSION}`;
    }
  }, []);

  useEffect(() => {
    const unsub = window.tgDesktop?.onAutoUpdateEvent?.((evt) => {
      if (evt.phase === 'available' || evt.phase === 'downloading' || evt.phase === 'downloaded') {
        setAutoUpdateDismissed(false);
        setAutoUpdateEvt(evt);
      } else if (evt.phase === 'error') {
        setAutoUpdateEvt(evt);
      }
    });
    return () => {
      unsub?.();
    };
  }, []);

  useEffect(() => {
    if (businessProfile?.featureFlags?.customerDisplay === false) return;
    publishCustomerDisplayState({
      businessName: businessProfile?.businessName || 'TG POS İşletmem',
      receiptNo: '-',
      items: [],
      subtotal: 0,
      discountTotal: 0,
      grandTotal: 0,
      status: 'idle',
      updatedAt: Date.now(),
    });
  }, [businessProfile?.businessName, businessProfile?.featureFlags?.customerDisplay]);

  const syncProductsFromServer = useCallback(async () => {
    try {
      const resp = await apiFetch('/api/products');
      if (!resp.ok) return;
      const serverProducts = await resp.json();
      if (Array.isArray(serverProducts)) {
        const normalized = normalizeProductAssetImages(serverProducts);
        storageService.saveProducts(normalized);
        setProducts(normalized);
      }
    } catch {
      // keep local catalog if offline
    }
  }, []);

  const flushOfflineQueue = useCallback(async () => {
    const pending = storageService.getPendingOfflineSales();
    setOfflineQueueCount(pending.length);
    if (pending.length === 0 || !getAuthToken() || !navigator.onLine) return;

    try {
      const res = await apiJson<{ ok: boolean; syncedCount: number }>('/api/sync/push', {
        method: 'POST',
        body: JSON.stringify({ queuedSales: pending.map((p) => p.payload) }),
      });
      if (res.ok) {
        storageService.clearSyncedOfflineSales(pending.map((p) => p.idempotencyKey));
        setOfflineQueueCount(0);
        showQuickToast(`${res.syncedCount} çevrimdışı fiş sunucuya aktarıldı`);
        await syncProductsFromServer();
      }
    } catch {
      // keep queued for next retry
    }
  }, [showQuickToast, syncProductsFromServer]);

  const hydrateAuthenticatedWorkspace = useCallback(
    async (user: AuthUser, license: LicenseStatusSummary) => {
      setAuthUser(user);
      setLicenseStatus(license);
      setRequiresAdminSetup(false);
      setIsLocked(false);
      try {
        const profRes = await apiFetch('/api/business/profile');
        if (profRes.ok) {
          const prof = (await profRes.json()) as BusinessProfileState;
          setBusinessProfile(prof);
          if (prof.isSetupComplete) {
            setShowWelcomeGate(false);
            setIsWizardOpen(false);
          } else {
            setShowWelcomeGate(true);
            setIsWizardReconfigure(false);
            setIsWizardOpen(true);
          }
        }
      } catch {
        // handled by offline or re-auth
      }
      await syncProductsFromServer();
      await hardwareManager.hydrateFromServer();
      await flushOfflineQueue();
      hardwareManager
        .scanAllHardware()
        .then((scanRes) => {
          if (scanRes?.candidates?.length > 0) {
            showQuickToast(`${scanRes.candidates.length} donanım bağlantı noktası algılandı`);
          }
        })
        .catch(() => {});
    },
    [flushOfflineQueue, showQuickToast, syncProductsFromServer]
  );

  // Initial bootstrap: strictly check license & auth status ONLY with hard 4.5s timeout guard
  useEffect(() => {
    let cancelled = false;
    registerUnauthorizedHandler(() => {
      setAuthUser(null);
      setProducts([]);
      setIsLoginOpen(false);
    });

    const withTimeout = <T,>(promise: Promise<T>, ms = 4500): Promise<T | null> =>
      Promise.race([
        promise,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
      ]);

    const safetyTimer = window.setTimeout(() => {
      if (!cancelled) setIsBootstrapping(false);
    }, 5000);

    const bootstrap = async () => {
      try {
        if (externalAuthSession?.token && externalAuthSession?.user && externalAuthSession?.license) {
          setAuthSession(externalAuthSession.token, externalAuthSession.user);
          await withTimeout(
            hydrateAuthenticatedWorkspace(externalAuthSession.user, externalAuthSession.license),
            4500
          );
          return;
        }
        const [licRes, statusRes] = await Promise.all([
          withTimeout(getLicenseStatus().catch(() => null)),
          withTimeout(apiFetch('/api/auth/status').catch(() => null)),
        ]);
        if (cancelled) return;
        if (licRes) {
          setLicenseStatus(licRes);
        }
        if (statusRes && statusRes.ok) {
          const status = await statusRes.json().catch(() => null);
          if (cancelled || !status) return;
          setRequiresAdminSetup(Boolean(status.requiresSetup));
          if (status.license) {
            setLicenseStatus(status.license);
          }
          if (status.authenticated && status.user && status.license?.licensed && getAuthToken()) {
            await withTimeout(hydrateAuthenticatedWorkspace(status.user, status.license), 4500);
          } else {
            setAuthUser(null);
            setProducts([]);
          }
        }
      } catch {
        if (!cancelled) {
          setAuthUser(null);
          setProducts([]);
        }
      } finally {
        window.clearTimeout(safetyTimer);
        if (!cancelled) setIsBootstrapping(false);
      }
    };

    bootstrap();
    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
      registerUnauthorizedHandler(null);
    };
  }, [externalAuthSession, hydrateAuthenticatedWorkspace]);

  // Sync theme to documentElement
  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light', 'navy');
    root.classList.add(businessProfile.theme || 'dark');
    root.dataset.theme = businessProfile.theme || 'dark';
    storageService.saveTheme(businessProfile.theme || 'dark');
  }, [businessProfile.theme]);

  // Retry offline sync when connection comes back
  useEffect(() => {
    const handleOnline = () => {
      flushOfflineQueue();
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [flushOfflineQueue]);

  // Reset selected catalog category when active sectors change
  useEffect(() => {
    setSelectedCategory('KARMA');
  }, [businessProfile.primarySector, businessProfile.secondarySectors]);

  // Listen only for genuine app-code runtime errors (ignore benign browser, audio, network & ResizeObserver noise)
  useEffect(() => {
    const isBenignNoise = (rawMsg: unknown, filename?: string): boolean => {
      const msg = String(rawMsg || '').trim();
      if (!msg) return true;
      if (filename && (filename.startsWith('chrome-extension://') || filename.startsWith('moz-extension://'))) {
        return true;
      }
      const lower = msg.toLowerCase();
      return (
        lower.includes('resizeobserver') ||
        lower === 'script error.' ||
        lower === 'script error' ||
        lower.includes('aborterror') ||
        lower.includes('user aborted') ||
        lower.includes('websocket') ||
        lower.includes('vite') ||
        lower.includes('audiocontext') ||
        lower.includes('notallowederror') ||
        lower.includes('decodeaudiodata') ||
        lower.includes('failed to fetch') ||
        lower.includes('networkerror') ||
        lower.includes('load failed') ||
        lower.includes('network request failed') ||
        lower.includes('401') ||
        lower.includes('unauthorized')
      );
    };

    const onWinError = (ev: ErrorEvent) => {
      if (ev?.message && !isBenignNoise(ev.message, ev.filename)) {
        assistantEventBus.emitEvent({ type: 'error', detail: ev.message.slice(0, 90), urgent: false });
      }
    };
    const onUnhandled = (ev: PromiseRejectionEvent) => {
      const msg = typeof ev?.reason === 'string' ? ev.reason : ev?.reason?.message;
      if (msg && !isBenignNoise(msg)) {
        assistantEventBus.emitEvent({ type: 'error', detail: String(msg).slice(0, 90), urgent: false });
      }
    };
    window.addEventListener('error', onWinError);
    window.addEventListener('unhandledrejection', onUnhandled);
    return () => {
      window.removeEventListener('error', onWinError);
      window.removeEventListener('unhandledrejection', onUnhandled);
    };
  }, []);

  const activeSectorDef = useMemo(
    () => getSectorDefinition(businessProfile.primarySector),
    [businessProfile.primarySector]
  );

  const activeSectorTheme = useMemo(
    () => getSectorTheme(businessProfile.primarySector),
    [businessProfile.primarySector]
  );

  const activeSectorUx = useMemo(
    () => getSectorUxProfile(businessProfile.primarySector),
    [businessProfile.primarySector]
  );

  const activeSectorKeys = useMemo(
    () =>
      getActiveSectorsForProfile(
        businessProfile.primarySector,
        businessProfile.secondarySectors,
        businessProfile.hybridMode
      ),
    [businessProfile.primarySector, businessProfile.secondarySectors, businessProfile.hybridMode]
  );

  const sectorScopedProducts = useMemo(
    () =>
      filterProductsForSectors(
        products,
        businessProfile.primarySector,
        businessProfile.secondarySectors,
        businessProfile.hybridMode
      ),
    [
      products,
      businessProfile.primarySector,
      businessProfile.secondarySectors,
      businessProfile.hybridMode,
    ]
  );

  const sectorCategories = useMemo(
    () =>
      getCombinedCategoriesForSectors(
        businessProfile.primarySector,
        businessProfile.hybridMode ? businessProfile.secondarySectors : []
      ),
    [businessProfile.primarySector, businessProfile.hybridMode, businessProfile.secondarySectors]
  );

  useEffect(() => {
    setSelectedCategory('KARMA');
  }, [businessProfile.primarySector]);

  const handleSelectNav = (nav: PosNavKey) => {
    if (nav === 'smart_scraper') {
      setSettingsInitialModule('mod_scraper');
      setActiveNav('settings');
      setMobileSection('left');
      return;
    }
    if (nav === 'business_ops') {
      setSettingsInitialModule('mod_ai_assistant');
      setActiveNav('settings');
      setMobileSection('left');
      return;
    }
    setActiveNav(nav);
    setMobileSection('left');
  };

  const handleMetaChange = useCallback(
    (meta: { invoiceNo: number; customerName?: string; grandTotal: number }) => {
      setRegisterMeta(meta);
    },
    []
  );

  const handleRightCatalogProductClick = (product: Product) => {
    if (activeNav === 'product_list') {
      setProductToEdit(product);
      setMobileSection('left');
      return;
    }
    if (activeNav === 'add_product') {
      if (product.image) {
        setPhotoToUseInAdd(product.image);
      } else {
        showQuickToast(`"${product.name}" seçildi (fotoğrafsız)`);
      }
      setMobileSection('left');
      return;
    }
    if (activeNav === 'print_label') {
      setProductForLabel(product);
      return;
    }

    // For Satış Ekranı & Report/Settings screens: add directly to active register cart
    addProductToCartRef.current?.(product);
    if (activeNav !== 'pos') {
      showQuickToast(`${product.name} sepete eklendi`);
    }
  };

  const openReconfigureWizard = async () => {
    if (!getAuthToken() || !authUser || !licenseStatus?.licensed) {
      setIsLoginOpen(true);
      showQuickToast('Sektör değiştirmek için lisanslı operatör girişi yapın');
      return;
    }
    setIsWizardReconfigure(true);
    setIsWizardOpen(true);
  };

  const formatTR = (n: number) => n.toFixed(2).replace('.', ',');

  const handleReplaySplash = useCallback(() => {
    setSplashRunKey((k) => k + 1);
    setShowSplash(true);
  }, []);

  const isFullyAuthorized = Boolean(authUser && licenseStatus?.licensed && getAuthToken());
  const showFullPageEntrance =
    isFullyAuthorized && ((isWizardOpen && !isWizardReconfigure) || !businessProfile.isSetupComplete);

  // Emit screen-contextual TG AI bubble only inside authenticated + licensed session
  useEffect(() => {
    if (showSplash || isBootstrapping || !isFullyAuthorized || showFullPageEntrance) return;
    assistantEventBus.emitEvent({ type: 'screen_changed', nav: activeNav });
  }, [activeNav, showSplash, isBootstrapping, isFullyAuthorized, showFullPageEntrance]);

  // Silent automatic background update check (never exposes update source / GitHub to customers)
  useEffect(() => {
    if (showSplash || isBootstrapping || !isFullyAuthorized || showFullPageEntrance) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const res = await apiFetch('/api/updates/check', { method: 'POST' });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as {
          status?: string;
          availableUpdate?: {
            version?: string;
            compatible?: boolean;
            compatibilityMessage?: string;
          } | null;
        };
        if (
          !cancelled &&
          data?.availableUpdate?.version &&
          data.status === 'update_available'
        ) {
          setAutoUpdateDismissed(false);
          setServerUpdateNotice({
            version: String(data.availableUpdate.version),
            compatible: Boolean(data.availableUpdate.compatible),
            message: 'TG POS için yeni sürüm yayınlandı. Verileriniz korunarak güncellenir.',
          });
        }
      } catch {
        // Silent offline fallback
      }
    }, 3500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showSplash, isBootstrapping, isFullyAuthorized, showFullPageEntrance]);

  const handleAssistantNavigate = useCallback(
    (target: string) => {
      if (!isFullyAuthorized || showFullPageEntrance) return;
      if (target === 'settings_hardware') {
        setSettingsInitialModule('mod_scale');
        setActiveNav('settings');
      } else if (target === 'smart_scraper') {
        setSettingsInitialModule('mod_scraper');
        setActiveNav('settings');
      } else if (target === 'business_ops') {
        setSettingsInitialModule('mod_ai_assistant');
        setActiveNav('settings');
      } else if (
        target === 'pos' ||
        target === 'add_product' ||
        target === 'product_list' ||
        target === 'sales_report' ||
        target === 'revenue_report' ||
        target === 'z_report' ||
        target === 'print_label' ||
        target === 'settings'
      ) {
        setActiveNav(target);
      }
    },
    [isFullyAuthorized, showFullPageEntrance]
  );

  if (showSplash) {
    return <SplashScreen key={splashRunKey} onComplete={() => setShowSplash(false)} />;
  }

  if (isBootstrapping) {
    return (
      <div
        className={`${
          embedded ? 'h-full w-full' : 'h-screen w-screen'
        } bg-[#020714] text-white flex flex-col items-center justify-center gap-3 select-none`}
      >
        <img
          src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
          alt="TG POS"
          className="w-14 h-14 object-contain"
        />
        <div className="text-sm font-extrabold tracking-wide">TG Yazar Kasa POS Başlatılıyor...</div>
        <div className="text-xs text-sky-300">Lisans ve güvenlik doğrulaması kontrol ediliyor</div>
      </div>
    );
  }

  // ZERO-BYPASS MANDATORY LICENSE & AUTHENTICATION GATE
  if (!isFullyAuthorized) {
    return (
      <LicenseActivationGate
        embedded={embedded}
        initialLicenseKey={initialLicenseKey}
        onDirectAdminTestEnter={onDirectAdminTestEnter}
        directAdminTestBusy={directAdminTestBusy}
        onAdminRegisterFallback={onAdminRegisterFallback}
        licenseStatus={licenseStatus}
        requiresAdminSetup={requiresAdminSetup}
        onReplaySplash={handleReplaySplash}
        onAuthenticated={async (user, license) => {
          await hydrateAuthenticatedWorkspace(user, license);
          showQuickToast(`Hoş geldiniz, ${user.fullName}`);
        }}
      />
    );
  }

  if (showFullPageEntrance) {
    return (
      <>
        {showWelcomeGate ? (
          <WelcomeScreen
            embedded={embedded}
            hasExistingSetup={businessProfile.isSetupComplete}
            licenseStatus={licenseStatus}
            username={authUser?.username}
            onStartSetup={() => {
              setShowWelcomeGate(false);
              setIsWizardReconfigure(false);
              setIsWizardOpen(true);
            }}
            onReplaySplash={handleReplaySplash}
            onLogout={async () => {
              await logoutSession();
              setAuthUser(null);
              setProducts([]);
            }}
            onEnterPos={
              businessProfile.isSetupComplete
                ? async () => {
                    assistantEventBus.emitEvent({
                      type: 'pos_ready',
                      sectorName: getSectorDefinition(businessProfile.primarySector).name,
                    });
                    setShowWelcomeGate(false);
                    setIsWizardOpen(false);
                  }
                : undefined
            }
          />
        ) : (
          <SectorSetupWizard
            isOpen
            embedded={embedded}
            mode="entrance"
            requiresAdminSetup={requiresAdminSetup}
            initialProfile={businessProfile}
            isReconfigure={false}
            onCompleted={async (profile, createdUser) => {
              setBusinessProfile(profile);
              if (createdUser) {
                setAuthUser(createdUser);
                setRequiresAdminSetup(false);
              }
              assistantEventBus.emitEvent({
                type: 'pos_ready',
                sectorName: getSectorDefinition(profile.primarySector).name,
              });
              setIsWizardOpen(false);
              setShowWelcomeGate(false);
              setActiveNav('pos');
              await syncProductsFromServer();
              showQuickToast(`${getSectorDefinition(profile.primarySector).name} kurulumu uygulandı`);
            }}
          />
        )}
        <TgAiAssistantOverlay
          activeContext={showWelcomeGate ? 'welcome' : 'setup_wizard'}
          onNavigate={handleAssistantNavigate}
        />
      </>
    );
  }

  return (
    <div
      style={{ backgroundColor: activeSectorTheme.workspaceBg }}
      className={`${
        embedded ? 'h-full w-full' : 'h-screen w-screen'
      } overflow-hidden flex flex-col md:flex-row font-sans select-none text-slate-100 transition-colors duration-300`}
    >
      {/* ZONE 1: Sektör Temalı Renkli Cam Menü Çubuğu */}
      <PosSidebar
        activeNav={activeNav}
        onSelectNav={handleSelectNav}
        onExitClick={() => setIsLocked(true)}
        menuOrder={businessProfile.menuOrder}
        hiddenMenus={businessProfile.hiddenMenus}
        sectorKey={businessProfile.primarySector}
      />

      {/* MAIN CONTENT RIGHT OF SIDEBAR: Sector Top Bar + Unified 3-Zone Workspace */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden relative">
        {/* Shared Top Sector Bar */}
        <PosHeaderBar
          sectorKey={businessProfile.primarySector}
          leftContent={
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black tracking-tight text-white truncate">
                  {businessProfile.businessName || 'TG Yazar Kasa POS'}
                </div>
                <div className="text-[10px] font-semibold text-sky-300/85 tabular-nums truncate">
                  {activeNav === 'pos'
                    ? `FİŞ NO: ${registerMeta.invoiceNo}`
                    : `${NAV_TITLES[activeNav].toUpperCase()} • FİŞ NO: ${registerMeta.invoiceNo}`}
                </div>
              </div>
              <button
                type="button"
                onClick={openReconfigureWizard}
                title="Aktif Sektörü Değiştir"
                className="hidden sm:inline-flex items-center gap-1.5 bg-[#081a38] hover:bg-[#0d2754] border border-[#1a4991] px-2.5 py-1 rounded-md text-[11px] font-bold text-slate-100 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Layers className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {activeSectorDef.name}
                  {businessProfile.secondarySectors.length > 0 &&
                    ` +${businessProfile.secondarySectors.length}`}
                </span>
              </button>
              {registerMeta.customerName && (
                <span className="hidden md:inline-flex items-center gap-1 bg-[#081a38] border border-[#1a4991] px-2.5 py-1 rounded-md text-[11px] font-semibold text-sky-200 whitespace-nowrap">
                  <UserCheck className="w-3.5 h-3.5 text-sky-400" />
                  {registerMeta.customerName}
                </span>
              )}
            </div>
          }
          rightPrefix={
            <div className="flex items-center gap-1.5">
              {offlineQueueCount > 0 && (
                <button
                  type="button"
                  onClick={() => flushOfflineQueue()}
                  title="Bekleyen çevrimdışı fişleri senkronize et"
                  className="inline-flex items-center gap-1 bg-amber-500 text-slate-950 px-2.5 py-1 rounded-md text-[11px] font-black cursor-pointer whitespace-nowrap"
                >
                  <WifiOff className="w-3.5 h-3.5" />
                  <span className="tabular-nums">{offlineQueueCount} Bekleyen</span>
                </button>
              )}

              {activeNav !== 'pos' && registerMeta.grandTotal > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveNav('pos')}
                  className="hidden sm:inline-flex items-center gap-1 bg-emerald-950/75 hover:bg-emerald-900/85 border border-emerald-500/45 px-2.5 py-1 rounded-md text-[11px] font-extrabold text-emerald-300 cursor-pointer whitespace-nowrap"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span className="tabular-nums">Sepet: {formatTR(registerMeta.grandTotal)} TL</span>
                </button>
              )}

              {licenseStatus?.keyHint && (
                <span
                  data-testid="header-license-badge"
                  title={`Aktif Lisans (${licenseStatus.plan || 'ENTERPRISE_22'})`}
                  className="hidden xl:inline-flex items-center gap-1 bg-[#031814] border border-emerald-500/40 px-2.5 py-1 rounded-md text-[11px] font-mono font-bold text-emerald-300 whitespace-nowrap"
                >
                  <KeyRound className="w-3 h-3 text-emerald-400" />
                  <span>{licenseStatus.keyHint}</span>
                </span>
              )}

              <button
                type="button"
                data-testid="header-restart-app-btn"
                onClick={() => restartPosApplication()}
                title="Donma veya kasma durumunda verileri koruyarak uygulamayı yeniden başlatır"
                className="inline-flex items-center gap-1 bg-[#081a38] hover:bg-[#0e2a59] border border-[#194688] px-2.5 py-1 rounded-md text-[11px] font-bold text-slate-200 cursor-pointer transition-colors whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5 text-amber-300" />
                <span className="hidden md:inline">Yeniden Başlat</span>
              </button>

              <button
                type="button"
                onClick={() => setIsLoginOpen(true)}
                className="hidden sm:inline-flex items-center gap-1.5 bg-[#081a38] hover:bg-[#0e2a59] border border-[#194688] px-2.5 py-1 rounded-md text-[11px] font-bold text-slate-100 cursor-pointer transition-colors whitespace-nowrap"
                title="Operatör Değiştir / Oturum Aç"
              >
                <LogIn className="w-3.5 h-3.5 text-emerald-400" />
                <span>{authUser ? authUser.fullName : 'Oturum Aç'}</span>
              </button>
            </div>
          }
        />

        {/* Mobile (< lg) Switcher between Left Menu Workspace and Right Product Catalog */}
        {activeNav !== 'settings' && (
          <div className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-[#040c1d] border-b border-[#143b75] flex-shrink-0">
          <button
            type="button"
            onClick={() => setMobileSection('left')}
            className={`py-1.5 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer border ${
              mobileSection === 'left'
                ? 'bg-[#0284c7] border-sky-400 text-white shadow'
                : 'bg-[#081833] border-[#153c76] text-slate-200'
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
            <span>
              {activeNav === 'pos'
                ? `KASA (${formatTR(registerMeta.grandTotal)} TL)`
                : NAV_TITLES[activeNav].toUpperCase()}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileSection('catalog')}
            className={`py-1.5 rounded-md text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer border ${
              mobileSection === 'catalog'
                ? 'bg-emerald-600 border-emerald-400 text-white shadow'
                : 'bg-[#081833] border-[#153c76] text-slate-200'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>ÜRÜN &amp; KATEGORİ ({sectorScopedProducts.length})</span>
          </button>
        </div>
        )}

        {quickToast && (
          <div className="fixed top-12 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-md shadow-lg border bg-emerald-700 text-white border-emerald-400 text-xs font-bold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{quickToast}</span>
          </div>
        )}

        {serverUpdateNotice && !autoUpdateDismissed && !autoUpdateEvt && (
          <div
            data-testid="silent-update-notification"
            className="fixed bottom-4 right-4 z-50 max-w-sm bg-[#0b1325] border border-sky-400/70 text-slate-100 rounded-md shadow-2xl p-3 text-xs space-y-2"
          >
            <div className="font-extrabold text-sky-300 flex items-center justify-between gap-2">
              <span>Yeni Güncelleme Yayınlandı (v {serverUpdateNotice.version})</span>
              <button
                type="button"
                onClick={() => setAutoUpdateDismissed(true)}
                className="text-slate-400 hover:text-white font-bold px-1 cursor-pointer"
              >
                ×
              </button>
            </div>
            <div className="text-[11px] text-slate-300">
              {registerMeta.grandTotal > 0
                ? 'Aktif sepetiniz tamamlandıktan sonra güvenli şekilde güncelleyebilirsiniz.'
                : serverUpdateNotice.message}
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              <button
                type="button"
                disabled={Boolean(serverUpdateNotice.busy) || registerMeta.grandTotal > 0}
                onClick={async () => {
                  setServerUpdateNotice((prev) => (prev ? { ...prev, busy: true } : prev));
                  try {
                    const prepResp = await apiFetch('/api/updates/prepare', { method: 'POST' });
                    if (prepResp.ok) {
                      showQuickToast(`v ${serverUpdateNotice.version} indirildi ve kuruluma hazır!`);
                      setServerUpdateNotice(null);
                    } else {
                      setSettingsInitialModule('mod_integrations');
                      setActiveNav('settings');
                      setAutoUpdateDismissed(true);
                    }
                  } catch {
                    setSettingsInitialModule('mod_integrations');
                    setActiveNav('settings');
                    setAutoUpdateDismissed(true);
                  }
                }}
                className="px-3 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-bold text-[11px] cursor-pointer"
              >
                {serverUpdateNotice.busy ? 'Hazırlanıyor...' : 'Şimdi Güncelle'}
              </button>
              <button
                type="button"
                onClick={() => setAutoUpdateDismissed(true)}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-[11px] cursor-pointer"
              >
                Daha Sonra
              </button>
            </div>
          </div>
        )}

        {autoUpdateEvt && !autoUpdateDismissed && (autoUpdateEvt.phase === 'available' || autoUpdateEvt.phase === 'downloading' || autoUpdateEvt.phase === 'downloaded') && (
          <div className="fixed bottom-4 right-4 z-50 max-w-sm bg-[#0b1325] border border-emerald-500/60 text-slate-100 rounded-md shadow-2xl p-3 text-xs space-y-2">
            <div className="font-extrabold text-emerald-300 flex items-center justify-between gap-2">
              <span>
                {autoUpdateEvt.phase === 'downloaded'
                  ? `Güncelleme Hazır (v ${autoUpdateEvt.version})`
                  : autoUpdateEvt.phase === 'downloading'
                  ? `Güncelleme İndiriliyor (%${autoUpdateEvt.percent ?? 0})`
                  : `Yeni Güncelleme Yayınlandı (v ${autoUpdateEvt.version})`}
              </span>
              <button
                type="button"
                onClick={() => setAutoUpdateDismissed(true)}
                className="text-slate-400 hover:text-white font-bold px-1 cursor-pointer"
              >
                ×
              </button>
            </div>
            <div className="text-[11px] text-slate-300">
              {registerMeta.grandTotal > 0
                ? 'Aktif sepetinizdeki satış devam ediyor; satış tamamlanmadan uygulama kapatılmaz.'
                : autoUpdateEvt.message}
            </div>
            <div className="flex items-center gap-2 pt-0.5">
              {autoUpdateEvt.phase === 'available' && (
                <button
                  type="button"
                  onClick={() => window.tgDesktop?.updaterDownload?.()}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer"
                >
                  Şimdi Güncelle
                </button>
              )}
              {autoUpdateEvt.phase === 'downloaded' && (
                <button
                  type="button"
                  disabled={registerMeta.grandTotal > 0}
                  onClick={() => window.tgDesktop?.updaterInstall?.()}
                  className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-bold text-[11px] cursor-pointer"
                >
                  {registerMeta.grandTotal > 0 ? 'Önce Satışı Tamamlayın' : 'Kur ve Yeniden Başlat'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setAutoUpdateDismissed(true)}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-[11px] cursor-pointer"
              >
                Daha Sonra
              </button>
            </div>
          </div>
        )}

        {/* ZONES 2 (Active Menu Panel) + 3 (Categories) + 4 (Product Showcase) — Direction & Proportions adapt per Sector */}
        <main
          style={{ backgroundColor: activeSectorTheme.workspaceBg }}
          data-sector-architecture={activeSectorUx.architecture}
          className={`flex-1 min-h-0 flex overflow-hidden p-2 gap-2 transition-colors duration-300 ${
            activeNav === 'pos' && activeSectorUx.catalogFirst ? 'lg:flex-row-reverse' : ''
          }`}
        >
          {/* Register / Left Menu Workspace */}
          <div
            className={`${
              activeNav === 'settings' || activeNav === 'product_list'
                ? 'flex-1 flex'
                : activeNav === 'pos'
                ? `${activeSectorUx.registerFlexClass} ${mobileSection === 'catalog' ? 'hidden lg:flex' : 'flex'}`
                : `flex-[46] ${mobileSection === 'catalog' ? 'hidden lg:flex' : 'flex'}`
            } min-w-0 h-full overflow-hidden flex-col`}
          >
            {/* Keep CheckoutScreen mounted so active cart, numpad & customer persist across menus */}
            <div className={activeNav === 'pos' ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
              <CheckoutScreen
                embedded
                products={sectorScopedProducts}
                onProductsChange={setProducts}
                onAddProductRef={addProductToCartRef}
                onSearchQueryChange={setSearchQuery}
                onMetaChange={handleMetaChange}
                businessProfile={businessProfile}
                currentUser={authUser}
                onOfflineQueueChange={setOfflineQueueCount}
                onSalesUpdated={syncProductsFromServer}
                easyMode={easyMode}
                lang={lang}
                onNavigateToAddProductWithBarcode={(code) => {
                  setPrefilledBarcode(code);
                  setActiveNav('add_product');
                  setMobileSection('left');
                }}
              />
            </div>

            {(activeNav === 'product_list' || activeNav === 'add_product') && (
              <InventoryScreen
                embedded
                mode={activeNav === 'add_product' ? 'add' : 'list'}
                products={sectorScopedProducts}
                onProductsChange={setProducts}
                onRefreshProducts={syncProductsFromServer}
                businessProfile={businessProfile}
                onSwitchMode={(nextMode) =>
                  setActiveNav(nextMode === 'add' ? 'add_product' : 'product_list')
                }
                externalProductToEdit={productToEdit}
                onExternalProductToEditHandled={() => setProductToEdit(null)}
                externalPhotoToUse={photoToUseInAdd}
                onExternalPhotoToUseHandled={() => setPhotoToUseInAdd(null)}
                prefilledBarcode={prefilledBarcode}
                onPrefilledBarcodeHandled={() => setPrefilledBarcode(null)}
              />
            )}

            {activeNav === 'sales_report' && (
              <ReportsScreen embedded initialTab="history" businessProfile={businessProfile} />
            )}
            {activeNav === 'revenue_report' && (
              <ReportsScreen embedded initialTab="analytics" businessProfile={businessProfile} />
            )}
            {activeNav === 'z_report' && (
              <ReportsScreen embedded initialTab="zreport" businessProfile={businessProfile} />
            )}

            {activeNav === 'print_label' && (
              <LabelPrintScreen
                embedded
                products={sectorScopedProducts}
                businessProfile={businessProfile}
                externalSelectedProduct={productForLabel}
                onExternalProductHandled={() => setProductForLabel(null)}
              />
            )}

            {activeNav === 'settings' && (
              <BusinessSettingsHub
                initialModule={settingsInitialModule}
                businessProfile={businessProfile}
                products={sectorScopedProducts}
                currentUser={authUser}
                onProfileUpdated={(next) => {
                  setBusinessProfile(next);
                  syncProductsFromServer();
                }}
                onProductsRefresh={syncProductsFromServer}
                onOpenWizard={openReconfigureWizard}
                onNavigatePos={(nav) => handleSelectNav(nav)}
                onOpenLoginModal={() => setIsLoginOpen(true)}
                onOfflineSynced={() => setOfflineQueueCount(0)}
                onReplaySplash={handleReplaySplash}
                onUserUpdated={(nextUser) => setAuthUser(nextUser)}
                onSessionInvalidated={() => {
                  clearAuthSession();
                  setAuthUser(null);
                  setIsLoginOpen(true);
                }}
                easyMode={easyMode}
                onToggleEasyMode={(val) => {
                  setEasyMode(val);
                  try {
                    if (typeof localStorage !== 'undefined') {
                      localStorage.setItem('tg_pos_easy_mode_v1', val ? '1' : '0');
                    }
                  } catch {
                    // ignore
                  }
                }}
                lang={lang}
                onChangeLang={(nextLang) => {
                  setLang(nextLang);
                  setStoredLang(nextLang);
                }}
              />
            )}
          </div>

          {/* ZONES 3 & 4: Persistent Category Strip + Sector Product Showcase */}
          <div
            className={`${
              activeNav === 'settings' || activeNav === 'product_list'
                ? 'hidden'
                : activeNav === 'pos'
                ? `${activeSectorUx.catalogFlexClass} ${mobileSection === 'left' ? 'hidden lg:flex' : 'flex'}`
                : `flex-[54] ${mobileSection === 'left' ? 'hidden lg:flex' : 'flex'}`
            } min-w-0 h-full overflow-hidden gap-2`}
          >
            <PosCatalogPanel
              products={sectorScopedProducts}
              categories={sectorCategories}
              activeSectors={activeSectorKeys}
              primarySector={businessProfile.primarySector}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              searchQuery={activeNav === 'pos' ? searchQuery : ''}
              onProductClick={handleRightCatalogProductClick}
            />
          </div>
        </main>
      </div>

      {/* 3-Step Intelligent Sector Reconfiguration Modal (inside active POS) */}
      <SectorSetupWizard
        isOpen={isWizardOpen && isWizardReconfigure}
        mode="reconfigure_modal"
        requiresAdminSetup={requiresAdminSetup}
        initialProfile={businessProfile}
        isReconfigure
        onClose={() => setIsWizardOpen(false)}
        onCompleted={async (profile, createdUser) => {
          setBusinessProfile(profile);
          if (createdUser) {
            setAuthUser(createdUser);
            setRequiresAdminSetup(false);
          }
          setIsWizardOpen(false);
          await syncProductsFromServer();
          showQuickToast(`${getSectorDefinition(profile.primarySector).name} kurulumu uygulandı`);
        }}
      />

      {/* Operator Login Modal */}
      <LoginModal
        isOpen={isLoginOpen}
        onClose={() => setIsLoginOpen(false)}
        onAuthenticated={async (user, lic) => {
          await hydrateAuthenticatedWorkspace(user, lic || licenseStatus!);
          setIsLoginOpen(false);
          showQuickToast(`Hoş geldiniz, ${user.fullName}`);
        }}
      />

      {/* Session Lock / Exit Confirmation Overlay */}
      {isLocked && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-300 rounded-md shadow-2xl max-w-sm w-full p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-slate-900 text-white flex items-center justify-center mx-auto">
              <Lock className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">Kasa Oturumu Kilitlendi</h2>
              <p className="text-xs text-slate-500 mt-1">
                {authUser ? `${authUser.fullName} oturumu` : 'Kasa oturumu'} geçici olarak kilitlendi.
                Satışa devam etmek için kilidi açın.
              </p>
            </div>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  setIsLocked(false);
                  setActiveNav('pos');
                }}
                className="w-full py-2.5 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white font-bold text-sm flex items-center justify-center gap-2 shadow cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Kasa Ekranına Dön</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await logoutSession();
                  setAuthUser(null);
                  setProducts([]);
                  setIsLocked(false);
                }}
                className="w-full py-2 rounded-sm bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs cursor-pointer"
              >
                Oturumu Kapat (Lisans &amp; Giriş Ekranına Dön)
              </button>
            </div>
          </div>
        </div>
      )}
      {/* TG AI Assistant 3D Companion */}
      <TgAiAssistantOverlay
        activeContext={activeNav}
        onNavigate={handleAssistantNavigate}
        avoidSidebar
      />
    </div>
  );
}
