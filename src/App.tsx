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
import { BusinessSettingsHub } from './components/settings/BusinessSettingsHub';
import { storageService, normalizeProductAssetImages } from './services/storageService';
import { hardwareManager } from './services/hardwareService';
import { restartPosApplication } from './services/appRecoveryService';
import { assistantEventBus } from './services/assistantEventBus';
import { TgAiAssistantOverlay } from './components/assistant/TgAiAssistantOverlay';
import {
  apiFetch,
  apiJson,
  clearAuthSession,
  getAuthToken,
  logoutSession,
  registerUnauthorizedHandler,
} from './services/apiClient';
import {
  DEFAULT_SIDEBAR_ORDER,
  SYSTEM_MODULES_21,
  getCombinedCategoriesForSectors,
  getSectorDefinition,
} from './shared/sectorRegistry';
import { getSectorTheme } from './shared/sectorThemes';
import { getSectorUxProfile } from './shared/sectorUxProfiles';
import { AuthUser, BusinessProfileState, Product } from './types/pos';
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
  setupAnswers: {},
};

export default function App() {
  const [activeNav, setActiveNav] = useState<PosNavKey>('pos');
  const [settingsInitialModule, setSettingsInitialModule] = useState<string>('mod_scale');
  const [isLocked, setIsLocked] = useState(false);

  // Splash Screen, Pre-Setup Welcome Gate & Auth / Sector Platform State
  const [showSplash, setShowSplash] = useState(true);
  const [showWelcomeGate, setShowWelcomeGate] = useState(true);
  const [splashRunKey, setSplashRunKey] = useState(0);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [requiresAdminSetup, setRequiresAdminSetup] = useState(false);
  const [businessProfile, setBusinessProfile] = useState<BusinessProfileState>(
    DEFAULT_BUSINESS_PROFILE
  );
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [isWizardReconfigure, setIsWizardReconfigure] = useState(false);
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [offlineQueueCount, setOfflineQueueCount] = useState<number>(
    () => storageService.getPendingOfflineSales().length
  );

  // Shared product catalog across Checkout, Inventory, LabelPrint and persistent right PosCatalogPanel
  const [products, setProducts] = useState<Product[]>(() => storageService.getProducts());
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
  const [productForLabel, setProductForLabel] = useState<Product | null>(null);

  // Non-blocking quick toast
  const [quickToast, setQuickToast] = useState<string | null>(null);
  const showQuickToast = useCallback((msg: string) => {
    setQuickToast(msg);
    setTimeout(() => setQuickToast((prev) => (prev === msg ? null : prev)), 2400);
  }, []);

  const syncProductsFromServer = useCallback(async () => {
    try {
      const resp = await apiFetch('/api/products');
      if (!resp.ok) return;
      const serverProducts = await resp.json();
      if (Array.isArray(serverProducts) && serverProducts.length > 0) {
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

  // Initial bootstrap: Auth status, Business Profile & Product catalog
  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setAuthUser(null);
      setIsLoginOpen(true);
    });

    const bootstrap = async () => {
      try {
        const [statusRes, profileRes] = await Promise.all([
          apiFetch('/api/auth/status'),
          apiFetch('/api/business/profile'),
        ]);
        let loadedProfileSetupComplete = false;
        if (profileRes.ok) {
          const prof = (await profileRes.json()) as BusinessProfileState;
          setBusinessProfile(prof);
          loadedProfileSetupComplete = Boolean(prof.isSetupComplete);
        }
        if (statusRes.ok) {
          const status = await statusRes.json();
          setRequiresAdminSetup(Boolean(status.requiresSetup));
          if (status.user) {
            setAuthUser(status.user);
          }
          if (status.requiresSetup || !status.isBusinessSetupComplete || !loadedProfileSetupComplete) {
            setIsWizardReconfigure(false);
            setIsWizardOpen(true);
          }
        } else if (!loadedProfileSetupComplete) {
          setIsWizardReconfigure(false);
          setIsWizardOpen(true);
        }
        await syncProductsFromServer();
        await hardwareManager.hydrateFromServer();
      } catch {
        // Offline mode: show entrance wizard if setup wasn't completed yet
        setIsWizardReconfigure(false);
        setIsWizardOpen(true);
      } finally {
        setIsBootstrapping(false);
      }
    };

    bootstrap();
    return () => registerUnauthorizedHandler(null);
  }, [syncProductsFromServer]);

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

  const sectorCategories = useMemo(
    () =>
      getCombinedCategoriesForSectors(
        businessProfile.primarySector,
        businessProfile.secondarySectors
      ),
    [businessProfile.primarySector, businessProfile.secondarySectors]
  );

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

  const openReconfigureWizard = () => {
    if (!getAuthToken() && !requiresAdminSetup) {
      setIsLoginOpen(true);
      showQuickToast('Sektör değiştirmek için operatör girişi yapın');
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

  const showFullPageEntrance =
    (isWizardOpen && !isWizardReconfigure) || !businessProfile.isSetupComplete || requiresAdminSetup;

  // Emit screen-contextual TG AI bubble when switching menus inside active POS
  useEffect(() => {
    if (showSplash || isBootstrapping || showFullPageEntrance) return;
    assistantEventBus.emitEvent({ type: 'screen_changed', nav: activeNav });
  }, [activeNav, showSplash, isBootstrapping, showFullPageEntrance]);

  const handleAssistantNavigate = useCallback(
    (target: string) => {
      if (showFullPageEntrance) return;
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
    [showFullPageEntrance]
  );

  if (showSplash) {
    return <SplashScreen key={splashRunKey} onComplete={() => setShowSplash(false)} />;
  }

  if (isBootstrapping) {
    return (
      <div className="h-screen w-screen bg-[#020714] text-white flex flex-col items-center justify-center gap-3 select-none">
        <img
          src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
          alt="TG POS"
          className="w-14 h-14 object-contain"
        />
        <div className="text-sm font-extrabold tracking-wide">TG Yazar Kasa POS Başlatılıyor...</div>
        <div className="text-xs text-sky-300">İşletme profili ve sektör modülleri hazırlanıyor</div>
      </div>
    );
  }

  if (showFullPageEntrance) {
    return (
      <>
        {showWelcomeGate ? (
          <WelcomeScreen
            hasExistingSetup={businessProfile.isSetupComplete}
            requiresAdminSetup={requiresAdminSetup}
            onStartSetup={() => {
              setShowWelcomeGate(false);
              setIsWizardReconfigure(false);
              setIsWizardOpen(true);
            }}
            onOpenLogin={() => setIsLoginOpen(true)}
            onReplaySplash={handleReplaySplash}
            onEnterPos={
              businessProfile.isSetupComplete && !requiresAdminSetup
                ? () => {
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
            mode="entrance"
            requiresAdminSetup={requiresAdminSetup}
            initialProfile={businessProfile}
            isReconfigure={false}
            onOpenLogin={() => setIsLoginOpen(true)}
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
        <LoginModal
          isOpen={isLoginOpen}
          onClose={() => setIsLoginOpen(false)}
          onAuthenticated={async (user) => {
            setAuthUser(user);
            setIsLoginOpen(false);
            const profRes = await apiFetch('/api/business/profile');
            if (profRes.ok) {
              const prof = (await profRes.json()) as BusinessProfileState;
              setBusinessProfile(prof);
              if (prof.isSetupComplete) {
                setShowWelcomeGate(false);
                setIsWizardOpen(false);
                setRequiresAdminSetup(false);
              }
            } else if (businessProfile.isSetupComplete) {
              setShowWelcomeGate(false);
              setIsWizardOpen(false);
            }
            showQuickToast(`Hoş geldiniz, ${user.fullName}`);
            await flushOfflineQueue();
            await syncProductsFromServer();
          }}
        />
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
      className="h-screen w-screen overflow-hidden flex flex-col md:flex-row font-sans select-none text-slate-900 transition-colors duration-300"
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
            <>
              <span className="tabular-nums tracking-tight truncate">
                {activeNav === 'pos'
                  ? `Fatura No: ${registerMeta.invoiceNo}`
                  : `${NAV_TITLES[activeNav]} • Fatura No: ${registerMeta.invoiceNo}`}
              </span>
              <button
                type="button"
                onClick={openReconfigureWizard}
                title="Aktif Sektörü Değiştir"
                className="hidden sm:inline-flex items-center gap-1 bg-black/25 hover:bg-black/40 px-2 py-0.5 rounded-sm text-[11px] font-bold cursor-pointer"
              >
                <Layers className="w-3 h-3 text-emerald-300" />
                <span>
                  {activeSectorDef.name}
                  {businessProfile.secondarySectors.length > 0 &&
                    ` +${businessProfile.secondarySectors.length}`}
                </span>
              </button>
              {registerMeta.customerName && (
                <span className="hidden md:inline-flex items-center gap-1 bg-black/25 px-2 py-0.5 rounded-sm text-[11px] font-semibold">
                  <UserCheck className="w-3 h-3" />
                  {registerMeta.customerName}
                </span>
              )}
            </>
          }
          rightPrefix={
            <div className="flex items-center gap-1.5">
              {offlineQueueCount > 0 && (
                <button
                  type="button"
                  onClick={() => flushOfflineQueue()}
                  title="Bekleyen çevrimdışı fişleri senkronize et"
                  className="inline-flex items-center gap-1 bg-amber-500 text-slate-950 px-2 py-0.5 rounded-sm text-[11px] font-black cursor-pointer"
                >
                  <WifiOff className="w-3 h-3" />
                  <span className="tabular-nums">{offlineQueueCount} Bekleyen</span>
                </button>
              )}

              {activeNav !== 'pos' && registerMeta.grandTotal > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveNav('pos')}
                  className="hidden sm:inline-flex items-center gap-1 bg-black/30 hover:bg-black/45 px-2 py-0.5 rounded-sm text-[11px] font-extrabold cursor-pointer"
                >
                  <ShoppingBag className="w-3 h-3" />
                  <span className="tabular-nums">Sepet: {formatTR(registerMeta.grandTotal)} TL</span>
                </button>
              )}

              <button
                type="button"
                data-testid="header-restart-app-btn"
                onClick={() => restartPosApplication()}
                title="Donma veya kasma durumunda verileri koruyarak uygulamayı yeniden başlatır"
                className="inline-flex items-center gap-1 bg-black/30 hover:bg-amber-600/80 px-2 py-0.5 rounded-sm text-[11px] font-bold cursor-pointer transition-colors"
              >
                <RefreshCw className="w-3 h-3 text-amber-300" />
                <span className="hidden md:inline">Yeniden Başlat</span>
              </button>

              <button
                type="button"
                onClick={() => setIsLoginOpen(true)}
                className="hidden sm:inline-flex items-center gap-1 bg-black/30 hover:bg-black/45 px-2 py-0.5 rounded-sm text-[11px] font-bold cursor-pointer"
                title="Operatör Değiştir / Oturum Aç"
              >
                <LogIn className="w-3 h-3 text-emerald-300" />
                <span>{authUser ? authUser.fullName : 'Oturum Aç'}</span>
              </button>
            </div>
          }
        />

        {/* Mobile (< lg) Switcher between Left Menu Workspace and Right Product Catalog */}
        <div className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-[#2b2b2b] flex-shrink-0">
          <button
            type="button"
            onClick={() => setMobileSection('left')}
            className={`py-1.5 rounded-sm text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              mobileSection === 'left'
                ? 'bg-red-600 text-white shadow'
                : 'bg-slate-700 text-slate-200'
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
            className={`py-1.5 rounded-sm text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
              mobileSection === 'catalog'
                ? 'bg-emerald-600 text-white shadow'
                : 'bg-slate-700 text-slate-200'
            }`}
          >
            <Search className="w-3.5 h-3.5" />
            <span>ÜRÜN & KATEGORİ ({products.length})</span>
          </button>
        </div>

        {quickToast && (
          <div className="fixed top-10 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-sm shadow-lg border bg-emerald-700 text-white border-emerald-400 text-xs font-bold flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{quickToast}</span>
          </div>
        )}

        {/* ZONES 2 (Active Menu Panel) + 3 (Categories) + 4 (Product Showcase) — Direction & Proportions adapt per Sector */}
        <main
          style={{ backgroundColor: activeSectorTheme.workspaceBg }}
          data-sector-architecture={activeSectorUx.architecture}
          className={`flex-1 min-h-0 flex overflow-hidden p-1 gap-1 transition-colors duration-300 ${
            activeNav === 'pos' && activeSectorUx.catalogFirst ? 'lg:flex-row-reverse' : ''
          }`}
        >
          {/* Register / Left Menu Workspace */}
          <div
            className={`${
              activeNav === 'pos' ? activeSectorUx.registerFlexClass : 'flex-[46]'
            } min-w-0 h-full overflow-hidden flex-col ${
              mobileSection === 'catalog' ? 'hidden lg:flex' : 'flex'
            }`}
          >
            {/* Keep CheckoutScreen mounted so active cart, numpad & customer persist across menus */}
            <div className={activeNav === 'pos' ? 'flex-1 min-h-0 flex flex-col' : 'hidden'}>
              <CheckoutScreen
                embedded
                products={products}
                onProductsChange={setProducts}
                onAddProductRef={addProductToCartRef}
                onSearchQueryChange={setSearchQuery}
                onMetaChange={handleMetaChange}
                businessProfile={businessProfile}
                currentUser={authUser}
                onOfflineQueueChange={setOfflineQueueCount}
                onSalesUpdated={syncProductsFromServer}
              />
            </div>

            {(activeNav === 'product_list' || activeNav === 'add_product') && (
              <InventoryScreen
                embedded
                mode={activeNav === 'add_product' ? 'add' : 'list'}
                products={products}
                onProductsChange={setProducts}
                businessProfile={businessProfile}
                onSwitchMode={(nextMode) =>
                  setActiveNav(nextMode === 'add' ? 'add_product' : 'product_list')
                }
                externalProductToEdit={productToEdit}
                onExternalProductToEditHandled={() => setProductToEdit(null)}
                externalPhotoToUse={photoToUseInAdd}
                onExternalPhotoToUseHandled={() => setPhotoToUseInAdd(null)}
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
                products={products}
                businessProfile={businessProfile}
                externalSelectedProduct={productForLabel}
                onExternalProductHandled={() => setProductForLabel(null)}
              />
            )}

            {activeNav === 'settings' && (
              <BusinessSettingsHub
                initialModule={settingsInitialModule}
                businessProfile={businessProfile}
                products={products}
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
              />
            )}
          </div>

          {/* ZONES 3 & 4: Persistent Category Strip + Sector Product Showcase */}
          <div
            className={`${
              activeNav === 'pos' ? activeSectorUx.catalogFlexClass : 'flex-[54]'
            } min-w-0 h-full overflow-hidden gap-1 ${
              mobileSection === 'left' ? 'hidden lg:flex' : 'flex'
            }`}
          >
            <PosCatalogPanel
              products={products}
              categories={sectorCategories}
              activeSectors={[businessProfile.primarySector, ...businessProfile.secondarySectors]}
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
        onAuthenticated={async (user) => {
          setAuthUser(user);
          setIsLoginOpen(false);
          showQuickToast(`Hoş geldiniz, ${user.fullName}`);
          await flushOfflineQueue();
          await syncProductsFromServer();
          await hardwareManager.hydrateFromServer();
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
                  setIsLocked(false);
                  setIsLoginOpen(true);
                }}
                className="w-full py-2 rounded-sm bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-xs cursor-pointer"
              >
                Operatör Değiştir / Oturumu Kapat
              </button>
            </div>
          </div>
        </div>
      )}
      {/* TG AI Assistant 3D Companion */}
      <TgAiAssistantOverlay
        activeContext={activeNav}
        onNavigate={handleAssistantNavigate}
      />
    </div>
  );
}
