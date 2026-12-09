import React from 'react';
import { Cart } from '../../types/pos';
import { PauseCircle, Plus, ShoppingBag, Clock, X } from 'lucide-react';

interface HeldCartsBarProps {
  carts: Cart[];
  activeCartId: string;
  onSelectCart: (cartId: string) => void;
  onNewCart: () => void;
  onDeleteCart: (cartId: string) => void;
  onHoldCurrentCart: () => void;
}

export const HeldCartsBar: React.FC<HeldCartsBarProps> = ({
  carts,
  activeCartId,
  onSelectCart,
  onNewCart,
  onDeleteCart,
  onHoldCurrentCart,
}) => {
  return (
    <div className="flex items-center gap-2 overflow-x-auto pb-1.5 scrollbar-thin scrollbar-thumb-slate-700">
      <button
        type="button"
        onClick={onHoldCurrentCart}
        title="Mevcut Sepeti Beklemeye Al (F3)"
        className="flex-shrink-0 px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 text-xs font-semibold flex items-center gap-1.5 active:scale-95 transition-all"
      >
        <PauseCircle className="w-3.5 h-3.5" />
        <span>Beklet (F3)</span>
      </button>

      {/* Cart Tabs */}
      <div className="flex items-center gap-1.5 flex-1 overflow-x-auto">
        {carts.map((cart, idx) => {
          const isActive = cart.id === activeCartId;
          const itemCount = cart.items.length;
          const totalVal = cart.items.reduce((s, i) => s + i.total, 0);

          return (
            <div
              key={cart.id}
              className={`flex-shrink-0 flex items-center rounded-lg border text-xs transition-all ${
                isActive
                  ? 'bg-blue-600/25 border-blue-500/60 text-blue-200 shadow-sm'
                  : 'bg-slate-800/80 hover:bg-slate-800 border-slate-700 text-slate-300'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectCart(cart.id)}
                className="px-3 py-1.5 flex items-center gap-2 font-medium"
              >
                <ShoppingBag className={`w-3.5 h-3.5 ${isActive ? 'text-blue-400' : 'text-slate-400'}`} />
                <span>{cart.name || `Sepet #${idx + 1}`}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                    isActive ? 'bg-blue-500 text-white' : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {itemCount}
                </span>
                {totalVal > 0 && (
                  <span className="font-mono text-[11px] font-semibold text-emerald-400">
                    {totalVal.toFixed(2)} TL
                  </span>
                )}
                {cart.heldAt && (
                  <span className="text-[10px] text-amber-400 flex items-center gap-0.5">
                    <Clock className="w-2.5 h-2.5" />
                    Beklemede
                  </span>
                )}
              </button>

              {carts.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteCart(cart.id);
                  }}
                  title="Sepeti Kapat"
                  className="px-1.5 py-1 text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 rounded-r-lg transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* New Cart Button */}
      <button
        type="button"
        onClick={onNewCart}
        title="Yeni Boş Sepet Aç"
        className="flex-shrink-0 p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 active:scale-95 transition-all"
      >
        <Plus className="w-4 h-4" />
      </button>
    </div>
  );
};
