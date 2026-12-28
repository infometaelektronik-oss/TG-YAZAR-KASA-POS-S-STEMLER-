import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  SECTOR_DEFINITIONS,
  UNIT_LABELS,
  getCombinedCategoriesForSectors,
  getSectorDefinition,
  isPhoneStoreSector,
  SectorDefinition,
} from '../../shared/sectorRegistry';
import { BusinessProfileState, AuthUser } from '../../types/pos';
import {
  apiJson,
  setAuthSession,
  getAuthToken,
  registerIsolatedTenant,
} from '../../services/apiClient';
import { audioService } from '../../services/audioService';
import { assistantEventBus } from '../../services/assistantEventBus';
import {
  Search,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  ShieldAlert,
  Layers,
  Sparkles,
  Building2,
  UserPlus,
  X,
  LogIn,
  Volume2,
  VolumeX,
  ShoppingBasket,
  Coffee,
  Cpu,
  Smartphone,
  Shirt,
  Briefcase,
  Home,
  Wine,
  Wrench,
  Car,
  BookOpen,
  PawPrint,
  Utensils,
  Scale,
  Apple,
  Armchair,
  Dumbbell,
  Gift,
  ShieldPlus,
  Store,
  Heart,
} from 'lucide-react';

const ICON_COMPONENTS: Record<string, React.ComponentType<{ className?: string }>> = {
  ShoppingBasket,
  Coffee,
  Sparkles,
  Heart,
  Cpu,
  Smartphone,
  Shirt,
  Briefcase,
  Home,
  Wine,
  Wrench,
  Car,
  BookOpen,
  PawPrint,
  Utensils,
  Scale,
  Apple,
  Armchair,
  Dumbbell,
  Gift,
  ShieldPlus,
  Store,
};

interface SectorSetupWizardProps {
  isOpen: boolean;
  embedded?: boolean;
  mode?: 'entrance' | 'reconfigure_modal';
  requiresAdminSetup: boolean;
  initialProfile: BusinessProfileState;
  isReconfigure?: boolean;
  onClose?: () => void;
  onOpenLogin?: () => void;
  onCompleted: (nextProfile: BusinessProfileState, createdUser?: AuthUser) => Promise<void> | void;
}

