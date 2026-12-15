import React, { useState, useEffect, useRef, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { BusinessProfileState, Product, UnitType } from '../../types/pos';
import { storageService } from '../../services/storageService';
import { audioService } from '../../services/audioService';
import { apiFetch, apiJson, getAuthToken } from '../../services/apiClient';
import { assistantEventBus } from '../../services/assistantEventBus';
import { BarcodeLabelDesigner } from './BarcodeLabelDesigner';
import { PosHeaderBar } from '../layout/PosHeaderBar';
import { CameraBarcodeModal } from '../hardware/CameraBarcodeModal';
import { CameraPhotoModal } from './CameraPhotoModal';
import { attachUniversalHidScannerListener, subscribeSerialScans } from '../../services/universalScanner';
import {
  UNIT_LABELS,
  filterProductsForSectors,
  generateValidEan13,
  getCombinedCategoriesForSectors,
  getCombinedCustomFieldsForSectors,
  getGalleryPhotosForSectors,
  getSectorDefinition,
  isPhoneStoreSector,
} from '../../shared/sectorRegistry';
import { resolveProductImageUrl } from '../../shared/sectorProductAssets';
import { getSectorTheme } from '../../shared/sectorThemes';
import { getSectorUxProfile } from '../../shared/sectorUxProfiles';
import {
  Boxes,
  Plus,
  Search,
  AlertTriangle,
  Calendar,
  FileSpreadsheet,
  Download,
  Upload,
  Printer,
  Edit2,
  Trash2,
  Scale,
  X,
  CheckCircle2,
  ArrowLeft,
  Save,
  RotateCcw,
  ImagePlus,
  Package,
  Cpu,
  Lock,
  Star,
  Camera,
  ScanBarcode,
} from 'lucide-react';

interface InventoryScreenProps {
  mode?: 'list' | 'add';
  onSwitchMode?: (mode: 'list' | 'add') => void;
  products?: Product[];
  onProductsChange?: (next: Product[]) => void;
  businessProfile?: BusinessProfileState;
  embedded?: boolean;
  externalProductToEdit?: Product | null;
  onExternalProductToEditHandled?: () => void;
  externalPhotoToUse?: string | null;
  onExternalPhotoToUseHandled?: () => void;
  prefilledBarcode?: string | null;
  onPrefilledBarcodeHandled?: () => void;
}

const formatTR = (num: number, decimals = 2) => num.toFixed(decimals).replace('.', ',');

// Preserves PNG transparency without adding a white background rectangle
const resizeImageFileToDataUrl = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Dosya okunamadı'));
    reader.onload = () => {
      const result = reader.result as string;
      const img = new Image();
      img.onload = () => {
        const maxDim = 360;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(result);
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => resolve(result);
      img.src = result;
    };
    reader.readAsDataURL(file);
  });

