import React, { useState, useEffect, useMemo } from 'react';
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
    <div
      style={{
        background: sectorTheme.headerGradient,
        borderColor: sectorTheme.headerBorder,
      }}
      className="h-8 border-b text-white px-3 flex items-center justify-between text-xs sm:text-sm font-bold flex-shrink-0 shadow-sm z-10 transition-colors duration-300"
    >
      <div className="flex items-center gap-2.5 min-w-0 truncate">{leftContent}</div>

      <div className="tabular-nums font-extrabold tracking-wider text-sm flex-shrink-0 px-2">
        {now.toLocaleTimeString('tr-TR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })}
      </div>

      <div className="flex items-center gap-2 flex-shrink-0">
        {rightPrefix}
        <span className="tabular-nums font-bold">
          {now.toLocaleDateString('tr-TR', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })}
        </span>
      </div>
    </div>
  );
};
