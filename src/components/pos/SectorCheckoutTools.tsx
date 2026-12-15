import React, { useState } from 'react';
import {
  UtensilsCrossed,
  Scale as ScaleIcon,
  Ruler,
  Wrench,
  Sparkles,
  ShieldAlert,
  Percent,
  Tag,
  Calculator,
  FileText,
  Gift,
  Check,
} from 'lucide-react';
import { Cart, CartItem } from '../../types/pos';
import { SectorTheme } from '../../shared/sectorThemes';
import { SectorUxProfile } from '../../shared/sectorUxProfiles';
import { audioService } from '../../services/audioService';

interface SectorCheckoutToolsProps {
  sectorKey: string;
  uxProfile: SectorUxProfile;
  sectorTheme: SectorTheme;
  carts: Cart[];
  activeCart: Cart;
  selectedItem: CartItem | null;
  effectiveWeightKg: number;
  isScaleStable: boolean;
  showNumpad: boolean;
  onToggleNumpad: () => void;
  onSelectOrCreateTableCart: (tableLabel: string) => void;
  onApplyWeightPreset: (kg: number) => void;
  onScaleTare: () => void;
  onScaleZero: () => void;
  onApplyPrepChip: (chipText: string) => void;
  onUpdateCartNote: (note: string) => void;
  onApplyCutQuantity: (qty: number, noteText: string) => void;
  onApplyCartDiscountPercent: (pct: number) => void;
  onQuickSearchChange: (q: string) => void;
  allowCampaignDiscounts?: boolean;
}

const HOSPITALITY_TABLES = ['Masa 1', 'Masa 2', 'Masa 3', 'Masa 4', 'Gel-Al', 'Paket'];