export const InventoryScreen: React.FC<InventoryScreenProps> = ({
  mode = 'list',
  onSwitchMode,
  products: externalProducts,
  onProductsChange,
  businessProfile,
  embedded = false,
  externalProductToEdit,
  onExternalProductToEditHandled,
  externalPhotoToUse,
  onExternalPhotoToUseHandled,
  prefilledBarcode,
  onPrefilledBarcodeHandled,
}) => {
  const primarySectorKey = businessProfile?.primarySector || 'market';
  const secondarySectors = businessProfile?.secondarySectors || [];
  const flags = businessProfile?.featureFlags;
  const showExcelTools = flags?.excelImport !== false;
  const showLabelPrintBtn = flags?.labelPrint !== false;
  const showVariantsEditor = flags?.productVariants !== false;
  const showExpiryFields = flags?.expiryAlerts !== false;
  const activeSector = useMemo(() => getSectorDefinition(primarySectorKey), [primarySectorKey]);
  const sectorTheme = useMemo(() => getSectorTheme(primarySectorKey), [primarySectorKey]);
  const sectorUx = useMemo(() => getSectorUxProfile(primarySectorKey), [primarySectorKey]);

  const [internalProducts, setInternalProducts] = useState<Product[]>(() =>
    storageService.getProducts(primarySectorKey)
  );
  const rawProducts = externalProducts ?? internalProducts;
  const setProducts = (next: Product[]) => {
    if (onProductsChange) onProductsChange(next);
    else setInternalProducts(next);
  };

  const sectorScopedProducts = useMemo(
    () =>
      filterProductsForSectors(
        rawProducts,
        primarySectorKey,
        secondarySectors,
        businessProfile?.hybridMode
      ),
    [rawProducts, primarySectorKey, secondarySectors, businessProfile?.hybridMode]
  );

  const sectorCategories = useMemo(() => {
    const base = getCombinedCategoriesForSectors(
      primarySectorKey,
      businessProfile?.hybridMode ? secondarySectors : []
    );
    const extraFromCatalog = sectorScopedProducts
      .map((p) => p.category)
      .filter((c) => c && !base.includes(c));
    return Array.from(new Set([...base, ...extraFromCatalog]));
  }, [primarySectorKey, businessProfile?.hybridMode, secondarySectors, sectorScopedProducts]);

  const sectorCustomFields = useMemo(
    () =>
      getCombinedCustomFieldsForSectors(
        primarySectorKey,
        businessProfile?.hybridMode ? secondarySectors : []
      ),
    [primarySectorKey, businessProfile?.hybridMode, secondarySectors]
  );

  const sectorGalleryPhotos = useMemo(() => {
    return getGalleryPhotosForSectors(
      primarySectorKey,
      businessProfile?.hybridMode ? secondarySectors : []
    );
  }, [primarySectorKey, businessProfile?.hybridMode, secondarySectors]);

  const createBlankProduct = (): Partial<Product> => {
    const defaultCategory = sectorCategories.find((c) => c !== 'KARMA') || 'KARMA';
    return {
      id: `p-${Date.now()}`,
      sectorKey: primarySectorKey,
      name: '',
      brand: '',
      model: '',
      manufacturerCode: '',
      barcode: generateValidEan13('869'),
      pluCode: '',
      category: defaultCategory,
      unit: activeSector.allowedUnits[0] || 'piece',
      price: 0,
      costPrice: 0,
      vatRate: activeSector.defaultVatRate || 10,
      stock: 10,
      minStockAlert: 5,
      expiryDate: '',
      isWeighable: activeSector.hasScale && activeSector.allowedUnits[0] === 'kg',
      hasSerialImei: activeSector.hasSerialImei,
      hasLotTracking: activeSector.hasExpiry,
      favorite: true,
      attributes: {},
      image: activeSector.starterCatalog[0]?.image || sectorGalleryPhotos[0]?.url || undefined,
    };
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('Tümü');
  const [filterMode, setFilterMode] = useState<'all' | 'critical' | 'expiring'>('all');

  // Dedicated Add Form State
  const [newProductForm, setNewProductForm] = useState<Partial<Product>>(() =>
    createBlankProduct()
  );
  const addFileInputRef = useRef<HTMLInputElement>(null);
  const editFileInputRef = useRef<HTMLInputElement>(null);

  // Edit Modal State
  const [editingProduct, setEditingProduct] = useState<Partial<Product> | null>(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);

  // Serials & Image Pool inside Edit Modal
  const [productSerials, setProductSerials] = useState<any[]>([]);
  const [newSerialInput, setNewSerialInput] = useState('');
  const [newWarrantyMonths, setNewWarrantyMonths] = useState(24);
  const [productImagesPool, setProductImagesPool] = useState<any[]>([]);

  // Delete Confirmation Modal State
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);

  // Label Designer Modal
  const [selectedProductForLabel, setSelectedProductForLabel] = useState<Product | null>(null);

  // CSV / Excel Import Modal & Camera Modals
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [csvContent, setCsvContent] = useState('');
  const [csvStatus, setCsvStatus] = useState<string | null>(null);
  const [isAddCameraBarcodeOpen, setIsAddCameraBarcodeOpen] = useState(false);
  const [cameraPhotoTarget, setCameraPhotoTarget] = useState<'add' | 'edit' | null>(null);

  // Non-blocking toast
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);
  const showToast = (text: string, type: 'ok' | 'err' = 'ok') => {
    setToastMsg({ text, type });
    setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 2600);
  };

  useEffect(() => {
    setSelectedCategory('Tümü');
    if (mode === 'add') {
      const blank = createBlankProduct();
      if (prefilledBarcode && prefilledBarcode.trim()) {
        blank.barcode = prefilledBarcode.trim();
      }
      setNewProductForm(blank);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, primarySectorKey]);

  useEffect(() => {
    if (mode === 'add' && prefilledBarcode && prefilledBarcode.trim()) {
      setNewProductForm((prev) => ({ ...prev, barcode: prefilledBarcode.trim() }));
    }
  }, [mode, prefilledBarcode]);

  // Listen for physical barcode scanner in Add Product mode -> fill real scanned barcode directly
  useEffect(() => {
    if (mode !== 'add' || isEditModalOpen) return;
    const handleScanned = (code: string, symbology: string) => {
      setNewProductForm((prev) => ({ ...prev, barcode: code }));
      audioService.beepBarcode();
      showToast(`Okunan barkod yazıldı: ${code} (${symbology})`, 'ok');
    };
    const detachHid = attachUniversalHidScannerListener({
      allowInsideInputs: true,
      onScan: (evt) => handleScanned(evt.code, evt.symbology),
    });
    const detachSerial = subscribeSerialScans((evt) => handleScanned(evt.code, evt.symbology));
    return () => {
      detachHid();
      detachSerial();
    };
  }, [mode, isEditModalOpen]);

  useEffect(() => {
    if (externalProductToEdit) {
      setEditingProduct({ ...externalProductToEdit });
      setIsEditModalOpen(true);
      onExternalProductToEditHandled?.();
    }
  }, [externalProductToEdit, onExternalProductToEditHandled]);

  useEffect(() => {
    if (externalPhotoToUse) {
      setNewProductForm((prev) => ({ ...prev, image: externalPhotoToUse }));
      showToast('Ürün fotoğrafı forma seçildi', 'ok');
      onExternalPhotoToUseHandled?.();
    }
  }, [externalPhotoToUse, onExternalPhotoToUseHandled]);

  // Load IMEI/Serials & Image Pool when Edit Modal opens
  useEffect(() => {
    if (!isEditModalOpen || !editingProduct?.id || !getAuthToken()) {
      setProductSerials([]);
      setProductImagesPool([]);
      return;
    }
    const pid = editingProduct.id;
    let active = true;
    (async () => {
      try {
        const [snResp, imResp] = await Promise.all([
          editingProduct.hasSerialImei ? apiFetch(`/api/products/${encodeURIComponent(pid)}/serials`) : null,
          apiFetch(`/api/images/product/${encodeURIComponent(pid)}`),
        ]);
        if (!active) return;
        if (snResp && snResp.ok) {
          setProductSerials(await snResp.json());
        } else {
          setProductSerials([]);
        }
        if (imResp.ok) {
          setProductImagesPool(await imResp.json());
        } else {
          setProductImagesPool([]);
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      active = false;
    };
  }, [isEditModalOpen, editingProduct?.id, editingProduct?.hasSerialImei]);

  const now = new Date();
  const next7Days = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

  const filteredProducts = sectorScopedProducts.filter((p) => {
    const matchesCategory = selectedCategory === 'Tümü' || p.category === selectedCategory;
    const query = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !query ||
      p.name.toLowerCase().includes(query) ||
      p.barcode.includes(query) ||
      (p.brand && p.brand.toLowerCase().includes(query)) ||
      (p.manufacturerCode && p.manufacturerCode.toLowerCase().includes(query)) ||
      (p.pluCode ? p.pluCode.includes(query) : false);

    const isCritical = p.stock <= p.minStockAlert;
    const isExpiring = p.expiryDate ? new Date(p.expiryDate) <= next7Days : false;

    if (filterMode === 'critical' && !isCritical) return false;
    if (filterMode === 'expiring' && !isExpiring) return false;

    return matchesCategory && matchesQuery;
  });

  const criticalCount = sectorScopedProducts.filter((p) => p.stock <= p.minStockAlert).length;
  const expiringCount = sectorScopedProducts.filter(
    (p) => p.expiryDate && new Date(p.expiryDate) <= next7Days
  ).length;

  const buildFullProduct = (draft: Partial<Product>): Product => ({
    id: draft.id || `p-${Date.now()}`,
    sectorKey: draft.sectorKey || primarySectorKey,
    barcode: draft.barcode?.trim() || generateValidEan13('869'),
    pluCode: draft.pluCode ? draft.pluCode.trim() : undefined,
    manufacturerCode: draft.manufacturerCode ? draft.manufacturerCode.trim() : undefined,
    name: draft.name?.trim() || 'Yeni Ürün',
    brand: draft.brand?.trim() || undefined,
    model: draft.model?.trim() || undefined,
    category: draft.category || 'KARMA',
    unit: (draft.unit as UnitType) || 'piece',
    price: Number(draft.price || 0),
    costPrice: Number(draft.costPrice || 0),
    vatRate: (draft.vatRate as 1 | 10 | 20) || activeSector.defaultVatRate || 10,
    stock: Number(draft.stock || 0),
    minStockAlert: Number(draft.minStockAlert ?? 5),
    expiryDate: draft.expiryDate || undefined,
    isWeighable: Boolean(draft.isWeighable),
    hasSerialImei: Boolean(draft.hasSerialImei),
    hasLotTracking: Boolean(draft.hasLotTracking),
    attributes: draft.attributes || {},
    favorite: Boolean(draft.favorite),
    image: draft.image || undefined,
  });

  const applyCapturedDataUrl = async (dataUrl: string, target: 'add' | 'edit') => {
    let finalImageUrl = dataUrl;
    const targetId = target === 'add' ? newProductForm.id : editingProduct?.id;
    if (getAuthToken() && targetId) {
      try {
        const uploaded = await apiJson<{ ok: boolean; localPath?: string }>('/api/images/upload', {
          method: 'POST',
          body: JSON.stringify({
            productId: targetId,
            base64DataUrl: dataUrl,
            setAsPrimary: true,
          }),
        });
        if (uploaded?.localPath) {
          finalImageUrl = uploaded.localPath;
        }
        if (target === 'edit') {
          const imResp = await apiFetch(`/api/images/product/${encodeURIComponent(targetId)}`);
          if (imResp.ok) setProductImagesPool(await imResp.json());
        }
      } catch {
        // fallback cleanly to local compressed data URL
      }
    }

    if (target === 'add') {
      setNewProductForm((prev) => ({ ...prev, image: finalImageUrl }));
    } else {
      setEditingProduct((prev) => (prev ? { ...prev, image: finalImageUrl } : prev));
    }
  };

  const handleUploadPhoto = async (
    file: File | undefined,
    target: 'add' | 'edit'
  ) => {
    if (!file) return;
    try {
      const dataUrl = await resizeImageFileToDataUrl(file);
      await applyCapturedDataUrl(dataUrl, target);
      audioService.clickKey();
      showToast('Şeffaf PNG ürün fotoğrafı yüklendi', 'ok');
    } catch {
      showToast('Fotoğraf yüklenemedi', 'err');
    }
  };

  const handleLockExistingImage = async (imageId: string, imagePath: string) => {
    if (!editingProduct?.id || !getAuthToken()) return;
    try {
      await apiJson('/api/images/select-primary', {
        method: 'POST',
        body: JSON.stringify({ productId: editingProduct.id, imageId }),
      });
      setEditingProduct((prev) => (prev ? { ...prev, image: imagePath } : prev));
      const imResp = await apiFetch(`/api/images/product/${encodeURIComponent(editingProduct.id)}`);
      if (imResp.ok) setProductImagesPool(await imResp.json());
      showToast('Ana ürün görseli olarak kilitlendi', 'ok');
    } catch (err: any) {
      showToast(err?.message || 'Görsel kilitlenemedi', 'err');
    }
  };

  const handleAddSerial = async () => {
    if (!editingProduct?.id || !newSerialInput.trim() || !getAuthToken()) return;
    try {
      await apiJson(`/api/products/${encodeURIComponent(editingProduct.id)}/serials`, {
        method: 'POST',
        body: JSON.stringify({
          serialOrImei: newSerialInput.trim(),
          warrantyMonths: Number(newWarrantyMonths || 24),
        }),
      });
      setNewSerialInput('');
      const snResp = await apiFetch(`/api/products/${encodeURIComponent(editingProduct.id)}/serials`);
      if (snResp.ok) setProductSerials(await snResp.json());
      showToast(
        isPhoneStoreSector(businessProfile?.primarySector)
          ? 'IMEI / Seri numarası stoğa eklendi'
          : 'Seri numarası stoğa eklendi',
        'ok'
      );
    } catch (err: any) {
      showToast(err?.message || 'Seri numarası eklenemedi', 'err');
    }
  };

  const syncProductUpsertToServer = (product: Product) => {
    if (!getAuthToken()) return;
    apiFetch('/api/products/upsert', {
      method: 'POST',
      body: JSON.stringify(product),
    }).catch(() => {
      // offline fallback handled via localStorage
    });
  };

  const handleSaveNewProduct = (e: React.FormEvent, goToListAfter: boolean) => {
    e.preventDefault();
    if (!newProductForm.name?.trim() || Number(newProductForm.price) <= 0) {
      audioService.beepError();
      showToast('Lütfen ürün adı ve geçerli satış fiyatı girin', 'err');
      return;
    }

    audioService.clickKey();
    const fullProduct = buildFullProduct(newProductForm);
    const updated = storageService.addProduct(fullProduct);
    setProducts(updated);
    syncProductUpsertToServer(fullProduct);
    showToast(`"${fullProduct.name}" sağ kataloğa eklendi`, 'ok');

    assistantEventBus.emitEvent({
      type: 'product_added',
      productName: fullProduct.name,
    });
    if (fullProduct.stock <= (fullProduct.minStockAlert ?? 5)) {
      window.setTimeout(() => {
        assistantEventBus.emitEvent({
          type: 'low_stock',
          productName: fullProduct.name,
          remaining: fullProduct.stock,
        });
      }, 2800);
    }

    if (goToListAfter && onSwitchMode) {
      onPrefilledBarcodeHandled?.();
      onSwitchMode('list');
    } else {
      onPrefilledBarcodeHandled?.();
      setNewProductForm(createBlankProduct());
    }
  };

  const handleSaveEditedProduct = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct?.name?.trim() || Number(editingProduct.price) <= 0) {
      audioService.beepError();
      showToast('Lütfen ürün adı ve geçerli satış fiyatı girin', 'err');
      return;
    }
    audioService.clickKey();

    const fullProduct = buildFullProduct(editingProduct);
    const exists = rawProducts.some((p) => p.id === fullProduct.id);
    const updated = exists
      ? storageService.updateProduct(fullProduct)
      : storageService.addProduct(fullProduct);

    setProducts(updated);
    syncProductUpsertToServer(fullProduct);
    setIsEditModalOpen(false);
    setEditingProduct(null);
    showToast(`"${fullProduct.name}" güncellendi`, 'ok');
  };

  const handleConfirmDelete = () => {
    if (!productToDelete) return;
    audioService.clickKey();
    const deletedId = productToDelete.id;
    const updated = storageService.deleteProduct(deletedId);
    setProducts(updated);
    if (getAuthToken()) {
      apiFetch(`/api/products/${encodeURIComponent(deletedId)}`, { method: 'DELETE' }).catch(() => {
        // offline fallback handled via localStorage
      });
    }
    showToast(`"${productToDelete.name}" silindi`, 'ok');
    setProductToDelete(null);
  };

  const handleExportCSV = () => {
    const csv = storageService.exportProductsToCSV(sectorScopedProducts);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `tg_pos_stok_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Stok listesi CSV olarak indirildi', 'ok');
  };

  const handleExportXLSX = () => {
    const rows = sectorScopedProducts.map((p) => ({
      id: p.id,
      barcode: p.barcode,
      pluCode: p.pluCode || '',
      name: p.name,
      brand: p.brand || '',
      category: p.category,
      unit: p.unit,
      price: p.price,
      costPrice: p.costPrice,
      vatRate: p.vatRate,
      stock: p.stock,
      minStockAlert: p.minStockAlert,
      expiryDate: p.expiryDate || '',
      isWeighable: p.isWeighable ? 1 : 0,
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Urunler');
    XLSX.writeFile(wb, `tg_pos_stok_${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast('Stok listesi Excel (.xlsx) olarak indirildi', 'ok');
  };

  const handleImportSpreadsheetFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        setCsvStatus('Hata: Excel dosyasında sayfa bulunamadı.');
        return;
      }
      const rows = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[firstSheet]);
      if (!rows.length) {
        setCsvStatus('Hata: Dosyada içe aktarılacak ürün satırı yok.');
        return;
      }
      let imported = 0;
      let latestList = sectorScopedProducts;
      for (const r of rows) {
        const name = String(r.name || r['Ürün Adı'] || r.ad || '').trim();
        const price = Number(r.price ?? r['Satış Fiyatı'] ?? r.fiyat ?? 0);
        if (!name || price <= 0) continue;
        const p = buildFullProduct({
          id: r.id ? String(r.id) : `p-xl-${Date.now()}-${imported}`,
          barcode: r.barcode ? String(r.barcode) : undefined,
          pluCode: r.pluCode ? String(r.pluCode) : undefined,
          name,
          brand: r.brand ? String(r.brand) : undefined,
          category: String(r.category || r.Kategori || 'KARMA'),
          unit: (r.unit as UnitType) || 'piece',
          price,
          costPrice: Number(r.costPrice ?? price * 0.7),
          vatRate: (Number(r.vatRate ?? 10) as 1 | 10 | 20) || 10,
          stock: Number(r.stock ?? r.Stok ?? 10),
          minStockAlert: Number(r.minStockAlert ?? 5),
          expiryDate: r.expiryDate ? String(r.expiryDate) : undefined,
          isWeighable: Boolean(r.isWeighable),
        });
        latestList = storageService.addProduct(p);
        syncProductUpsertToServer(p);
        imported++;
      }
      setProducts(latestList);
      setCsvStatus(`Başarılı! Excel/CSV dosyasından ${imported} ürün içe aktarıldı.`);
    } catch (err: any) {
      setCsvStatus(`Hata: ${err?.message || 'Excel dosyası okunamadı.'}`);
    }
  };

  const handleImportCSV = () => {
    const res = storageService.importProductsFromCSV(csvContent, primarySectorKey);
    if (res.success && res.importedProducts) {
      for (const raw of res.importedProducts) {
        const full = buildFullProduct({
          ...raw,
          sectorKey: raw.sectorKey || primarySectorKey,
        });
        syncProductUpsertToServer(full);
      }
      setProducts(storageService.getProducts(primarySectorKey));
      setCsvStatus(`Başarılı! ${res.count} ürün içe aktarıldı.`);
      setTimeout(() => {
        setIsCsvModalOpen(false);
        setCsvStatus(null);
        setCsvContent('');
      }, 1400);
    } else {
      setCsvStatus(`Hata: ${res.error}`);
    }
  };

  const renderUnitOptions = (currentUnit?: string) => {
    const unitKeys = Array.from(
      new Set([...activeSector.allowedUnits, ...(currentUnit ? [currentUnit as UnitType] : [])])
    );
    return unitKeys.map((u) => (
      <option key={u} value={u}>
        {UNIT_LABELS[u] || u}
      </option>
    ));
  };

  return (
    <div
      style={{ backgroundColor: sectorTheme.workspaceBg }}
      className="h-full w-full flex flex-col overflow-hidden text-slate-900 relative"
    >
      {!embedded && (
        <PosHeaderBar
          sectorKey={primarySectorKey}
          leftContent={
            <span className="flex items-center gap-1.5">
              <Boxes className="w-4 h-4" />
              <span>{mode === 'add' ? 'Yeni Ürün Ekleme' : `Ürün Listesi (${sectorScopedProducts.length} Kalem)`}</span>
            </span>
          }
        />
      )}

      {/* Non-blocking Toast */}
      {toastMsg && (
        <div
          className={`fixed top-10 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded shadow-lg border text-xs font-bold flex items-center gap-2 ${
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

      {/* ===================================================================== */}
      {/* DEDICATED "ÜRÜN EKLE" SCREEN (Compact for left POS panel)             */}
      {/* ===================================================================== */}
      {mode === 'add' ? (
        <div className="flex-1 overflow-y-auto p-1.5 sm:p-2 space-y-2">
          {/* Title, Sector Spotlight & Switch Bar */}
          <div
            data-testid="inventory-sector-spotlight-add"
            style={{ backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }}
            className="border rounded-sm shadow-sm p-2 flex items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <h1 className="text-xs sm:text-sm font-black text-slate-900 flex items-center gap-1.5">
                <Plus className="w-4 h-4 stroke-[3]" style={{ color: sectorTheme.priceBadgeBg }} />
                <span>{sectorUx.inventorySpotlightTitle} ({activeSector.name.toUpperCase()})</span>
              </h1>
              <p className="text-[11px] text-slate-600 truncate">
                {sectorUx.inventorySpotlightHint}
              </p>
            </div>
            {onSwitchMode && (
              <button
                type="button"
                onClick={() => onSwitchMode('list')}
                style={{
                  backgroundColor: sectorTheme.accentSolidBg,
                  color: sectorTheme.accentSolidText,
                }}
                className="px-2.5 py-1.5 rounded-sm hover:brightness-110 text-[11px] font-extrabold flex items-center gap-1 flex-shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>LİSTEYE GİT</span>
              </button>
            )}
          </div>

          <form onSubmit={(e) => handleSaveNewProduct(e, false)} className="space-y-2">
            {/* Live Card Preview + Transparent PNG Photo Selector */}
            <div className="bg-white border border-slate-400 rounded-sm shadow-sm overflow-hidden">
              <div className="bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white font-extrabold text-[11px] px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5 border-b border-blue-950">
                <span>ÜRÜN KARTI ÖNİZLEME &amp; FOTOĞRAF SEÇİMİ</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCameraPhotoTarget('add')}
                    className="px-2 py-0.5 rounded-sm bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-extrabold flex items-center gap-1 cursor-pointer"
                  >
                    <Camera className="w-3 h-3" />
                    <span>KAMERADAN ÇEK</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => addFileInputRef.current?.click()}
                    className="px-2 py-0.5 rounded-sm bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-extrabold flex items-center gap-1 cursor-pointer"
                  >
                    <ImagePlus className="w-3 h-3" />
                    <span>GALERİDEN YÜKLE</span>
                  </button>
                </div>
                <input
                  ref={addFileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => handleUploadPhoto(e.target.files?.[0], 'add')}
                  className="hidden"
                />
              </div>

              <div className="p-2.5 bg-[#e4e4e7] flex flex-col sm:flex-row gap-2.5 items-center sm:items-stretch">
                {/* Exact Reference Card Preview */}
                <div className="w-[152px] flex-shrink-0 bg-white border border-slate-400/90 rounded-sm p-1 min-h-[136px] flex flex-col justify-between relative shadow-sm overflow-hidden">
                  <div className="relative z-10 flex items-start justify-between w-full -ml-1">
                    <div className="flex flex-col items-start">
                      <span className="bg-[#dc2626] text-white font-extrabold text-[11px] px-2 py-0.5 rounded-r-full leading-none tabular-nums shadow-sm">
                        {formatTR(Number(newProductForm.price || 0))} TL
                      </span>
                      <span className="mt-0.5 text-[10px] font-extrabold px-1.5 py-0.5 rounded-r-sm leading-none tabular-nums border border-l-0 bg-[#bfdbfe] text-slate-900 border-blue-300">
                        {formatTR(Number(newProductForm.stock || 0), 1)}
                      </span>
                    </div>
                    {newProductForm.isWeighable && (
                      <span className="bg-emerald-600 text-white text-[9px] font-bold px-1 py-0.5 rounded-sm leading-none">
                        KG
                      </span>
                    )}
                  </div>

                  <div className="w-full flex-1 min-h-[76px] max-h-[88px] flex items-center justify-center p-0 overflow-hidden">
                    {newProductForm.image ? (
                      <img
                        src={resolveProductImageUrl(newProductForm.image)}
                        alt={newProductForm.name || 'Önizleme'}
                        referrerPolicy="no-referrer"
                        className="w-[94%] h-[94%] object-contain scale-[1.06]"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                        <Package className="w-6 h-6" />
                      </div>
                    )}
                  </div>

                  <div className="w-full text-center text-xs font-bold text-slate-900 leading-tight line-clamp-1 pt-0.5 border-t border-slate-100">
                    {newProductForm.name?.trim() || 'ÜRÜN ADI'}
                  </div>
                </div>

                {/* Sector-Isolated Sample Photo Gallery */}
                <div className="flex-1 min-w-0 w-full space-y-1.5">
                  <div className="text-[11px] font-extrabold text-slate-700 flex items-center justify-between">
                    <span>
                      {activeSector.name} İçin Örnek Ürün Fotoğrafları ({sectorGalleryPhotos.length}):
                    </span>
                    {newProductForm.image && (
                      <button
                        type="button"
                        onClick={() => setNewProductForm({ ...newProductForm, image: undefined })}
                        className="text-[10px] text-red-700 hover:underline font-bold cursor-pointer"
                      >
                        Fotoğrafı Kaldır
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-6 sm:grid-cols-7 gap-1 max-h-[112px] overflow-y-auto p-1 bg-white border border-slate-400 rounded-sm">
                    {sectorGalleryPhotos.map((photo) => {
                      const active = newProductForm.image === photo.url;
                      return (
                        <button
                          key={photo.url}
                          type="button"
                          title={photo.label}
                          onClick={() => {
                            setNewProductForm({ ...newProductForm, image: photo.url });
                            audioService.clickKey();
                          }}
                          className={`h-10 rounded-sm border bg-white p-0.5 flex items-center justify-center cursor-pointer overflow-hidden ${
                            active
                              ? 'border-red-600 ring-2 ring-red-500'
                              : 'border-slate-300 hover:border-blue-600'
                          }`}
                        >
                          <img
                            src={resolveProductImageUrl(photo.url)}
                            alt={photo.label}
                            referrerPolicy="no-referrer"
                            className="w-[92%] h-[92%] object-contain"
                          />
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Product Details Form */}
            <div className="bg-white border border-slate-400 rounded-sm shadow-sm overflow-hidden">
              <div className="bg-gradient-to-b from-[#e11d48] via-[#dc2626] to-[#991b1b] text-white font-extrabold text-[11px] px-2.5 py-1.5 border-b border-red-900">
                ÜRÜN BİLGİLERİ &amp; FİYATLANDIRMA
              </div>

              <div className="p-2.5 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block text-slate-700 font-bold mb-0.5">Ürün Adı *:</label>
                    <input
                      type="text"
                      required
                      value={newProductForm.name || ''}
                      onChange={(e) =>
                        setNewProductForm({ ...newProductForm, name: e.target.value })
                      }
                      placeholder="Ürün tam adı..."
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-semibold focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Kategori *:</label>
                    <select
                      value={newProductForm.category || 'KARMA'}
                      onChange={(e) =>
                        setNewProductForm({ ...newProductForm, category: e.target.value })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold focus:outline-none focus:border-blue-700"
                    >
                      {sectorCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Promoted Dynamic Sector Custom Fields right under Product Name & Category */}
                {sectorCustomFields.length > 0 && (
                  <div
                    style={{ backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }}
                    className="p-2 border rounded-sm space-y-1.5"
                  >
                    <div className="text-[10px] font-black uppercase flex items-center justify-between" style={{ color: sectorTheme.priceBadgeBg }}>
                      <span>Öncelikli Sektörel Alanlar ({activeSector.name})</span>
                      <span className="text-slate-500 font-bold normal-case">{sectorUx.architectureBadge}</span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {sectorCustomFields.map((field) => {
                        const val = newProductForm.attributes?.[field.key] || '';
                        return (
                          <div key={field.key}>
                            <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                              {field.label}:
                            </label>
                            {field.type === 'select' && field.options ? (
                              <select
                                value={val}
                                onChange={(e) =>
                                  setNewProductForm({
                                    ...newProductForm,
                                    attributes: {
                                      ...(newProductForm.attributes || {}),
                                      [field.key]: e.target.value,
                                    },
                                  })
                                }
                                className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-semibold text-slate-900"
                              >
                                <option value="">Seçiniz...</option>
                                {field.options.map((opt) => (
                                  <option key={opt} value={opt}>
                                    {opt}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <input
                                type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                                value={val}
                                placeholder={field.placeholder || ''}
                                onChange={(e) =>
                                  setNewProductForm({
                                    ...newProductForm,
                                    attributes: {
                                      ...(newProductForm.attributes || {}),
                                      [field.key]: e.target.value,
                                    },
                                  })
                                }
                                className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Marka:</label>
                    <input
                      type="text"
                      value={newProductForm.brand || ''}
                      onChange={(e) =>
                        setNewProductForm({ ...newProductForm, brand: e.target.value })
                      }
                      placeholder="Örn: Marka / Üretici"
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Model / Seri:</label>
                    <input
                      type="text"
                      value={newProductForm.model || ''}
                      onChange={(e) =>
                        setNewProductForm({ ...newProductForm, model: e.target.value })
                      }
                      placeholder="Örn: Model Kodu"
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Üretici / OEM Kodu:</label>
                    <input
                      type="text"
                      value={newProductForm.manufacturerCode || ''}
                      onChange={(e) =>
                        setNewProductForm({ ...newProductForm, manufacturerCode: e.target.value })
                      }
                      placeholder="MPN / OEM"
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="sm:col-span-2">
                    <label className="block text-slate-700 font-bold mb-0.5">
                      Barkod (EAN-13) *:
                    </label>
                    <div className="flex gap-1">
                      <input
                        type="text"
                        required
                        value={newProductForm.barcode || ''}
                        onChange={(e) =>
                          setNewProductForm({ ...newProductForm, barcode: e.target.value })
                        }
                        placeholder="Okuyucu veya kamera ile tarayın..."
                        className="flex-1 min-w-0 py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-700"
                      />
                      <button
                        type="button"
                        onClick={() => setIsAddCameraBarcodeOpen(true)}
                        title="Kamera ile Ürün Barkodu Okut"
                        className="px-2 py-1.5 rounded-sm bg-slate-800 hover:bg-slate-900 border border-slate-950 font-bold text-[10px] text-white flex items-center gap-1 cursor-pointer"
                      >
                        <ScanBarcode className="w-3.5 h-3.5" />
                        <span>KAMERA</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setNewProductForm({
                            ...newProductForm,
                            barcode: generateValidEan13('869'),
                          })
                        }
                        className="px-2 py-1.5 rounded-sm bg-slate-200 hover:bg-slate-300 border border-slate-400 font-bold text-[10px] text-slate-800 cursor-pointer"
                      >
                        EAN ÜRET
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">PLU Kodu:</label>
                    <input
                      type="text"
                      value={newProductForm.pluCode || ''}
                      onChange={(e) =>
                        setNewProductForm({ ...newProductForm, pluCode: e.target.value })
                      }
                      placeholder="Örn: 101"
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Satış Fiyatı *:</label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={newProductForm.price || ''}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          price: parseFloat(e.target.value) || 0,
                        })
                      }
                      placeholder="0.00"
                      className="w-full py-1.5 px-2.5 rounded-sm bg-[#fffcd6] border border-slate-400 font-mono font-black text-red-700 text-sm focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Maliyet (TL):</label>
                    <input
                      type="number"
                      step="0.01"
                      value={newProductForm.costPrice || ''}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          costPrice: parseFloat(e.target.value) || 0,
                        })
                      }
                      placeholder="0.00"
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-700"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Birim:</label>
                    <select
                      value={newProductForm.unit || 'piece'}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          unit: e.target.value as UnitType,
                          isWeighable: e.target.value === 'kg' || e.target.value === 'g',
                        })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-bold text-slate-900 focus:outline-none focus:border-blue-700"
                    >
                      {renderUnitOptions(newProductForm.unit)}
                    </select>
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">KDV:</label>
                    <select
                      value={newProductForm.vatRate || 10}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          vatRate: parseInt(e.target.value, 10) as 1 | 10 | 20,
                        })
                      }
                      className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900 focus:outline-none focus:border-blue-700"
                    >
                      <option value={1}>%1</option>
                      <option value={10}>%10</option>
                      <option value={20}>%20</option>
                    </select>
                  </div>
                </div>

                <div className={`grid gap-2 ${showExpiryFields ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Stok:</label>
                    <input
                      type="number"
                      step="0.001"
                      value={newProductForm.stock ?? ''}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          stock: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-700 font-bold mb-0.5">Kritik Limit:</label>
                    <input
                      type="number"
                      step="0.1"
                      value={newProductForm.minStockAlert ?? ''}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          minStockAlert: parseFloat(e.target.value) || 0,
                        })
                      }
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                    />
                  </div>

                  {showExpiryFields && (
                    <div>
                      <label className="block text-slate-700 font-bold mb-0.5">SKT:</label>
                      <input
                        type="date"
                        value={newProductForm.expiryDate || ''}
                        onChange={(e) =>
                          setNewProductForm({ ...newProductForm, expiryDate: e.target.value })
                        }
                        className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                      />
                    </div>
                  )}
                </div>

                {showVariantsEditor && (
                  <div className="p-2 bg-slate-50 border border-slate-300 rounded-sm space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <label className="text-[11px] font-black text-slate-800">
                        Ürün Varyantları (Beden / Renk / Gramaj):
                      </label>
                      <div className="flex items-center gap-1 flex-wrap">
                        {['S, M, L, XL', '250g, 500g, 1kg', 'Siyah, Beyaz, Kırmızı'].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              setNewProductForm((prev) => ({
                                ...prev,
                                attributes: { ...(prev.attributes || {}), variants: preset },
                              }))
                            }
                            className="px-1.5 py-0.5 rounded bg-white border border-slate-300 hover:bg-blue-50 text-[9.5px] font-bold text-slate-700 cursor-pointer"
                          >
                            + {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                    <input
                      type="text"
                      value={newProductForm.attributes?.variants || ''}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          attributes: { ...(newProductForm.attributes || {}), variants: e.target.value },
                        })
                      }
                      placeholder="Virgülle ayırarak yazın (Örn: S, M, L, XL veya 250g, 500g)"
                      className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 text-xs font-semibold text-slate-900"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-slate-200">
                  <label className="flex items-center gap-1.5 cursor-pointer font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(newProductForm.isWeighable)}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          isWeighable: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-emerald-700"
                    />
                    <span>Terazili Ürün (Canlı KG)</span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(newProductForm.hasSerialImei)}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          hasSerialImei: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-purple-700"
                    />
                    <span>
                      {isPhoneStoreSector(businessProfile?.primarySector)
                        ? 'IMEI / Seri No Takibi'
                        : 'Seri Numarası Takibi'}
                    </span>
                  </label>

                  <label className="flex items-center gap-1.5 cursor-pointer font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={Boolean(newProductForm.favorite)}
                      onChange={(e) =>
                        setNewProductForm({
                          ...newProductForm,
                          favorite: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-blue-700"
                    />
                    <span>Hızlı Satışta Göster</span>
                  </label>
                </div>
              </div>
            </div>

            {/* POS Bottom Action Buttons */}
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="submit"
                className="py-2.5 px-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-emerald-900 shadow flex items-center justify-center gap-1 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="truncate">KAYDET &amp; YENİ</span>
              </button>

              <button
                type="button"
                onClick={(e) => handleSaveNewProduct(e as unknown as React.FormEvent, true)}
                className="py-2.5 px-2 rounded-sm bg-gradient-to-b from-[#1d9bf0] to-[#0265b8] hover:brightness-110 active:scale-[0.98] text-white font-extrabold text-[11px] sm:text-xs border border-sky-900 shadow flex items-center justify-center gap-1 cursor-pointer"
              >
                <Boxes className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="truncate">KAYDET &amp; LİSTE</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onPrefilledBarcodeHandled?.();
                  setNewProductForm(createBlankProduct());
                }}
                className="py-2.5 px-2 rounded-sm bg-gradient-to-b from-[#7f1d1d] to-[#3b0404] hover:brightness-110 text-white font-extrabold text-[11px] sm:text-xs border border-red-950 shadow flex items-center justify-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 flex-shrink-0" />
                <span className="truncate">TEMİZLE</span>
              </button>
            </div>
          </form>
        </div>
      ) : (
        /* =================================================================== */
        /* "ÜRÜN LİSTESİ" SCREEN (Compact for left POS panel)                  */
        /* =================================================================== */
        <div className="flex-1 overflow-y-auto p-1.5 sm:p-2 space-y-2">
          {/* Active Sector Inventory Spotlight */}
          <div
            data-testid="inventory-sector-spotlight-list"
            style={{ backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }}
            className="border rounded-sm px-2.5 py-1.5 flex items-center justify-between gap-2 shadow-xs"
          >
            <div className="min-w-0">
              <div className="text-[11px] font-extrabold text-slate-900 truncate">
                {sectorUx.inventorySpotlightTitle}
              </div>
              <div className="text-[10px] text-slate-600 truncate">
                {sectorUx.inventorySpotlightHint}
              </div>
            </div>
            <span
              style={{ backgroundColor: sectorTheme.priceBadgeBg, color: sectorTheme.priceBadgeText }}
              className="text-[10px] font-extrabold px-2 py-0.5 rounded-sm flex-shrink-0 whitespace-nowrap"
            >
              {activeSector.name}
            </span>
          </div>

          {/* KPI Filter Cards */}
          <div className={`grid gap-1.5 ${showExpiryFields ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
                filterMode === 'all'
                  ? 'bg-[#fffcd6] border-blue-700 ring-2 ring-blue-500/40 shadow'
                  : 'bg-white border-slate-400 hover:bg-slate-50'
              }`}
            >
              <span className="text-[10px] font-extrabold text-slate-600 uppercase block truncate">
                {primarySectorKey === 'market' ? 'TOPLAM ÜRÜN' : 'SEKTÖR ÜRÜNÜ'}
              </span>
              <div className="text-lg sm:text-xl font-black text-slate-900 tabular-nums">
                {sectorScopedProducts.length}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFilterMode('critical')}
              className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
                filterMode === 'critical'
                  ? 'bg-red-50 border-red-700 ring-2 ring-red-500/40 shadow'
                  : 'bg-white border-slate-400 hover:bg-slate-50'
              }`}
            >
              <span className="text-[10px] font-extrabold text-red-700 uppercase flex items-center gap-1 truncate">
                <AlertTriangle className="w-3 h-3 flex-shrink-0" /> KRİTİK STOK
              </span>
              <div className="text-lg sm:text-xl font-black text-red-700 tabular-nums">
                {criticalCount}
              </div>
            </button>

            {showExpiryFields && (
              <button
                type="button"
                onClick={() => setFilterMode('expiring')}
                className={`p-2 rounded-sm border text-left transition-all cursor-pointer ${
                  filterMode === 'expiring'
                    ? 'bg-amber-50 border-amber-700 ring-2 ring-amber-500/40 shadow'
                    : 'bg-white border-slate-400 hover:bg-slate-50'
                }`}
              >
                <span className="text-[10px] font-extrabold text-amber-800 uppercase flex items-center gap-1 truncate">
                  <Calendar className="w-3 h-3 flex-shrink-0" /> YAKLAŞAN SKT
                </span>
                <div className="text-lg sm:text-xl font-black text-amber-700 tabular-nums">
                  {expiringCount}
                </div>
              </button>
            )}
          </div>

          {/* Action Buttons Strip */}
          <div className={`grid gap-1.5 ${showExcelTools ? 'grid-cols-3' : 'grid-cols-1'}`}>
            {showExcelTools && (
              <>
                <button
                  type="button"
                  onClick={handleExportXLSX}
                  className="rounded-sm bg-gradient-to-b from-[#0b238c] to-[#040e47] hover:brightness-110 text-white font-extrabold text-[11px] border border-[#1e3a8a] shadow flex items-center justify-center py-2 px-2 gap-1 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>EXCEL (.XLSX)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsCsvModalOpen(true)}
                  className="rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] hover:brightness-110 text-white font-extrabold text-[11px] border border-orange-800 shadow flex items-center justify-center py-2 px-2 gap-1 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>EXCEL / CSV YÜKLE</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => {
                if (onSwitchMode) {
                  onSwitchMode('add');
                } else {
                  setEditingProduct(createBlankProduct());
                  setIsEditModalOpen(true);
                }
              }}
              className="rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] hover:brightness-110 text-white font-extrabold text-[11px] border border-emerald-900 shadow flex items-center justify-center py-2 px-2 gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 stroke-[3]" />
              <span>YENİ ÜRÜN</span>
            </button>
          </div>

          {/* Search & Category Strip */}
          <div className="bg-white border border-slate-400 rounded-sm p-2 shadow-sm space-y-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Ürün adı, marka, OEM, barkod veya PLU kodu ara..."
                className="w-full pl-8 pr-3 py-1.5 rounded-sm bg-white border border-slate-400 text-xs font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:border-blue-700"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
              {['Tümü', ...sectorCategories].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedCategory(c)}
                  className={`px-2 py-1 rounded-sm text-[10px] font-extrabold whitespace-nowrap border cursor-pointer transition-all ${
                    selectedCategory === c
                      ? 'bg-gradient-to-b from-[#16a34a] to-[#14532d] text-white border-emerald-900 shadow-sm'
                      : 'bg-slate-100 hover:bg-slate-200 text-slate-800 border-slate-400'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {/* Products Table */}
          <div className="bg-white rounded-sm border border-slate-400 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead
                  style={
                    sectorTheme.layoutVariant === 'market_classic'
                      ? undefined
                      : { background: sectorTheme.headerGradient, borderColor: sectorTheme.headerBorder }
                  }
                  className={`text-white border-b uppercase font-extrabold text-[10px] ${
                    sectorTheme.layoutVariant === 'market_classic'
                      ? 'bg-gradient-to-b from-[#e11d48] via-[#dc2626] to-[#991b1b] border-red-900'
                      : ''
                  }`}
                >
                  <tr>
                    <th className="py-1.5 px-1.5">Ürün</th>
                    <th className="py-1.5 px-1.5 hidden 2xl:table-cell">Barkod</th>
                    <th className="py-1.5 px-1.5 text-right">Fiyat</th>
                    <th className="py-1.5 px-1.5 text-right">Stok</th>
                    <th className="py-1.5 px-1.5 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-300 font-semibold text-slate-900">
                  {filteredProducts.map((p) => {
                    const isCritical = p.stock <= p.minStockAlert;
                    const isExpiring = p.expiryDate ? new Date(p.expiryDate) <= next7Days : false;
                    const attrTags = Object.values(p.attributes || {})
                      .map((v) => String(v || '').trim())
                      .filter(Boolean)
                      .slice(0, 2);

                    return (
                      <tr key={p.id} className="hover:bg-sky-50 transition-colors">
                        <td className="py-1.5 px-1.5">
                          <div className="flex items-center gap-1.5">
                            {p.image ? (
                              <img
                                src={resolveProductImageUrl(p.image)}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="w-8 h-8 rounded-sm object-contain bg-white border border-slate-300 flex-shrink-0 p-0.5"
                              />
                            ) : (
                              <span className="w-8 h-8 rounded-sm bg-slate-100 border border-slate-300 flex items-center justify-center text-slate-400 flex-shrink-0">
                                <Package className="w-4 h-4" />
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate max-w-[130px] sm:max-w-[160px]">
                                {p.name}
                              </div>
                              <div className="flex flex-wrap items-center gap-1 text-[9px] text-slate-500">
                                <span className="truncate max-w-[80px]">{p.category}</span>
                                <span className="2xl:hidden font-mono text-slate-400">
                                  • {p.pluCode ? `PLU ${p.pluCode}` : p.barcode.slice(-6)}
                                </span>
                                {attrTags.map((tag) => (
                                  <span
                                    key={tag}
                                    className="px-1 rounded-sm bg-slate-200 text-slate-800 text-[8px] font-bold"
                                  >
                                    {tag}
                                  </span>
                                ))}
                                {p.isWeighable && (
                                  <span className="px-1 rounded-sm bg-emerald-700 text-white text-[8px] font-extrabold inline-flex items-center gap-0.5">
                                    <Scale className="w-2 h-2" />
                                    KG
                                  </span>
                                )}
                                {p.hasSerialImei && (
                                  <span className="px-1 rounded-sm bg-purple-700 text-white text-[8px] font-extrabold inline-flex items-center gap-0.5">
                                    <Cpu className="w-2 h-2" />
                                    SN
                                  </span>
                                )}
                                {isExpiring && (
                                  <span className="px-1 rounded-sm bg-amber-200 text-amber-950 text-[8px] font-bold">
                                    SKT
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-1.5 px-1.5 font-mono text-[10px] text-slate-700 hidden 2xl:table-cell">
                          <div>{p.barcode}</div>
                          {p.pluCode && (
                            <span className="inline-block text-[9px] bg-amber-200 text-amber-950 font-extrabold px-1 rounded-sm">
                              PLU: {p.pluCode}
                            </span>
                          )}
                        </td>

                        <td className="py-1.5 px-1.5 text-right font-mono font-black text-red-700 text-xs tabular-nums whitespace-nowrap">
                          {formatTR(p.price)} TL
                        </td>

                        <td className="py-1.5 px-1.5 text-right font-mono tabular-nums whitespace-nowrap">
                          <span
                            className={`text-[10px] font-extrabold px-1 py-0.5 rounded-sm ${
                              isCritical
                                ? 'bg-red-100 text-red-800 border border-red-300'
                                : 'text-slate-900'
                            }`}
                          >
                            {p.stock.toFixed(p.unit === 'kg' ? 3 : 0)} {p.unit}
                          </span>
                        </td>

                        <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1">
                            {showLabelPrintBtn && (
                              <button
                                type="button"
                                onClick={() => setSelectedProductForLabel(p)}
                                title="Termal Etiket Yazdır"
                                className="p-1 rounded-sm bg-orange-600 hover:bg-orange-500 text-white border border-orange-800 cursor-pointer"
                              >
                                <Printer className="w-3 h-3" />
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setEditingProduct({ ...p });
                                setIsEditModalOpen(true);
                              }}
                              title="Ürünü Düzenle"
                              className="p-1 rounded-sm bg-blue-700 hover:bg-blue-600 text-white border border-blue-900 cursor-pointer"
                            >
                              <Edit2 className="w-3 h-3" />
                            </button>

                            <button
                              type="button"
                              onClick={() => setProductToDelete(p)}
                              title="Ürünü Sil"
                              className="p-1 rounded-sm bg-red-700 hover:bg-red-600 text-white border border-red-900 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredProducts.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-slate-500 font-bold">
                        Filtreye uyan ürün bulunamadı.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* EDIT PRODUCT MODAL (Transparent PNG Upload, Pool Lock & IMEI/Serial)  */}
      {/* ===================================================================== */}
      {isEditModalOpen && editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSaveEditedProduct}
            className="bg-[#e4e4e7] border-2 border-slate-600 w-full max-w-2xl rounded-sm shadow-2xl overflow-hidden flex flex-col text-slate-900 max-h-[92vh]"
          >
            <div className="flex items-center justify-between px-4 py-2.5 bg-gradient-to-b from-[#0b238c] to-[#040e47] text-white border-b border-blue-950">
              <h2 className="text-sm font-extrabold flex items-center gap-2">
                <Edit2 className="w-4 h-4" />
                <span>ÜRÜN DÜZENLE</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="p-1 rounded-sm hover:bg-white/15 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 bg-white overflow-y-auto space-y-3 text-xs">
              {/* Photo selector */}
              <div className="p-2.5 bg-slate-100 border border-slate-300 rounded-sm flex items-center gap-3">
                <div className="w-20 h-20 bg-white border border-slate-400 rounded-sm flex items-center justify-center overflow-hidden flex-shrink-0">
                  {editingProduct.image ? (
                    <img
                      src={resolveProductImageUrl(editingProduct.image)}
                      alt={editingProduct.name || ''}
                      referrerPolicy="no-referrer"
                      className="w-[92%] h-[92%] object-contain scale-[1.06]"
                    />
                  ) : (
                    <Package className="w-7 h-7 text-slate-400" />
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-700">
                      {activeSector.name} Örnek Fotoğrafları:
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setCameraPhotoTarget('edit')}
                        className="px-2 py-1 rounded-sm bg-sky-700 hover:bg-sky-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <Camera className="w-3 h-3" />
                        <span>KAMERADAN ÇEK</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => editFileInputRef.current?.click()}
                        className="px-2 py-1 rounded-sm bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-bold flex items-center gap-1 cursor-pointer"
                      >
                        <ImagePlus className="w-3 h-3" />
                        <span>PNG YÜKLE &amp; KİLİTLE</span>
                      </button>
                    </div>
                    <input
                      ref={editFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleUploadPhoto(e.target.files?.[0], 'edit')}
                      className="hidden"
                    />
                  </div>
                  <div className="flex gap-1 overflow-x-auto pb-0.5">
                    {sectorGalleryPhotos.map((photo) => (
                      <button
                        key={photo.url}
                        type="button"
                        title={photo.label}
                        onClick={() =>
                          setEditingProduct({ ...editingProduct, image: photo.url })
                        }
                        className={`w-9 h-9 flex-shrink-0 rounded-sm border bg-white p-0.5 cursor-pointer ${
                          editingProduct.image === photo.url
                            ? 'border-red-600 ring-2 ring-red-500'
                            : 'border-slate-300'
                        }`}
                      >
                        <img
                          src={resolveProductImageUrl(photo.url)}
                          alt={photo.label}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Server Image Pool with User Selection Lock */}
              {productImagesPool.length > 0 && (
                <div className="p-2.5 bg-emerald-50/60 border border-emerald-300 rounded-sm space-y-1.5">
                  <div className="text-[11px] font-extrabold text-emerald-900 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Ürün Görsel Havuzu ({productImagesPool.length} Kayıt)</span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {productImagesPool.map((img: any) => (
                      <div
                        key={img.id}
                        className={`bg-white border rounded-sm p-1 flex flex-col justify-between gap-1 ${
                          img.user_selected_locked ? 'border-emerald-600' : 'border-slate-300'
                        }`}
                      >
                        <div className="h-12 flex items-center justify-center relative">
                          <img
                            src={resolveProductImageUrl(img.local_path || img.image_url)}
                            alt=""
                            referrerPolicy="no-referrer"
                            className="w-[90%] h-[90%] object-contain"
                          />
                          {Boolean(img.is_primary) && (
                            <Star className="w-3 h-3 text-blue-600 absolute top-0 right-0" />
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleLockExistingImage(img.id, img.local_path || img.image_url)}
                          className="w-full py-0.5 rounded bg-slate-900 text-white text-[9px] font-bold cursor-pointer"
                        >
                          {img.user_selected_locked && img.is_primary ? 'Kilitli' : 'Ana Yap'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-slate-700 font-bold mb-1">Ürün Adı *:</label>
                <input
                  type="text"
                  required
                  value={editingProduct.name || ''}
                  onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                  className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 text-slate-900 font-semibold"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Marka:</label>
                  <input
                    type="text"
                    value={editingProduct.brand || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, brand: e.target.value })}
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Model:</label>
                  <input
                    type="text"
                    value={editingProduct.model || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, model: e.target.value })}
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">OEM / MPN:</label>
                  <input
                    type="text"
                    value={editingProduct.manufacturerCode || ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, manufacturerCode: e.target.value })
                    }
                    className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Barkod (EAN-13) *:</label>
                  <input
                    type="text"
                    required
                    value={editingProduct.barcode || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, barcode: e.target.value })}
                    className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">PLU Kodu:</label>
                  <input
                    type="text"
                    value={editingProduct.pluCode || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, pluCode: e.target.value })}
                    className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Kategori:</label>
                  <select
                    value={editingProduct.category || 'KARMA'}
                    onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })}
                    className="w-full py-2 px-2.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                  >
                    {sectorCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Satış Birimi:</label>
                  <select
                    value={editingProduct.unit || 'piece'}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, unit: e.target.value as UnitType })
                    }
                    className="w-full py-2 px-2.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-bold"
                  >
                    {renderUnitOptions(editingProduct.unit)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Satış Fiyatı (TL) *:</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    value={editingProduct.price || ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, price: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full py-2 px-3 rounded-sm bg-[#fffcd6] border border-slate-400 font-mono font-black text-red-700"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Maliyet (TL):</label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingProduct.costPrice || ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        costPrice: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">KDV (%):</label>
                  <select
                    value={editingProduct.vatRate || 10}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        vatRate: parseInt(e.target.value, 10) as 1 | 10 | 20,
                      })
                    }
                    className="w-full py-2 px-2 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                  >
                    <option value={1}>%1</option>
                    <option value={10}>%10</option>
                    <option value={20}>%20</option>
                  </select>
                </div>
              </div>

              <div className={`grid gap-3 ${showExpiryFields ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Stok:</label>
                  <input
                    type="number"
                    step="0.001"
                    value={editingProduct.stock ?? ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, stock: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Kritik Uyarı:</label>
                  <input
                    type="number"
                    step="0.1"
                    value={editingProduct.minStockAlert ?? ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        minStockAlert: parseFloat(e.target.value) || 0,
                      })
                    }
                    className="w-full py-2 px-3 rounded-sm bg-white border border-slate-400 font-mono font-bold text-slate-900"
                  />
                </div>

                {showExpiryFields && (
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">SKT:</label>
                    <input
                      type="date"
                      value={editingProduct.expiryDate || ''}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, expiryDate: e.target.value })
                      }
                      className="w-full py-2 px-2 rounded-sm bg-white border border-slate-400 font-mono text-slate-900"
                    />
                  </div>
                )}
              </div>

              {/* Dynamic Sector Custom Fields inside Edit Modal */}
              {sectorCustomFields.length > 0 && (
                <div className="pt-2 border-t border-slate-300 space-y-1.5">
                  <div className="text-[10px] font-black text-emerald-800 uppercase">
                    Sektörel Özellikler ({activeSector.name})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {sectorCustomFields.map((field) => {
                      const val = editingProduct.attributes?.[field.key] || '';
                      return (
                        <div key={field.key}>
                          <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                            {field.label}:
                          </label>
                          {field.type === 'select' && field.options ? (
                            <select
                              value={val}
                              onChange={(e) =>
                                setEditingProduct({
                                  ...editingProduct,
                                  attributes: {
                                    ...(editingProduct.attributes || {}),
                                    [field.key]: e.target.value,
                                  },
                                })
                              }
                              className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 font-semibold text-slate-900"
                            >
                              <option value="">Seçiniz...</option>
                              {field.options.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : 'text'}
                              value={val}
                              placeholder={field.placeholder || ''}
                              onChange={(e) =>
                                setEditingProduct({
                                  ...editingProduct,
                                  attributes: {
                                    ...(editingProduct.attributes || {}),
                                    [field.key]: e.target.value,
                                  },
                                })
                              }
                              className="w-full py-1.5 px-2 rounded-sm bg-white border border-slate-400 text-slate-900"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Seri No / IMEI Management Panel */}
              {editingProduct.hasSerialImei && (
                <div className="p-2.5 bg-purple-50 border border-purple-300 rounded-sm space-y-2">
                  <div className="text-[11px] font-extrabold text-purple-950 flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5" />
                    <span>
                      {isPhoneStoreSector(editingProduct.sectorKey || businessProfile?.primarySector)
                        ? `IMEI / Seri Numarası & Garanti Havuzu (${productSerials.length})`
                        : `Seri Numarası & Garanti Havuzu (${productSerials.length})`}
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newSerialInput}
                      onChange={(e) => setNewSerialInput(e.target.value)}
                      placeholder={
                        isPhoneStoreSector(editingProduct.sectorKey || businessProfile?.primarySector)
                          ? 'IMEI veya Seri No girin...'
                          : 'Seri numarası girin...'
                      }
                      className="flex-1 py-1.5 px-2 rounded-sm bg-white border border-purple-400 font-mono font-bold"
                    />
                    <input
                      type="number"
                      min={0}
                      max={120}
                      value={newWarrantyMonths}
                      onChange={(e) => setNewWarrantyMonths(parseInt(e.target.value, 10) || 24)}
                      title="Garanti Süresi (Ay)"
                      className="w-20 py-1.5 px-2 rounded-sm bg-white border border-purple-400 font-mono text-center"
                    />
                    <button
                      type="button"
                      onClick={handleAddSerial}
                      className="px-3 py-1.5 rounded-sm bg-purple-700 hover:bg-purple-600 text-white font-extrabold cursor-pointer"
                    >
                      Ekle
                    </button>
                  </div>
                  {productSerials.length > 0 && (
                    <div className="max-h-24 overflow-y-auto divide-y divide-purple-200 bg-white border border-purple-200 rounded-sm">
                      {productSerials.map((sn: any) => (
                        <div key={sn.id} className="px-2 py-1 flex items-center justify-between text-[11px]">
                          <span className="font-mono font-bold text-slate-900">{sn.serial_or_imei}</span>
                          <span
                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold ${
                              sn.status === 'in_stock'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {sn.status === 'in_stock' ? 'STOKTA' : 'SATILDI'} ({sn.warranty_months || 0} Ay)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {showVariantsEditor && (
                <div className="p-2.5 bg-slate-50 border border-slate-300 rounded-sm space-y-1.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <label className="text-[11px] font-black text-slate-800">
                      Ürün Varyantları (Beden / Renk / Gramaj):
                    </label>
                    <div className="flex items-center gap-1 flex-wrap">
                      {['S, M, L, XL', '250g, 500g, 1kg', 'Siyah, Beyaz, Kırmızı'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() =>
                            setEditingProduct({
                              ...editingProduct,
                              attributes: { ...(editingProduct.attributes || {}), variants: preset },
                            })
                          }
                          className="px-1.5 py-0.5 rounded bg-white border border-slate-300 hover:bg-blue-50 text-[9.5px] font-bold text-slate-700 cursor-pointer"
                        >
                          + {preset}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="text"
                    value={editingProduct.attributes?.variants || ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        attributes: { ...(editingProduct.attributes || {}), variants: e.target.value },
                      })
                    }
                    placeholder="Örn: S, M, L, XL veya 250g, 500g"
                    className="w-full py-1.5 px-2.5 rounded-sm bg-white border border-slate-400 text-xs font-semibold text-slate-900"
                  />
                </div>
              )}

              <div className="pt-2 border-t border-slate-300 flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.isWeighable)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, isWeighable: e.target.checked })
                    }
                    className="w-4 h-4 accent-emerald-700"
                  />
                  <span>Terazide Tartılan Ürün</span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.hasSerialImei)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, hasSerialImei: e.target.checked })
                    }
                    className="w-4 h-4 accent-purple-700"
                  />
                  <span>
                    {isPhoneStoreSector(editingProduct.sectorKey || businessProfile?.primarySector)
                      ? 'IMEI / Seri No Takibi'
                      : 'Seri Numarası Takibi'}
                  </span>
                </label>

                <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-800">
                  <input
                    type="checkbox"
                    checked={Boolean(editingProduct.favorite)}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, favorite: e.target.checked })
                    }
                    className="w-4 h-4 accent-blue-700"
                  />
                  <span>Hızlı Satışta Göster</span>
                </label>
              </div>
            </div>

            <div className="px-4 py-3 bg-[#d4d4d8] border-t border-slate-400 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="px-4 py-2 rounded-sm bg-gradient-to-b from-[#7f1d1d] to-[#3b0404] text-white text-xs font-extrabold border border-red-950 cursor-pointer"
              >
                İPTAL
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-sm bg-gradient-to-b from-[#16a34a] to-[#052e16] text-white text-xs font-extrabold border border-emerald-900 shadow cursor-pointer"
              >
                DEĞİŞİKLİKLERİ KAYDET
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================================================================== */}
      {/* IN-APP DELETE CONFIRMATION MODAL                                      */}
      {/* ===================================================================== */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white border-2 border-red-700 w-full max-w-sm rounded-sm shadow-2xl overflow-hidden">
            <div className="px-4 py-2.5 bg-gradient-to-b from-[#e11d48] to-[#991b1b] text-white font-extrabold text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" />
              <span>ÜRÜN SİLME ONAYI</span>
            </div>
            <div className="p-4 text-xs text-slate-800 space-y-2">
              <p className="font-bold text-sm text-slate-900">{productToDelete.name}</p>
              <p>Bu ürünü stok kataloğundan kalıcı olarak silmek istediğinize emin misiniz?</p>
            </div>
            <div className="px-4 py-2.5 bg-[#d4d4d8] border-t border-slate-400 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setProductToDelete(null)}
                className="px-4 py-1.5 rounded-sm bg-white border border-slate-400 text-slate-900 font-extrabold text-xs cursor-pointer"
              >
                VAZGEÇ
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-1.5 rounded-sm bg-gradient-to-b from-[#dc2626] to-[#7f1d1d] text-white font-extrabold text-xs border border-red-950 cursor-pointer"
              >
                EVET, SİL
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* EXCEL (.XLSX) & CSV BULK IMPORT / EXPORT MODAL                        */}
      {/* ===================================================================== */}
      {isCsvModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white border-2 border-slate-600 w-full max-w-xl rounded-sm shadow-2xl overflow-hidden flex flex-col text-slate-900 max-h-[92vh]">
            <div className="flex items-center justify-between px-4 py-2.5 bg-gradient-to-b from-[#fb923c] to-[#ea580c] text-white border-b border-orange-900">
              <h2 className="text-sm font-extrabold flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4" />
                <span>TOPLU ÜRÜN İÇE / DIŞA AKTAR (EXCEL .XLSX &amp; CSV)</span>
              </h2>
              <button
                type="button"
                onClick={() => setIsCsvModalOpen(false)}
                className="p-1 text-white hover:bg-white/15 rounded-sm cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 space-y-3 text-xs overflow-y-auto">
              <div className="p-3 bg-emerald-50 border border-emerald-300 rounded-sm flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-black text-emerald-950">Excel (.xlsx / .xls) veya CSV Dosyası Seç</div>
                  <div className="text-[11px] text-emerald-800">Doğrudan çalışma kitabından ürün kataloğunu içeri aktarın.</div>
                </div>
                <label className="px-3 py-1.5 rounded-sm bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold cursor-pointer">
                  <span>DOSYA SEÇ (.XLSX/.CSV)</span>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => handleImportSpreadsheetFile(e.target.files?.[0])}
                  />
                </label>
              </div>

              <div className="flex items-center justify-between">
                <p className="text-slate-700 font-medium">
                  Veya CSV içeriğini doğrudan aşağıya yapıştırın:
                </p>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-2.5 py-1 rounded-sm bg-slate-200 hover:bg-slate-300 font-bold text-[11px] text-slate-900 cursor-pointer"
                >
                  CSV İndir
                </button>
              </div>

              <textarea
                rows={6}
                value={csvContent}
                onChange={(e) => setCsvContent(e.target.value)}
                placeholder={`id,barcode,pluCode,name,category,unit,price,costPrice,vatRate,stock,minStockAlert,expiryDate,isWeighable\np-999,${activeSector.starterCatalog[0]?.barcode || '8699999000011'},,${`"${activeSector.starterCatalog[0]?.name || 'Örnek Ürün'}"`},${activeSector.starterCatalog[0]?.category || 'KARMA'},piece,${(activeSector.starterCatalog[0]?.price || 250).toFixed(2)},${(activeSector.starterCatalog[0]?.costPrice || 180).toFixed(2)},${activeSector.starterCatalog[0]?.vatRate || 20},20,5,,0`}
                className="w-full p-3 rounded-sm bg-slate-50 border border-slate-400 font-mono text-[11px] text-slate-900 focus:outline-none focus:border-orange-600"
              />

              {csvStatus && (
                <div
                  className={`p-2.5 rounded-sm text-xs font-bold border ${
                    csvStatus.includes('Hata')
                      ? 'bg-red-50 text-red-800 border-red-300'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-300'
                  }`}
                >
                  {csvStatus}
                </div>
              )}
            </div>

            <div className="px-4 py-3 bg-[#d4d4d8] border-t border-slate-400 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setIsCsvModalOpen(false)}
                className="px-4 py-2 rounded-sm bg-white border border-slate-400 text-slate-900 font-extrabold text-xs cursor-pointer"
              >
                KAPAT
              </button>
              <button
                type="button"
                onClick={handleImportCSV}
                disabled={!csvContent.trim()}
                className="px-5 py-2 rounded-sm bg-gradient-to-b from-[#fb923c] to-[#ea580c] disabled:opacity-50 text-white font-extrabold text-xs border border-orange-900 shadow cursor-pointer"
              >
                METİNDEN İÇE AKTAR
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Label Designer Modal */}
      {selectedProductForLabel && (
        <BarcodeLabelDesigner
          product={selectedProductForLabel}
          isOpen={Boolean(selectedProductForLabel)}
          onClose={() => setSelectedProductForLabel(null)}
        />
      )}

      {/* Camera Barcode Scanner for Add Product */}
      <CameraBarcodeModal
        isOpen={isAddCameraBarcodeOpen}
        title="Ürün Ekleme — Kamera ile Gerçek Barkod Okut"
        onClose={() => setIsAddCameraBarcodeOpen(false)}
        onDetected={(code, symbology) => {
          setIsAddCameraBarcodeOpen(false);
          setNewProductForm((prev) => ({ ...prev, barcode: code }));
          audioService.beepBarcode();
          showToast(`Kamera barkodu yazıldı: ${code} (${symbology})`, 'ok');
        }}
      />

      {/* Camera Photo Capture for Add / Edit Product */}
      <CameraPhotoModal
        isOpen={cameraPhotoTarget !== null}
        onClose={() => setCameraPhotoTarget(null)}
        onCaptured={async (compressedDataUrl) => {
          const target = cameraPhotoTarget;
          setCameraPhotoTarget(null);
          if (!target) return;
          await applyCapturedDataUrl(compressedDataUrl, target);
          audioService.clickKey();
          showToast('Kameradan çekilen ürün fotoğrafı kaydedildi', 'ok');
        }}
      />
    </div>
  );
};
