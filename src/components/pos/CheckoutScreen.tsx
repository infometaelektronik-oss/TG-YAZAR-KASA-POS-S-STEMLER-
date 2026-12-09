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
import { apiFetch, getAuthToken } from '../../services/apiClient';
import { assistantEventBus } from '../../services/assistantEventBus';
import { getSectorDefinition, SECTOR_MAP } from '../../shared/sectorRegistry';
import { getSectorTheme } from '../../shared/sectorThemes';
import { getSectorUxProfile } from '../../shared/sectorUxProfiles';
import { SectorCheckoutTools } from './SectorCheckoutTools';
import { PaymentModal } from './PaymentModal';
import { ReceiptModal } from './ReceiptModal';
import { QuickPluModal } from './QuickPluModal';
import { CashMovementModal } from './CashMovementModal';
import { CustomerSelectModal } from './CustomerSelectModal';
import {
  Trash2,
  Plus,
  Minus,
  ShoppingBag,
  UserCheck,
  Search,
  CheckCircle2,
  AlertTriangle,
  Cpu,
  X,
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
}) => {
  // Products, Sales & Carts State
  const [internalProducts, setInternalProducts] = useState<Product[]>(() =>
    storageService.getProducts()
  );
  const products = externalProducts ?? internalProducts;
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
  const [isReceiptOpen, setIsReceiptOpen] = useState(false);
  const [isQuickPluOpen, setIsQuickPluOpen] = useState(false);
  const [isCashMovementOpen, setIsCashMovementOpen] = useState(false);
  const [isCustomerSelectOpen, setIsCustomerSelectOpen] = useState(false);

  // Serial/IMEI prompt modal state (zero fabricated serials)
  const [pendingSerialProduct, setPendingSerialProduct] = useState<{
    product: Product;
    quantity: number;
    isWeighed: boolean;
  } | null>(null);
  const [serialInput, setSerialInput] = useState('');
  const [availableSerials, setAvailableSerials] = useState<{ id: string; serial_or_imei: string; status: string }[]>([]);

  // Sector-driven scale visibility (hidden in non-scale sectors unless toggled)
  const primarySectorDef = getSectorDefinition(businessProfile?.primarySector || 'market');
  const secondaryScaleEnabled = (businessProfile?.secondarySectors || []).some(
    (sk) => SECTOR_MAP[sk]?.hasScale
  );
  const sectorHasScale =
    primarySectorDef.hasScale ||
    secondaryScaleEnabled ||
    businessProfile?.setupAnswers?.usesScale === true;
  const [showScaleOverride, setShowScaleOverride] = useState<boolean>(false);
  const isScaleVisible = sectorHasScale || showScaleOverride;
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

  // Scanner burst refs
  const barcodeBufferRef = useRef<string>('');
  const lastKeyTimeRef = useRef<number>(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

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

  const nextInvoiceNo = sales.length + 1;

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
      if (p.hasSerialImei && !isRefundMode) {
        promptSerialForProduct(p, 1, false);
        return;
      }
      addProductToCart(p, weightToAdd, p.isWeighable);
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
        return;
      }
      if (e.key === ' ' && !isInputFocused && activeCart.items.length > 0 && !isPaymentOpen) {
        e.preventDefault();
        setPaymentInitialMethod(activePayMode);
        setIsPaymentOpen(true);
        return;
      }

      // Barcode Scanner Catching
      const tNow = Date.now();
      const timeDiff = tNow - lastKeyTimeRef.current;
      lastKeyTimeRef.current = tNow;

      if (e.key === 'Enter') {
        if (barcodeBufferRef.current.length >= 3 && !isInputFocused) {
          e.preventDefault();
          processScannedBarcode(barcodeBufferRef.current);
          barcodeBufferRef.current = '';
        }
      } else if (e.key.length === 1 && !isInputFocused) {
        if (timeDiff > 80) barcodeBufferRef.current = '';
        barcodeBufferRef.current += e.key;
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
  ]);

  // Process barcode / search input
  const processScannedBarcode = (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;

    const parsed = parseBarcodeInput(trimmed);

    if (parsed.isScaleBarcode && parsed.scaleData) {
      const foundProduct = products.find((p) => p.pluCode === parsed.scaleData?.pluCode);
      if (foundProduct) {
        if (parsed.scaleData.type === 'weight' && parsed.scaleData.value > 0) {
          addProductToCart(foundProduct, parsed.scaleData.value, true);
          audioService.beepBarcode();
          setSearchQuery('');
          return;
        }
        if (parsed.scaleData.type === 'price' && parsed.scaleData.value > 0 && foundProduct.price > 0) {
          const calculatedQty = parsed.scaleData.value / foundProduct.price;
          addProductToCart(foundProduct, calculatedQty, true);
          audioService.beepBarcode();
          setSearchQuery('');
          return;
        }
      }
    }

    const foundByBarcodeOrPlu = products.find(
      (p) => p.barcode === parsed.lookupCode || p.pluCode === parsed.lookupCode
    );

    if (foundByBarcodeOrPlu) {
      if (foundByBarcodeOrPlu.hasSerialImei && !isRefundMode) {
        promptSerialForProduct(foundByBarcodeOrPlu, 1, false);
        audioService.beepBarcode();
        setSearchQuery('');
        return;
      }
      const qtyToAdd =
        parsedMiktar ||
        (foundByBarcodeOrPlu.isWeighable && effectiveWeightKg > 0 ? effectiveWeightKg : 1);
      addProductToCart(foundByBarcodeOrPlu, qtyToAdd, foundByBarcodeOrPlu.isWeighable);
      setMiktarBuffer('');
      audioService.beepBarcode();
      setSearchQuery('');
      return;
    }

    // Fallback: if single exact/clear name match exists when clicking BUL
    const nameMatches = products.filter((p) =>
      p.name.toLowerCase().includes(trimmed.toLowerCase())
    );
    if (nameMatches.length === 1) {
      const prod = nameMatches[0];
      const qtyToAdd =
        parsedMiktar || (prod.isWeighable && effectiveWeightKg > 0 ? effectiveWeightKg : 1);
      addProductToCart(prod, qtyToAdd, prod.isWeighable);
      setMiktarBuffer('');
      audioService.beepBarcode();
      setSearchQuery('');
    } else if (nameMatches.length === 0) {
      audioService.beepError();
      showToast(`Ürün bulunamadı: ${trimmed}`, 'err');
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

  const addProductToCart = (
    product: Product,
    quantity: number = 1,
    isWeighed: boolean = false,
    serialOrImei?: string
  ) => {
    audioService.clickKey();
    const effectiveQty = serialOrImei ? 1 : parsedMiktar !== null ? parsedMiktar : quantity;
    setMiktarBuffer('');

    setCarts((prevCarts) =>
      prevCarts.map((c) => {
        if (c.id !== activeCart.id) return c;

        if (!product.isWeighable && !isRefundMode && !serialOrImei) {
          const existing = c.items.find((item) => item.productId === product.id && !item.serialOrImei);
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

        const newItem: CartItem = {
          id: `item-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          productId: product.id,
          barcode: product.barcode,
          pluCode: product.pluCode,
          serialOrImei: serialOrImei || undefined,
          name: isRefundMode
            ? `[İADE] ${product.name}`
            : serialOrImei
            ? `${product.name} [SN:${serialOrImei}]`
            : product.name,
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

  const removeItem = (itemId: string) => {
    audioService.beepError();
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
    setSelectedCustomer(null);
    setSelectedItemId(null);
    setIsRefundMode(false);
    setMiktarBuffer('');

    const soldIds = new Set(activeCart.items.map((i) => i.productId));
    const lowStockSoldItem = updatedProducts.find(
      (p) => soldIds.has(p.id) && p.stock <= (p.minStockAlert ?? 5)
    );
    assistantEventBus.emitEvent({
      type: 'sale_completed',
      receiptNo: sale.receiptNo,
      total: sale.grandTotal,
    });
    if (lowStockSoldItem) {
      window.setTimeout(() => {
        assistantEventBus.emitEvent({
          type: 'low_stock',
          productName: lowStockSoldItem.name,
          remaining: lowStockSoldItem.stock,
        });
      }, 3200);
    }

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
          embedded ? '' : 'p-1 gap-1'
        }`}
      >
        {/* --------------------------------------------------------------- */}
        {/* ZONE 2: SEKTÖREL İŞLEM BAR, TUŞ TAKIMI VE SEPET LİSTESİ         */}
        {/* --------------------------------------------------------------- */}
        <div
          className={`${embedded ? 'flex-1' : sectorUx.registerFlexClass} min-w-0 flex-col gap-1 overflow-hidden h-full ${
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
          />

          {/* TOP SUB-GRID: Full Classic Numpad Mode OR Sleek Compact Bar */}
          {showNumpad ? (
            <div className="grid grid-cols-12 gap-1 flex-shrink-0">
              {/* Left Half of Top Area (6 cols) */}
              <div className="col-span-7 sm:col-span-6 flex flex-col gap-1">
                {/* Sector-Styled Total Display Box with Top-Right Badge */}
                <div
                  style={{
                    backgroundColor: sectorTheme.totalBoxBg,
                    borderColor: sectorTheme.totalBoxBorder,
                  }}
                  className="relative border rounded-sm px-2.5 py-2 flex items-center justify-center min-h-[70px] shadow-inner"
                >
                  <span
                    className={`absolute top-1 right-1.5 text-[11px] font-black tracking-wide ${
                      isRefundMode
                        ? 'text-sky-700'
                        : activePayMode === 'card'
                        ? 'text-amber-800'
                        : 'text-[#8b0000]'
                    }`}
                  >
                    {paymentBadgeLabel}
                  </span>
                  {selectedCustomer && (
                    <span className="absolute top-1 left-1.5 text-[10px] font-bold text-slate-600 truncate max-w-[110px]">
                      {selectedCustomer.name}
                    </span>
                  )}
                  <div
                    style={{ color: sectorTheme.totalTextColor }}
                    className="text-3xl sm:text-4xl lg:text-[40px] font-black tabular-nums tracking-tight leading-none"
                  >
                    {formatTR(cartCalculation.grandTotal)}
                  </div>
                </div>

                {/* Miktar & Dynamic Kilogram Side-by-Side Boxes */}
                <div className={`grid gap-1 ${isScaleVisible ? 'grid-cols-2' : 'grid-cols-1'}`}>
                  {/* Miktar Box */}
                  <button
                    type="button"
                    onClick={() => {
                      setNumpadTarget('miktar');
                      audioService.clickKey();
                    }}
                    className={`flex flex-col rounded-sm overflow-hidden border text-center cursor-pointer transition-all ${
                      numpadTarget === 'miktar'
                        ? 'border-blue-700 ring-2 ring-blue-500/60'
                        : 'border-slate-400'
                    }`}
                  >
                    <div className="bg-gradient-to-b from-[#1e88e5] to-[#115293] text-white text-[11px] font-bold py-0.5 leading-tight flex items-center justify-between px-2">
                      <span>Miktar</span>
                      {!sectorHasScale && (
                        <span
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowScaleOverride((s) => !s);
                          }}
                          className="text-[9px] bg-black/25 hover:bg-black/40 px-1.5 rounded cursor-pointer"
                          title="Terazi kutusunu aç/kapat"
                        >
                          {showScaleOverride ? 'Terazi Gizle' : '+ Terazi'}
                        </span>
                      )}
                    </div>
                    <div className="bg-[#f3f4f6] text-slate-950 font-black text-lg sm:text-xl py-0.5 tabular-nums leading-tight">
                      {miktarBuffer || '0'}
                    </div>
                  </button>

                  {/* Kilogram Box (Shown automatically for weighable sectors or when toggled) */}
                  {isScaleVisible && (
                    <button
                      type="button"
                      onClick={() => {
                        setNumpadTarget('kilogram');
                        audioService.clickKey();
                      }}
                      title="Terazi ağırlığı (Dokunarak tuş takımından manuel KG girebilirsiniz)"
                      className={`flex flex-col rounded-sm overflow-hidden border text-center cursor-pointer transition-all ${
                        numpadTarget === 'kilogram'
                          ? 'border-orange-500 ring-2 ring-orange-500/60'
                          : 'border-slate-700'
                      }`}
                    >
                      <div className="bg-gradient-to-b from-[#fb923c] to-[#c2410c] text-white text-[11px] font-bold py-0.5 leading-tight flex items-center justify-center gap-1">
                        <span>Kilogram</span>
                        {scaleState.isStable && (
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-300" title="Terazi Sabit" />
                        )}
                      </div>
                      <div className="bg-[#090d0a] text-[#22c55e] font-black text-lg sm:text-xl py-0.5 tabular-nums leading-tight">
                        {kilogramBuffer
                          ? kilogramBuffer
                          : effectiveWeightKg === 0
                          ? '0'
                          : effectiveWeightKg.toFixed(3).replace('.', ',')}
                      </div>
                    </button>
                  )}
                </div>

                {/* Barcode Input + BUL Button */}
                <div className="flex items-stretch gap-1">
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
                    className={`flex-1 min-w-0 bg-white border px-2 py-1.5 text-xs sm:text-sm font-semibold text-slate-900 placeholder-slate-400 rounded-sm focus:outline-none ${
                      numpadTarget === 'barcode'
                        ? 'border-blue-600 ring-1 ring-blue-500'
                        : 'border-slate-400'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => processScannedBarcode(searchQuery)}
                    className="px-3.5 py-1.5 rounded-sm bg-gradient-to-b from-[#4a0404] to-[#1a0101] hover:from-[#6b0707] hover:to-[#2b0202] active:scale-95 text-white font-bold text-xs border border-[#7f1d1d] shadow cursor-pointer"
                  >
                    BUL
                  </button>
                </div>
              </div>

              {/* Right Half of Top Area: Numpad (6 cols) */}
              <div className="col-span-5 sm:col-span-6 grid grid-cols-3 gap-1">
                {['7', '8', '9', '4', '5', '6', '1', '2', '3', ',', '0', 'SİL'].map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleNumpadPress(key)}
                    className="rounded bg-gradient-to-b from-[#0b279c] to-[#040f4d] hover:from-[#1638c4] hover:to-[#081b75] active:scale-[0.96] text-white font-bold text-base sm:text-lg border border-[#1d4ed8]/60 shadow-sm flex items-center justify-center cursor-pointer transition-transform"
                  >
                    {key}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            /* Sleek Compact Header for Boutique Showcase, Hospitality Tables & Live Scale Counters */
            <div className="space-y-1 flex-shrink-0">
              <div className="grid grid-cols-12 gap-1 items-stretch">
                <div
                  style={{
                    backgroundColor: sectorTheme.totalBoxBg,
                    borderColor: sectorTheme.totalBoxBorder,
                  }}
                  className="col-span-6 relative border rounded-sm px-2.5 py-1.5 flex items-center justify-between shadow-inner"
                >
                  <div className="min-w-0">
                    <div className="text-[10px] font-black tracking-wide uppercase opacity-80 truncate text-slate-600">
                      {activeCart.name} • {paymentBadgeLabel}
                    </div>
                    {selectedCustomer && (
                      <div className="text-[10px] font-bold text-slate-700 truncate">
                        {selectedCustomer.name}
                      </div>
                    )}
                  </div>
                  <div
                    style={{ color: sectorTheme.totalTextColor }}
                    className="text-2xl sm:text-3xl font-black tabular-nums tracking-tight leading-none"
                  >
                    {formatTR(cartCalculation.grandTotal)}
                  </div>
                </div>

                <div className="col-span-6 flex items-stretch gap-1">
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
                    className="flex-1 min-w-0 bg-white border border-slate-400 px-2 py-1.5 text-xs font-semibold text-slate-900 placeholder-slate-400 rounded-sm focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => processScannedBarcode(searchQuery)}
                    style={{
                      backgroundColor: sectorTheme.accentSolidBg,
                      color: sectorTheme.accentSolidText,
                    }}
                    className="px-3 py-1.5 rounded-sm font-bold text-xs shadow cursor-pointer hover:brightness-110 active:scale-95"
                  >
                    BUL
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TWO ROWS OF 3 ACTION BUTTONS */}
          <div className="grid grid-cols-3 gap-1 flex-shrink-0">
            {/* Row 1: NAKİT, POS, İADE */}
            <button
              type="button"
              onClick={() => {
                setActivePayMode('cash');
                setIsRefundMode(false);
                audioService.clickKey();
              }}
              className={`py-2 rounded-sm bg-gradient-to-b from-[#0b238c] to-[#040e47] hover:brightness-110 active:scale-[0.98] text-white font-bold text-xs sm:text-sm border shadow-sm cursor-pointer transition-all ${
                activePayMode === 'cash' && !isRefundMode
                  ? 'border-white ring-2 ring-blue-300'
                  : 'border-[#1e3a8a]'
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
              className={`py-2 rounded-sm bg-gradient-to-b from-[#9c5209] to-[#451d03] hover:brightness-110 active:scale-[0.98] text-white font-bold text-xs sm:text-sm border shadow-sm cursor-pointer transition-all ${
                activePayMode === 'card' && !isRefundMode
                  ? 'border-white ring-2 ring-amber-300'
                  : 'border-amber-900'
              }`}
            >
              POS
            </button>

            <button
              type="button"
              onClick={() => {
                setIsRefundMode((prev) => !prev);
                audioService.clickKey();
              }}
              className={`py-2 rounded-sm bg-gradient-to-b from-[#0ea5e9] to-[#0369a1] hover:brightness-110 active:scale-[0.98] text-white font-bold text-xs sm:text-sm border shadow-sm cursor-pointer transition-all ${
                isRefundMode
                  ? 'border-white ring-2 ring-cyan-200'
                  : 'border-sky-800'
              }`}
            >
              {isRefundMode ? 'İADE (AKTİF)' : 'İADE'}
            </button>

            {/* Row 2: BEKLET, SON SATIŞ, TEMİZLE */}
            <button
              type="button"
              onClick={handleHoldCart}
              className="py-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] hover:brightness-110 active:scale-[0.98] text-white font-bold text-xs sm:text-sm border border-emerald-800 shadow-sm cursor-pointer flex items-center justify-center gap-1"
            >
              <span>BEKLET</span>
              {heldNonEmptyCount > 0 && (
                <span className="bg-white text-emerald-900 text-[10px] font-black px-1.5 rounded-full">
                  {heldNonEmptyCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (lastSale) {
                  setIsReceiptOpen(true);
                } else {
                  showToast('Henüz tamamlanmış satış yok', 'err');
                }
              }}
              className="py-2 rounded-sm bg-gradient-to-b from-[#0b238c] to-[#040e47] hover:brightness-110 active:scale-[0.98] text-white font-bold text-xs sm:text-sm border border-[#1e3a8a] shadow-sm cursor-pointer"
            >
              SON SATIŞ
            </button>

            <button
              type="button"
              onClick={handleClearCart}
              className="py-2 rounded-sm bg-gradient-to-b from-[#7f1d1d] to-[#3b0404] hover:brightness-110 active:scale-[0.98] text-white font-bold text-xs sm:text-sm border border-red-950 shadow-sm cursor-pointer"
            >
              TEMİZLE
            </button>
          </div>

          {/* Active Order / Table / Service / Gift Note Banner */}
          {activeCart.customerNote && (
            <div className="px-2 py-1 rounded-sm bg-amber-50 border border-amber-300 text-[10px] font-bold text-amber-950 flex items-center justify-between gap-2 flex-shrink-0">
              <span className="truncate">Not: {activeCart.customerNote}</span>
              <button
                type="button"
                onClick={() => handleUpdateCartNote('')}
                className="text-amber-700 hover:text-amber-950 font-black cursor-pointer"
                title="Notu temizle"
              >
                ×
              </button>
            </div>
          )}

          {/* CART ITEMS TABLE */}
          <div className="flex-1 min-h-0 flex flex-col bg-white border border-slate-400 rounded-sm overflow-hidden shadow-inner">
            {/* Sector-Adaptive Table Header Row (Classic Crimson for market_classic, Sector Header for specialized architectures) */}
            <div
              style={
                sectorTheme.layoutVariant === 'market_classic'
                  ? undefined
                  : { background: sectorTheme.headerGradient, borderColor: sectorTheme.headerBorder }
              }
              className={`grid grid-cols-12 text-white font-bold text-xs py-1.5 px-2 flex-shrink-0 border-b ${
                sectorTheme.layoutVariant === 'market_classic'
                  ? 'bg-gradient-to-b from-[#e11d48] via-[#dc2626] to-[#991b1b] border-red-900'
                  : ''
              }`}
            >
              <div className="col-span-6 truncate">
                {sectorUx.cartTitle} ({activeCart.items.length})
              </div>
              <div className="col-span-2 text-center">Miktar</div>
              <div className="col-span-2 text-right">Fiyat</div>
              <div className="col-span-2 text-right">Toplam</div>
            </div>

            {/* Crisp White Rows */}
            <div className="flex-1 overflow-y-auto divide-y divide-slate-300 bg-white">
              {activeCart.items.map((item) => {
                const isSelected = selectedItemId === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedItemId(isSelected ? null : item.id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-sky-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="grid grid-cols-12 items-center px-2 py-1.5 text-xs text-slate-900 font-bold">
                      <div className="col-span-6 min-w-0 pr-1">
                        <div className="truncate">{item.name}</div>
                        {item.notes && (
                          <div className="text-[10px] font-semibold text-slate-600 italic truncate">
                            {item.notes}
                          </div>
                        )}
                      </div>
                      <div className="col-span-2 text-center tabular-nums">
                        {item.unit === 'kg'
                          ? formatTR(item.quantity, 3)
                          : item.quantity.toFixed(1)}
                      </div>
                      <div className="col-span-2 text-right tabular-nums">
                        {formatTR(item.unitPrice)}
                      </div>
                      <div className="col-span-2 text-right tabular-nums">
                        {formatTR(item.total)}
                      </div>
                    </div>

                    {/* Quick row edit controls when selected */}
                    {isSelected && (
                      <div className="px-2 pb-1.5 flex items-center justify-between gap-2 bg-sky-100/90 border-t border-sky-200">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateItemQuantity(item.id, item.unit === 'kg' ? -0.5 : -1);
                            }}
                            className="px-2 py-0.5 rounded bg-white border border-slate-400 text-slate-900 font-bold text-xs hover:bg-slate-100 cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              updateItemQuantity(item.id, item.unit === 'kg' ? 0.5 : 1);
                            }}
                            className="px-2 py-0.5 rounded bg-white border border-slate-400 text-slate-900 font-bold text-xs hover:bg-slate-100 cursor-pointer"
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
                          className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-bold flex items-center gap-1 hover:bg-red-700 cursor-pointer"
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
                  <span className="font-semibold">{sectorUx.cartTitle} boş</span>
                  <span className="text-[11px]">{sectorUx.emptyCartHint}</span>
                </div>
              )}
            </div>
          </div>

          {/* BOTTOM-LEFT GREEN SUMMARY BOX + SCALE / HELD CARTS STRIP */}
          <div className="flex items-stretch justify-between gap-1.5 flex-shrink-0">
            {/* Green Summary Box matching reference screenshot */}
            <button
              type="button"
              onClick={() => setIsCashMovementOpen(true)}
              title="Kasa Giriş / Çıkış ve Günlük Özet"
              className="bg-gradient-to-b from-[#22c55e] via-[#15803d] to-[#052e16] text-white border border-emerald-700 rounded-sm px-3 py-1 text-center shadow cursor-pointer hover:brightness-110 active:scale-[0.98] min-w-[116px]"
            >
              <div className="text-xs font-extrabold tabular-nums leading-tight">
                {formatTR(todaySummary.total, 1)}
              </div>
              <div className="text-[10px] font-semibold tabular-nums leading-tight opacity-95">
                {now.toLocaleDateString('tr-TR', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                })}
              </div>
              <div className="text-[10px] font-semibold tabular-nums leading-tight opacity-95">
                {todaySummary.lastTime}
              </div>
            </button>

            {/* Compact Scale Controls, Held Cart Switcher & Customer Button */}
            <div className="flex-1 flex flex-wrap items-center justify-end gap-1">
              {carts.length > 1 &&
                carts.map((c, idx) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setActiveCartId(c.id);
                      setSelectedItemId(c.items[0]?.id || null);
                    }}
                    className={`px-2 py-1 rounded-sm text-[10px] font-bold border cursor-pointer ${
                      c.id === activeCartId
                        ? 'bg-blue-700 text-white border-blue-900'
                        : 'bg-white text-slate-800 border-slate-400'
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
                    className="px-2 py-1 rounded-sm bg-slate-700 hover:bg-slate-600 text-white text-[10px] font-bold border border-slate-800 cursor-pointer"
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
                    className="px-2 py-1 rounded-sm bg-slate-700 hover:bg-slate-600 text-white text-[10px] font-bold border border-slate-800 cursor-pointer"
                  >
                    SIFIR
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setIsCustomerSelectOpen(true)}
                className="px-2 py-1 rounded-sm bg-white hover:bg-slate-100 text-slate-800 text-[10px] font-bold border border-slate-400 cursor-pointer flex items-center gap-1"
              >
                <UserCheck className="w-3 h-3 text-blue-700" />
                <span>{selectedCustomer ? selectedCustomer.name.split(' ')[0] : 'CARİ'}</span>
              </button>
            </div>
          </div>

          {/* BOTTOM 4 FULL-WIDTH ACTION BUTTONS */}
          <div className="grid grid-cols-4 gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={handleQuickSaveSale}
              className="py-2.5 sm:py-3 rounded-sm bg-gradient-to-b from-[#1d9bf0] to-[#0265b8] hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-sky-800 shadow cursor-pointer truncate px-1"
            >
              {sectorUx.saveLabel}
            </button>

            <button
              type="button"
              onClick={handlePrintAction}
              className="py-2.5 sm:py-3 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-orange-800 shadow cursor-pointer truncate px-1"
            >
              {sectorUx.printLabel}
            </button>

            <button
              type="button"
              onClick={handleKickDrawer}
              className="py-2.5 sm:py-3 rounded-sm bg-gradient-to-b from-[#c084fc] to-[#7e22ce] hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-purple-900 shadow cursor-pointer truncate px-1"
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
              className="py-2.5 sm:py-3 rounded-sm bg-gradient-to-b from-[#ef4444] to-[#b91c1c] hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-red-900 shadow cursor-pointer truncate px-1"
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
            className={`flex-[54] min-w-0 gap-1 overflow-hidden h-full ${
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
                addProductToCart(p, weightToAdd, p.isWeighable);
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
      />

      <ReceiptModal
        isOpen={isReceiptOpen}
        sale={lastSale}
        onClose={() => setIsReceiptOpen(false)}
      />

      <QuickPluModal
        isOpen={isQuickPluOpen}
        onClose={() => setIsQuickPluOpen(false)}
        products={products}
        onAddProductWithWeight={(prod, weight) => {
          addProductToCart(prod, weight, prod.isWeighable);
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
      {pendingSerialProduct && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border-2 border-purple-700 rounded-md shadow-2xl w-full max-w-md overflow-hidden text-slate-900">
            <div className="bg-gradient-to-r from-purple-900 to-indigo-900 text-white px-4 py-2.5 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-extrabold">
                <Cpu className="w-4 h-4" />
                <span>IMEI / Seri Numarası Girişi</span>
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
                Bu ürün IMEI / Seri No takiplidir. Kutu üzerindeki gerçek seri numarasını okutun veya stoktaki kaydı seçin.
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
                <label className="block font-bold text-slate-700 mb-1">IMEI / Seri No *:</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={serialInput}
                  onChange={(e) => setSerialInput(e.target.value)}
                  placeholder="Örn: 358910112233445 veya SN-..."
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
      )}
    </div>
  );
};