export const SectorCheckoutTools: React.FC<SectorCheckoutToolsProps> = ({
  sectorKey,
  uxProfile,
  sectorTheme,
  carts,
  activeCart,
  selectedItem,
  effectiveWeightKg,
  isScaleStable,
  showNumpad,
  onToggleNumpad,
  onSelectOrCreateTableCart,
  onApplyWeightPreset,
  onScaleTare,
  onScaleZero,
  onApplyPrepChip,
  onUpdateCartNote,
  onApplyCutQuantity,
  onApplyCartDiscountPercent,
  onQuickSearchChange,
  allowCampaignDiscounts = true,
}) => {
  // Hardware DIY m/m2 calculator state
  const [widthCm, setWidthCm] = useState('120');
  const [heightCm, setHeightCm] = useState('200');
  const [serviceMode, setServiceMode] = useState<'sale' | 'repair'>('sale');
  const [oemInput, setOemInput] = useState('');
  const [noteInputOpen, setNoteInputOpen] = useState(false);

  const arch = uxProfile.architecture;

  const renderPrepChipsRow = () => (
    <div className="flex items-center gap-1 overflow-x-auto scrollbar-none py-0.5">
      {uxProfile.prepChips.map((chip) => {
        const isActive = Boolean(
          (selectedItem?.notes && selectedItem.notes.includes(chip)) ||
            (activeCart.customerNote && activeCart.customerNote.includes(chip))
        );
        return (
          <button
            key={chip}
            type="button"
            onClick={() => {
              audioService.clickKey();
              onApplyPrepChip(chip);
            }}
            style={
              isActive
                ? { backgroundColor: sectorTheme.accentSolidBg, color: sectorTheme.accentSolidText }
                : undefined
            }
            className={`px-2 py-1 rounded-md text-[10px] font-bold whitespace-nowrap border cursor-pointer transition-all flex items-center gap-1 flex-shrink-0 ${
              isActive
                ? 'border-sky-400 shadow-sm'
                : 'bg-[#091c3d] hover:bg-[#0f2957] text-slate-200 border-[#184384]'
            }`}
          >
            {isActive && <Check className="w-2.5 h-2.5" />}
            <span>{chip}</span>
          </button>
        );
      })}
    </div>
  );

  // 1. HOSPITALITY COUNTER (food_beverage): Masa / Adisyon Switcher + Prep Modifiers
  if (arch === 'hospitality_counter') {
    return (
      <div
        data-testid="sector-checkout-tools-hospitality"
        style={{ backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }}
        className="border rounded-md p-1.5 space-y-1.5 flex-shrink-0 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-100 truncate">
            <UtensilsCrossed className="w-3.5 h-3.5 flex-shrink-0 text-amber-400" />
            <span className="truncate">{uxProfile.checkoutTitle}</span>
          </div>
          <button
            type="button"
            onClick={onToggleNumpad}
            className="px-2 py-0.5 rounded-md bg-[#0a1e42] hover:bg-[#102c61] border border-[#1a4991] text-[10px] font-bold text-slate-100 inline-flex items-center gap-1 cursor-pointer flex-shrink-0"
          >
            <Calculator className="w-3 h-3 text-sky-400" />
            <span>{showNumpad ? 'Tuşları Gizle' : 'Tuş Takımı'}</span>
          </button>
        </div>

        {/* Table / Takeout Order Tabs */}
        <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
          {HOSPITALITY_TABLES.map((tbl) => {
            const matchCart = carts.find((c) => c.name === tbl);
            const isCurrent = activeCart.name === tbl;
            const itemCount = matchCart?.items.length || 0;
            return (
              <button
                key={tbl}
                type="button"
                onClick={() => {
                  audioService.clickKey();
                  onSelectOrCreateTableCart(tbl);
                }}
                style={
                  isCurrent
                    ? { backgroundColor: sectorTheme.accentSolidBg, color: sectorTheme.accentSolidText }
                    : undefined
                }
                className={`px-1.5 py-1 rounded-md border text-[10px] font-extrabold cursor-pointer transition-all flex items-center justify-between gap-1 ${
                  isCurrent
                    ? 'border-sky-400 shadow-sm'
                    : itemCount > 0
                    ? 'bg-amber-950/60 border-amber-500/60 text-amber-200'
                    : 'bg-[#091b3a] hover:bg-[#0e2752] border-[#184182] text-slate-200'
                }`}
              >
                <span className="truncate">{tbl}</span>
                {itemCount > 0 && (
                  <span className="px-1 rounded-sm bg-black/35 text-[9px] tabular-nums">{itemCount}</span>
                )}
              </button>
            );
          })}
        </div>

        {renderPrepChipsRow()}
      </div>
    );
  }

  // 2. FRESH SCALE COUNTER (butcher, deli, greengrocer, pet_shop): Live LED Scale + Presets + Prep
  if (arch === 'fresh_scale_counter') {
    const presets = uxProfile.weightPresetsKg || [0.25, 0.5, 1, 2];
    return (
      <div
        data-testid="sector-checkout-tools-scale"
        style={{ backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }}
        className="border rounded-md p-1.5 space-y-1.5 flex-shrink-0 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-100 truncate">
            <ScaleIcon className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
            <span className="truncate">{uxProfile.checkoutTitle}</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onScaleTare}
              className="px-2 py-0.5 rounded-md bg-[#0a1e42] hover:bg-[#112d61] border border-[#1a4991] text-slate-100 text-[10px] font-bold cursor-pointer"
            >
              DARA
            </button>
            <button
              type="button"
              onClick={onScaleZero}
              className="px-2 py-0.5 rounded-md bg-[#0a1e42] hover:bg-[#112d61] border border-[#1a4991] text-slate-100 text-[10px] font-bold cursor-pointer"
            >
              SIFIR
            </button>
            <button
              type="button"
              onClick={onToggleNumpad}
              className="px-2 py-0.5 rounded-md bg-[#0a1e42] hover:bg-[#112d61] border border-[#1a4991] text-[10px] font-bold text-sky-200 cursor-pointer"
            >
              {showNumpad ? 'Tuş Gizle' : 'Tuşlar'}
            </button>
          </div>
        </div>

        {/* High-Visibility Digital Scale & 1-Tap Gramaj Presets */}
        <div className="flex items-stretch gap-1">
          <div className="bg-[#031814] border border-emerald-500/45 rounded-md px-2.5 py-1 flex items-center gap-2 min-w-[118px]">
            <span
              className={`w-2 h-2 rounded-full flex-shrink-0 ${
                isScaleStable ? 'bg-emerald-400' : 'bg-amber-400'
              }`}
              title={isScaleStable ? 'Terazi Sabit' : 'Tartım Okunuyor'}
            />
            <span className="text-[#22c55e] font-mono font-black text-base sm:text-lg tabular-nums leading-none">
              {effectiveWeightKg.toFixed(3).replace('.', ',')} kg
            </span>
          </div>
          <div className="flex-1 flex items-center gap-1 overflow-x-auto scrollbar-none">
            {presets.map((kg) => {
              const label = kg < 1 ? `${Math.round(kg * 1000)}g` : `${kg}kg`;
              const isSelected = Math.abs(effectiveWeightKg - kg) < 0.001;
              return (
                <button
                  key={kg}
                  type="button"
                  onClick={() => {
                    audioService.clickKey();
                    onApplyWeightPreset(kg);
                  }}
                  style={
                    isSelected
                      ? { backgroundColor: sectorTheme.accentSolidBg, color: sectorTheme.accentSolidText }
                      : undefined
                  }
                  className={`flex-1 min-w-[44px] py-1.5 px-1.5 rounded-md border text-[11px] font-extrabold tabular-nums cursor-pointer transition-all ${
                    isSelected
                      ? 'border-sky-400 shadow-sm'
                      : 'bg-[#091b3a] hover:bg-[#0e2752] border-[#184182] text-slate-100'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {renderPrepChipsRow()}
      </div>
    );
  }

  // 3. BOUTIQUE SHOWCASE (perfumery, cosmetics, clothing, shoes_bags, home_living, glassware, furniture, sports_outdoor, gifts)
  if (arch === 'boutique_showcase') {
    const isLuxury = uxProfile.key === 'perfumery' || uxProfile.key === 'gifts';
    return (
      <div
        data-testid="sector-checkout-tools-boutique"
        style={{ backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }}
        className="border rounded-md p-2 space-y-1.5 flex-shrink-0 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            {uxProfile.key === 'gifts' ? (
              <Gift className="w-3.5 h-3.5 flex-shrink-0 text-rose-400" />
            ) : (
              <Sparkles className="w-3.5 h-3.5 flex-shrink-0 text-sky-400" />
            )}
            <span
              className={`font-extrabold text-slate-100 truncate ${
                isLuxury ? 'font-serif-luxury text-xs sm:text-sm' : 'text-[11px] sm:text-xs'
              }`}
            >
              {uxProfile.checkoutTitle}
            </span>
          </div>

          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => setNoteInputOpen((p) => !p)}
              className="px-2 py-0.5 rounded-md bg-[#0a1e42] hover:bg-[#112d61] border border-[#1a4991] text-[10px] font-bold text-slate-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <FileText className="w-3 h-3 text-sky-400" />
              <span>{sectorKey === 'furniture' ? 'Teslimat / Kapora' : 'Sipariş Notu'}</span>
            </button>
            <button
              type="button"
              onClick={onToggleNumpad}
              className="px-2 py-0.5 rounded-md bg-[#0a1e42] hover:bg-[#112d61] border border-[#1a4991] text-[10px] font-bold text-slate-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <Calculator className="w-3 h-3 text-emerald-400" />
              <span>{showNumpad ? 'Hesabı Gizle' : 'Tuş Takımı'}</span>
            </button>
          </div>
        </div>

        {(noteInputOpen || activeCart.customerNote) && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={activeCart.customerNote || ''}
              onChange={(e) => onUpdateCartNote(e.target.value)}
              placeholder={
                sectorKey === 'furniture'
                  ? 'Teslimat tarihi, kapora tutarı veya montaj adresi...'
                  : sectorKey === 'gifts'
                  ? 'Hediye kartı mesajı ve özel paket notu...'
                  : 'Müşteri tercihi, hediye notu veya tadilat bilgisi...'
              }
              className="flex-1 min-w-0 px-2.5 py-1 text-[11px] rounded-md border border-[#1a4991] bg-[#040e21] text-slate-100 placeholder-slate-400 focus:outline-none focus:border-sky-400"
            />
          </div>
        )}

        {renderPrepChipsRow()}
      </div>
    );
  }

  // 4. TECHNICAL SERVICE DESK (electronics, phone_computer, hardware_diy, automotive, pharmacy_otc)
  if (arch === 'technical_service_desk') {
    const areaM2 = ((parseFloat(widthCm) || 0) * (parseFloat(heightCm) || 0)) / 10000;
    const imeiItemCount = activeCart.items.filter((i) => Boolean(i.serialOrImei)).length;

    return (
      <div
        data-testid="sector-checkout-tools-technical"
        style={{ backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }}
        className="border rounded-md p-1.5 space-y-1.5 flex-shrink-0 shadow-xs"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-100 truncate">
            <Wrench className="w-3.5 h-3.5 flex-shrink-0 text-sky-400" />
            <span className="truncate">{uxProfile.checkoutTitle}</span>
          </div>

          {sectorKey === 'phone_computer' && (
            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                type="button"
                onClick={() => setServiceMode('sale')}
                style={
                  serviceMode === 'sale'
                    ? { backgroundColor: sectorTheme.accentSolidBg, color: sectorTheme.accentSolidText }
                    : undefined
                }
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                  serviceMode === 'sale'
                    ? 'border-sky-400'
                    : 'bg-[#091b3a] border-[#184182] text-slate-200'
                }`}
              >
                Cihaz Satışı
              </button>
              <button
                type="button"
                onClick={() => {
                  setServiceMode('repair');
                  onUpdateCartNote(activeCart.customerNote || 'Teknik Servis İş Emri: ');
                }}
                style={
                  serviceMode === 'repair'
                    ? { backgroundColor: sectorTheme.accentSolidBg, color: sectorTheme.accentSolidText }
                    : undefined
                }
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold border cursor-pointer ${
                  serviceMode === 'repair'
                    ? 'border-sky-400'
                    : 'bg-[#091b3a] border-[#184182] text-slate-200'
                }`}
              >
                Servis İş Emri
              </button>
            </div>
          )}

          {(sectorKey === 'electronics' || sectorKey === 'phone_computer') && imeiItemCount > 0 && (
            <span className="text-[10px] font-mono font-bold text-emerald-300 bg-[#031814] border border-emerald-500/45 px-1.5 py-0.5 rounded-md">
              {imeiItemCount} {sectorKey === 'phone_computer' ? 'IMEI/SN Bağlı' : 'Seri No Bağlı'}
            </span>
          )}
        </div>

        {/* Hardware DIY: Live En x Boy -> m² Cut Calculator */}
        {sectorKey === 'hardware_diy' && (
          <div className="flex flex-wrap items-center gap-1.5 bg-[#040f24] border border-amber-500/45 rounded-md p-1.5 text-[11px]">
            <Ruler className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
            <span className="font-extrabold text-amber-200">m² Kesim:</span>
            <input
              type="number"
              value={widthCm}
              onChange={(e) => setWidthCm(e.target.value)}
              className="w-14 px-1.5 py-0.5 border border-[#1a4991] rounded-sm bg-[#071530] text-slate-100 font-mono font-bold text-center"
              title="En (cm)"
            />
            <span className="font-bold text-slate-400">×</span>
            <input
              type="number"
              value={heightCm}
              onChange={(e) => setHeightCm(e.target.value)}
              className="w-14 px-1.5 py-0.5 border border-[#1a4991] rounded-sm bg-[#071530] text-slate-100 font-mono font-bold text-center"
              title="Boy (cm)"
            />
            <span className="font-mono font-black text-emerald-400 tabular-nums">
              = {areaM2.toFixed(2).replace('.', ',')} m²
            </span>
            <button
              type="button"
              onClick={() => {
                if (areaM2 > 0) {
                  audioService.clickKey();
                  onApplyCutQuantity(
                    Number(areaM2.toFixed(2)),
                    `${widthCm}×${heightCm} cm (${areaM2.toFixed(2).replace('.', ',')} m²)`
                  );
                }
              }}
              className="ml-auto px-2 py-0.5 rounded-sm bg-amber-600 hover:bg-amber-500 text-white font-extrabold text-[10px] cursor-pointer"
            >
              Ölçüyü Uygula
            </button>
          </div>
        )}

        {/* Phone/Computer Repair Note */}
        {sectorKey === 'phone_computer' && serviceMode === 'repair' && (
          <input
            type="text"
            value={activeCart.customerNote || ''}
            onChange={(e) => onUpdateCartNote(e.target.value)}
            placeholder="Cihaz arızası, pil yüzdesi, ekran/kasa teslim notu yazın..."
            className="w-full px-2.5 py-1 text-[11px] rounded-md border border-[#1a4991] bg-[#040e21] text-slate-100 placeholder-slate-400 font-medium focus:outline-none focus:border-sky-400"
          />
        )}

        {/* Automotive: OEM / Vehicle Lookup Input */}
        {sectorKey === 'automotive' && (
          <div className="flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" />
            <input
              type="text"
              value={oemInput}
              onChange={(e) => {
                setOemInput(e.target.value);
                onQuickSearchChange(e.target.value);
              }}
              placeholder="OEM parça kodu veya uyumlu araç modeli ile filtrele..."
              className="flex-1 min-w-0 px-2.5 py-1 text-[11px] rounded-md border border-[#1a4991] bg-[#040e21] font-mono text-slate-100 placeholder-slate-400 focus:outline-none focus:border-sky-400"
            />
          </div>
        )}

        {/* Pharmacy OTC Compliance Scope Notice */}
        {sectorKey === 'pharmacy_otc' && (
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#031814] border border-emerald-500/45 text-[10px] font-bold text-emerald-200">
            <ShieldAlert className="w-3.5 h-3.5 text-emerald-400 flex-shrink-0" />
            <span>
              Reçetesiz OTC, dermokozmetik &amp; lot/SKT satışı (İTS / Medula reçete işlemi içermez)
            </span>
          </div>
        )}

        {renderPrepChipsRow()}
      </div>
    );
  }

  // 5. CLASSIC REGISTER (market, stationery, other_retail)
  return (
    <div
      data-testid="sector-checkout-tools-classic"
      style={{ backgroundColor: sectorTheme.cardBg, borderColor: sectorTheme.cardBorder }}
      className="border rounded-md px-2 py-1 flex items-center justify-between gap-2 flex-shrink-0"
    >
      <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none flex-1 min-w-0">
        {allowCampaignDiscounts && sectorKey === 'stationery' && (
          <div className="flex items-center gap-1 flex-shrink-0 pr-1 border-r border-[#163c78]">
            <Percent className="w-3 h-3 text-sky-400" />
            {[5, 10, 15, 0].map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => {
                  audioService.clickKey();
                  onApplyCartDiscountPercent(pct);
                }}
                className="px-1.5 py-0.5 rounded-sm bg-[#091c3d] hover:bg-[#0f2b5c] border border-[#184384] text-[10px] font-extrabold text-sky-200 cursor-pointer"
              >
                {pct === 0 ? 'İnd. Sıfırla' : `%${pct}`}
              </button>
            ))}
          </div>
        )}
        {renderPrepChipsRow()}
      </div>
    </div>
  );
};
