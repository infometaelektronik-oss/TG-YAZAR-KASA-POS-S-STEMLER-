import React, { useState, useEffect } from 'react';
import { ScaleState } from '../../types/pos';
import { hardwareManager } from '../../services/hardwareService';
import { audioService } from '../../services/audioService';
import { storageService } from '../../services/storageService';
import {
  ShoppingCart,
  Scale,
  Boxes,
  TrendingUp,
  Volume2,
  VolumeX,
  Sun,
  Moon,
  Clock,
  User,
  ShieldCheck,
} from 'lucide-react';

interface NavbarProps {
  activeTab: 'pos' | 'hardware' | 'inventory' | 'reports';
  onSelectTab: (tab: 'pos' | 'hardware' | 'inventory' | 'reports') => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  onSelectTab,
  theme,
  onToggleTheme,
}) => {
  const [scaleState, setScaleState] = useState<ScaleState>(hardwareManager.getState());
  const [audioEnabled, setAudioEnabled] = useState(audioService.enabled);
  const [timeStr, setTimeStr] = useState<string>('');

  useEffect(() => {
    const unsub = hardwareManager.subscribeScale((st) => setScaleState({ ...st }));
    const timer = setInterval(() => {
      setTimeStr(
        new Date().toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    }, 1000);
    setTimeStr(new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));

    return () => {
      unsub();
      clearInterval(timer);
    };
  }, []);

  const handleToggleAudio = () => {
    const next = !audioEnabled;
    audioService.enabled = next;
    setAudioEnabled(next);
    if (next) audioService.beepBarcode();
  };

  return (
    <header className="bg-slate-950 border-b border-slate-800 px-4 py-2 flex items-center justify-between text-slate-100 flex-shrink-0 select-none shadow-md">
      {/* Brand & Tabs */}
      <div className="flex items-center gap-6">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-400 flex items-center justify-center text-slate-950 font-black shadow-lg shadow-emerald-500/20">
            <Scale className="w-5 h-5" />
          </div>
          <div>
            <div className="font-extrabold text-sm tracking-tight text-slate-100 flex items-center gap-1.5">
              <span>MEGA MARKET</span>
              <span className="text-[10px] font-mono bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-1 rounded font-bold">
                PRO POS
              </span>
            </div>
            <div className="text-[10px] text-slate-400 font-medium">Hızlı Kasa & Terazi Sistemi</div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <nav className="flex items-center gap-1 bg-slate-900/90 p-1 rounded-xl border border-slate-800/80">
          <button
            type="button"
            onClick={() => onSelectTab('pos')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'pos'
                ? 'bg-emerald-600 text-slate-950 shadow-md shadow-emerald-600/20'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <ShoppingCart className="w-4 h-4" />
            <span>Hızlı Kasa (F1-F4)</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('hardware')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'hardware'
                ? 'bg-emerald-600 text-slate-950 shadow-md shadow-emerald-600/20'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Scale className="w-4 h-4" />
            <span>Terazi & Donanım</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('inventory')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'inventory'
                ? 'bg-emerald-600 text-slate-950 shadow-md shadow-emerald-600/20'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <Boxes className="w-4 h-4" />
            <span>Stok & Ürünler</span>
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('reports')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
              activeTab === 'reports'
                ? 'bg-emerald-600 text-slate-950 shadow-md shadow-emerald-600/20'
                : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            <TrendingUp className="w-4 h-4" />
            <span>Z-Raporu & Analiz</span>
          </button>
        </nav>
      </div>

      {/* Right Controls: Scale Pill, Audio, Clock, Cashier */}
      <div className="flex items-center gap-3">
        {/* Quick Scale Pill */}
        <div
          onClick={() => onSelectTab('hardware')}
          title="Terazi Durumu - Tıklayarak ayarlara gidin"
          className="cursor-pointer hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 transition-colors"
        >
          <span
            className={`w-2 h-2 rounded-full ${
              scaleState.isStable ? 'bg-emerald-400' : 'bg-amber-400 animate-ping'
            }`}
          />
          <span className="font-mono text-xs font-bold text-emerald-400">
            {scaleState.weight.toFixed(3)} kg
          </span>
          <span className="text-[10px] text-slate-400 font-semibold uppercase">
            {scaleState.isStable ? 'KARARLI' : 'HAREKETLİ'}
          </span>
        </div>

        {/* Sound toggle */}
        <button
          type="button"
          onClick={handleToggleAudio}
          title={audioEnabled ? 'Ses Açık (Barkod / Kasa sinyali)' : 'Ses Kapalı'}
          className={`p-1.5 rounded-lg transition-colors border ${
            audioEnabled
              ? 'bg-slate-900 border-slate-800 text-emerald-400 hover:bg-slate-850'
              : 'bg-slate-900 border-slate-800 text-slate-500'
          }`}
        >
          {audioEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
        </button>

        {/* Theme toggle */}
        <button
          type="button"
          onClick={onToggleTheme}
          title={theme === 'dark' ? 'Aydınlık Moda Geç' : 'Karanlık Moda Geç'}
          className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {/* Clock & Cashier */}
        <div className="hidden md:flex items-center gap-2 pl-2 border-l border-slate-800 text-xs">
          <div className="flex items-center gap-1 font-mono text-slate-300">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>{timeStr}</span>
          </div>

          <div className="flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-900 text-slate-300 border border-slate-800 font-semibold text-[11px]">
            <User className="w-3 h-3 text-emerald-400" />
            <span>Kasiyer #1</span>
          </div>
        </div>
      </div>
    </header>
  );
};