export const SectorSetupWizard: React.FC<SectorSetupWizardProps> = ({
  isOpen,
  embedded = false,
  mode,
  requiresAdminSetup,
  initialProfile,
  isReconfigure = false,
  onClose,
  onOpenLogin,
  onCompleted,
}) => {
  const effectiveMode = mode || (isReconfigure ? 'reconfigure_modal' : 'entrance');

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [sectorQuery, setSectorQuery] = useState('');
  const [primarySector, setPrimarySector] = useState<string>(initialProfile.primarySector || 'market');
  const [hybridMode, setHybridMode] = useState<boolean>(initialProfile.hybridMode || false);
  const [secondarySectors, setSecondarySectors] = useState<string[]>(initialProfile.secondarySectors || []);
  const [selectedTheme, setSelectedTheme] = useState<'dark' | 'light' | 'navy'>(
    initialProfile.theme || 'dark'
  );

  const selectedDef: SectorDefinition = useMemo(
    () => getSectorDefinition(primarySector),
    [primarySector]
  );

  const buildDefaultAnswers = (def: SectorDefinition, existing?: Record<string, string | boolean | string[]>) => {
    const defaults: Record<string, string | boolean | string[]> = {
      enableSmartScraper: true,
      hasHardwareDevices: def.hasScale,
    };
    for (const q of def.setupQuestions) {
      defaults[q.id] = q.defaultValue;
    }
    return { ...defaults, ...(existing || {}) };
  };

  const [setupAnswers, setSetupAnswers] = useState<Record<string, string | boolean | string[]>>(() =>
    buildDefaultAnswers(selectedDef, initialProfile.setupAnswers)
  );

  const [seedStarterCatalog, setSeedStarterCatalog] = useState<boolean>(true);
  const [businessName, setBusinessName] = useState<string>(
    initialProfile.businessName && initialProfile.businessName !== 'TG PERAKENDE & TİCARET'
      ? initialProfile.businessName
      : 'TG POS İşletmem'
  );
  const [taxNumber, setTaxNumber] = useState<string>(initialProfile.taxNumber || '');
  const [phone, setPhone] = useState<string>(initialProfile.phone || '');
  const [address, setAddress] = useState<string>(initialProfile.address || '');

  // Inline Initial Admin Setup & Multi-Tenant DB Isolation Mode (License Required)
  const [adminFullName, setAdminFullName] = useState('İşletme Yöneticisi');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [tenantLicenseKey, setTenantLicenseKey] = useState('');
  const [useIsolatedTenantDb, setUseIsolatedTenantDb] = useState(false);
  const [provisionedTenantResult, setProvisionedTenantResult] = useState<{
    tenantId: string;
    licenseKey: string;
    profile: BusinessProfileState;
    user: AuthUser;
  } | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(audioService.enabled);

  const toggleSound = () => {
    const next = !soundEnabled;
    audioService.enabled = next;
    setSoundEnabled(next);
    if (next) {
      audioService.playOptionClick();
    }
  };

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setErrorMsg(null);
      if (initialProfile.primarySector) {
        setPrimarySector(initialProfile.primarySector);
        setHybridMode(Boolean(initialProfile.hybridMode));
        setSecondarySectors(initialProfile.secondarySectors || []);
        setSelectedTheme(initialProfile.theme || 'dark');
        setSetupAnswers(
          buildDefaultAnswers(getSectorDefinition(initialProfile.primarySector), initialProfile.setupAnswers)
        );
      }
    }
  }, [isOpen, initialProfile.primarySector]);

  const selectedSectorNameRef = useRef(selectedDef.name);
  selectedSectorNameRef.current = selectedDef.name;

  useEffect(() => {
    if (!isOpen) return;
    assistantEventBus.emitEvent({
      type: 'wizard_step',
      step,
      sectorName: selectedSectorNameRef.current,
    });
  }, [isOpen, step]);

  if (!isOpen) return null;

  const filteredSectors = SECTOR_DEFINITIONS.filter((s) => {
    const q = sectorQuery.trim().toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.shortDesc.toLowerCase().includes(q);
  });

  const combinedCategories = getCombinedCategoriesForSectors(
    primarySector,
    hybridMode ? secondarySectors : []
  );

  const handleSelectPrimary = (key: string, sectorIdx?: number) => {
    const resolvedIdx =
      typeof sectorIdx === 'number'
        ? sectorIdx
        : Math.max(
            0,
            SECTOR_DEFINITIONS.findIndex((s) => s.key === key)
          );
    audioService.playSectorSelect(resolvedIdx);
    setPrimarySector(key);
    setSecondarySectors((prev) => prev.filter((k) => k !== key));
    const def = getSectorDefinition(key);
    setSetupAnswers(buildDefaultAnswers(def));
  };

  const toggleSecondarySector = (key: string) => {
    if (key === primarySector) return;
    const isRemoving = secondarySectors.includes(key);
    audioService.playSecondaryToggle(!isRemoving);
    setSecondarySectors((prev) =>
      isRemoving ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const formatSectorCapabilities = (sec: SectorDefinition) => {
    const parts: string[] = [];
    if (sec.hasScale) parts.push('Terazi/PLU');
    if (sec.hasSerialImei) parts.push(isPhoneStoreSector(sec.key) ? 'IMEI/Seri' : 'Seri No');
    if (sec.hasExpiry) parts.push('SKT/Lot');
    if (sec.hasVariants) parts.push('Varyant');
    parts.push(`KDV %${sec.defaultVatRate}`);
    return parts.join(' · ');
  };

  const applyWizardConfiguration = async () => {
    setErrorMsg(null);
    setSubmitting(true);

    try {
      let createdUser: AuthUser | undefined;

      if (!getAuthToken()) {
        if (!requiresAdminSetup) {
          throw new Error('Devam etmek için önce kullanıcı adı, şifre ve lisans anahtarı ile giriş yapın.');
        }

        if (!adminUsername.trim() || adminPassword.trim().length < 6 || !tenantLicenseKey.trim()) {
          throw new Error('Kullanıcı adı, en az 6 karakter şifre ve geçerli lisans anahtarı girmelisiniz.');
        }

        if (useIsolatedTenantDb) {
          const tenantRes = await registerIsolatedTenant({
            businessName: businessName.trim() || 'TG POS İşletmem',
            primarySector,
            secondarySectors: hybridMode ? secondarySectors : [],
            hybridMode,
            theme: selectedTheme,
            taxNumber: taxNumber.trim() || undefined,
            phone: phone.trim() || undefined,
            address: address.trim() || undefined,
            setupAnswers,
            seedStarterCatalog: seedStarterCatalog,
            adminUsername: adminUsername.trim(),
            adminFullName: adminFullName.trim() || 'İşletme Yöneticisi',
            password: adminPassword,
            licenseKey: tenantLicenseKey.trim().toUpperCase(),
          });
          setAuthSession(tenantRes.token, tenantRes.user);
          audioService.playSetupComplete();
          setProvisionedTenantResult({
            tenantId: tenantRes.tenantId,
            licenseKey: tenantRes.licenseKey,
            profile: tenantRes.profile,
            user: tenantRes.user,
          });
          setSubmitting(false);
          return;
        }

        const setupRes = await apiJson<{ token: string; user: AuthUser }>('/api/auth/setup-admin', {
          method: 'POST',
          body: JSON.stringify({
            username: adminUsername.trim(),
            fullName: adminFullName.trim() || 'İşletme Yöneticisi',
            password: adminPassword,
            licenseKey: tenantLicenseKey.trim().toUpperCase(),
          }),
        });
        setAuthSession(setupRes.token, setupRes.user);
        createdUser = setupRes.user;
      } else if (useIsolatedTenantDb) {
        if (!adminUsername.trim() || adminPassword.trim().length < 6 || !tenantLicenseKey.trim()) {
          throw new Error('İzole veritabanı oluşturmak için kullanıcı adı, en az 6 karakter şifre ve lisans anahtarı gerekir.');
        }
        const tenantRes = await registerIsolatedTenant({
          businessName: businessName.trim() || 'TG POS İşletmem',
          primarySector,
          secondarySectors: hybridMode ? secondarySectors : [],
          hybridMode,
          theme: selectedTheme,
          taxNumber: taxNumber.trim() || undefined,
          phone: phone.trim() || undefined,
          address: address.trim() || undefined,
          setupAnswers,
          seedStarterCatalog: seedStarterCatalog,
          adminUsername: adminUsername.trim(),
          adminFullName: adminFullName.trim() || 'İşletme Yöneticisi',
          password: adminPassword,
          licenseKey: tenantLicenseKey.trim().toUpperCase(),
        });
        setAuthSession(tenantRes.token, tenantRes.user);
        audioService.playSetupComplete();
        setProvisionedTenantResult({
          tenantId: tenantRes.tenantId,
          licenseKey: tenantRes.licenseKey,
          profile: tenantRes.profile,
          user: tenantRes.user,
        });
        setSubmitting(false);
        return;
      }

      const updatedProfile = await apiJson<BusinessProfileState>('/api/business/profile', {
        method: 'PUT',
        body: JSON.stringify({
          businessName: businessName.trim() || 'TG POS İşletmem',
          taxNumber: taxNumber.trim(),
          phone: phone.trim(),
          address: address.trim(),
          primarySector,
          secondarySectors: hybridMode ? secondarySectors : [],
          hybridMode,
          theme: selectedTheme,
          isSetupComplete: true,
          setupAnswers,
          seedSectorStarterCatalog: seedStarterCatalog,
        }),
      });

      audioService.playSetupComplete();
      await onCompleted(updatedProfile, createdUser);
    } catch (err: any) {
      audioService.beepError();
      setErrorMsg(err?.message || 'Kurulum tamamlanamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    await applyWizardConfiguration();
  };

  const shellClass =
    effectiveMode === 'entrance'
      ? `${embedded ? 'h-full w-full' : 'h-screen w-screen'} bg-[#f1f5f9] flex flex-col overflow-hidden text-slate-900 select-none`
      : 'fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto';

  const containerClass =
    effectiveMode === 'entrance'
      ? 'flex-1 min-h-0 w-full flex flex-col overflow-hidden bg-[#f1f5f9]'
      : 'bg-[#f1f5f9] border border-slate-500 rounded-md shadow-2xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden text-slate-900';

  return (
    <div className={shellClass} data-testid="sector-onboarding-root" data-mode={effectiveMode}>
      <div className={containerClass}>
        {/* Top Structural Brand & Stepper Header */}
        <header className="bg-[#061854] text-white border-b border-slate-800 px-4 sm:px-6 py-3 flex items-center justify-between gap-4 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
              alt="TG Yazar Kasa POS"
              className="w-9 h-9 object-contain rounded-sm flex-shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-extrabold tracking-tight truncate">
                  {isReconfigure
                    ? 'Sektör ve İşletme Yeniden Yapılandırma'
                    : 'TG POS Giriş ve İşletme Kurulumu'}
                </h1>
                <span className="hidden md:inline text-[11px] font-semibold text-blue-200 tabular-nums">
                  · 22 Sektör Altyapısı
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate">
                {effectiveMode === 'entrance'
                  ? 'Başlamadan önce sektörünüzü ve işletme ihtiyaçlarınızı belirleyin; kasa ekranınız size özel hazırlansın.'
                  : 'Mevcut verileriniz korunarak yeni sektör kuralları uygulanır.'}
              </p>
            </div>
          </div>

          {/* Interactive 3-Step Indicator + Optional Login/Close */}
          <div className="flex items-center gap-3 flex-shrink-0">
            <nav aria-label="Kurulum Adımları" className="hidden md:flex items-center gap-1 text-xs font-bold">
              {[
                { num: 1 as const, label: '1. Sektör Seçimi' },
                { num: 2 as const, label: '2. İhtiyaç Soruları' },
                { num: 3 as const, label: '3. İşletme & Başlat' },
              ].map((s, idx) => (
                <React.Fragment key={s.num}>
                  <button
                    type="button"
                    onClick={() => {
                      if (s.num !== step) {
                        audioService.playStepAdvance(s.num > step);
                        setStep(s.num);
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                      step === s.num
                        ? 'bg-emerald-600 text-white'
                        : step > s.num
                        ? 'bg-white/15 text-emerald-200 hover:bg-white/20'
                        : 'text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {s.label}
                  </button>
                  {idx < 2 && <span className="text-slate-500">/</span>}
                </React.Fragment>
              ))}
            </nav>

            <button
              type="button"
              onClick={toggleSound}
              title={soundEnabled ? 'Sesli Geri Bildirimi Kapat' : 'Sesli Geri Bildirimi Aç'}
              data-testid="sound-toggle-btn"
              className={`px-2.5 py-1.5 rounded-sm border text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                soundEnabled
                  ? 'bg-emerald-700/80 hover:bg-emerald-600 border-emerald-400/50 text-white'
                  : 'bg-white/10 hover:bg-white/20 border-white/25 text-slate-300'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundEnabled ? 'Ses Açık' : 'Sessiz'}</span>
            </button>

            {!isReconfigure && !requiresAdminSetup && onOpenLogin && (
              <button
                type="button"
                onClick={() => {
                  audioService.playOptionClick();
                  onOpenLogin();
                }}
                className="px-3 py-1.5 rounded-sm bg-white/10 hover:bg-white/20 border border-white/25 text-xs font-bold text-white flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-emerald-300" />
                <span>Mevcut Mağaza Girişi</span>
              </button>
            )}

            {onClose && (
              <button
                type="button"
                onClick={() => {
                  audioService.playOptionClick();
                  onClose();
                }}
                className="p-1.5 rounded-sm hover:bg-white/20 text-white cursor-pointer"
                title="Kapat"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>

        {/* Main Entrance Viewport */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4">
          <div className="max-w-7xl mx-auto space-y-4">
            {isReconfigure && (
              <div className="p-3 rounded-sm bg-emerald-50 border border-emerald-400 text-emerald-950 text-xs font-semibold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 flex-shrink-0" />
                <span>
                  Sektör değişikliği sırasında mevcut ürünleriniz, müşteri carileriniz ve geçmiş satışlarınız silinmez; işlem öncesi otomatik veritabanı yedeği alınır.
                </span>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-sm bg-red-50 border border-red-400 text-red-900 text-xs font-bold flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 flex-shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* STEP 1: WELCOME + 22-SECTOR SELECTION + LIVE PREVIEW */}
            {step === 1 && (
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
                {/* Left 9 Columns: Question Bar + 22 Sectors Grid */}
                <div className="xl:col-span-9 space-y-3">
                  <div className="bg-white border border-slate-300 rounded-sm p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        Adım 1 / 3 · İşletme Alanı Tanımlama
                      </div>
                      <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                        Hangi sektörde faaliyet gösteriyorsunuz?
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Aşağıdaki 22 sektörden ana faaliyet alanınızı seçin. Birden fazla alanda satış yapıyorsanız Karma Sektör modunu açın.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <div className="relative w-48 sm:w-56">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={sectorQuery}
                          onChange={(e) => setSectorQuery(e.target.value)}
                          placeholder="Sektör ara (ör. Parfümeri)..."
                          className="w-full pl-8 pr-2.5 py-2 rounded-sm border border-slate-300 bg-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                      <label className="flex items-center gap-1.5 px-3 py-2 rounded-sm border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold cursor-pointer whitespace-nowrap">
                        <input
                          type="checkbox"
                          checked={hybridMode}
                          onChange={(e) => {
                            audioService.playOptionClick();
                            setHybridMode(e.target.checked);
                          }}
                          className="w-3.5 h-3.5 accent-emerald-700"
                        />
                        <Layers className="w-3.5 h-3.5 text-blue-700" />
                        <span>Karma Sektör</span>
                      </label>
                    </div>
                  </div>

                  {selectedDef.complianceNotice && (
                    <div className="p-3 rounded-sm bg-amber-50 border border-amber-500 text-amber-950 text-xs font-bold flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
                      <span>{selectedDef.complianceNotice}</span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {filteredSectors.map((sec, idx) => {
                      const IconComp = ICON_COMPONENTS[sec.iconName] || Store;
                      const isPrimary = primarySector === sec.key;
                      const isSecondary = hybridMode && secondarySectors.includes(sec.key);

                      return (
                        <div
                          key={sec.key}
                          role="button"
                          tabIndex={0}
                          data-sector-key={sec.key}
                          onClick={() => handleSelectPrimary(sec.key, idx)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSelectPrimary(sec.key, idx);
                            }
                          }}
                          className={`p-3 rounded-sm border text-left cursor-pointer transition-all active:scale-[0.985] flex flex-col justify-between gap-2 focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                            isPrimary
                              ? 'bg-emerald-50/70 border-emerald-700 ring-1 ring-emerald-700'
                              : isSecondary
                              ? 'bg-blue-50/70 border-blue-600'
                              : 'bg-white border-slate-300 hover:border-slate-500'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <div
                                className={`w-8 h-8 rounded-sm flex items-center justify-center flex-shrink-0 ${
                                  isPrimary
                                    ? 'bg-emerald-700 text-white'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                }`}
                              >
                                <IconComp className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-extrabold text-slate-900 truncate">
                                  <span className="font-mono text-[10px] text-slate-400 mr-1 tabular-nums">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  {sec.name}
                                </div>
                                <div className="text-[11px] text-slate-600 line-clamp-2 mt-0.5 leading-snug">
                                  {sec.shortDesc}
                                </div>
                              </div>
                            </div>

                            {isPrimary && (
                              <CheckCircle2 className="w-4 h-4 text-emerald-700 flex-shrink-0 mt-0.5" />
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200 text-[10px] text-slate-500 font-semibold">
                            <span className="truncate">{formatSectorCapabilities(sec)}</span>

                            {hybridMode && !isPrimary && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSecondarySector(sec.key);
                                }}
                                className={`px-2 py-0.5 rounded-sm font-bold whitespace-nowrap cursor-pointer ${
                                  isSecondary
                                    ? 'bg-blue-700 text-white'
                                    : 'bg-slate-200 text-slate-800 hover:bg-blue-100'
                                }`}
                              >
                                {isSecondary ? 'Ekli ✓' : '+ Ek Sektör'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {filteredSectors.length === 0 && (
                      <div className="col-span-full bg-white border border-slate-300 rounded-sm p-8 text-center text-xs font-semibold text-slate-500">
                        Aramanızla eşleşen sektör bulunamadı.
                      </div>
                    )}
                  </div>
                </div>

                {/* Right 3 Columns: Live Blueprint Preview */}
                <aside className="xl:col-span-3 bg-white border border-slate-300 rounded-sm p-4 space-y-3 xl:sticky xl:top-0">
                  <div className="border-b border-slate-200 pb-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Seçili Sektör Özeti
                    </div>
                    <div className="text-base font-extrabold text-slate-900 mt-0.5">
                      {selectedDef.name}
                    </div>
                    {hybridMode && secondarySectors.length > 0 && (
                      <div className="text-[11px] font-bold text-blue-700 mt-0.5">
                        + {secondarySectors.map((k) => getSectorDefinition(k).name).join(', ')}
                      </div>
                    )}
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="font-bold text-slate-700 mb-1">Kasa Kategorileri ({combinedCategories.length})</div>
                      <div className="text-[11px] text-slate-600 leading-relaxed">
                        {combinedCategories.join(' · ')}
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-2">
                      <div className="font-bold text-slate-700 mb-1">Ölçü Birimleri &amp; KDV</div>
                      <div className="text-[11px] text-slate-600">
                        Birimler: {selectedDef.allowedUnits.map((u) => UNIT_LABELS[u]).join(', ')}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                        Varsayılan KDV: %{selectedDef.defaultVatRate} · Hazır Ürün: {selectedDef.starterCatalog.length} adet
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-2">
                      <div className="font-bold text-slate-700 mb-1">Sektöre Özel Ürün Alanları</div>
                      <div className="text-[11px] text-slate-600 leading-relaxed">
                        {selectedDef.customFields.length > 0
                          ? selectedDef.customFields.map((f) => f.label).join(' · ')
                          : 'Standart Barkod, Marka, Raf ve Stok Takibi'}
                      </div>
                    </div>
                  </div>

                  <div className="pt-2 border-t border-slate-200 space-y-2">
                    <button
                      type="button"
                      disabled={submitting}
                      data-testid="wizard-quick-apply-sector-btn"
                      onClick={() => applyWizardConfiguration()}
                      className="w-full py-2.5 px-4 rounded-sm bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{submitting ? 'Uygulanıyor...' : `${selectedDef.name} Sektörünü Hemen Aç`}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        audioService.playStepAdvance(true);
                        setStep(2);
                      }}
                      className="w-full py-2 px-4 rounded-sm bg-[#061854] hover:bg-[#0b238c] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <span>İhtiyaç Sorularına Geç</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </aside>
              </div>
            )}

            {/* STEP 2: INTERACTIVE CUSTOMER QUESTIONS */}
            {step === 2 && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                <div className="lg:col-span-8 bg-white border border-slate-300 rounded-sm p-4 sm:p-5 space-y-4">
                  <div className="border-b border-slate-200 pb-3">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                      Adım 2 / 3 · İşletme İhtiyaç Analizi
                    </div>
                    <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
                      {selectedDef.name} — İşletmenize Özel Sorular
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Vereceğiniz yanıtlara göre kasa ekranı, stok formu, Smart Scraper ve donanım bağlantıları otomatik yapılandırılır.
                    </p>
                  </div>

                  {selectedDef.complianceNotice && (
                    <div className="p-3 rounded-sm bg-amber-50 border border-amber-400 text-amber-950 text-xs font-bold">
                      {selectedDef.complianceNotice}
                    </div>
                  )}

                  {/* Sector-Specific Questions */}
                  <div className="space-y-2.5">
                    {selectedDef.setupQuestions.map((q) => {
                      const val = setupAnswers[q.id] ?? q.defaultValue;
                      return (
                        <div
                          key={q.id}
                          className="p-3 rounded-sm bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                        >
                          <span className="text-xs font-bold text-slate-900">{q.question}</span>
                          {q.type === 'boolean' ? (
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  audioService.playOptionClick();
                                  setSetupAnswers({ ...setupAnswers, [q.id]: true });
                                }}
                                className={`px-3.5 py-1.5 rounded-sm text-xs font-extrabold border cursor-pointer whitespace-nowrap ${
                                  val === true
                                    ? 'bg-emerald-700 text-white border-emerald-900'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                }`}
                              >
                                Evet
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  audioService.playOptionClick();
                                  setSetupAnswers({ ...setupAnswers, [q.id]: false });
                                }}
                                className={`px-3.5 py-1.5 rounded-sm text-xs font-extrabold border cursor-pointer whitespace-nowrap ${
                                  val === false
                                    ? 'bg-slate-800 text-white border-slate-950'
                                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                                }`}
                              >
                                Hayır
                              </button>
                            </div>
                          ) : (
                            <select
                              value={String(val)}
                              onChange={(e) => {
                                audioService.playOptionClick();
                                setSetupAnswers({ ...setupAnswers, [q.id]: e.target.value });
                              }}
                              className="py-1.5 px-2.5 rounded-sm border border-slate-300 bg-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-600"
                            >
                              {(q.options || []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })}

                    {/* Core Platform Operations Questions */}
                    <div className="p-3 rounded-sm bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <span className="text-xs font-bold text-slate-900">
                        TG Smart Scraper ile sektörünüze özel ürün verisi ve görsellerini otomatik toplamak ister misiniz?
                      </span>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            audioService.playOptionClick();
                            setSetupAnswers({ ...setupAnswers, enableSmartScraper: true });
                          }}
                          className={`px-3.5 py-1.5 rounded-sm text-xs font-extrabold border cursor-pointer whitespace-nowrap ${
                            setupAnswers.enableSmartScraper !== false
                              ? 'bg-emerald-700 text-white border-emerald-900'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          Evet
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            audioService.playOptionClick();
                            setSetupAnswers({ ...setupAnswers, enableSmartScraper: false });
                          }}
                          className={`px-3.5 py-1.5 rounded-sm text-xs font-extrabold border cursor-pointer whitespace-nowrap ${
                            setupAnswers.enableSmartScraper === false
                              ? 'bg-slate-800 text-white border-slate-950'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          Hayır
                        </button>
                      </div>
                    </div>

                    <div className="p-3 rounded-sm bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <span className="text-xs font-bold text-slate-900">
                        Mağazanızda barkod terazisi veya termal yazıcı (RS-232 / USB / Ethernet) kullanılacak mı?
                      </span>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            audioService.playOptionClick();
                            setSetupAnswers({ ...setupAnswers, hasHardwareDevices: true });
                          }}
                          className={`px-3.5 py-1.5 rounded-sm text-xs font-extrabold border cursor-pointer whitespace-nowrap ${
                            setupAnswers.hasHardwareDevices === true
                              ? 'bg-emerald-700 text-white border-emerald-900'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          Evet
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            audioService.playOptionClick();
                            setSetupAnswers({ ...setupAnswers, hasHardwareDevices: false });
                          }}
                          className={`px-3.5 py-1.5 rounded-sm text-xs font-extrabold border cursor-pointer whitespace-nowrap ${
                            setupAnswers.hasHardwareDevices === false
                              ? 'bg-slate-800 text-white border-slate-950'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          Hayır
                        </button>
                      </div>
                    </div>

                    <div className="p-3 rounded-sm bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <span className="text-xs font-bold text-slate-900">
                        Tercih ettiğiniz kasa arayüzü görünümü hangisidir?
                      </span>
                      <select
                        value={selectedTheme}
                        onChange={(e) => {
                          audioService.playOptionClick();
                          setSelectedTheme(e.target.value as 'dark' | 'light' | 'navy');
                        }}
                        className="py-1.5 px-2.5 rounded-sm border border-slate-300 bg-white text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-600"
                      >
                        <option value="dark">Koyu (Endüstriyel POS)</option>
                        <option value="light">Açık (Ferah Mağaza)</option>
                        <option value="navy">Lacivert (Kurumsal)</option>
                      </select>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 p-3 rounded-sm bg-emerald-50 border border-emerald-400 text-xs font-bold text-emerald-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={seedStarterCatalog}
                      onChange={(e) => {
                        audioService.playOptionClick();
                        setSeedStarterCatalog(e.target.checked);
                      }}
                      className="w-4 h-4 accent-emerald-700 flex-shrink-0"
                    />
                    <span>
                      {selectedDef.name} sektörü için şeffaf görselli örnek ürün kataloğu ({selectedDef.starterCatalog.length} ürün) mevcut kataloğa güvenle eklensin.
                    </span>
                  </label>
                </div>

                {/* Step 2 Right Preview */}
                <aside className="lg:col-span-4 bg-white border border-slate-300 rounded-sm p-4 space-y-3">
                  <div className="border-b border-slate-200 pb-2.5">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Hazırlanacak Sistem Yapısı
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                      {selectedDef.name} POS Profili
                    </div>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div>
                      <div className="font-bold text-slate-700">Aktif Kasa Kategorileri</div>
                      <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                        {combinedCategories.join(' · ')}
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-2">
                      <div className="font-bold text-slate-700">Ürün Formu Özel Alanları</div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {selectedDef.customFields.length > 0
                          ? selectedDef.customFields.map((f) => f.label).join(' · ')
                          : 'Standart Barkod, Marka ve Fiyat'}
                      </div>
                    </div>

                    <div className="border-t border-slate-100 pt-2">
                      <div className="font-bold text-slate-700">Aktif Modüller</div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        Satış &amp; Kasa · Stok &amp; Barkod · Raporlama &amp; BI ·{' '}
                        {setupAnswers.enableSmartScraper !== false ? 'Smart Scraper AI · ' : ''}
                        {setupAnswers.hasHardwareDevices ? 'Donanım (Terazi/Yazıcı) · ' : ''}
                        21 İşletme Modülü
                      </div>
                    </div>
                  </div>
                </aside>
              </div>
            )}

            {/* STEP 3: BUSINESS PROFILE & INITIAL ADMIN ACCOUNT */}
            {step === 3 && (
              <form id="wizard-finish-form" onSubmit={handleFinish} className="space-y-4 max-w-4xl mx-auto">
                <div className="bg-white border border-slate-300 rounded-sm p-4 sm:p-5 space-y-3 text-xs">
                  <div className="flex items-center gap-2 border-b border-slate-200 pb-2.5">
                    <Building2 className="w-4 h-4 text-blue-700" />
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                        Adım 3 / 3 · Son Onay
                      </div>
                      <h2 className="text-sm sm:text-base font-extrabold text-slate-900">
                        İşletme Kimlik ve Fiş Bilgileri
                      </h2>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">İşletme / Mağaza Ünvanı *:</label>
                      <input
                        type="text"
                        required
                        value={businessName}
                        onChange={(e) => setBusinessName(e.target.value)}
                        className="w-full py-2 px-2.5 rounded-sm border border-slate-300 bg-white font-bold focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">VKN / TCKN:</label>
                      <input
                        type="text"
                        value={taxNumber}
                        onChange={(e) => setTaxNumber(e.target.value)}
                        placeholder="Opsiyonel"
                        className="w-full py-2 px-2.5 rounded-sm border border-slate-300 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Telefon:</label>
                      <input
                        type="text"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="0212 / 05XX"
                        className="w-full py-2 px-2.5 rounded-sm border border-slate-300 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Adres:</label>
                      <input
                        type="text"
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="İlçe / İl"
                        className="w-full py-2 px-2.5 rounded-sm border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>
                </div>

                {(requiresAdminSetup || !getAuthToken() || useIsolatedTenantDb) && (
                  <div className="bg-white border-2 border-[#061854] rounded-sm p-4 sm:p-5 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-200 pb-2.5">
                      <div className="flex items-center gap-2">
                        <UserPlus className="w-4 h-4 text-[#061854]" />
                        <div>
                          <h2 className="text-sm font-extrabold text-slate-900">
                            Yerel Bilgisayar Veritabanı &amp; Lisanslı Yönetici Erişimi
                          </h2>
                          <p className="text-[11px] text-slate-600">
                            İsterseniz mevcut lisanslı veritabanınızla devam edin, isterseniz yeni bir lisans anahtarıyla izole yerel kiracı DB oluşturun.
                          </p>
                        </div>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 p-3 rounded-sm bg-sky-50 border border-sky-300 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={useIsolatedTenantDb}
                        onChange={(e) => {
                          audioService.playOptionClick();
                          setUseIsolatedTenantDb(e.target.checked);
                        }}
                        className="w-4 h-4 mt-0.5 accent-blue-700 flex-shrink-0"
                      />
                      <div>
                        <div className="font-extrabold text-slate-900">
                          Yerel Bilgisayarda Fiziksel İzole Veritabanı Oluştur (ten_...)
                        </div>
                        <div className="text-[11px] text-slate-600 mt-0.5">
                          İşaretlendiğinde bu mağaza için yerel bilgisayarınızda tamamen ayrı bir SQLite veritabanı dosyası ve AES-256-GCM şifreleme tuzu üretilir; yeni işletme lisansı gerekir.
                        </div>
                      </div>
                    </label>

                    {(useIsolatedTenantDb || !getAuthToken()) && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Ad Soyad *:</label>
                          <input
                            type="text"
                            required
                            value={adminFullName}
                            onChange={(e) => setAdminFullName(e.target.value)}
                            className="w-full py-2 px-2.5 rounded-sm border border-slate-300 bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Kullanıcı Adı *:</label>
                          <input
                            type="text"
                            required
                            value={adminUsername}
                            onChange={(e) => setAdminUsername(e.target.value)}
                            className="w-full py-2 px-2.5 rounded-sm border border-slate-300 bg-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Yönetici Şifresi *:</label>
                          <input
                            type="password"
                            required
                            minLength={6}
                            value={adminPassword}
                            onChange={(e) => setAdminPassword(e.target.value)}
                            placeholder="En az 6 karakter"
                            className="w-full py-2 px-2.5 rounded-sm border border-slate-300 bg-[#fffcd6] font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Lisans Anahtarı *:</label>
                          <input
                            type="text"
                            required
                            value={tenantLicenseKey}
                            onChange={(e) => setTenantLicenseKey(e.target.value.toUpperCase())}
                            placeholder="TGPOS-XXXX-..."
                            className="w-full py-2 px-2.5 rounded-sm border border-amber-500 bg-amber-50 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {provisionedTenantResult && (
                  <div className="bg-emerald-50 border-2 border-emerald-700 rounded-sm p-4 space-y-3 text-xs">
                    <div className="flex items-center gap-2 font-black text-emerald-950 text-sm">
                      <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                      <span>İzole İşletme Veritabanı Hazırlandı</span>
                    </div>
                    <p className="text-emerald-900">
                      İşletmeniz başarıyla hazırlandı. Giriş yaparken işletme adınızı veya aşağıdaki işletme kodunu kullanabilirsiniz:
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="p-2.5 bg-white border border-emerald-300 rounded-sm">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">İşletme Kodu</div>
                        <div className="font-mono font-black text-sm text-slate-900 select-all">
                          {provisionedTenantResult.tenantId}
                        </div>
                      </div>
                      <div className="p-2.5 bg-white border border-emerald-300 rounded-sm">
                        <div className="text-[10px] font-bold text-slate-500 uppercase">Lisans Anahtarı</div>
                        <div className="font-mono font-black text-sm text-slate-900 select-all">
                          {provisionedTenantResult.licenseKey}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onCompleted(provisionedTenantResult.profile, provisionedTenantResult.user)
                      }
                      className="px-4 py-2 rounded-sm bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold cursor-pointer"
                    >
                      POS Satış Ekranına Geç
                    </button>
                  </div>
                )}
              </form>
            )}
          </div>
        </div>

        {/* Sticky Bottom Navigation Bar */}
        <footer className="bg-white border-t border-slate-300 px-4 sm:px-6 md:pr-56 py-3 flex items-center justify-between gap-3 flex-shrink-0">
          <div className="text-xs font-bold text-slate-700 truncate">
            Seçili Sektör:{' '}
            <span className="text-emerald-800 font-extrabold">
              {selectedDef.name}
              {hybridMode && secondarySectors.length > 0 ? ` (+${secondarySectors.length} Karma)` : ''}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            {step > 1 && (
              <button
                type="button"
                onClick={() => {
                  audioService.playStepAdvance(false);
                  setStep((s) => (s === 3 ? 2 : 1));
                }}
                className="px-3.5 py-2 rounded-sm border border-slate-300 bg-slate-100 hover:bg-slate-200 text-xs font-extrabold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Geri</span>
              </button>
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={() => {
                  audioService.playStepAdvance(true);
                  setStep((s) => (s === 1 ? 2 : 3));
                }}
                className="px-4 py-2 rounded-sm bg-[#061854] hover:bg-[#0b238c] text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span>Devam Et</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="submit"
                form="wizard-finish-form"
                disabled={submitting}
                className="px-5 py-2 rounded-sm bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-extrabold flex items-center gap-1.5 cursor-pointer shadow-sm whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{submitting ? 'Kaydediliyor...' : "Kurulumu Tamamla ve POS'a Geç"}</span>
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
};
