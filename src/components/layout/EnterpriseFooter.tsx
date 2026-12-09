import React, { useState, useEffect, useMemo } from 'react';
import { hardwareManager } from '../../services/hardwareService';
import { storageService } from '../../services/storageService';
import { ScaleState, ScaleConfig, PrinterConfig, Sale } from '../../types/pos';
import {
  Scale,
  Printer,
  Barcode,
  DoorOpen,
  TrendingUp,
} from 'lucide-react';

export const EnterpriseFooter: React.FC = () => {
  const [scaleState, setScaleState] = useState<ScaleState>(hardwareManager.getState());
  const [scaleConfig, setScaleConfig] = useState<ScaleConfig>(hardwareManager.getConfig());
  const [printerConfig, setPrinterConfig] = useState<PrinterConfig>(storageService.getPrinterConfig());
  const [sales, setSales] = useState<Sale[]>(() => storageService.getSales());
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  useEffect(() => {
    const unsub = hardwareManager.subscribeScale((st) => {
      setScaleState({ ...st });
      setScaleConfig(hardwareManager.getConfig());
      setIsDrawerOpen(hardwareManager.isDrawerCurrentlyOpen());
    });

    const interval = setInterval(() => {
      setSales(storageService.getSales());
      setIsDrawerOpen(hardwareManager.isDrawerCurrentlyOpen());
    }, 2500);

    return () => {
      unsub();
      clearInterval(interval);
    };
  }, []);

  // Compute daily totals
  const todayRevenue = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const startMs = today.getTime();
    const todaySales = sales.filter((s) => s.timestamp >= startMs && s.status === 'completed');
    const total = todaySales.reduce((acc, s) => acc + s.grandTotal, 0);
    return {
      total,
      count: todaySales.length,
    };
  }, [sales]);

  return (
    <footer className="h-9 bg-slate-950/80 backdrop-blur-xl border-t border-white/[0.08] px-3 md:px-4 flex items-center justify-between text-[11px] text-slate-400 font-mono flex-shrink-0 select-none z-20 shadow-[0_-4px_20px_rgba(0,0,0,0.3)]">
      {/* 1. Left: Hardware Serial & Peripheral Status Indicators */}
      <div className="flex items-center gap-2 sm:gap-3">
        {/* Scale Port Status */}
        <div className="flex items-center gap-1.5 bg-slate-900/60 backdrop-blur-md px-2.5 py-1 rounded-xl border border-white/10 shadow-sm">
          <span
            className={`w-2 h-2 rounded-full ${
              scaleState.isConnected
                ? 'bg-emerald-400 animate-pulse shadow-[0_0_8px_rgba(52,211,153,0.9)]'
                : 'bg-rose-500'
            }`}
          />
          <Scale className="w-3 h-3 text-slate-400" />
          <span className="font-bold text-slate-200">TERAZİ:</span>
          <span className="text-emerald-400 font-semibold">
            {scaleConfig.mode === 'real_serial' ? `${scaleConfig.port}` : 'SİMÜLATÖR'} ({scaleConfig.protocol})
          </span>
        </div>

        {/* Thermal Printer Status */}
        <div className="hidden sm:flex items-center gap-1.5 bg-slate-900/60 backdrop-blur-md px-2.5 py-1 rounded-xl border border-white/10 shadow-sm">
          <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.9)]" />
          <Printer className="w-3 h-3 text-slate-400" />
          <span className="font-bold text-slate-200">YAZICI:</span>
          <span className="text-slate-300">ESC/POS {printerConfig.paperWidth}mm (HAZIR)</span>
        </div>

        {/* Barcode Scanner Status */}
        <div className="hidden md:flex items-center gap-1.5 bg-slate-900/60 backdrop-blur-md px-2.5 py-1 rounded-xl border border-white/10 shadow-sm">
          <span className="w-2 h-2 rounded-full bg-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.9)] animate-pulse" />
          <Barcode className="w-3 h-3 text-slate-400" />
          <span className="font-bold text-slate-200">BARKOD:</span>
          <span className="text-blue-300 font-semibold">USB HID (HAZIR)</span>
        </div>

        {/* Cash Drawer Status */}
        <div className="hidden lg:flex items-center gap-1.5 bg-slate-900/60 backdrop-blur-md px-2.5 py-1 rounded-xl border border-white/10 shadow-sm">
          <span
            className={`w-2 h-2 rounded-full ${
              isDrawerOpen ? 'bg-amber-400 animate-ping' : 'bg-emerald-400'
            }`}
          />
          <DoorOpen className="w-3 h-3 text-slate-400" />
          <span className="font-bold text-slate-200">ÇEKMECE:</span>
          <span className={isDrawerOpen ? 'text-amber-400 font-bold' : 'text-slate-400'}>
            {isDrawerOpen ? 'AÇIK (DİKKAT)' : 'KAPALI'}
          </span>
        </div>
      </div>

      {/* 2. Right: Daily Ciro & Fiscal Quick Summary */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2 bg-emerald-950/30 backdrop-blur-md border border-emerald-500/25 px-2.5 py-1 rounded-xl shadow-[0_0_15px_rgba(16,185,129,0.15)]">
          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-slate-300 font-bold">GÜNLÜK CİRO:</span>
          <span className="text-emerald-400 font-black font-mono tracking-tight text-xs">
            {todayRevenue.total.toFixed(2)} TL
          </span>
          <span className="text-[10px] text-emerald-300/80 bg-emerald-500/20 px-1.5 py-0.2 rounded font-mono font-bold">
            {todayRevenue.count} Fiş
          </span>
        </div>
      </div>
    </footer>
  );
};
