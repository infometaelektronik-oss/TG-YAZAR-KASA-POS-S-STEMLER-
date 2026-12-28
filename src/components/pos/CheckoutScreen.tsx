import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Product,
  Cart,
  CartItem,
  Sale,
  PaymentTender,
  ScaleState,
  Customer,
  BusinessProfileState,
  AuthUser,
} from '../../types/pos';
import { calculateCart, calculateItemTotal } from '../../services/posCalculations';
import { parseBarcodeInput } from '../../services/barcodeParser';
import { hardwareManager } from '../../services/hardwareService';
import { storageService } from '../../services/storageService';
import { audioService } from '../../services/audioService';
import { apiFetch, getAuthToken, lookupProductByBarcodeApi, type BarcodeLookupResponse } from '../../services/apiClient';
import { assistantEventBus } from '../../services/assistantEventBus';
import {
  filterProductsForSectors,
  getSectorDefinition,
  SECTOR_MAP,
  isPhoneStoreSector,
} from '../../shared/sectorRegistry';
import { getSectorTheme } from '../../shared/sectorThemes';
import { getSectorUxProfile } from '../../shared/sectorUxProfiles';
import {
  foldTurkishSearchText,
  matchBarcodeCandidates,
} from '../../shared/marketCategoryClassifier';
import { AppLang, translate } from '../../shared/i18n';
import { attachUniversalHidScannerListener, subscribeSerialScans } from '../../services/universalScanner';
import { SectorCheckoutTools } from './SectorCheckoutTools';
import { PaymentModal } from './PaymentModal';
import { ReceiptModal } from './ReceiptModal';
import { QuickPluModal } from './QuickPluModal';
import { CashMovementModal } from './CashMovementModal';
import { CustomerSelectModal } from './CustomerSelectModal';
import { CameraBarcodeModal } from '../hardware/CameraBarcodeModal';
import { CustomerDisplayScreen, publishCustomerDisplayState } from './CustomerDisplayScreen';
import {
  inspectCustomerScreenCapability,
  launchCustomerScreenToSecondPanel,
  stopCustomerScreenSecondPanel,
  type WebDualScreenInfo,
} from '../../services/customerDisplayBridge';
import {
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  ShoppingCart,
  UserCheck,
  Search,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  X,
  Camera,
  Mic,
  MicOff,
  Sparkles,
  ArrowRight,
  Monitor,
  Tv,
} from 'lucide-react';

import {
  PosCatalogPanel,
  PosCategoryKey,
} from './PosCatalogPanel';

const formatTR = (num: number, decimals = 2) =>
  num.toFixed(decimals).replace('.', ',');

export interface CheckoutScreenProps {
  products?: Product[];
  onProductsChange?: (next: Product[]) => void;
  embedded?: boolean;
  onAddProductRef?: React.MutableRefObject<((p: Product) => void) | null>;
  onSearchQueryChange?: (q: string) => void;
  onMetaChange?: (meta: { invoiceNo: number; customerName?: string; grandTotal: number }) => void;
  businessProfile?: BusinessProfileState;
  currentUser?: AuthUser | null;
  onOfflineQueueChange?: (count: number) => void;
  onSalesUpdated?: () => void;
  onNavigateToAddProductWithBarcode?: (barcode: string) => void;
  easyMode?: boolean;
  lang?: AppLang;
}

