import React, { useEffect, useState } from 'react';
import { ScaleState } from '../../types/pos';
import { hardwareManager } from '../../services/hardwareService';
import { Scale, RefreshCw, MinusCircle, Activity, Radio } from 'lucide-react';

interface ScaleWidgetProps {
  onWeightSelect?: (weight: number) => void;
  compact?: boolean;
}

export const ScaleWidget: React.FC<ScaleWidgetProps> = ({ compact = false }) => {
  const [scaleState, setScaleState] = useState<ScaleState>(hardwareManager.getState());
  const config = hardwareManager.getConfig();

  useEffect(() => {
    const unsubscribe = hardwareManager.subscribeScale((state) => {
      setScaleState({ ...state });
    });
    return unsubscribe;
  }, []);

  const handleTare = () => {
    hardwareManager.setTare();
  };

  const handleZero = () => {
    hardwareManager.clearZero();
  };

  const handleQuickWeight = (kg: number) => {
    hardwareManager.setSimulatedWeight(kg, true);
  };

  return (
    <div
      className={`rounded-xl border transition-all ${
        scaleState.isStable
          ? 'bg-slate-900/90 border-emerald-500/30 shadow-[0_0_15px_rgba(16,185,129,0.08)]'
          : 'bg-slate-900/90 border-amber-500/40 shadow-[0_0_15px_rgba(245,158,11,0.1)]'
      } p-3 text-slate-100`}
    >
      <div className="flex items-center justify-between gap-2 mb-2">
        <div className="flex items-center gap-2">
          <div
            className={`p-1.5 rounded-lg ${
              scaleState.isStable ? 'bg-emerald-500/20 text-emerald-400' : 'bg-amber-500/20 text-amber-400 animate-pulse'
            }`}
          >
            <Scale className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                CANLI TERAZİ ({config.protocol})
              </span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded font-mono font-medium ${
                  config.mode === 'real_serial'
                    ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                    : 'bg-purple-500/20 text-purple-300 border border-purple-500/30'
                }`}
              >
                {config.mode === 'real_serial' ? 'RS-232 / USB' : 'SİMÜLATÖR'}
              </span>
            </div>
          </div>
        </div>

        {/* Status badges */}
        <div className="flex items-center gap-1.5 text-[11px] font-mono">
          <span
            className={`px-2 py-0.5 rounded font-semibold flex items-center gap-1 transition-colors ${
              scaleState.isStable
                ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
                : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                scaleState.isStable ? 'bg-emerald-400' : 'bg-amber-400 animate-ping'
              }`}
            />
            {scaleState.isStable ? 'KARARLI' : 'HAREKETLİ'}
          </span>

          {scaleState.isZero && (
            <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              SIFIR
            </span>
          )}

          {scaleState.isTare && (
            <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 border border-blue-500/40">
              DARA
            </span>
          )}
        </div>
      </div>

      {/* Digital Weight Gauge */}
      <div className="flex items-baseline justify-between bg-black/60 rounded-lg p-2.5 border border-slate-800">
        <div className="flex items-baseline gap-1">
          <span className="text-3xl font-extrabold font-mono tracking-tight text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.3)]">
            {scaleState.weight.toFixed(3)}
          </span>
          <span className="text-sm font-bold text-slate-400 font-mono">KG</span>
        </div>

        {/* Hardware Tare / Zero controls */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleTare}
            title="Dara Al (F9)"
            className="px-2.5 py-1 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md border border-slate-700 active:scale-95 transition-all flex items-center gap-1"
          >
            <MinusCircle className="w-3 h-3 text-blue-400" />
            <span>DARA (F9)</span>
          </button>
          <button
            type="button"
            onClick={handleZero}
            title="Sıfırla (F8)"
            className="px-2.5 py-1 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md border border-slate-700 active:scale-95 transition-all flex items-center gap-1"
          >
            <RefreshCw className="w-3 h-3 text-amber-400" />
            <span>SIFIRLA (F8)</span>
          </button>
        </div>
      </div>

      {/* Simulator Quick Weight Test Controls */}
      {!compact && config.mode === 'simulator' && (
        <div className="mt-2 pt-2 border-t border-slate-800/80 flex items-center justify-between gap-1 text-xs text-slate-400">
          <span className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
            <Radio className="w-3 h-3 text-purple-400" /> Hızlı Ağırlık Test:
          </span>
          <div className="flex items-center gap-1">
            {[0.5, 1.0, 1.45, 2.25].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => handleQuickWeight(w)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono border transition-all ${
                  Math.abs(scaleState.weight - w) < 0.01
                    ? 'bg-purple-600/30 text-purple-300 border-purple-500/50'
                    : 'bg-slate-800/60 hover:bg-slate-800 text-slate-300 border-slate-700'
                }`}
              >
                {w.toFixed(2)} kg
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
