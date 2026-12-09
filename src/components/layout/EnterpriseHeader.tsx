import React, { useState, useEffect } from 'react';
import { ScaleState, ScaleConfig, AppTheme } from '../../types/pos';
import { hardwareManager } from '../../services/hardwareService';
import { audioService } from '../../services/audioService';
import {
  Scale,
  Cpu,
  Boxes,
  TrendingUp,
  ShoppingCart,
  Volume2,
  VolumeX,
  Sun,
  Moon,
  Maximize2,
  Sliders,
  User,
  MinusCircle,
  RefreshCw,
  Palette,
  Sparkles,
} from 'lucide-react';

interface EnterpriseHeaderProps {
  activeTab: 'pos' | 'hardware' | 'inventory' | 'reports';
  onSelectTab: (tab: 'pos' | 'hardware' | 'inventory' | 'reports') => void;
  theme: AppTheme;
  onChangeTheme: (theme: AppTheme) => void;
}

export const EnterpriseHeader: React.FC<EnterpriseHeaderProps> = ({
  activeTab,
  onSelectTab,
  theme,
  onChangeTheme,
}) => {
  const [scaleState, setScaleState] = useState<ScaleState>(hardwareManager.getState());
  const [scaleConfig, setScaleConfig] = useState<ScaleConfig>(hardwareManager.getConfig());
  const [audioEnabled, setAudioEnabled] = useState(audioService.enabled);
  const [timeStr, setTimeStr] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>('');
  const [showWeightSlider, setShowWeightSlider] = useState(false);

  useEffect(() => {
    const unsub = hardwareManager.subscribeScale((st) => {
      setScaleState({ ...st });
      setScaleConfig(hardwareManager.getConfig());
    });

    const updateClock = () => {
      const now = new Date();
      setTimeStr(
        now.toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
      setDateStr(
        now.toLocaleDateString('tr-TR', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        })
      );
    };

    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => {
      unsub();
      clearInterval(timer);
    };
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

  const handleToggleAudio = () => {
    const next = !audioEnabled;
    audioService.enabled = next;
    setAudioEnabled(next);
    if (next) audioService.beepBarcode();
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  // Glassmorphic header class
  const headerBgClass =
    theme === 'light'
      ? 'bg-white/80 backdrop-blur-xl border-b border-slate-200/80 shadow-[0_4px_20px_rgba(0,0,0,0.04)] text-slate-900'
      : theme === 'navy'
      ? 'bg-[#0a192f]/80 backdrop-blur-xl border-b border-blue-500/20 shadow-[0_4px_30px_rgba(2,6,23,0.6)] text-slate-100'
      : 'bg-slate-950/75 backdrop-blur-xl border-b border-white/[0.08] shadow-[0_8px_32px_0_rgba(0,0,0,0.5)] text-slate-100';

  return (
    <header className={`h-16 ${headerBgClass} px-3 md:px-4 flex items-center justify-between flex-shrink-0 select-none relative z-30 transition-all`}>
      {/* 1. Left: Industrial Logo & Cashier Info */}
      <div className="flex items-center gap-2.5 sm:gap-3 flex-shrink-0">
        <div
          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border transition-all ${
            theme === 'light'
              ? 'bg-white/80 border-slate-200 shadow-sm text-slate-900'
              : 'bg-slate-900/60 border-white/10 shadow-[inset_0_1px_1px_rgba(255,255,255,0.1)] text-white'
          }`}
        >
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-emerald-400 to-emerald-600 flex items-center justify-center text-slate-950 font-black shadow-lg shadow-emerald-500/30">
            <Scale className="w-5 h-5 stroke-[2.5]" />
          </div>
          <div>
            <div className="flex items-center gap-1.5 leading-none">
              <span className="font-black text-sm tracking-tight font-mono bg-gradient-to-r from-emerald-400 via-teal-200 to-white bg-clip-text text-transparent">
                META-POS
              </span>
              <span className="text-[9px] font-mono bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1 py-0.2 rounded font-bold shadow-sm">
                PRO 4.2
              </span>
            </div>
            <div
              className={`text-[10px] font-mono mt-0.5 hidden xs:block ${
                theme === 'light' ? 'text-slate-500' : 'text-slate-400'
              }`}
            >
              KASA-01 • MERKEZ
            </div>
          </div>
        </div>

        {/* Cashier Badge */}
        <div
          className={`hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-mono ${
            theme === 'light'
              ? 'bg-slate-100/70 border-slate-200 text-slate-800'
              : 'bg-slate-900/50 border-white/10 text-slate-200'
          }`}
        >
          <div className="w-6 h-6 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold">
            <User className="w-3.5 h-3.5" />
          </div>
          <div className="leading-tight">
            <div className="font-bold text-[11px]">#1 KASİYER CAN</div>
            <div className="text-[9px] text-emerald-400 font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              AKTİF
            </div>
          </div>
        </div>
      </div>

      {/* 2. Center: PROMINENT LIVE SCALE INDICATOR PANEL (Glassmorphism HUD) */}
      <div
        className={`flex items-center gap-2 sm:gap-2.5 rounded-2xl px-3 py-1.5 border transition-all ${
          theme === 'light'
            ? 'bg-slate-900 text-white border-slate-800 shadow-lg'
            : 'glass-hud text-white'
        }`}
      >
        {/* Digital LED Weight Readout */}
        <div className="flex items-center gap-2">
          <div className="flex flex-col items-start leading-none">
            <div className="flex items-center gap-1">
              <span className="text-[8px] sm:text-[9px] font-mono font-bold uppercase text-slate-400 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                CANLI TERAZİ
              </span>
              <span className="text-[8px] font-mono bg-purple-500/20 text-purple-300 px-1 rounded border border-purple-500/30">
                {scaleConfig.protocol}
              </span>
            </div>
            <div className="flex items-baseline gap-1 mt-0.5">
              <span className="text-xl sm:text-3xl font-black font-mono tracking-tight text-emerald-400 drop-shadow-[0_0_12px_rgba(52,211,153,0.6)]">
                {scaleState.weight.toFixed(3)}
              </span>
              <span className="text-xs font-black text-slate-400 font-mono">KG</span>
            </div>
          </div>

          {/* LED Stability & Zero Badges */}
          <div className="flex flex-col gap-1">
            <span
              className={`px-2 py-0.5 rounded-lg text-[9px] sm:text-[10px] font-mono font-bold flex items-center gap-1 transition-all ${
                scaleState.isStable
                  ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/60 shadow-[0_0_12px_rgba(16,185,129,0.35)]'
                  : 'bg-amber-500/25 text-amber-300 border border-amber-400/60 animate-pulse'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  scaleState.isStable ? 'bg-emerald-400' : 'bg-amber-400 animate-ping'
                }`}
              />
              {scaleState.isStable ? 'STABLE' : 'DYN'}
            </span>

            <div className="hidden xs:flex items-center gap-1 text-[8px] sm:text-[9px] font-mono">
              <span
                className={`px-1 rounded ${
                  scaleState.isZero
                    ? 'bg-slate-800 text-slate-300 border border-slate-700'
                    : 'text-slate-600'
                }`}
              >
                SIFIR
              </span>
              <span
                className={`px-1 rounded ${
                  scaleState.isTare
                    ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                    : 'text-slate-600'
                }`}
              >
                DARA
              </span>
            </div>
          </div>
        </div>

        {/* Tare & Zero Quick Action Buttons */}
        <div className="flex items-center gap-1 pl-1.5 sm:pl-2 border-l border-white/10">
          <button
            type="button"
            onClick={handleTare}
            title="Dara Al (F9)"
            className="px-2 py-1 rounded-lg bg-blue-600/20 hover:bg-blue-600/40 text-blue-300 border border-blue-500/40 text-[10px] sm:text-[11px] font-bold font-mono transition-all active:scale-95 cursor-pointer shadow-sm"
          >
            DARA
          </button>

          <button
            type="button"
            onClick={handleZero}
            title="Sıfırla (F8)"
            className="px-2 py-1 rounded-lg bg-amber-600/20 hover:bg-amber-600/40 text-amber-300 border border-amber-500/40 text-[10px] sm:text-[11px] font-bold font-mono transition-all active:scale-95 cursor-pointer shadow-sm"
          >
            SIFIR
          </button>
        </div>

        {/* Quick Simulated Weights & Interactive Slider Toggle (Desktop) */}
        <div className="hidden lg:flex items-center gap-1 pl-2 border-l border-white/10">
          {[0.5, 1.0, 1.45, 2.5].map((w) => (
            <button
              key={w}
              type="button"
              onClick={() => handleQuickWeight(w)}
              className={`px-1.5 py-1 rounded-lg text-[10px] font-mono border transition-all cursor-pointer ${
                Math.abs(scaleState.weight - w) < 0.01
                  ? 'bg-purple-600/40 text-purple-200 border-purple-400 font-bold shadow-[0_0_10px_rgba(168,85,247,0.3)]'
                  : 'bg-slate-900/60 text-slate-400 hover:text-slate-200 border-white/10'
              }`}
            >
              +{w.toFixed(2)}kg
            </button>
          ))}

          <button
            type="button"
            onClick={() => setShowWeightSlider(!showWeightSlider)}
            title="Ağırlık Ayar Sürgüsü"
            className={`p-1 rounded-lg text-[10px] font-mono border transition-all cursor-pointer ${
              showWeightSlider
                ? 'bg-emerald-500 text-slate-950 border-emerald-400 font-bold shadow-md shadow-emerald-500/30'
                : 'bg-slate-900/60 text-slate-400 hover:text-slate-200 border-white/10'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Floating Weight Slider Popover */}
        {showWeightSlider && (
          <div className="absolute top-16 left-1/2 -translate-x-1/2 glass-panel p-3.5 rounded-2xl border border-emerald-500/40 shadow-2xl z-50 flex items-center gap-3 w-80 animate-in fade-in slide-in-from-top-2">
            <span className="text-xs font-mono font-bold text-emerald-400">0 kg</span>
            <input
              type="range"
              min="0"
              max="15"
              step="0.05"
              value={scaleState.weight}
              onChange={(e) => handleQuickWeight(parseFloat(e.target.value))}
              className="flex-1 accent-emerald-500 h-2 bg-slate-800 rounded-lg cursor-pointer"
            />
            <span className="text-xs font-mono font-bold text-emerald-400 min-w-[55px] text-right">
              {scaleState.weight.toFixed(3)} kg
            </span>
          </div>
        )}
      </div>

      {/* 3. Right: Main Module Navigation Tabs & Utility Controls */}
      <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
        <nav
          className={`flex items-center gap-1 p-1 rounded-2xl border transition-all ${
            theme === 'light'
              ? 'bg-slate-200/60 border-slate-300/80 shadow-sm'
              : 'bg-slate-900/60 border-white/10 shadow-inner'
          }`}
        >
          <button
            type="button"
            onClick={() => onSelectTab('pos')}
            className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold font-mono flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'pos'
                ? 'bg-emerald-500 text-slate-950 font-black shadow-md shadow-emerald-500/30'
                : theme === 'light'
                ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/60'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden sm:inline">KASA</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('hardware')}
            className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold font-mono flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'hardware'
                ? 'bg-emerald-500 text-slate-950 font-black shadow-md shadow-emerald-500/30'
                : theme === 'light'
                ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/60'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Cpu className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden md:inline">DONANIM</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('inventory')}
            className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold font-mono flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'inventory'
                ? 'bg-emerald-500 text-slate-950 font-black shadow-md shadow-emerald-500/30'
                : theme === 'light'
                ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/60'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <Boxes className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden md:inline">STOK</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('reports')}
            className={`px-2.5 sm:px-3 py-1.5 rounded-xl text-xs font-bold font-mono flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'reports'
                ? 'bg-emerald-500 text-slate-950 font-black shadow-md shadow-emerald-500/30'
                : theme === 'light'
                ? 'text-slate-600 hover:text-slate-900 hover:bg-slate-300/60'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            <span className="hidden lg:inline">Z-RAPOR</span>
          </button>
        </nav>

        {/* Theme Selector */}
        <div
          className={`flex items-center gap-0.5 p-1 rounded-2xl border ${
            theme === 'light' ? 'bg-slate-200/60 border-slate-300/80' : 'bg-slate-900/60 border-white/10'
          }`}
        >
          <button
            type="button"
            onClick={() => onChangeTheme('dark')}
            title="Koyu Tema (Midnight)"
            className={`p-1.5 rounded-xl transition-all cursor-pointer ${
              theme === 'dark'
                ? 'bg-emerald-500 text-slate-950 font-bold shadow-md shadow-emerald-500/30'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeTheme('navy')}
            title="Lacivert Tema (Enterprise Navy)"
            className={`p-1.5 rounded-xl transition-all cursor-pointer ${
              theme === 'navy'
                ? 'bg-blue-500 text-white font-bold shadow-md shadow-blue-500/30'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeTheme('light')}
            title="Açık Tema (Market Light)"
            className={`p-1.5 rounded-xl transition-all cursor-pointer ${
              theme === 'light'
                ? 'bg-amber-400 text-slate-950 font-bold shadow-md shadow-amber-400/30'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Sound & Fullscreen Controls */}
        <div className="hidden sm:flex items-center gap-1">
          <button
            type="button"
            onClick={handleToggleAudio}
            title={audioEnabled ? 'Sesi Kapat' : 'Sesi Aç'}
            className={`p-2 rounded-xl border transition-all cursor-pointer ${
              audioEnabled
                ? 'bg-slate-900/60 text-emerald-400 border-white/10 hover:border-emerald-500/40'
                : 'bg-slate-900/60 text-slate-500 border-white/10 hover:text-slate-300'
            }`}
          >
            {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            title="Tam Ekran (F11)"
            className="p-2 rounded-xl bg-slate-900/60 text-slate-400 border border-white/10 hover:text-white hover:border-white/20 transition-all cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>
  );
};