export const CheckoutScreen: React.FC<CheckoutScreenProps> = ({
  products: externalProducts,
  onProductsChange,
  embedded = false,
  onAddProductRef,
  onSearchQueryChange,
  onMetaChange,
  businessProfile,
  currentUser,
  onOfflineQueueChange,
  onSalesUpdated,
  onNavigateToAddProductWithBarcode,
  easyMode = false,
  lang = 'tr',
}) => {
  // Products, Sales & Carts State
  const [internalProducts, setInternalProducts] = useState<Product[]>(() =>
    storageService.getProducts(businessProfile?.primarySector)
  );
  const rawProducts = externalProducts ?? internalProducts;
  const products = useMemo(
    () =>
      filterProductsForSectors(
        rawProducts,
        businessProfile?.primarySector,
        businessProfile?.secondarySectors,
        businessProfile?.hybridMode
      ),
    [
      rawProducts,
      businessProfile?.primarySector,
      businessProfile?.secondarySectors,
      businessProfile?.hybridMode,
    ]
  );
  const setProducts = (next: Product[]) => {
    if (onProductsChange) onProductsChange(next);
    else setInternalProducts(next);
  };

  const [sales, setSales] = useState<Sale[]>(() => storageService.getSales());
  const [carts, setCarts] = useState<Cart[]>(() => {
    const saved = storageService.getHeldCarts();
    if (saved.length > 0) return saved;
    return [
      {
        id: 'cart-1',
        name: 'Sepet 1',
        items: [],
        createdAt: Date.now(),
      },
    ];
  });
  const [activeCartId, setActiveCartId] = useState<string>(carts[0]?.id || 'cart-1');

  // Mobile (< lg) tab switcher
  const [mobileSection, setMobileSection] = useState<'register' | 'catalog'>('register');

  // Top live clock & date
  const [now, setNow] = useState<Date>(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  // Search/Barcode & Category
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<PosCategoryKey>('KARMA');

  useEffect(() => {
    onSearchQueryChange?.(searchQuery);
  }, [searchQuery, onSearchQueryChange]);

  // Scale State
  const [scaleState, setScaleState] = useState<ScaleState>(hardwareManager.getState());

  // Payment Mode & Refund Mode
  const [activePayMode, setActivePayMode] = useState<'cash' | 'card'>('cash');
  const [isRefundMode, setIsRefundMode] = useState<boolean>(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

  // Selected Cart Item & Numpad State
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [numpadTarget, setNumpadTarget] = useState<'miktar' | 'kilogram' | 'barcode'>('miktar');
  const [miktarBuffer, setMiktarBuffer] = useState<string>('');
  const [kilogramBuffer, setKilogramBuffer] = useState<string>('');

  // Status feedback toast (non-blocking)
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const showToast = (text: string, type: 'ok' | 'err' = 'ok') => {
    setToastMsg({ text, type });
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 2400);
  };

  // Modals
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [paymentInitialMethod, setPaymentInitialMethod] = useState<'cash' | 'card' | 'credit'>('cash');
  const [lastSale, setLastSale] = useState<Sale | null>(() => storageService.getSales()[0] || null);
  const [lastDigitalReceiptToken, setLastDigitalReceiptToken] = useState<string | null>(null);
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [isQuickPluOpen, setIsQuickPluOpen] = useState(false);
  const [isCashMovementOpen, setIsCashMovementOpen] = useState(false);
  const [isCustomerSelectOpen, setIsCustomerSelectOpen] = useState(false);
  const [isCameraScanOpen, setIsCameraScanOpen] = useState(false);
  const [isCustomerDisplayModalOpen, setIsCustomerDisplayModalOpen] = useState(false);
  const [dualScreenInfo, setDualScreenInfo] = useState<WebDualScreenInfo | null>(null);
  const [dualScreenBusy, setDualScreenBusy] = useState(false);
  const [lastDisplaySaleMeta, setLastDisplaySaleMeta] = useState<{
    receiptNo: string;
    paidAmount: number;
    changeDue: number;
    completedAt: number;
  } | null>(null);
  const [lastScannedItemInfo, setLastScannedItemInfo] = useState<{
    name: string;
    price: number;
  } | null>(null);
  const [unknownScannedBarcode, setUnknownScannedBarcode] = useState<string | null>(null);
  const [unknownBarcodeInfo, setUnknownBarcodeInfo] = useState<BarcodeLookupResponse | null>(null);
  const [unknownBarcodeLoading, setUnknownBarcodeLoading] = useState(false);
  const unknownLookupSeqRef = useRef(0);

  // Voice AI Checkout State
  const [voiceCommand, setVoiceCommand] = useState('');
  const [isVoiceListening, setIsVoiceListening] = useState(false);
  const [isVoiceLoading, setIsVoiceLoading] = useState(false);
  const [voiceResult, setVoiceResult] = useState<any | null>(null);
  const [voiceAmbiguousChoices, setVoiceAmbiguousChoices] = useState<Record<number, string>>({});
  const speechRecRef = useRef<any>(null);

  // Serial/IMEI & Variant prompt modal states (zero fabricated serials)
  const [pendingSerialProduct, setPendingSerialProduct] = useState<{
    product: Product;
    quantity: number;
    isWeighed: boolean;
  } | null>(null);
  const [pendingVariantProduct, setPendingVariantProduct] = useState<{
    product: Product;
    quantity: number;
    isWeighed: boolean;
    variants: string[];
  } | null>(null);
  const [serialInput, setSerialInput] = useState('');
  const [availableSerials, setAvailableSerials] = useState<{ id: string; serial_or_imei: string; status: string }[]>([]);

  // Sector-driven scale visibility & 30-module feature flags
  const featureFlags = businessProfile?.featureFlags;
  const showCustomerDisplay = featureFlags?.customerDisplay !== false;
  const showHoldCart = featureFlags?.holdCart !== false;
  const showRefundExchange = featureFlags?.refundExchange !== false;
  const showCreditCari = featureFlags?.creditCari !== false;
  const anomalyTrackingEnabled = featureFlags?.anomalyDetection !== false;

  const primarySectorDef = getSectorDefinition(businessProfile?.primarySector || 'market');
  const secondaryScaleEnabled = (businessProfile?.secondarySectors || []).some(
    (sk) => SECTOR_MAP[sk]?.hasScale
  );
  const sectorHasScale =
    primarySectorDef.hasScale ||
    secondaryScaleEnabled ||
    businessProfile?.setupAnswers?.usesScale === true;
  const [showScaleOverride, setShowScaleOverride] = useState<boolean>(false);
  const isScaleVisible = (featureFlags?.scaleSupport !== false) && (sectorHasScale || showScaleOverride);
  const sectorTheme = useMemo(
    () => getSectorTheme(businessProfile?.primarySector || 'market'),
    [businessProfile?.primarySector]
  );
  const sectorUx = useMemo(
    () => getSectorUxProfile(businessProfile?.primarySector || 'market'),
    [businessProfile?.primarySector]
  );
  const [showNumpad, setShowNumpad] = useState<boolean>(!sectorUx.hideNumpadByDefault);
  const [pendingItemNote, setPendingItemNote] = useState<string>('');

  useEffect(() => {
    setShowNumpad(!sectorUx.hideNumpadByDefault);
    setPendingItemNote('');
  }, [sectorUx.key, sectorUx.hideNumpadByDefault]);

  // Hydrate recent sales from SQLite when authenticated
  useEffect(() => {
    if (!getAuthToken()) return;
    apiFetch('/api/sales')
      .then((r) => (r.ok ? r.json() : null))
      .then((rows) => {
        if (Array.isArray(rows) && rows.length > 0) {
          storageService.replaceSales(rows);
          setSales(rows);
          setLastSale(rows[0]);
        }
      })
      .catch(() => {});
  }, [currentUser?.id]);

  // Scanner & Search Refs
  const searchInputRef = useRef<HTMLInputElement>(null);
  const processBarcodeRef = useRef<(code: string) => void>(() => {});

  // Subscribe to live scale
  useEffect(() => {
    const unsub = hardwareManager.subscribeScale((state) => {
      setScaleState({ ...state });
    });
    return unsub;
  }, []);

  // Save carts
  useEffect(() => {
    storageService.saveHeldCarts(carts);
  }, [carts]);

  const activeCart = carts.find((c) => c.id === activeCartId) || carts[0];
  const cartCalculation = calculateCart(activeCart.items);

  const nextInvoiceNo = sales.length + 1;

  // Live Customer Display Broadcast (Second screen / /customer-display route)
  useEffect(() => {
    if (!showCustomerDisplay) return;
    const isRecentCompletion =
      activeCart.items.length === 0 &&
      lastDisplaySaleMeta &&
      Date.now() - lastDisplaySaleMeta.completedAt < 25000;

    publishCustomerDisplayState({
      businessName: businessProfile?.businessName || 'TG POS İşletmem',
      receiptNo: isRecentCompletion
        ? lastDisplaySaleMeta!.receiptNo
        : activeCart.items.length > 0
        ? `F-${String(nextInvoiceNo).padStart(4, '0')}`
        : '',
      customerName: selectedCustomer?.name,
      items: activeCart.items.map((i) => {
        const gross = Number(i.unitPrice || 0) * Number(i.quantity || 0);
        const discPct = Number(i.discountPercent || 0);
        const discAmt = discPct > 0 ? (gross * discPct) / 100 : 0;
        return {
          id: i.id,
          barcode: i.barcode,
          name: i.name,
          description: i.notes || i.variantLabel || i.name,
          quantity: i.quantity,
          unit: i.unit,
          unitPrice: i.unitPrice,
          vatRate: i.vatRate,
          discountPercent: discPct,
          discountAmount: discAmt,
          grossTotal: gross,
          netTotal: i.total,
          total: i.total,
        };
      }),
      subtotal: cartCalculation.subtotal,
      discountTotal: cartCalculation.discountTotal,
      grandTotal: isRecentCompletion ? 0 : cartCalculation.grandTotal,
      lastScannedName: lastScannedItemInfo?.name,
      lastScannedPrice: lastScannedItemInfo?.price,
      status:
        activeCart.items.length > 0
          ? 'active'
          : isRecentCompletion
          ? 'completed'
          : 'idle',
      paidAmount: isRecentCompletion ? lastDisplaySaleMeta!.paidAmount : undefined,
      changeDue: isRecentCompletion ? lastDisplaySaleMeta!.changeDue : undefined,
      updatedAt: Date.now(),
    });
  }, [
    showCustomerDisplay,
    businessProfile?.businessName,
    nextInvoiceNo,
    selectedCustomer?.name,
    activeCart.items,
    cartCalculation.subtotal,
    cartCalculation.discountTotal,
    cartCalculation.grandTotal,
    lastScannedItemInfo,
    lastDisplaySaleMeta,
  ]);

  // Compute daily ciro for green bottom-left badge
  const todaySummary = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const startMs = start.getTime();
    const todaySales = sales.filter((s) => s.timestamp >= startMs && s.status === 'completed');
    const total = todaySales.reduce((acc, s) => acc + s.grandTotal, 0);
    const lastTs = todaySales[0]?.timestamp;
    return {
      total,
      count: todaySales.length,
      lastTime: lastTs
        ? new Date(lastTs).toLocaleTimeString('tr-TR', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })
        : now.toLocaleTimeString('tr-TR', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          }),
    };
  }, [sales, now]);

  useEffect(() => {
    onMetaChange?.({
      invoiceNo: nextInvoiceNo,
      customerName: selectedCustomer?.name,
      grandTotal: cartCalculation.grandTotal,
    });
  }, [nextInvoiceNo, selectedCustomer?.name, cartCalculation.grandTotal, onMetaChange]);

  // Current effective quantity multiplier from Miktar buffer
  const parsedMiktar = useMemo(() => {
    const num = parseFloat(miktarBuffer.replace(',', '.'));
    return !isNaN(num) && num > 0 ? num : null;
  }, [miktarBuffer]);

  // Current effective weight (manual kilogramBuffer or live scale weight)
  const parsedManualKg = useMemo(() => {
    const num = parseFloat(kilogramBuffer.replace(',', '.'));
    return !isNaN(num) && num > 0 ? num : null;
  }, [kilogramBuffer]);

  const effectiveWeightKg = parsedManualKg !== null ? parsedManualKg : scaleState.weight;

  // Bind external click callback so persistent right PosCatalogPanel can add items with active scale/miktar
  useEffect(() => {
    if (!onAddProductRef) return;
    onAddProductRef.current = (p: Product) => {
      const weightToAdd = p.isWeighable && effectiveWeightKg > 0 ? effectiveWeightKg : 1;
      addOrPromptProductToCart(p, weightToAdd, p.isWeighable);
    };
  });

  // Physical Keyboard & Barcode Scanner Listeners
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const activeEl = document.activeElement;
      const isInputFocused =
        activeEl instanceof HTMLInputElement || activeEl instanceof HTMLTextAreaElement;

      if (e.key === 'F1') {
        e.preventDefault();
        setActivePayMode('cash');
        if (activeCart.items.length > 0) {
          setPaymentInitialMethod('cash');
          setIsPaymentOpen(true);
        }
        return;
      }
      if (e.key === 'F2') {
        e.preventDefault();
        setActivePayMode('card');
        if (activeCart.items.length > 0) {
          setPaymentInitialMethod('card');
          setIsPaymentOpen(true);
        }
        return;
      }
      if (e.key === 'F3') {
        e.preventDefault();
        handleHoldCart();
        return;
      }
      if (e.key === 'F4') {
        e.preventDefault();
        setIsQuickPluOpen(true);
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        hardwareManager.clearZero();
        setKilogramBuffer('');
        audioService.clickKey();
        return;
      }
      if (e.key === 'F9') {
        e.preventDefault();
        hardwareManager.setTare();
        audioService.clickKey();
        return;
      }
      if (e.key === 'F10') {
        e.preventDefault();
        setIsRefundMode((prev) => !prev);
        audioService.clickKey();
        return;
      }
      if (e.key === 'Escape') {
        if (isPaymentOpen) setIsPaymentOpen(false);
        else if (isReceiptOpen) setIsReceiptOpen(false);
        else if (isQuickPluOpen) setIsQuickPluOpen(false);
        else if (isCashMovementOpen) setIsCashMovementOpen(false);
        else if (isCustomerSelectOpen) setIsCustomerSelectOpen(false);
        else if (isCameraScanOpen) setIsCameraScanOpen(false);
        else if (pendingVariantProduct) setPendingVariantProduct(null);
        else if (voiceResult) setVoiceResult(null);
        return;
      }
      if (e.key === ' ' && !isInputFocused && activeCart.items.length > 0 && !isPaymentOpen) {
        e.preventDefault();
        setPaymentInitialMethod(activePayMode);
        setIsPaymentOpen(true);
        return;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeCart,
    activePayMode,
    isPaymentOpen,
    isReceiptOpen,
    isQuickPluOpen,
    isCashMovementOpen,
    isCustomerSelectOpen,
    isCameraScanOpen,
    pendingVariantProduct,
    voiceResult,
  ]);

  // Universal Hardware Barcode Listener (USB HID burst + RS-232 COM Serial + Bluetooth)
  useEffect(() => {
    const detachHid = attachUniversalHidScannerListener({
      allowInsideInputs: true,
      onScan: (evt) => {
        processBarcodeRef.current(evt.code);
      },
    });
    const detachSerial = subscribeSerialScans((evt) => {
      processBarcodeRef.current(evt.code);
    });
    return () => {
      detachHid();
      detachSerial();
    };
  }, []);

  // Process barcode / search input
  const processScannedBarcode = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;

    const addMatchedProduct = (prod: Product, qtyOverride?: number, isWeighed = false) => {
      setUnknownScannedBarcode(null);
      setUnknownBarcodeInfo(null);
      const qtyToAdd =
        qtyOverride !== undefined
          ? qtyOverride
          : parsedMiktar || (prod.isWeighable && effectiveWeightKg > 0 ? effectiveWeightKg : 1);
      addOrPromptProductToCart(prod, qtyToAdd, isWeighed || prod.isWeighable);
      setMiktarBuffer('');
      audioService.beepBarcode();
      setSearchQuery('');
    };

    // 1. Exact & normalized barcode / PLU / manufacturerCode / packBarcode / boxBarcode match FIRST
    //    (prevents real 13-digit barcodes starting with 27/28/29 from being hijacked before exact check)
    const directMatch = products.find((p) =>
      matchBarcodeCandidates(trimmed, p.barcode, p.pluCode, p.manufacturerCode, p.unitConversions)
    );
    if (directMatch) {
      addMatchedProduct(directMatch);
      return;
    }

    // 2. Scale barcode (EAN-13 weight/price prefix 27/28/29)
    const parsed = parseBarcodeInput(trimmed);
    if (parsed.isScaleBarcode && parsed.scaleData) {
      const foundScaleProduct = products.find((p) =>
        matchBarcodeCandidates(parsed.scaleData!.pluCode, p.barcode, p.pluCode)
      );
      if (foundScaleProduct) {
        if (parsed.scaleData.type === 'weight' && parsed.scaleData.value > 0) {
          addMatchedProduct(foundScaleProduct, parsed.scaleData.value, true);
          return;
        }
        if (parsed.scaleData.type === 'price' && parsed.scaleData.value > 0 && foundScaleProduct.price > 0) {
          const calculatedQty = parsed.scaleData.value / foundScaleProduct.price;
          addMatchedProduct(foundScaleProduct, calculatedQty, true);
          return;
        }
      }
    }

    // 3. Turkish-safe name / brand search fallback (fixes 'KİNDER' vs 'kinder', 'FAİRY' vs 'fairy', etc.)
    const foldedQuery = foldTurkishSearchText(trimmed);
    const nameMatches = products.filter(
      (p) =>
        foldTurkishSearchText(p.name).includes(foldedQuery) ||
        (p.brand ? foldTurkishSearchText(p.brand).includes(foldedQuery) : false)
    );
    if (nameMatches.length === 1) {
      addMatchedProduct(nameMatches[0]);
      return;
    }
    if (nameMatches.length > 1) {
      // Exact folded name match wins immediately; otherwise keep searchQuery so grid shows matches
      const exactName = nameMatches.find((p) => foldTurkishSearchText(p.name) === foldedQuery);
      if (exactName) {
        addMatchedProduct(exactName);
      } else {
        setUnknownScannedBarcode(null);
        showToast(`${nameMatches.length} ürün eşleşti — sağ listeden seçin`, 'ok');
      }
      return;
    }

    // 4. Server DB fallback (handles stale client state after bulk imports)
    if (getAuthToken()) {
      const seq = ++unknownLookupSeqRef.current;
      setUnknownBarcodeLoading(true);
      setUnknownBarcodeInfo(null);
      lookupProductByBarcodeApi(trimmed, true)
        .then((info) => {
          if (unknownLookupSeqRef.current !== seq) return;
          if (info.found && info.source === 'local_db' && info.existingProductId) {
            const hydrated: Product = {
              id: info.existingProductId,
              barcode: info.barcode || trimmed,
              name: info.name || trimmed,
              brand: info.brand,
              model: info.model,
              category: info.category || 'GENEL & DİĞER',
              sectorKey: businessProfile?.primarySector || 'market',
              unit: (info.unit as Product['unit']) || 'piece',
              price: Number(info.price ?? 0),
              costPrice: Number(info.price ?? 0) * 0.7,
              vatRate: (info.vatRate === 1 || info.vatRate === 20 ? info.vatRate : 10) as 1 | 10 | 20,
              stock: 0,
              minStockAlert: 5,
              isWeighable: info.unit === 'kg' || info.unit === 'g',
              favorite: false,
            };
            addMatchedProduct(hydrated);
            // Refresh full client catalog silently so subsequent scans hit memory
            apiFetch('/api/products')
              .then((r) => (r.ok ? r.json() : null))
              .then((list) => {
                if (Array.isArray(list)) {
                  storageService.saveProducts(list);
                  setProducts(list);
                }
              })
              .catch(() => {});
            return;
          }
          audioService.beepError();
          setUnknownScannedBarcode(trimmed);
          setUnknownBarcodeInfo(info);
          setSearchQuery('');
          showToast(`${translate(lang, 'unknown_barcode_title')}: ${trimmed}`, 'err');
        })
        .catch(() => {
          if (unknownLookupSeqRef.current !== seq) return;
          audioService.beepError();
          setUnknownScannedBarcode(trimmed);
          setSearchQuery('');
          showToast(`${translate(lang, 'unknown_barcode_title')}: ${trimmed}`, 'err');
        })
        .finally(() => {
          if (unknownLookupSeqRef.current === seq) {
            setUnknownBarcodeLoading(false);
          }
        });
    } else {
      audioService.beepError();
      setUnknownScannedBarcode(trimmed);
      setUnknownBarcodeInfo(null);
      setSearchQuery('');
      showToast(`${translate(lang, 'unknown_barcode_title')}: ${trimmed}`, 'err');
    }
  };

  processBarcodeRef.current = processScannedBarcode;

  // Voice AI Checkout Handler
  const handleRunVoiceCheckout = async (commandOverride?: string) => {
    const cmd = (commandOverride ?? voiceCommand).trim();
    if (!cmd) return;
    setIsVoiceLoading(true);
    try {
      const resp = await apiFetch('/api/ai/voice-checkout', {
        method: 'POST',
        body: JSON.stringify({
          command: cmd,
          sectorKey: businessProfile?.primarySector,
          useAiFallback: true,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data?.error || 'Sesli komut işlenemedi');

      const defaults: Record<number, string> = {};
      (data.ambiguousItems || []).forEach((amb: any, idx: number) => {
        if (amb.candidates?.[0]?.productId) defaults[idx] = amb.candidates[0].productId;
      });
      setVoiceAmbiguousChoices(defaults);
      setVoiceResult(data);
    } catch (err: any) {
      showToast(err?.message || 'Sesli AI hesaplama hatası', 'err');
    } finally {
      setIsVoiceLoading(false);
    }
  };

  const handleToggleVoiceMic = () => {
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Tarayıcı ses tanıma desteklemiyor; komutu yazarak kullanabilirsiniz.', 'err');
      return;
    }
    if (isVoiceListening && speechRecRef.current) {
      speechRecRef.current.stop();
      setIsVoiceListening(false);
      return;
    }
    const rec = new SpeechRec();
    rec.lang = lang === 'en' ? 'en-US' : 'tr-TR';
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (event: any) => {
      let transcript = '';
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      setVoiceCommand(transcript.trim());
      if (event.results[event.results.length - 1]?.isFinal) {
        setIsVoiceListening(false);
        handleRunVoiceCheckout(transcript.trim());
      }
    };
    rec.onerror = (ev: any) => {
      setIsVoiceListening(false);
      const code = ev?.error;
      if (code === 'not-allowed' || code === 'service-not-allowed') {
        showToast('Mikrofon izni reddedildi; komutu yazarak kullanabilirsiniz.', 'err');
      } else if (code && code !== 'aborted') {
        showToast('Ses algılanamadı; lütfen tekrar deneyin veya yazarak girin.', 'err');
      }
    };
    rec.onend = () => setIsVoiceListening(false);
    speechRecRef.current = rec;
    setIsVoiceListening(true);
    rec.start();
  };

  const handleConfirmVoiceCheckout = (openPaymentAfter: boolean = false) => {
    if (!voiceResult) return;
    let addedCount = 0;
    (voiceResult.matchedLines || []).forEach((line: any) => {
      const prod = products.find((p) => p.id === line.productId);
      if (prod && line.quantity > 0) {
        addProductToCart(prod, Number(line.quantity), prod.isWeighable, undefined, true);
        addedCount++;
      }
    });
    (voiceResult.ambiguousItems || []).forEach((amb: any, idx: number) => {
      const chosenId = voiceAmbiguousChoices[idx];
      const prod = products.find((p) => p.id === chosenId);
      if (prod && amb.quantity > 0) {
        addProductToCart(prod, Number(amb.quantity), prod.isWeighable, undefined, true);
        addedCount++;
      }
    });
    setVoiceResult(null);
    setVoiceCommand('');
    if (addedCount > 0) {
      audioService.beepBarcode();
      showToast(`${addedCount} kalem ürün sesli komuttan sepete eklendi`, 'ok');
      if (openPaymentAfter) {
        setPaymentInitialMethod(activePayMode);
        setIsPaymentOpen(true);
      }
    } else {
      showToast('Sepete eklenecek eşleşen ürün seçilmedi', 'err');
    }
  };

  const promptSerialForProduct = (product: Product, quantity: number, isWeighed: boolean) => {
    setPendingSerialProduct({ product, quantity, isWeighed });
    setSerialInput('');
    setAvailableSerials([]);
    if (getAuthToken()) {
      apiFetch(`/api/products/${encodeURIComponent(product.id)}/serials`)
        .then((r) => (r.ok ? r.json() : []))
        .then((rows) => {
          if (Array.isArray(rows)) {
            setAvailableSerials(rows.filter((s: any) => s.status === 'in_stock'));
          }
        })
        .catch(() => {});
    }
  };

  const getProductVariants = (product: Product): string[] => {
    if (featureFlags?.productVariants === false) return [];
    const raw = String(product.attributes?.variants || '').trim();
    if (!raw) return [];
    return Array.from(
      new Set(
        raw
          .split(/[,|;]+/)
          .map((v) => v.trim())
          .filter(Boolean)
      )
    );
  };

  const addOrPromptProductToCart = (
    product: Product,
    quantity: number = 1,
    isWeighed: boolean = false,
    ignoreMiktarBuffer: boolean = false
  ) => {
    if (product.hasSerialImei && !isRefundMode) {
      promptSerialForProduct(product, quantity, isWeighed);
      return;
    }
    const variants = getProductVariants(product);
    if (variants.length >= 2) {
      setPendingVariantProduct({ product, quantity, isWeighed, variants });
      return;
    }
    addProductToCart(product, quantity, isWeighed, undefined, ignoreMiktarBuffer, variants[0]);
  };

  const addProductToCart = (
    product: Product,
    quantity: number = 1,
    isWeighed: boolean = false,
    serialOrImei?: string,
    ignoreMiktarBuffer: boolean = false,
    variantLabel?: string
  ) => {
    audioService.clickKey();
    setLastScannedItemInfo({
      name: variantLabel ? `${product.name} [${variantLabel}]` : product.name,
      price: product.price,
    });
    const effectiveQty = serialOrImei
      ? 1
      : !ignoreMiktarBuffer && parsedMiktar !== null
      ? parsedMiktar
      : quantity;
    if (!ignoreMiktarBuffer) setMiktarBuffer('');

    setCarts((prevCarts) =>
      prevCarts.map((c) => {
        if (c.id !== activeCart.id) return c;

        if (!product.isWeighable && !isRefundMode && !serialOrImei) {
          const existing = c.items.find(
            (item) =>
              item.productId === product.id &&
              !item.serialOrImei &&
              (item.variantLabel || '') === (variantLabel || '')
          );
          if (existing) {
            const newQty = Number((existing.quantity + effectiveQty).toFixed(3));
            const updatedItems = c.items.map((item) =>
              item.id === existing.id
                ? {
                    ...item,
                    quantity: newQty,
                    total: calculateItemTotal(item.unitPrice, newQty, item.discountPercent),
                  }
                : item
            );
            setSelectedItemId(existing.id);
            return { ...c, items: updatedItems };
          }
        }

        const effectivePrice = isRefundMode ? -Math.abs(product.price) : product.price;
        const baseName = variantLabel ? `${product.name} [${variantLabel}]` : product.name;

        const newItem: CartItem = {
          id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          productId: product.id,
          barcode: product.barcode,
          pluCode: product.pluCode,
          serialOrImei: serialOrImei || undefined,
          variantLabel: variantLabel || undefined,
          name: isRefundMode
            ? `[İADE] ${baseName}`
            : serialOrImei
            ? `${baseName} [SN:${serialOrImei}]`
            : baseName,
          unit: product.unit,
          unitPrice: effectivePrice,
          quantity: Number(effectiveQty.toFixed(3)),
          vatRate: product.vatRate,
          discountPercent: 0,
          total: calculateItemTotal(effectivePrice, effectiveQty, 0),
          isWeighed: isWeighed || product.isWeighable,
          notes: pendingItemNote || undefined,
        };

        if (pendingItemNote) setPendingItemNote('');
        setSelectedItemId(newItem.id);
        return { ...c, items: [newItem, ...c.items] };
      })
    );
  };

  const updateItemQuantity = (itemId: string, delta: number) => {
    audioService.clickKey();
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCart.id) return c;
        const target = c.items.find((i) => i.id === itemId);
        if (!target) return c;

        const newQty = Number(Math.max(0.001, target.quantity + delta).toFixed(3));
        const updated = c.items.map((i) =>
          i.id === itemId
            ? {
                ...i,
                quantity: newQty,
                total: calculateItemTotal(i.unitPrice, newQty, i.discountPercent),
              }
            : i
        );
        return { ...c, items: updated };
      })
    );
  };

  const recordSecurityAnomaly = (
    eventType: string,
    amount: number,
    details: Record<string, any>
  ) => {
    if (!anomalyTrackingEnabled || !getAuthToken()) return;
    let frameSnapshotRef: string | undefined;
    try {
      const activeVideo = document.querySelector('video') as HTMLVideoElement | null;
      if (activeVideo && activeVideo.videoWidth > 0 && activeVideo.videoHeight > 0) {
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = Math.round((activeVideo.videoHeight / activeVideo.videoWidth) * 320) || 180;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(activeVideo, 0, 0, canvas.width, canvas.height);
          frameSnapshotRef = canvas.toDataURL('image/jpeg', 0.65);
        }
      }
    } catch {
      // camera capture optional
    }
    apiFetch('/api/security/anomalies', {
      method: 'POST',
      body: JSON.stringify({ eventType, amount, details, frameSnapshotRef }),
    }).catch(() => {});
  };

  const removeItem = (itemId: string) => {
    audioService.beepError();
    const target = activeCart.items.find((i) => i.id === itemId);
    if (target) {
      recordSecurityAnomaly('cart_item_void', Number(target.total || 0), {
        itemName: target.name,
        quantity: target.quantity,
      });
    }
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCart.id) return c;
        return { ...c, items: c.items.filter((i) => i.id !== itemId) };
      })
    );
    if (selectedItemId === itemId) setSelectedItemId(null);
  };

  const handleClearCart = () => {
    if (activeCart.items.length === 0) return;
    audioService.beepError();
    const clearedTotal = activeCart.items.reduce((acc, i) => acc + Number(i.total || 0), 0);
    recordSecurityAnomaly('cart_clear_void', clearedTotal, {
      itemCount: activeCart.items.length,
    });
    setCarts((prev) =>
      prev.map((c) => (c.id === activeCart.id ? { ...c, items: [] } : c))
    );
    setSelectedItemId(null);
    setMiktarBuffer('');
    showToast('Sepet temizlendi', 'ok');
  };

  const handleHoldCart = () => {
    if (activeCart.items.length === 0) {
      // If active cart empty and there is another cart with items, switch to it
      const nonEmpty = carts.find((c) => c.id !== activeCart.id && c.items.length > 0);
      if (nonEmpty) {
        setActiveCartId(nonEmpty.id);
        setSelectedItemId(nonEmpty.items[0]?.id || null);
        audioService.clickKey();
        showToast(`${nonEmpty.name} geri çağrıldı`, 'ok');
      } else {
        showToast('Bekletilecek ürün yok', 'err');
      }
      return;
    }
    audioService.clickKey();
    const newCartId = `cart-${Date.now()}`;
    const newCartName = `Sepet ${carts.length + 1}`;
    setCarts((prev) => [
      ...prev,
      {
        id: newCartId,
        name: newCartName,
        items: [],
        createdAt: Date.now(),
      },
    ]);
    setActiveCartId(newCartId);
    setSelectedItemId(null);
    showToast('Sepet beklemeye alındı', 'ok');
  };

  const handleCompleteSale = async (
    tenders: PaymentTender[],
    cashTendered: number,
    changeDue: number,
    openReceiptAfter = true
  ) => {
    const idempotencyKey = `idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const salePayload = {
      receiptNo: `F-${String(nextInvoiceNo).padStart(4, '0')}`,
      items: activeCart.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        barcode: i.barcode || '',
        pluCode: i.pluCode || undefined,
        serialOrImei: i.serialOrImei || undefined,
        variantLabel: i.variantLabel || undefined,
        name: i.name,
        unit: i.unit,
        unitPrice: i.unitPrice,
        quantity: i.quantity,
        vatRate: i.vatRate,
        discountPercent: Number(i.discountPercent || 0),
        total: i.total,
        notes: i.notes || undefined,
      })),
      subtotal: cartCalculation.subtotal,
      vatTotal: cartCalculation.vatTotal,
      vatBreakdown: cartCalculation.vatBreakdown,
      discountTotal: cartCalculation.discountTotal,
      grandTotal: cartCalculation.grandTotal,
      tendered: tenders,
      cashTendered,
      changeDue,
      customerId: selectedCustomer?.id || undefined,
      status: (isRefundMode ? 'refunded' : 'completed') as 'completed' | 'refunded',
      idempotencyKey,
    };

    let sale: Sale = {
      id: `sale-${Date.now()}`,
      receiptNo: salePayload.receiptNo,
      timestamp: Date.now(),
      items: [...activeCart.items],
      subtotal: cartCalculation.subtotal,
      vatTotal: cartCalculation.vatTotal,
      vatBreakdown: cartCalculation.vatBreakdown,
      discountTotal: cartCalculation.discountTotal,
      grandTotal: cartCalculation.grandTotal,
      tendered: tenders,
      cashTendered,
      changeDue,
      cashier: currentUser?.fullName || 'Kasiyer #1',
      customerId: selectedCustomer?.id,
      status: isRefundMode ? 'refunded' : 'completed',
      syncStatus: 'pending_offline',
    };

    if (getAuthToken() && navigator.onLine !== false) {
      try {
        const resp = await apiFetch('/api/sales/complete', {
          method: 'POST',
          body: JSON.stringify(salePayload),
        });
        if (resp.ok) {
          const data = await resp.json();
          if (data?.sale) {
            sale = { ...data.sale, syncStatus: 'synced' };
          }
          setLastDigitalReceiptToken(data?.digitalReceiptToken || null);
        } else {
          const errJson = await resp.json().catch(() => ({}));
          if (resp.status === 403) {
            audioService.beepError();
            const msg = errJson?.error || 'Bu işlem için yetkiniz bulunmuyor.';
            showToast(msg, 'err');
            assistantEventBus.emitEvent({ type: 'error', detail: msg });
            return;
          }
          const q = storageService.queueOfflineSale({
            idempotencyKey,
            queuedAt: Date.now(),
            payload: salePayload,
            localSale: sale,
          });
          onOfflineQueueChange?.(q.length);
        }
      } catch {
        const q = storageService.queueOfflineSale({
          idempotencyKey,
          queuedAt: Date.now(),
          payload: salePayload,
          localSale: sale,
        });
        onOfflineQueueChange?.(q.length);
      }
    } else {
      const q = storageService.queueOfflineSale({
        idempotencyKey,
        queuedAt: Date.now(),
        payload: salePayload,
        localSale: sale,
      });
      onOfflineQueueChange?.(q.length);
    }

    const updatedSales = storageService.saveSale(sale);
    setSales(updatedSales);
    onSalesUpdated?.();

    if (selectedCustomer) {
      const creditTender = tenders.find((t) => t.method === 'credit');
      if (creditTender && creditTender.amount > 0) {
        storageService.addCustomerBalance(selectedCustomer.id, creditTender.amount);
      }
    }

    const updatedProducts = storageService.deductStock(
      activeCart.items.map((i) => ({ productId: i.productId, quantity: i.quantity }))
    );
    setProducts(updatedProducts);

    const printerConfig = storageService.getPrinterConfig();
    if (printerConfig.openDrawerOnSale) {
      hardwareManager.openCashDrawer();
    } else {
      audioService.chimeCashDrawer();
    }

    setCarts((prev) =>
      prev.map((c) => (c.id === activeCart.id ? { ...c, items: [] } : c))
    );

    setIsPaymentOpen(false);
    setLastSale(sale);
    setLastDisplaySaleMeta({
      receiptNo: sale.receiptNo,
      paidAmount: cashTendered > 0 ? cashTendered : sale.grandTotal,
      changeDue,
      completedAt: Date.now(),
    });
    setSelectedCustomer(null);
    setSelectedItemId(null);
    setIsRefundMode(false);
    setMiktarBuffer('');

    const soldIds = new Set(activeCart.items.map((i) => i.productId));
    const lowStockSoldItems = updatedProducts.filter(
      (p) => soldIds.has(p.id) && p.stock <= (p.minStockAlert ?? 5)
    );
    assistantEventBus.emitEvent({
      type: 'sale_completed',
      receiptNo: sale.receiptNo,
      total: sale.grandTotal,
    });
    lowStockSoldItems.forEach((lowProd, idx) => {
      window.setTimeout(() => {
        assistantEventBus.emitEvent({
          type: 'low_stock',
          productName: lowProd.name,
          remaining: lowProd.stock,
        });
      }, 3200 + idx * 2400);
    });

    if (openReceiptAfter) {
      setIsReceiptOpen(true);
    } else {
      showToast(
        `Satış kaydedildi (${sale.receiptNo}) • ${formatTR(sale.grandTotal)} TL`,
        'ok'
      );
    }
  };

  // Bottom bar quick Save (KAYDET)
  const handleQuickSaveSale = () => {
    if (activeCart.items.length === 0) {
      showToast('Sepet boş — önce ürün ekleyin', 'err');
      audioService.beepError();
      return;
    }
    const method = activePayMode === 'card' ? 'card' : 'cash';
    handleCompleteSale(
      [{ method, amount: cartCalculation.grandTotal }],
      method === 'cash' ? cartCalculation.grandTotal : 0,
      0,
      false
    );
  };

  // Bottom bar Print (YAZDIR)
  const handlePrintAction = () => {
    if (activeCart.items.length > 0) {
      const method = activePayMode === 'card' ? 'card' : 'cash';
      handleCompleteSale(
        [{ method, amount: cartCalculation.grandTotal }],
        method === 'cash' ? cartCalculation.grandTotal : 0,
        0,
        true
      );
    } else if (lastSale) {
      setIsReceiptOpen(true);
    } else {
      showToast('Yazdırılacak aktif sepet veya fiş yok', 'err');
      audioService.beepError();
    }
  };

  // Bottom bar Open Drawer (KASA AÇ)
  const handleKickDrawer = () => {
    hardwareManager.openCashDrawer();
    recordSecurityAnomaly('manual_drawer_open', 0, {
      cartItemCount: activeCart.items.length,
    });
    showToast('Para çekmecesi açıldı', 'ok');
  };

  // Numpad Key Handler
  const handleNumpadPress = (key: string) => {
    audioService.clickKey();

    if (numpadTarget === 'barcode') {
      if (key === 'SİL') {
        setSearchQuery((prev) => prev.slice(0, -1));
      } else if (key === ',') {
        // ignore comma in barcode
      } else {
        setSearchQuery((prev) => prev + key);
      }
      return;
    }

    if (numpadTarget === 'kilogram') {
      if (key === 'SİL') {
        setKilogramBuffer((prev) => {
          const next = prev.slice(0, -1);
          const parsed = parseFloat(next.replace(',', '.'));
          hardwareManager.setSimulatedWeight(!isNaN(parsed) ? parsed : 0, true);
          return next;
        });
      } else if (key === ',') {
        setKilogramBuffer((prev) => (prev.includes(',') ? prev : prev ? prev + ',' : '0,'));
      } else {
        setKilogramBuffer((prev) => {
          const next = prev === '0' ? key : prev + key;
          const parsed = parseFloat(next.replace(',', '.'));
          if (!isNaN(parsed)) hardwareManager.setSimulatedWeight(parsed, true);
          return next;
        });
      }
      return;
    }

    // Default: 'miktar' target
    if (key === 'SİL') {
      setMiktarBuffer((prev) => prev.slice(0, -1));
    } else if (key === ',') {
      setMiktarBuffer((prev) => (prev.includes(',') ? prev : prev ? prev + ',' : '0,'));
    } else {
      setMiktarBuffer((prev) => (prev === '0' ? key : prev + key));
    }
  };

  const paymentBadgeLabel = isRefundMode
    ? 'İADE'
    : activePayMode === 'card'
    ? 'POS'
    : 'NAKİT';

  const heldNonEmptyCount = carts.filter(
    (c) => c.id !== activeCart.id && c.items.length > 0
  ).length;

  const selectedCartItem = useMemo(
    () => activeCart.items.find((i) => i.id === selectedItemId) || null,
    [activeCart.items, selectedItemId]
  );

  // Sector-specific checkout workflow handlers
  const handleSelectOrCreateTableCart = (tableLabel: string) => {
    const existing = carts.find((c) => c.name === tableLabel);
    if (existing) {
      setActiveCartId(existing.id);
      setSelectedItemId(existing.items[0]?.id || null);
      return;
    }
    const newId = `cart-tbl-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setCarts((prev) => [...prev, { id: newId, name: tableLabel, items: [], createdAt: Date.now() }]);
    setActiveCartId(newId);
    setSelectedItemId(null);
  };

  const handleApplyWeightPreset = (kg: number) => {
    const formatted = kg.toFixed(3).replace('.', ',');
    setKilogramBuffer(formatted);
    hardwareManager.setSimulatedWeight(kg, true);
    setNumpadTarget('kilogram');
    if (selectedCartItem && selectedCartItem.isWeighed) {
      setCarts((prev) =>
        prev.map((c) =>
          c.id !== activeCart.id
            ? c
            : {
                ...c,
                items: c.items.map((i) =>
                  i.id === selectedCartItem.id
                    ? { ...i, quantity: kg, total: calculateItemTotal(i.unitPrice, kg, i.discountPercent) }
                    : i
                ),
              }
        )
      );
    }
  };

  const handleApplyPrepChip = (chipText: string) => {
    if (selectedCartItem) {
      setCarts((prev) =>
        prev.map((c) => {
          if (c.id !== activeCart.id) return c;
          return {
            ...c,
            items: c.items.map((i) => {
              if (i.id !== selectedCartItem.id) return i;
              const existingParts = (i.notes || '')
                .split(' · ')
                .map((s) => s.trim())
                .filter(Boolean);
              const nextParts = existingParts.includes(chipText)
                ? existingParts.filter((s) => s !== chipText)
                : [...existingParts, chipText];
              return { ...i, notes: nextParts.join(' · ') || undefined };
            }),
          };
        })
      );
      return;
    }
    // Otherwise toggle on active order note / pending item note
    setCarts((prev) =>
      prev.map((c) => {
        if (c.id !== activeCart.id) return c;
        const parts = (c.customerNote || '')
          .split(' · ')
          .map((s) => s.trim())
          .filter(Boolean);
        const next = parts.includes(chipText)
          ? parts.filter((s) => s !== chipText)
          : [...parts, chipText];
        return { ...c, customerNote: next.join(' · ') };
      })
    );
  };

  const handleUpdateCartNote = (note: string) => {
    setCarts((prev) =>
      prev.map((c) => (c.id === activeCart.id ? { ...c, customerNote: note } : c))
    );
  };

  const handleApplyCutQuantity = (qty: number, noteText: string) => {
    setMiktarBuffer(qty.toFixed(2).replace('.', ','));
    setPendingItemNote(noteText);
    if (selectedCartItem) {
      setCarts((prev) =>
        prev.map((c) =>
          c.id !== activeCart.id
            ? c
            : {
                ...c,
                items: c.items.map((i) =>
                  i.id === selectedCartItem.id
                    ? {
                        ...i,
                        quantity: qty,
                        notes: noteText,
                        total: calculateItemTotal(i.unitPrice, qty, i.discountPercent),
                      }
                    : i
                ),
              }
        )
      );
      setMiktarBuffer('');
      setPendingItemNote('');
    }
    showToast(`Ölçü uygulandı: ${noteText}`, 'ok');
  };

  const handleApplyCartDiscountPercent = (pct: number) => {
    if (activeCart.items.length === 0) {
      showToast('İndirim için sepette ürün bulunmalıdır', 'err');
      return;
    }
    setCarts((prev) =>
      prev.map((c) =>
        c.id !== activeCart.id
          ? c
          : {
              ...c,
              items: c.items.map((i) => ({
                ...i,
                discountPercent: pct,
                total: calculateItemTotal(i.unitPrice, i.quantity, pct),
              })),
            }
      )
    );
    showToast(pct === 0 ? 'Sepet indirimi sıfırlandı' : `Sepete %${pct} kurum iskontosu uygulandı`, 'ok');
  };

  return (
    <div
      style={{ backgroundColor: sectorTheme.workspaceBg }}
      className="h-full w-full flex flex-col overflow-hidden select-none relative"
    >
      {/* Standalone top strip & mobile toggle (hidden when embedded in App shell) */}
      {!embedded && (
        <>
          <div
            style={{ background: sectorTheme.headerGradient, borderColor: sectorTheme.headerBorder }}
            className="h-8 border-b text-white px-3 flex items-center justify-between text-xs sm:text-sm font-bold flex-shrink-0 shadow-sm z-10"
          >
            <div className="flex items-center gap-3">
              <span className="tabular-nums tracking-tight">Fatura No: {nextInvoiceNo}</span>
              {selectedCustomer && (
                <span className="hidden sm:inline-flex items-center gap-1 bg-black/25 px-2 py-0.5 rounded text-[11px] font-semibold">
                  <UserCheck className="w-3 h-3" />
                  {selectedCustomer.name}
                </span>
              )}
            </div>

            <div className="tabular-nums font-extrabold tracking-wider text-sm">
              {now.toLocaleTimeString('tr-TR', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </div>

            <div className="tabular-nums font-bold">
              {now.toLocaleDateString('tr-TR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </div>
          </div>

          <div className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-[#2b2b2b] flex-shrink-0">
            <button
              type="button"
              onClick={() => setMobileSection('register')}
              className={`py-2 rounded text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                mobileSection === 'register'
                  ? 'bg-red-600 text-white shadow'
                  : 'bg-slate-700 text-slate-200'
              }`}
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span>KASA & SEPET ({formatTR(cartCalculation.grandTotal)} TL)</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSection('catalog')}
              className={`py-2 rounded text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                mobileSection === 'catalog'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'bg-slate-700 text-slate-200'
              }`}
            >
              <Search className="w-3.5 h-3.5" />
              <span>ÜRÜN & KATEGORİ ({products.length})</span>
            </button>
          </div>
        </>
      )}

      {/* Non-blocking status toast */}
      {toastMsg && (
        <div
          className={`fixed top-10 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded shadow-lg border text-xs font-bold flex items-center gap-2 animate-in fade-in ${
            toastMsg.type === 'err'
              ? 'bg-red-700 text-white border-red-400'
              : 'bg-emerald-700 text-white border-emerald-400'
          }`}
        >
          {toastMsg.type === 'err' ? (
            <AlertTriangle className="w-4 h-4" />
          ) : (
            <CheckCircle2 className="w-4 h-4" />
          )}
          <span>{toastMsg.text}</span>
        </div>
      )}

      <div
        style={{ backgroundColor: sectorTheme.workspaceBg }}
        className={`flex-1 min-h-0 flex overflow-hidden ${
          embedded ? '' : 'p-2 gap-2'
        }`}
      >
        {/* --------------------------------------------------------------- */}
        {/* ZONE 2: SEKTÖREL İŞLEM BAR, TUŞ TAKIMI VE SEPET LİSTESİ         */}
        {/* --------------------------------------------------------------- */}
        <div
          className={`${embedded ? 'flex-1' : sectorUx.registerFlexClass} min-w-0 flex-col gap-2 overflow-hidden h-full ${
            !embedded && mobileSection === 'catalog' ? 'hidden lg:flex' : 'flex'
          }`}
        >
          {/* Active Sector Specialized Toolbar (Tables / Scale / Boutique Note / Cut m² / OEM / OTC) */}
          <SectorCheckoutTools
            sectorKey={businessProfile?.primarySector || 'market'}
            uxProfile={sectorUx}
            sectorTheme={sectorTheme}
            carts={carts}
            activeCart={activeCart}
            selectedItem={selectedCartItem}
            effectiveWeightKg={effectiveWeightKg}
            isScaleStable={scaleState.isStable}
            showNumpad={showNumpad}
            onToggleNumpad={() => {
              audioService.clickKey();
              setShowNumpad((prev) => !prev);
            }}
            onSelectOrCreateTableCart={handleSelectOrCreateTableCart}
            onApplyWeightPreset={handleApplyWeightPreset}
            onScaleTare={() => {
              hardwareManager.setTare();
              audioService.clickKey();
            }}
            onScaleZero={() => {
              hardwareManager.clearZero();
              setKilogramBuffer('');
              audioService.clickKey();
            }}
            onApplyPrepChip={handleApplyPrepChip}
            onUpdateCartNote={handleUpdateCartNote}
            onApplyCutQuantity={handleApplyCutQuantity}
            onApplyCartDiscountPercent={handleApplyCartDiscountPercent}
            onQuickSearchChange={(q) => setSearchQuery(q)}
            allowCampaignDiscounts={featureFlags?.campaigns !== false}
          />

          {/* TOP SUB-GRID: Full Classic Numpad Mode OR Sleek Compact Bar */}
          {showNumpad ? (
            <div className="grid grid-cols-12 gap-2 flex-shrink-0">
              {/* Left Half of Top Area (7 cols on standard desktops for spacious total & barcode bar) */}
              <div className="col-span-7 flex flex-col gap-1 min-w-0">
                {/* Emerald Total Display Box */}
                <div
                  style={{
                    backgroundColor: sectorTheme.totalBoxBg,
                    borderColor: sectorTheme.totalBoxBorder,
                  }}
                  className="relative border rounded-lg px-3 py-1.5 flex flex-col justify-center min-h-[64px] shadow-[inset_0_1px_0_rgba(16,185,129,0.2)]"
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                      ÖDENECEK TOPLAM
                    </span>
                    <span
                      className={`text-[10px] font-black tracking-wide px-2 py-0.5 rounded-sm border ${
                        isRefundMode
                          ? 'bg-sky-950/80 border-sky-400/50 text-sky-300'
                          : activePayMode === 'card'
                          ? 'bg-amber-950/80 border-amber-400/50 text-amber-300'
                          : 'bg-emerald-950/80 border-emerald-400/50 text-emerald-300'
                      }`}
                    >
                      {paymentBadgeLabel}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    {selectedCustomer ? (
                      <span className="text-[11px] font-bold text-slate-300 truncate max-w-[130px]">
                        {selectedCustomer.name}
                      </span>
                    ) : (
                      <span />
                    )}
                    <div
                      style={{ color: sectorTheme.totalTextColor }}
                      className="text-2xl sm:text-3xl xl:text-[34px] font-black font-mono tabular-nums tracking-tight leading-none text-right"
                    >
                      {formatTR(cartCalculation.grandTotal)} <span className="text-base sm:text-lg font-extrabold">TL</span>
                    </div>
                  </div>
                </div>

                {/* Miktar & Dynamic Kilogram Side-by-Side Boxes */}
                <div className={`grid gap-1.5 ${isScaleVisible ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {/* Miktar Box */}
                  <button
                    type="button"
                    onClick={() => {
                      setNumpadTarget('miktar');
                      audioService.clickKey();
                    }}
                    className={`flex flex-col rounded-md overflow-hidden border text-center cursor-pointer transition-all ${
                      numpadTarget === 'miktar'
                        ? 'border-sky-400 ring-2 ring-sky-400/50'
                        : 'border-[#163c78]'
                    }`}
                  >
                    <div className="bg-gradient-to-b from-[#0f3470] to-[#081f47] text-sky-100 text-[11px] font-black py-1 leading-tight flex items-center justify-between px-2 border-b border-sky-400/40">
                      <span>MİKTAR</span>
                      {!sectorHasScale && (
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowScaleOverride((s) => !s);
                          }}
                          className="text-[9px] bg-[#040e21] hover:bg-[#0d2754] border border-[#1a4991] px-1.5 rounded cursor-pointer text-sky-300"
                          title="Terazi kutusunu aç/kapat"
                        >
                          {showScaleOverride ? 'Terazi Gizle' : '+ Terazi'}
                        </span>
                      )}
                    </div>
                    <div className="bg-[#051024] text-white font-black font-mono text-2xl sm:text-[26px] py-2 tabular-nums leading-none">
                      {miktarBuffer || '0'}
                    </div>
                  </button>

                  {/* Terazi (KG) Box */}
                  {isScaleVisible && (
                    <button
                      type="button"
                      onClick={() => {
                        setNumpadTarget('kilogram');
                        audioService.clickKey();
                      }}
                      title="Terazi ağırlığı (Dokunarak tuş takımından manuel KG girebilirsiniz)"
                      className={`flex flex-col rounded-md overflow-hidden border text-center cursor-pointer transition-all ${
                        numpadTarget === 'kilogram'
                          ? 'border-emerald-400 ring-2 ring-emerald-400/50'
                          : 'border-[#163c78]'
                      }`}
                    >
                      <div className="bg-gradient-to-b from-[#0b4f3a] to-[#052e22] text-emerald-100 text-[11px] font-black py-1 leading-tight flex items-center justify-center gap-1 border-b border-emerald-500/40">
                        <span>TERAZİ (KG)</span>
                        {scaleState.isStable && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-300" title="Terazi Sabit" />
                        )}
                      </div>
                      <div className="bg-[#031814] text-[#22c55e] font-black font-mono text-xl sm:text-2xl py-2 tabular-nums leading-none">
                        {kilogramBuffer
                          ? `${kilogramBuffer} kg`
                          : effectiveWeightKg === 0
                          ? '0,000 kg'
                          : `${effectiveWeightKg.toFixed(3).replace('.', ',')} kg`}
                      </div>
                    </button>
                  )}
                </div>

                {/* Barcode Input + Camera + BUL Button */}
                <div className="flex items-stretch gap-1.5">
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onFocus={() => setNumpadTarget('barcode')}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && searchQuery.trim()) {
                        processScannedBarcode(searchQuery);
                      }
                    }}
                    placeholder={sectorUx.searchPlaceholder}
                    className={`flex-1 min-w-0 bg-[#040e21] border px-3 py-1.5 text-xs sm:text-sm font-semibold text-slate-100 placeholder-slate-400 rounded-md focus:outline-none ${
                      numpadTarget === 'barcode'
                        ? 'border-sky-400 ring-1 ring-sky-400/50'
                        : 'border-[#184384]'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => setIsCameraScanOpen(true)}
                    title={translate(lang, 'camera_scan')}
                    className="px-2.5 py-1.5 rounded-md bg-[#0a1e42] hover:bg-[#102d61] text-sky-300 font-bold text-xs border border-[#1a4991] shadow cursor-pointer flex items-center justify-center flex-shrink-0"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => processScannedBarcode(searchQuery)}
                    className="px-3.5 py-1.5 rounded-md bg-gradient-to-b from-[#0284c7] to-[#0369a1] hover:brightness-110 active:scale-95 text-white font-bold text-xs border border-sky-400/50 shadow cursor-pointer flex-shrink-0"
                  >
                    {translate(lang, 'find_btn')}
                  </button>
                </div>
              </div>

              {/* Right Half of Top Area: Numpad (5 cols) */}
              <div className="col-span-5 grid grid-cols-3 gap-1.5">
                {['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', 'SİL'].map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleNumpadPress(key)}
                    className={`min-h-[34px] rounded-md active:scale-[0.96] font-bold text-base sm:text-lg border shadow-sm flex items-center justify-center cursor-pointer transition-all ${
                      key === 'SİL'
                        ? 'bg-gradient-to-b from-[#7f1d1d] to-[#450a0a] hover:brightness-115 text-rose-100 border-rose-500/40'
                        : 'bg-gradient-to-b from-[#0d2754] to-[#06132b] hover:from-[#133775] hover:to-[#091d42] text-white border-[#1b4a91]'
                    }`}
                  >
                    {key}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Sleek Compact Header for Boutique Showcase, Hospitality Tables & Live Scale Counters */
            <div className="space-y-1.5 flex-shrink-0">
              <div className="grid grid-cols-12 gap-2 items-stretch">
                <div
                  style={{
                    backgroundColor: sectorTheme.totalBoxBg,
                    borderColor: sectorTheme.totalBoxBorder,
                  }}
                  className="col-span-6 xl:col-span-5 relative border rounded-lg px-3.5 py-2 flex items-center justify-between gap-2 shadow-inner"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-black tracking-wide uppercase truncate text-emerald-400">
                      {activeCart.name} • {paymentBadgeLabel}
                    </div>
                    {selectedCustomer && (
                      <div className="text-[10px] font-bold text-slate-200 truncate">
                        {selectedCustomer.name}
                      </div>
                    )}
                  </div>
                  <div
                    style={{ color: sectorTheme.totalTextColor }}
                    className="text-xl sm:text-2xl xl:text-3xl font-black font-mono tabular-nums tracking-tight leading-none whitespace-nowrap"
                  >
                    {formatTR(cartCalculation.grandTotal)} TL
                  </div>
                </div>

                <div className="col-span-6 xl:col-span-7 flex items-stretch gap-1.5">
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onFocus={() => setNumpadTarget('barcode')}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && searchQuery.trim()) {
                        processScannedBarcode(searchQuery);
                      }
                    }}
                    placeholder={sectorUx.searchPlaceholder}
                    className="flex-1 min-w-0 bg-[#040e21] border border-[#184384] px-2.5 py-1.5 text-xs font-semibold text-slate-100 placeholder-slate-400 rounded-md focus:outline-none focus:border-sky-400"
                  />
                  <button
                    type="button"
                    onClick={() => setIsCameraScanOpen(true)}
                    title={translate(lang, 'camera_scan')}
                    className="px-2.5 py-1.5 rounded-md bg-[#0a1e42] hover:bg-[#102d61] border border-[#1a4991] text-sky-300 font-bold text-xs shadow cursor-pointer flex items-center justify-center"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => processScannedBarcode(searchQuery)}
                    style={{
                      backgroundColor: sectorTheme.accentSolidBg,
                      color: sectorTheme.accentSolidText,
                    }}
                    className="px-3 py-1.5 rounded-md font-bold text-xs shadow cursor-pointer hover:brightness-110 active:scale-95"
                  >
                    {translate(lang, 'find_btn')}
                  </button>
                </div>
              </div>
            </div>
          )}


          {/* Unknown Barcode Warning + Direct Add Product Navigation */}
          {unknownScannedBarcode && (
            <div className="px-2.5 py-1.5 rounded-md bg-amber-950/80 border border-amber-500/60 text-amber-100 text-[11px] font-bold flex items-center justify-between gap-2 flex-shrink-0">
              <div className="flex items-start gap-1.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="truncate">
                    {translate(lang, 'unknown_barcode_title')}: <strong className="font-mono">{unknownScannedBarcode}</strong>
                  </div>
                  {unknownBarcodeLoading ? (
                    <div className="text-[10px] font-semibold text-amber-200/90">
                      Ürün adı, marka ve kategori sorgulanıyor...
                    </div>
                  ) : unknownBarcodeInfo?.found ? (
                    <div className="text-[10px] font-semibold text-emerald-200 truncate">
                      {unknownBarcodeInfo.name || '-'}
                      {unknownBarcodeInfo.brand ? ` • ${unknownBarcodeInfo.brand}` : ''}
                      {unknownBarcodeInfo.category ? ` • ${unknownBarcodeInfo.category}` : ''}
                      {` (${unknownBarcodeInfo.sourceLabel})`}
                    </div>
                  ) : unknownBarcodeInfo ? (
                    <div className="text-[10px] font-normal text-amber-200/80 truncate">
                      {unknownBarcodeInfo.message || 'Katalogda ürün bilgisi bulunamadı.'}
                    </div>
                  ) : null}
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                {onNavigateToAddProductWithBarcode && (
                  <button
                    type="button"
                    onClick={() => {
                      const code = unknownScannedBarcode;
                      setUnknownScannedBarcode(null);
                      setUnknownBarcodeInfo(null);
                      onNavigateToAddProductWithBarcode(code);
                    }}
                    className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-black flex items-center gap-1 cursor-pointer"
                  >
                    <span>{translate(lang, 'add_with_barcode_btn')}</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setUnknownScannedBarcode(null);
                    setUnknownBarcodeInfo(null);
                  }}
                  className="p-0.5 text-amber-300 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Esnaf Easy Mode Quick-Tap Strip */}
          {easyMode && (
            <div className="grid grid-cols-4 gap-1.5 flex-shrink-0 bg-[#07142b] p-1.5 rounded-md border border-[#163c78]">
              <button
                type="button"
                onClick={() => {
                  if (activeCart.items.length === 0) return showToast('Sepet boş', 'err');
                  setPaymentInitialMethod('cash');
                  setIsPaymentOpen(true);
                }}
                className="py-3 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs cursor-pointer shadow"
              >
                {translate(lang, 'pay_cash')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeCart.items.length === 0) return showToast('Sepet boş', 'err');
                  setPaymentInitialMethod('card');
                  setIsPaymentOpen(true);
                }}
                className="py-3 rounded-md bg-amber-600 hover:bg-amber-500 text-white font-black text-xs cursor-pointer shadow"
              >
                {translate(lang, 'pay_card')}
              </button>
              <button
                type="button"
                onClick={() => setIsCameraScanOpen(true)}
                className="py-3 rounded-md bg-sky-600 hover:bg-sky-500 text-white font-black text-xs cursor-pointer shadow flex items-center justify-center gap-1"
              >
                <Camera className="w-4 h-4" />
                <span>KAMERA</span>
              </button>
              <button
                type="button"
                onClick={handleToggleVoiceMic}
                className="py-3 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-black text-xs cursor-pointer shadow flex items-center justify-center gap-1"
              >
                <Mic className="w-4 h-4" />
                <span>SESLİ</span>
              </button>
            </div>
          )}

          {/* TWO ROWS OF 3 ACTION BUTTONS */}
          <div className="grid grid-cols-3 gap-1.5 flex-shrink-0">
            {/* Row 1: NAKİT, POS, İADE */}
            <button
              type="button"
              onClick={() => {
                setActivePayMode('cash');
                setIsRefundMode(false);
                audioService.clickKey();
              }}
              className={`py-2 rounded-md bg-gradient-to-b from-[#0d2d66] to-[#061533] hover:brightness-115 active:scale-[0.98] text-white font-bold text-xs sm:text-sm border shadow-sm cursor-pointer transition-all ${
                activePayMode === 'cash' && !isRefundMode
                  ? 'border-sky-400 ring-2 ring-sky-400/60'
                  : 'border-[#1b4a91]'
              }`}
            >
              NAKİT
            </button>

            <button
              type="button"
              onClick={() => {
                setActivePayMode('card');
                setIsRefundMode(false);
                audioService.clickKey();
              }}
              className={`py-2 rounded-md bg-gradient-to-b from-[#92400e] to-[#451a03] hover:brightness-115 active:scale-[0.98] text-amber-50 font-bold text-xs sm:text-sm border shadow-sm cursor-pointer transition-all ${
                activePayMode === 'card' && !isRefundMode
                  ? 'border-amber-400 ring-2 ring-amber-400/60'
                  : 'border-amber-700/70'
              }`}
            >
              POS
            </button>

            {showRefundExchange && (
              <button
                type="button"
                onClick={() => {
                  setIsRefundMode((prev) => !prev);
                  audioService.clickKey();
                }}
                className={`py-2 rounded-md bg-gradient-to-b from-[#0369a1] to-[#082f49] hover:brightness-115 active:scale-[0.98] text-sky-50 font-bold text-xs sm:text-sm border shadow-sm cursor-pointer transition-all ${
                  isRefundMode
                    ? 'border-cyan-300 ring-2 ring-cyan-300/60'
                    : 'border-sky-600/60'
                }`}
              >
                {isRefundMode ? 'İADE (AKTİF)' : 'İADE'}
              </button>
            )}

            {/* Row 2: BEKLET, SON SATIŞ, TEMİZLE */}
            {showHoldCart && (
              <button
                type="button"
                onClick={handleHoldCart}
                className="py-2 rounded-md bg-gradient-to-b from-[#059669] to-[#064e3b] hover:brightness-115 active:scale-[0.98] text-white font-bold text-xs sm:text-sm border border-emerald-500/50 shadow-sm cursor-pointer flex items-center justify-center gap-1"
              >
                <span>BEKLET</span>
                {heldNonEmptyCount > 0 && (
                  <span className="bg-white text-emerald-950 text-[10px] font-black px-1.5 rounded-full">
                    {heldNonEmptyCount}
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (lastSale) {
                  setIsReceiptOpen(true);
                } else {
                  showToast('Henüz tamamlanmış satış yok', 'err');
                }
              }}
              className="py-2 rounded-md bg-gradient-to-b from-[#0d2d66] to-[#061533] hover:brightness-115 active:scale-[0.98] text-slate-100 font-bold text-xs sm:text-sm border border-[#1b4a91] shadow-sm cursor-pointer"
            >
              SON SATIŞ
            </button>

            <button
              type="button"
              onClick={handleClearCart}
              className="py-2 rounded-md bg-gradient-to-b from-[#7f1d1d] to-[#450a0a] hover:brightness-115 active:scale-[0.98] text-rose-100 font-bold text-xs sm:text-sm border border-rose-600/50 shadow-sm cursor-pointer"
            >
              TEMİZLE
            </button>
          </div>

          {/* Active Order / Table / Service / Gift Note Banner */}
          {activeCart.customerNote && (
            <div className="px-2.5 py-1 rounded-md bg-[#0a1e42] border border-amber-500/50 text-[10.5px] font-bold text-amber-200 flex items-center justify-between gap-2 flex-shrink-0">
              <span className="truncate">Not: {activeCart.customerNote}</span>
              <button
                type="button"
                onClick={() => handleUpdateCartNote('')}
                className="text-amber-300 hover:text-white font-black cursor-pointer"
                title="Notu temizle"
              >
                ×
              </button>
            </div>
          )}

          {/* CART ITEMS TABLE (Midnight Navy Aesthetic with glowing cyan dividers) */}
          <div className="flex-1 min-h-[250px] flex flex-col bg-[#051024] border border-sky-400/45 rounded-xl overflow-hidden shadow-[0_0_20px_rgba(14,165,233,0.14),inset_0_1px_0_rgba(56,189,248,0.24)]">
            {/* Table Title Header */}
            <div className="px-3.5 py-2 bg-gradient-to-r from-[#0a2554] via-[#071c40] to-[#05132b] border-b border-sky-400/40 flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2 text-xs font-black tracking-wide text-white truncate">
                <ShoppingCart className="w-3.5 h-3.5 text-sky-300 flex-shrink-0" />
                <span className="truncate">
                  {sectorUx.cartTitle.toUpperCase()} ({activeCart.items.length} ÜRÜN)
                </span>
              </div>
              <span className="font-mono text-[11px] font-semibold text-sky-200 tabular-nums">
                {now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
              </span>
            </div>

            {/* Table Column Labels (Explicit non-colliding widths) */}
            <div className="grid grid-cols-[minmax(0,1fr)_56px_84px_108px] sm:grid-cols-[minmax(0,1fr)_64px_92px_116px] gap-2 text-sky-200/80 font-bold text-[10px] uppercase tracking-wider py-1.5 px-3 flex-shrink-0 bg-[#040d1f] border-b border-sky-400/35">
              <div className="truncate">ÜRÜN ADI</div>
              <div className="text-center">MİKTAR</div>
              <div className="text-right">BİRİM FİYAT</div>
              <div className="text-right pr-5">TUTAR</div>
            </div>

            {/* Midnight Navy Cart Rows */}
            <div className="flex-1 overflow-y-auto divide-y divide-sky-400/25 bg-[#051024]">
              {activeCart.items.map((item, idx) => {
                const isSelected = selectedItemId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedItemId(isSelected ? null : item.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#0c2652]' : 'hover:bg-[#081a38]'
                    }`}
                  >
                    <div className="grid grid-cols-[minmax(0,1fr)_56px_84px_108px] sm:grid-cols-[minmax(0,1fr)_64px_92px_116px] gap-2 items-center px-3 py-2 text-xs text-slate-100 font-bold">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="text-[10.5px] font-mono text-slate-400 tabular-nums w-4 flex-shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate flex items-center gap-1.5">
                            <span className="truncate text-slate-100">{item.name}</span>
                            {item.variantLabel && !item.name.includes(`[${item.variantLabel}]`) && (
                              <span className="px-1.5 py-0.5 rounded bg-sky-950 border border-sky-500/40 text-sky-200 text-[9px] font-black flex-shrink-0">
                                {item.variantLabel}
                              </span>
                            )}
                          </div>
                          {item.notes && (
                            <div className="text-[10px] font-semibold text-sky-300/80 italic truncate">
                              {item.notes}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="text-center font-mono text-slate-200 tabular-nums whitespace-nowrap">
                        {item.unit === 'kg'
                          ? formatTR(item.quantity, 2)
                          : item.quantity}
                      </div>
                      <div className="text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                        {formatTR(item.unitPrice)} TL
                      </div>
                      <div className="text-right font-mono text-white tabular-nums flex items-center justify-end gap-1.5 whitespace-nowrap">
                        <span>{formatTR(item.total)} TL</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeItem(item.id);
                          }}
                          title="Ürünü sepetten çıkar"
                          className="text-sky-400/75 hover:text-rose-400 p-0.5 cursor-pointer flex-shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Quick row edit controls when selected */}
                    {isSelected && (
                      <div className="px-2.5 pb-2 pt-1 flex items-center justify-between gap-2 bg-[#092045] border-t border-[#174182]">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateItemQuantity(item.id, item.unit === 'kg' ? -0.5 : -1);
                            }}
                            className="px-2.5 py-1 rounded bg-[#051024] border border-[#1a4991] text-slate-100 font-bold text-xs hover:bg-[#0d2754] cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateItemQuantity(item.id, item.unit === 'kg' ? 0.5 : 1);
                            }}
                            className="px-2.5 py-1 rounded bg-[#051024] border border-[#1a4991] text-slate-100 font-bold text-xs hover:bg-[#0d2754] cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeItem(item.id);
                          }}
                          className="px-2.5 py-1 rounded bg-rose-700 text-white text-[10px] font-bold flex items-center gap-1 hover:bg-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Satır Sil</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}

              {activeCart.items.length === 0 && (
                <div className="h-full min-h-[120px] flex flex-col items-center justify-center text-slate-400 text-xs gap-1 px-3 text-center">
                  <span className="font-semibold text-slate-300">{sectorUx.cartTitle} boş</span>
                  <span className="text-[11px] text-slate-400">{sectorUx.emptyCartHint}</span>
                </div>
              )}
            </div>

            {/* Bottom Cart Footer Bar */}
            <div className="px-3 py-1.5 bg-[#040d1f] border-t border-[#143770] flex items-center justify-between text-[11px] font-bold flex-shrink-0">
              <div className="flex items-center gap-1.5 text-slate-300">
                <ShoppingBag className="w-3.5 h-3.5 text-sky-400" />
                <span>
                  TOPLAM <strong className="text-sky-400 font-black tabular-nums">{activeCart.items.length}</strong> ÜRÜN
                </span>
              </div>
              <div className="text-slate-300">
                TOPLAM ADET{' '}
                <strong className="text-sky-400 font-black font-mono tabular-nums ml-1">
                  {activeCart.items.reduce((s, it) => s + Number(it.quantity || 0), 0).toFixed(2).replace(/\.00$/, '').replace('.', ',')}
                </strong>
              </div>
            </div>
          </div>

          {/* Voice AI Auto-Checkout Bar (Placed below cart so the sales cart stays high and roomy) */}
          <div className="flex items-stretch gap-1.5 bg-[#07142b] border border-sky-400/35 rounded-lg p-1 flex-shrink-0">
            <button
              type="button"
              onClick={handleToggleVoiceMic}
              title={translate(lang, 'voice_ai_btn')}
              className={`px-2.5 py-1 rounded-md font-extrabold text-[11px] flex items-center gap-1 cursor-pointer flex-shrink-0 transition-colors ${
                isVoiceListening
                  ? 'bg-red-600 text-white'
                  : 'bg-[#0e2d63] hover:bg-[#14408a] border border-sky-500/40 text-sky-100'
              }`}
            >
              {isVoiceListening ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5 text-sky-300" />}
              <span className="hidden sm:inline">{isVoiceListening ? 'Dinliyor...' : translate(lang, 'voice_ai_btn')}</span>
            </button>
            <input
              type="text"
              value={voiceCommand}
              onChange={(e) => setVoiceCommand(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && voiceCommand.trim()) {
                  e.preventDefault();
                  handleRunVoiceCheckout();
                }
              }}
              placeholder={translate(lang, 'voice_placeholder')}
              className="flex-1 min-w-0 px-2.5 py-1 text-xs font-medium text-slate-100 placeholder-slate-400 bg-[#040e21] border border-[#184384] rounded-md focus:outline-none focus:border-sky-400"
            />
            <button
              type="button"
              disabled={isVoiceLoading || !voiceCommand.trim()}
              onClick={() => handleRunVoiceCheckout()}
              className="px-2.5 py-1 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-[11px] font-extrabold flex items-center gap-1 cursor-pointer flex-shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isVoiceLoading ? '...' : translate(lang, 'voice_calc_btn')}</span>
            </button>
          </div>

          {/* BOTTOM-LEFT EMERALD SUMMARY BOX + SCALE / HELD CARTS STRIP */}
          <div className="flex items-center justify-between gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => setIsCashMovementOpen(true)}
              title="Kasa Giriş / Çıkış ve Günlük Ciro Özeti"
              className="bg-[#031814] hover:bg-[#052620] text-emerald-300 border border-emerald-500/45 rounded-lg px-3 py-1.5 text-center shadow cursor-pointer transition-colors min-w-[130px] flex-shrink-0"
            >
              <div className="text-[9px] font-black uppercase tracking-wider text-emerald-400/80 leading-none mb-0.5">
                Bugün Ciro
              </div>
              <div className="text-xs font-extrabold font-mono text-[#22c55e] tabular-nums leading-tight">
                {formatTR(todaySummary.total, 2)} TL
              </div>
              <div className="text-[9.5px] font-semibold text-slate-300 tabular-nums leading-tight">
                {now.toLocaleDateString('tr-TR', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                })} • {todaySummary.lastTime}
              </div>
            </button>

            {/* Compact Scale Controls, Held Cart Switcher & Customer Button */}
            <div className="flex-1 flex flex-wrap items-center justify-end gap-1.5">
              {carts.length > 1 &&
                carts.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setActiveCartId(c.id);
                      setSelectedItemId(c.items[0]?.id || null);
                    }}
                    className={`px-2.5 py-1.5 rounded-md text-[10.5px] font-bold border cursor-pointer whitespace-nowrap ${
                      c.id === activeCartId
                        ? 'bg-[#0284c7] text-white border-sky-400'
                        : 'bg-[#07142b] text-slate-200 border-[#163c78] hover:border-sky-400/60'
                    }`}
                  >
                    {c.name || `Sepet ${idx + 1}`} ({c.items.length})
                  </button>
                ))}

              {isScaleVisible && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      hardwareManager.setTare();
                      audioService.clickKey();
                    }}
                    title="Terazi Darası Al (F9)"
                    className="px-2.5 py-1.5 rounded-md bg-[#0a1e42] hover:bg-[#102d61] text-slate-100 text-[10.5px] font-bold border border-[#1a4991] cursor-pointer whitespace-nowrap"
                  >
                    DARA
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      hardwareManager.clearZero();
                      setKilogramBuffer('');
                      audioService.clickKey();
                    }}
                    title="Terazi Sıfırla (F8)"
                    className="px-2.5 py-1.5 rounded-md bg-[#0a1e42] hover:bg-[#102d61] text-slate-100 text-[10.5px] font-bold border border-[#1a4991] cursor-pointer whitespace-nowrap"
                  >
                    SIFIR
                  </button>
                </>
              )}

              {showCustomerDisplay && (
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomerDisplayModalOpen(true);
                    inspectCustomerScreenCapability().then(setDualScreenInfo).catch(() => {});
                  }}
                  title="Canlı Müşteri Ekranı & 2. Panel Kontrolü"
                  className="px-2.5 py-1.5 rounded-md bg-[#071836] hover:bg-[#0d2754] text-sky-300 text-[10.5px] font-bold border border-[#1a4991] cursor-pointer flex items-center gap-1 whitespace-nowrap"
                >
                  <Monitor className="w-3.5 h-3.5" />
                  <span>EKRAN</span>
                </button>
              )}

              {showCreditCari && (
                <button
                  type="button"
                  onClick={() => setIsCustomerSelectOpen(true)}
                  className="px-2.5 py-1.5 rounded-md bg-[#07142b] hover:bg-[#0c2042] text-slate-100 text-[10.5px] font-bold border border-[#184384] cursor-pointer flex items-center gap-1 whitespace-nowrap"
                >
                  <UserCheck className="w-3.5 h-3.5 text-sky-400" />
                  <span>{selectedCustomer ? selectedCustomer.name.split(' ')[0] : 'CARİ'}</span>
                </button>
              )}
            </div>
          </div>

          {/* BOTTOM 4 FULL-WIDTH ACTION BUTTONS */}
          <div className="grid grid-cols-4 gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={handleQuickSaveSale}
              className="py-2.5 sm:py-3 rounded-lg bg-gradient-to-b from-[#0284c7] to-[#0369a1] hover:brightness-115 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-sky-400/50 shadow cursor-pointer truncate px-1.5"
            >
              {sectorUx.saveLabel}
            </button>

            <button
              type="button"
              onClick={handlePrintAction}
              className="py-2.5 sm:py-3 rounded-lg bg-gradient-to-b from-[#d97706] to-[#b45309] hover:brightness-115 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-amber-400/45 shadow cursor-pointer truncate px-1.5"
            >
              {sectorUx.printLabel}
            </button>

            <button
              type="button"
              onClick={handleKickDrawer}
              className="py-2.5 sm:py-3 rounded-lg bg-gradient-to-b from-[#0f2e66] to-[#071836] hover:brightness-115 active:scale-[0.98] text-sky-100 font-extrabold text-[11px] sm:text-xs border border-[#1d509c] shadow cursor-pointer truncate px-1.5"
            >
              KASA AÇ
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeCart.items.length === 0) {
                  showToast('Sepet boş — önce ürün ekleyin', 'err');
                  audioService.beepError();
                  return;
                }
                setPaymentInitialMethod(activePayMode);
                setIsPaymentOpen(true);
              }}
              className="py-2.5 sm:py-3 rounded-lg bg-gradient-to-b from-[#10b981] to-[#047857] hover:brightness-115 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-emerald-400/60 shadow cursor-pointer truncate px-1.5"
            >
              {sectorUx.payPrimaryLabel}
            </button>
          </div>
        </div>

        {/* --------------------------------------------------------------- */}
        {/* ZONE 3 + ZONE 4 (only rendered if not embedded in App shell)    */}
        {/* --------------------------------------------------------------- */}
        {!embedded && (
          <div
            className={`flex-[54] min-w-0 gap-2 overflow-hidden h-full ${
              mobileSection === 'register' ? 'hidden lg:flex' : 'flex'
            }`}
          >
            <PosCatalogPanel
              products={products}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              searchQuery={searchQuery}
              onProductClick={(p) => {
                const weightToAdd =
                  p.isWeighable && effectiveWeightKg > 0 ? effectiveWeightKg : 1;
                addOrPromptProductToCart(p, weightToAdd, p.isWeighable);
              }}
            />
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* MODALS                                                            */}
      {/* ================================================================= */}
      <PaymentModal
        isOpen={isPaymentOpen}
        grandTotal={cartCalculation.grandTotal}
        onClose={() => setIsPaymentOpen(false)}
        onCompleteSale={(tenders, cashTendered, changeDue) =>
          handleCompleteSale(tenders, cashTendered, changeDue, true)
        }
        initialMethod={paymentInitialMethod}
        allowSplitTender={featureFlags?.splitTender !== false}
        allowCreditCari={showCreditCari}
      />

      <ReceiptModal
        isOpen={isReceiptOpen}
        sale={lastSale}
        digitalReceiptToken={lastDigitalReceiptToken}
        qrEnabled={featureFlags?.qrDigitalReceipt !== false}
        onClose={() => setIsReceiptOpen(false)}
      />

      <CameraBarcodeModal
        isOpen={isCameraScanOpen}
        title="Satış Ekranı Kamera Barkod Okuyucu"
        onClose={() => setIsCameraScanOpen(false)}
        onDetected={(code) => {
          setIsCameraScanOpen(false);
          processScannedBarcode(code);
        }}
      />

      {/* Voice AI Checkout Confirmation & Disambiguation Modal */}
      {voiceResult && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border-2 border-indigo-700 rounded-md shadow-2xl w-full max-w-lg overflow-hidden text-slate-900 max-h-[90vh] flex flex-col">
            <div className="bg-gradient-to-r from-indigo-900 to-slate-900 text-white px-4 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>SESLİ YAPAY ZEKA SEPET ÖNİZLEME</span>
              </div>
              <button
                type="button"
                onClick={() => setVoiceResult(null)}
                className="p-1 rounded hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-3 text-xs">
              <div className="p-2 bg-slate-100 border border-slate-300 rounded-sm">
                <span className="font-bold text-slate-600">Komut: </span>
                <span className="font-semibold text-slate-900">&ldquo;{voiceResult.rawCommand}&rdquo;</span>
                <span className="ml-2 text-[10px] font-mono px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800">
                  {voiceResult.engineUsed}
                </span>
              </div>

              {(voiceResult.matchedLines || []).length > 0 && (
                <div className="space-y-1.5">
                  <div className="font-black text-emerald-900">Eşleşen Ürünler ({voiceResult.matchedLines.length})</div>
                  {voiceResult.matchedLines.map((line: any, idx: number) => (
                    <div
                      key={`${line.productId}-${idx}`}
                      className="flex items-center justify-between gap-2 p-2 bg-emerald-50 border border-emerald-300 rounded-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 truncate">{line.name}</div>
                        <div className="text-[10px] text-slate-600">
                          &ldquo;{line.spokenPhrase}&rdquo; • {formatTR(line.unitPrice)} TL / {line.unit}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 flex-shrink-0 font-mono font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            setVoiceResult((prev: any) => ({
                              ...prev,
                              matchedLines: prev.matchedLines.map((m: any, i: number) =>
                                i === idx ? { ...m, quantity: Math.max(1, m.quantity - 1) } : m
                              ),
                            }))
                          }
                          className="px-1.5 py-0.5 bg-white border border-slate-400 rounded cursor-pointer"
                        >
                          -
                        </button>
                        <span>{line.quantity}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setVoiceResult((prev: any) => ({
                              ...prev,
                              matchedLines: prev.matchedLines.map((m: any, i: number) =>
                                i === idx ? { ...m, quantity: m.quantity + 1 } : m
                              ),
                            }))
                          }
                          className="px-1.5 py-0.5 bg-white border border-slate-400 rounded cursor-pointer"
                        >
                          +
                        </button>
                        <span className="w-16 text-right text-emerald-900">
                          {formatTR(line.unitPrice * line.quantity)} TL
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(voiceResult.ambiguousItems || []).length > 0 && (
                <div className="space-y-2">
                  <div className="font-black text-amber-900">Netleştirme Gereken Ürünler</div>
                  {voiceResult.ambiguousItems.map((amb: any, idx: number) => (
                    <div key={idx} className="p-2.5 bg-amber-50 border border-amber-400 rounded-sm space-y-1.5">
                      <div className="font-bold text-amber-950">
                        &ldquo;{amb.spokenPhrase}&rdquo; ({amb.quantity} adet) — Hangi ürünü kastettiniz?
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {(amb.candidates || []).map((c: any) => {
                          const selected = voiceAmbiguousChoices[idx] === c.productId;
                          return (
                            <button
                              key={c.productId}
                              type="button"
                              onClick={() =>
                                setVoiceAmbiguousChoices((prev) => ({ ...prev, [idx]: c.productId }))
                              }
                              className={`px-2.5 py-1 rounded border text-[11px] font-bold cursor-pointer ${
                                selected
                                  ? 'bg-indigo-700 text-white border-indigo-900'
                                  : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              {c.name} ({formatTR(c.unitPrice)} TL)
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {(voiceResult.unmatchedTokens || []).length > 0 && (
                <div className="p-2 bg-red-50 border border-red-300 rounded-sm text-[11px] text-red-900">
                  Eşleşmeyen ifadeler: <strong>{voiceResult.unmatchedTokens.join(', ')}</strong>
                </div>
              )}
            </div>

            <div className="p-3 bg-slate-100 border-t border-slate-300 flex items-center justify-between">
              <div className="text-xs font-black text-slate-900">
                Tahmini Toplam:{' '}
                <span className="font-mono text-emerald-700">
                  {formatTR(
                    (voiceResult.matchedLines || []).reduce(
                      (s: number, l: any) => s + Number(l.unitPrice) * Number(l.quantity),
                      0
                    ) +
                      (voiceResult.ambiguousItems || []).reduce((s: number, amb: any, idx: number) => {
                        const cand = (amb.candidates || []).find(
                          (c: any) => c.productId === voiceAmbiguousChoices[idx]
                        );
                        return s + (cand ? Number(cand.unitPrice) * Number(amb.quantity) : 0);
                      }, 0)
                  )}{' '}
                  TL
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setVoiceResult(null)}
                  className="px-3 py-1.5 rounded border border-slate-400 font-bold text-xs cursor-pointer"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmVoiceCheckout(false)}
                  className="px-3.5 py-1.5 rounded bg-emerald-700 hover:bg-emerald-800 text-white font-black text-xs cursor-pointer"
                >
                  Sepete Ekle
                </button>
                <button
                  type="button"
                  onClick={() => handleConfirmVoiceCheckout(true)}
                  className="px-3.5 py-1.5 rounded bg-indigo-700 hover:bg-indigo-800 text-white font-black text-xs cursor-pointer"
                >
                  Sepete Ekle &amp; Öde
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <QuickPluModal
        isOpen={isQuickPluOpen}
        onClose={() => setIsQuickPluOpen(false)}
        products={products}
        primarySector={businessProfile?.primarySector}
        onAddProductWithWeight={(prod, weight) => {
          addOrPromptProductToCart(prod, weight, prod.isWeighable, true);
        }}
      />

      <CashMovementModal
        isOpen={isCashMovementOpen}
        onClose={() => setIsCashMovementOpen(false)}
        onMovementAdded={() => showToast('Kasa hareketi kaydedildi', 'ok')}
        cashierName={currentUser?.fullName}
      />

      <CustomerSelectModal
        isOpen={isCustomerSelectOpen}
        onClose={() => setIsCustomerSelectOpen(false)}
        onSelectCustomer={(cust) => {
          setSelectedCustomer(cust);
          setCarts((prev) =>
            prev.map((c) =>
              c.id === activeCart.id ? { ...c, name: cust.name, customerNote: cust.phone } : c
            )
          );
        }}
      />

      {/* Serial / IMEI Input Modal (Real scanned/stocked serials only) */}
      {pendingSerialProduct && (() => {
        const useImeiLabel = isPhoneStoreSector(
          pendingSerialProduct.product.sectorKey || businessProfile?.primarySector
        );
        return (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border-2 border-purple-700 rounded-md shadow-2xl w-full max-w-md overflow-hidden text-slate-900">
            <div className="bg-gradient-to-r from-purple-900 to-indigo-900 text-white px-4 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <Cpu className="w-4 h-4" />
                <span>{useImeiLabel ? 'IMEI / Seri Numarası Girişi' : 'Seri Numarası Girişi'}</span>
              </div>
              <button
                type="button"
                onClick={() => setPendingSerialProduct(null)}
                className="p-1 rounded hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!serialInput.trim()) return;
                addProductToCart(
                  pendingSerialProduct.product,
                  pendingSerialProduct.quantity,
                  pendingSerialProduct.isWeighed,
                  serialInput.trim()
                );
                setPendingSerialProduct(null);
              }}
              className="p-4 space-y-3 text-xs"
            >
              <div className="font-black text-sm text-slate-900">
                {pendingSerialProduct.product.name}
              </div>
              <p className="text-slate-600">
                {useImeiLabel
                  ? 'Bu ürün IMEI / Seri No takiplidir. Kutu üzerindeki gerçek IMEI veya seri numarasını okutun ya da stoktaki kaydı seçin.'
                  : 'Bu ürün seri numarası takiplidir. Ürün veya ambalaj üzerindeki gerçek seri numarasını okutun ya da stoktaki kaydı seçin.'}
              </p>

              {availableSerials.length > 0 && (
                <div className="space-y-1">
                  <div className="font-bold text-slate-700">Stoktaki Hazır Seri Numaraları:</div>
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                    {availableSerials.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSerialInput(s.serial_or_imei)}
                        className={`px-2 py-1 rounded border font-mono text-[11px] font-bold cursor-pointer ${
                          serialInput === s.serial_or_imei
                            ? 'bg-purple-700 text-white border-purple-900'
                            : 'bg-slate-100 text-slate-800 border-slate-300 hover:bg-purple-50'
                        }`}
                      >
                        {s.serial_or_imei}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {useImeiLabel ? 'IMEI / Seri No *:' : 'Seri Numarası *:'}
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={serialInput}
                  onChange={(e) => setSerialInput(e.target.value)}
                  placeholder={useImeiLabel ? 'Örn: 358910112233445 veya SN-...' : 'Örn: SN-2026-001482'}
                  className="w-full py-2 px-2.5 rounded border border-slate-400 font-mono font-bold bg-[#fffcd6]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPendingSerialProduct(null)}
                  className="px-3.5 py-2 rounded bg-slate-200 font-bold text-slate-800 cursor-pointer"
                >
                  İptal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded bg-purple-700 hover:bg-purple-600 text-white font-extrabold cursor-pointer"
                >
                  Sepete Ekle
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* Variant Picker Modal (Beden / Renk / Gramaj) */}
      {pendingVariantProduct && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border-2 border-indigo-700 rounded-md shadow-2xl w-full max-w-md overflow-hidden text-slate-900">
            <div className="bg-gradient-to-r from-indigo-900 to-slate-900 text-white px-4 py-2.5 flex items-center justify-between">
              <div className="text-xs font-extrabold">VARYANT SEÇİMİ (BEDEN / RENK / GRAMAJ)</div>
              <button
                type="button"
                onClick={() => setPendingVariantProduct(null)}
                className="p-1 rounded hover:bg-white/20 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <div>
                <div className="font-black text-sm text-slate-900">{pendingVariantProduct.product.name}</div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  Lütfen sepete eklenecek varyantı seçin ({formatTR(pendingVariantProduct.product.price)} TL):
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {pendingVariantProduct.variants.map((variant) => (
                  <button
                    key={variant}
                    type="button"
                    onClick={() => {
                      const target = pendingVariantProduct;
                      setPendingVariantProduct(null);
                      addProductToCart(
                        target.product,
                        target.quantity,
                        target.isWeighed,
                        undefined,
                        false,
                        variant
                      );
                    }}
                    className="py-2.5 px-3 rounded-sm bg-indigo-50 hover:bg-indigo-700 hover:text-white border border-indigo-400 text-indigo-950 font-extrabold text-xs cursor-pointer transition-colors"
                  >
                    {variant}
                  </button>
                ))}
              </div>
              <div className="flex justify-end pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setPendingVariantProduct(null)}
                  className="px-3.5 py-1.5 rounded bg-slate-200 font-bold text-slate-800 cursor-pointer"
                >
                  İptal (ESC)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Live Customer Display Preview & Second-Panel Control Modal */}
      {isCustomerDisplayModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border-2 border-slate-600 rounded-md shadow-2xl w-full max-w-4xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-4 py-2.5 bg-slate-800 border-b border-slate-700 text-white flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <Monitor className="w-4 h-4 text-emerald-400" />
                <span>MÜŞTERİ EKRANI (OTOMATİK 2. PANEL)</span>
                {dualScreenInfo?.presentationConnected && (
                  <span className="px-2 py-0.5 rounded bg-emerald-600/25 border border-emerald-400/50 text-emerald-300 text-[10px] font-bold">
                    2. PANEL AKTİF
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={dualScreenBusy}
                  onClick={async () => {
                    setDualScreenBusy(true);
                    try {
                      const res = await launchCustomerScreenToSecondPanel({ forceIfSingle: false });
                      showToast(res.message, res.ok ? 'ok' : 'err');
                      const info = await inspectCustomerScreenCapability();
                      setDualScreenInfo(info);
                    } finally {
                      setDualScreenBusy(false);
                    }
                  }}
                  className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <Tv className="w-3 h-3" />
                  <span>{dualScreenBusy ? 'Aktarılıyor...' : '2. Panele Yansıt'}</span>
                </button>
                {dualScreenInfo?.presentationConnected && (
                  <button
                    type="button"
                    onClick={async () => {
                      await stopCustomerScreenSecondPanel();
                      const info = await inspectCustomerScreenCapability();
                      setDualScreenInfo(info);
                      showToast('İkinci panel müşteri ekranı kapatıldı', 'ok');
                    }}
                    className="px-2.5 py-1 rounded bg-slate-700 hover:bg-slate-600 text-slate-200 text-[10.5px] font-bold cursor-pointer"
                  >
                    2. Paneli Kapat
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsCustomerDisplayModalOpen(false)}
                  className="p-1 rounded hover:bg-white/15 text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="px-4 py-2 bg-slate-950/90 border-b border-slate-800 text-[11px] text-slate-300 flex items-center justify-between gap-2 flex-wrap">
              <span>
                {dualScreenInfo?.isDesktop
                  ? dualScreenInfo.isExtendedScreen
                    ? 'Çift monitör algılandı: Masaüstü açılışında Müşteri Ekranı otomatik olarak 2. monitörde tam ekran açılır.'
                    : 'Tek monitör bağlı: 2. monitör bağlandığında müşteri ekranı otomatik olarak 2. panele aktarılır.'
                  : 'Çift monitörlü masaüstü kurulumunda Müşteri Ekranı açılışta otomatik olarak 2. panele tam ekran yansıtılır; tarayıcı modunda "2. Panele Yansıt" ile doğrudan harici ekrana aktarabilirsiniz.'}
              </span>
            </div>
            <div className="p-3 overflow-y-auto">
              <CustomerDisplayScreen embedded />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
