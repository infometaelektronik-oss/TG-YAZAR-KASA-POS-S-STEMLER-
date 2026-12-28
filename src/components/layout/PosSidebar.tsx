import React, { useMemo } from 'react';
import {
  Store,
  ShoppingBag,
  BadgePercent,
  TrendingUp,
  Barcode,
  Settings,
  X,
  Plus,
} from 'lucide-react';
import { getSectorTheme } from '../../shared/sectorThemes';

export type PosNavKey =
  | 'pos'
  | 'add_product'
  | 'product_list'
  | 'sales_report'
  | 'revenue_report'
  | 'z_report'
  | 'print_label'
  | 'smart_scraper'
  | 'business_ops'
  | 'settings';

interface PosSidebarProps {
  activeNav: PosNavKey;
  onSelectNav: (nav: PosNavKey) => void;
  onExitClick: () => void;
  menuOrder?: string[];
  hiddenMenus?: string[];
  sectorKey?: string;
}

export const PosSidebar: React.FC<PosSidebarProps> = ({
  activeNav,
  onSelectNav,
  onExitClick,
  menuOrder,
  hiddenMenus,
  sectorKey,
}) => {
  const sectorTheme = useMemo(() => getSectorTheme(sectorKey), [sectorKey]);

  const baseNavItems: {
    key: PosNavKey;
    label: string;
    renderIcon: (iconColor: string) => React.ReactNode;
  }[] = [
    {
      key: 'pos',
      label: 'Satış Ekranı',
      renderIcon: (iconColor) => (
        <Store className="w-6 h-6 stroke-[1.85]" style={{ color: iconColor }} />
      ),
    },
    {
      key: 'add_product',
      label: 'Ürün Ekle',
      renderIcon: (iconColor) => (
        <div className="relative flex items-center justify-center">
          <ShoppingBag className="w-6 h-6 stroke-[1.85]" style={{ color: iconColor }} />
          <span
            className="absolute -bottom-0.5 -right-1.5 w-3.5 h-3.5 rounded-full flex items-center justify-center border border-white/80 bg-slate-900/90 text-white"
          >
            <Plus className="w-2.5 h-2.5 stroke-[3]" />
          </span>
        </div>
      ),
    },
    {
      key: 'product_list',
      label: 'Ürün Listesi',
      renderIcon: (iconColor) => (
        <ShoppingBag className="w-6 h-6 stroke-[1.85]" style={{ color: iconColor }} />
      ),
    },
    {
      key: 'sales_report',
      label: 'Satış Raporu',
      renderIcon: (iconColor) => (
        <BadgePercent className="w-6 h-6 stroke-[1.85]" style={{ color: iconColor }} />
      ),
    },
    {
      key: 'revenue_report',
      label: 'Ciro Raporu',
      renderIcon: (iconColor) => (
        <TrendingUp className="w-6 h-6 stroke-[1.85]" style={{ color: iconColor }} />
      ),
    },
    {
      key: 'z_report',
      label: 'Z Raporu',
      renderIcon: (iconColor) => (
        <span
          className="text-lg font-black leading-none tracking-tighter border-2 rounded px-1.5 py-0.5"
          style={{ color: iconColor, borderColor: iconColor }}
        >
          Z
        </span>
      ),
    },
    {
      key: 'print_label',
      label: 'Etiket Yaz',
      renderIcon: (iconColor) => (
        <Barcode className="w-6 h-6 stroke-[1.85]" style={{ color: iconColor }} />
      ),
    },
    {
      key: 'settings',
      label: 'Ayarlar',
      renderIcon: (iconColor) => (
        <Settings className="w-6 h-6 stroke-[1.85]" style={{ color: iconColor }} />
      ),
    },
  ];

  const navItems = useMemo(() => {
    const hiddenSet = new Set(hiddenMenus || []);
    // Smart Scraper & AI Management live strictly inside Settings (never on main window rail)
    hiddenSet.add('smart_scraper');
    hiddenSet.add('business_ops');
    // Always protect core pos & settings visibility so operator is never locked out
    hiddenSet.delete('pos');
    hiddenSet.delete('settings');

    const visible = baseNavItems.filter((item) => !hiddenSet.has(item.key));
    if (!menuOrder || menuOrder.length === 0) return visible;

    const orderMap = new Map<string, number>();
    menuOrder.forEach((k, idx) => orderMap.set(k, idx));
    return [...visible].sort((a, b) => {
      const ia = orderMap.has(a.key) ? orderMap.get(a.key)! : 999;
      const ib = orderMap.has(b.key) ? orderMap.get(b.key)! : 999;
      return ia - ib;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOrder, hiddenMenus]);

  return (
    <>
      {/* Desktop / Tablet Landscape: Vertical Sector-Themed Glass Rail */}
      <aside
        style={{
          background: sectorTheme.railBg,
          borderColor: sectorTheme.railBorder,
        }}
        className="hidden md:flex flex-col justify-between w-[92px] lg:w-[100px] border-r flex-shrink-0 select-none z-20"
      >
        <div
          style={{
            backgroundColor: sectorTheme.railHeaderBg,
            borderColor: 'rgba(255,255,255,0.1)',
          }}
          className="py-2.5 px-1.5 border-b flex flex-col items-center justify-center gap-0.5 flex-shrink-0"
        >
          <img
            src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
            alt="TG POS"
            className="w-8 h-8 object-contain rounded-sm"
          />
          <span
            style={{ color: sectorTheme.railBrandText }}
            className="text-[9px] font-black tracking-wider leading-none"
          >
            TG POS
          </span>
        </div>

        <div className="flex flex-col flex-1 overflow-y-auto scrollbar-none p-1.5 gap-1.5">
          {navItems.map((item) => {
            const isActive = activeNav === item.key;
            const tone = sectorTheme.navGlass[item.key] || sectorTheme.navGlass.pos;
            const iconColor = isActive ? tone.activeIcon : tone.inactiveIcon;

            return (
              <button
                key={item.key}
                type="button"
                data-testid={`nav-btn-${item.key}`}
                onClick={() => onSelectNav(item.key)}
                style={{
                  background: isActive ? tone.activeBg : tone.inactiveBg,
                  borderColor: isActive ? tone.activeBorder : tone.inactiveBorder,
                  color: isActive ? tone.activeText : tone.inactiveText,
                  boxShadow: isActive
                    ? tone.activeShadow
                    : 'inset 0 1px 0 rgba(255,255,255,0.14)',
                }}
                className={`w-full py-2 px-1 rounded-lg border flex flex-col items-center justify-center gap-1 transition-all duration-150 cursor-pointer active:scale-[0.97] hover:brightness-115 ${
                  isActive ? 'font-extrabold' : 'font-semibold'
                }`}
              >
                <div className="h-6 flex items-center justify-center">
                  {item.renderIcon(iconColor)}
                </div>
                <span className="text-[10.5px] leading-tight text-center tracking-tight whitespace-nowrap">
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Bottom Exit / Lock Button */}
        <button
          type="button"
          onClick={onExitClick}
          title="Oturumu Kapat / Kasa Kilitle"
          className="mx-1 mb-1 py-2.5 rounded-lg border border-rose-500/40 bg-rose-950/50 hover:bg-rose-700/80 text-rose-200 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-5 h-5 stroke-[2.5]" />
        </button>
      </aside>

      {/* Mobile Portrait: Sector-Themed Colored Glass Strip */}
      <nav
        style={{
          background: sectorTheme.railBg,
          borderColor: sectorTheme.railBorder,
        }}
        className="md:hidden order-last w-full border-t flex items-center gap-1 p-1 overflow-x-auto scrollbar-none flex-shrink-0 z-30"
      >
        {navItems.map((item) => {
          const isActive = activeNav === item.key;
          const tone = sectorTheme.navGlass[item.key] || sectorTheme.navGlass.pos;
          const iconColor = isActive ? tone.activeIcon : tone.inactiveIcon;

          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelectNav(item.key)}
              style={{
                background: isActive ? tone.activeBg : tone.inactiveBg,
                borderColor: isActive ? tone.activeBorder : tone.inactiveBorder,
                color: isActive ? tone.activeText : tone.inactiveText,
                boxShadow: isActive ? tone.activeShadow : 'none',
              }}
              className={`min-w-[68px] flex-1 py-1.5 px-1 rounded-md border flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                isActive ? 'font-extrabold' : 'font-medium'
              }`}
            >
              <div className="scale-90">{item.renderIcon(iconColor)}</div>
              <span className="text-[10px] leading-tight whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={onExitClick}
          title="Kapat"
          className="min-w-[44px] py-2 px-2 rounded-md border border-rose-500/40 bg-rose-950/60 text-rose-200 hover:bg-rose-700 flex items-center justify-center cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </nav>
    </>
  );
};
