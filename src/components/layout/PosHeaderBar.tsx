import React, { useState, useEffect, useMemo } from 'react';
import { Clock } from 'lucide-react';
import { getSectorTheme } from '../../shared/sectorThemes';

interface PosHeaderBarProps {
  leftContent: React.ReactNode;
  rightPrefix?: React.ReactNode;
  sectorKey?: string;
}

export const PosHeaderBar: React.FC<PosHeaderBarProps> = ({
  leftContent,
  rightPrefix,
  sectorKey,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());
  const sectorTheme = useMemo(() => getSectorTheme(sectorKey), [sectorKey]);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <header
      style={{
        background: sectorTheme.headerGradient,
        borderColor: sectorTheme.headerBorder,
      }}
      className="h-11 sm:h-12 border-b text-slate-100 px-3 flex items-center justify-between gap-3 text-xs font-bold flex-shrink-0 shadow-[0_4px_18px_rgba(2,8,23,0.65)] z-10 transition-colors duration-300"
    >
      <div className="flex items-center gap-2.5 min-w-0 truncate">
        <img
          src="/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png"
          alt="TG POS"
          className="md:hidden w-7 h-7 object-contain rounded flex-shrink-0"
        />
        {leftContent}
      </div>

      <div className="flex items-center gap-2 flex-shrink-0">
        {rightPrefix}

        <div className="hidden sm:flex items-center gap-2 px-2.5 py-1 rounded-md border border-[#194688] bg-[#06132b]/90 shadow-inner">
          <Clock className="w-3.5 h-3.5 text-sky-400 flex-shrink-0" />
          <div className="flex items-baseline gap-2 leading-none">
            <span className="tabular-nums font-extrabold tracking-wider text-xs sm:text-[13px] text-white">
              {now.toLocaleTimeString('tr-TR', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })}
            </span>
            <span className="tabular-nums text-[10.5px] font-semibold text-slate-300">
              {now.toLocaleDateString('tr-TR', {
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
};
