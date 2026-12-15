import React, { useEffect, useState } from 'react';
import { AssistantAnimState } from '../../services/assistantEventBus';

export type AssistantCharacterModel = 'model2';

interface TgAiAssistant3DProps {
  animState: AssistantAnimState;
  isSpeaking: boolean;
  characterModel?: AssistantCharacterModel;
  onClick?: () => void;
  className?: string;
}

interface CharacterSpec {
  src: string;
  label: string;
  /** ID card placement in original image normalized [0..1] coordinates */
  idCard: {
    cx: number;
    cy: number;
    w: number;
    h: number;
    clipY: number;
  };
  /** Chest lapel crest placement in original image normalized [0..1] coordinates */
  chestPin: {
    cx: number;
    cy: number;
    size: number;
  };
  /** Background crest badge position & size relative to stage */
  bgBadgeClass: string;
}

const TG_EMBLEM_SRC = '/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png';

const MODEL_2_SPEC: CharacterSpec = {
  src: '/assets/aistudio/Screenshot_2026-12-08-09-58-28-897_com.android.chrome-edit_82d83841.jpg',
  label: 'TG Kurumsal Asistan',
  idCard: {
    cx: 0.422,
    cy: 0.4,
    w: 0.245,
    h: 0.09,
    clipY: 0.352,
  },
  chestPin: {
    cx: 0.534,
    cy: 0.286,
    size: 0.132,
  },
  bgBadgeClass: 'top-2 left-0 w-[82px] h-[82px]',
};

interface ProcessedCutout {
  dataUrl: string;
  natW: number;
  natH: number;
  trimX: number;
  trimY: number;
  trimW: number;
  trimH: number;
}

const cutoutCache = new Map<AssistantCharacterModel, ProcessedCutout>();
const cutoutPending = new Map<AssistantCharacterModel, Promise<ProcessedCutout>>();

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

/**
 * Strips the neutral dark-gray studio backdrop from the user's provided character image
 * using row-calibrated, edge-connected BFS floodfill tailored per model so navy clothes,
 * black hair/shoes, and glossy highlights stay 100% intact.
 */
async function processCharacterCutout(model: AssistantCharacterModel = 'model2'): Promise<ProcessedCutout> {
  const cached = cutoutCache.get(model);
  if (cached) return cached;

  const inflight = cutoutPending.get(model);
  if (inflight) return inflight;

  const promise = (async () => {
    const spec = MODEL_2_SPEC;
    const img = await loadImage(spec.src);
    const scale = img.naturalHeight > 460 ? 460 / img.naturalHeight : 1;
    const w = Math.max(120, Math.round(img.naturalWidth * scale));
    const h = Math.max(180, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('2D canvas context unavailable');
    }

    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    // Estimate smooth row-by-row background RGB from outer left/right border columns
    const rowBgR = new Float32Array(h);
    const rowBgG = new Float32Array(h);
    const rowBgB = new Float32Array(h);
    const sampleCols = [0, 1, 2, w - 3, w - 2, w - 1].filter((c) => c >= 0 && c < w);

    for (let y = 0; y < h; y++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let count = 0;
      for (const x of sampleCols) {
        const p = (y * w + x) * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (chroma <= 14 && Math.max(r, g, b) <= 84) {
          sr += r;
          sg += g;
          sb += b;
          count++;
        }
      }
      if (count > 0) {
        rowBgR[y] = sr / count;
        rowBgG[y] = sg / count;
        rowBgB[y] = sb / count;
      } else {
        rowBgR[y] = 42;
        rowBgG[y] = 44;
        rowBgB[y] = 48;
      }
    }

    const total = w * h;
    const bgMask = new Uint8Array(total);
    const visited = new Uint8Array(total);
    const queue = new Int32Array(total);
    let head = 0;
    let tail = 0;

    const isSeedBackdrop = (idx: number): boolean => {
      const y = Math.floor(idx / w);
      const p = idx * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const lum = (r + g + b) / 3;
      const dist = Math.hypot(r - rowBgR[y], g - rowBgG[y], b - rowBgB[y]);
      return chroma <= 14 && lum >= 18 && lum <= 80 && dist <= 26 && b - r <= 10;
    };

    const enqueueIfBg = (idx: number) => {
      if (visited[idx]) return;
      visited[idx] = 1;
      if (isSeedBackdrop(idx)) {
        bgMask[idx] = 1;
        queue[tail++] = idx;
      }
    };

    for (let x = 0; x < w; x++) {
      enqueueIfBg(x);
      enqueueIfBg((h - 1) * w + x);
    }
    for (let y = 1; y < h - 1; y++) {
      enqueueIfBg(y * w);
      enqueueIfBg(y * w + (w - 1));
    }

    const canSpreadTo = (nextIdx: number, parentIdx: number): boolean => {
      const y = Math.floor(nextIdx / w);
      const p = nextIdx * 4;
      const r = data[p];
      const g = data[p + 1];
      const b = data[p + 2];

      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      const lum = (r + g + b) / 3;
      const bgLum = (rowBgR[y] + rowBgG[y] + rowBgB[y]) / 3;
      const dist = Math.hypot(r - rowBgR[y], g - rowBgG[y], b - rowBgB[y]);
      const pp = parentIdx * 4;
      const step = Math.hypot(r - data[pp], g - data[pp + 1], b - data[pp + 2]);

      // Model 2 has black hair/skirt/heels with specular gray highlights:
      // Tight window on upper body/hair; slightly wider window below skirt where only peach legs,
      // jet-black shoes (lum < 25), and neutral gray floor shadow exist.
      if (b - r > 9 || chroma > 12) return false;
      if (y > h * 0.66) {
        return step <= 14 && dist <= 32 && lum >= 25 && lum <= bgLum + 6;
      }
      return step <= 9 && dist <= 16 && lum >= bgLum - 12 && lum <= bgLum + 5;
    };

    while (head < tail) {
      const curr = queue[head++];
      const cx = curr % w;
      const cy = Math.floor(curr / w);

      const tryNeighbor = (nx: number, ny: number) => {
        if (nx < 0 || nx >= w || ny < 0 || ny >= h) return;
        const nIdx = ny * w + nx;
        if (visited[nIdx]) return;
        visited[nIdx] = 1;
        if (canSpreadTo(nIdx, curr)) {
          bgMask[nIdx] = 1;
          queue[tail++] = nIdx;
        }
      };

      tryNeighbor(cx - 1, cy);
      tryNeighbor(cx + 1, cy);
      tryNeighbor(cx, cy - 1);
      tryNeighbor(cx, cy + 1);
    }

    // Remove tiny isolated JPEG dust speckles (<40px) outside clothing/hair + enclosed background pockets
    {
      const compVisited = new Uint8Array(total);
      const compQueue = new Int32Array(2048);
      for (let y = 1; y < h - 1; y++) {
        for (let x = 1; x < w - 1; x++) {
          const start = y * w + x;
          if (bgMask[start] || compVisited[start]) continue;
          const p = start * 4;
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const lum = (r + g + b) / 3;
          const bgLum = (rowBgR[y] + rowBgG[y] + rowBgB[y]) / 3;
          const dist = Math.hypot(r - rowBgR[y], g - rowBgG[y], b - rowBgB[y]);
          if (chroma > 10 || b - r > 7 || lum < 26 || lum > bgLum + 6 || dist > 22) continue;

          // Only accept if at least one neighbor is already background (border dust) OR inside arm/leg gap zone
          const touchesBg =
            bgMask[start - 1] || bgMask[start + 1] || bgMask[start - w] || bgMask[start + w];
          const inGapZone = y > h * 0.25 && y < h * 0.96;
          if (!touchesBg && !inGapZone) continue;

          let cHead = 0;
          let cTail = 0;
          let aborted = false;
          compVisited[start] = 1;
          compQueue[cTail++] = start;

          while (cHead < cTail) {
            const cur = compQueue[cHead++];
            const cx = cur % w;
            const cy = Math.floor(cur / w);
            const nbrs = [
              cx > 0 ? cur - 1 : -1,
              cx + 1 < w ? cur + 1 : -1,
              cy > 0 ? cur - w : -1,
              cy + 1 < h ? cur + w : -1,
            ];
            for (const ni of nbrs) {
              if (ni < 0 || bgMask[ni] || compVisited[ni]) continue;
              const np = ni * 4;
              const nr = data[np];
              const ng = data[np + 1];
              const nb = data[np + 2];
              const ny = Math.floor(ni / w);
              const nChroma = Math.max(nr, ng, nb) - Math.min(nr, ng, nb);
              const nLum = (nr + ng + nb) / 3;
              const nBgLum = (rowBgR[ny] + rowBgG[ny] + rowBgB[ny]) / 3;
              const nDist = Math.hypot(nr - rowBgR[ny], ng - rowBgG[ny], nb - rowBgB[ny]);
              if (nChroma <= 11 && nb - nr <= 8 && nLum >= 26 && nLum <= nBgLum + 6 && nDist <= 24) {
                if (cTail >= 1400) {
                  aborted = true;
                  break;
                }
                compVisited[ni] = 1;
                compQueue[cTail++] = ni;
              }
            }
            if (aborted) break;
          }

          if (!aborted && (cTail <= 36 || (touchesBg && cTail < 1200))) {
            for (let i = 0; i < cTail; i++) {
              bgMask[compQueue[i]] = 1;
            }
          }
        }
      }
    }

    // Apply alpha mask + 1px anti-aliased fringe smoothing
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        const p = idx * 4;
        if (bgMask[idx]) {
          data[p + 3] = 0;
          continue;
        }

        let bgNeighbors = 0;
        if (x > 0 && bgMask[idx - 1]) bgNeighbors++;
        if (x + 1 < w && bgMask[idx + 1]) bgNeighbors++;
        if (y > 0 && bgMask[idx - w]) bgNeighbors++;
        if (y + 1 < h && bgMask[idx + w]) bgNeighbors++;

        if (bgNeighbors > 0) {
          const r = data[p];
          const g = data[p + 1];
          const b = data[p + 2];
          const chroma = Math.max(r, g, b) - Math.min(r, g, b);
          const dist = Math.hypot(r - rowBgR[y], g - rowBgG[y], b - rowBgB[y]);
          if (chroma <= 14 && dist < 34 && b - r <= 10) {
            const factor = Math.max(0.2, Math.min(1, (dist - 10) / 24));
            data[p + 3] = Math.round(255 * factor * (bgNeighbors >= 2 ? 0.72 : 0.9));
          } else {
            data[p + 3] = bgNeighbors >= 2 ? 225 : 244;
          }
        }

        if (data[p + 3] > 24) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    const pad = 4;
    const trimX = Math.max(0, minX - pad);
    const trimY = Math.max(0, minY - pad);
    const trimW = Math.min(w - trimX, maxX - minX + 1 + pad * 2);
    const trimH = Math.min(h - trimY, maxY - minY + 1 + pad * 2);

    const outCanvas = document.createElement('canvas');
    outCanvas.width = trimW;
    outCanvas.height = trimH;
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) throw new Error('Trimmed canvas context unavailable');
    outCtx.drawImage(canvas, trimX, trimY, trimW, trimH, 0, 0, trimW, trimH);

    const result: ProcessedCutout = {
      dataUrl: outCanvas.toDataURL('image/png'),
      natW: w,
      natH: h,
      trimX,
      trimY,
      trimW,
      trimH,
    };
    cutoutCache.set(model, result);
    return result;
  })();

  cutoutPending.set(model, promise);
  try {
    return await promise;
  } finally {
    cutoutPending.delete(model);
  }
}

export const TgAiAssistant3D: React.FC<TgAiAssistant3DProps> = ({
  animState,
  isSpeaking,
  characterModel = 'model2',
  onClick,
  className = '',
}) => {
  const [cutout, setCutout] = useState<ProcessedCutout | null>(
    () => cutoutCache.get('model2') ?? null
  );

  useEffect(() => {
    let cancelled = false;
    const cached = cutoutCache.get('model2');
    if (cached) {
      setCutout(cached);
      return;
    }

    processCharacterCutout('model2')
      .then((res) => {
        if (!cancelled) setCutout(res);
      })
      .catch(() => {
        if (!cancelled) setCutout(null);
      });

    return () => {
      cancelled = true;
    };
  }, [characterModel]);

  const spec = MODEL_2_SPEC;

  const badgeRingClass =
    animState === 'success'
      ? 'border-emerald-400/90 shadow-[0_8px_28px_rgba(16,185,129,0.45)]'
      : animState === 'warning'
      ? 'border-amber-400/90 shadow-[0_8px_28px_rgba(245,158,11,0.45)]'
      : isSpeaking || animState === 'talking' || animState === 'greeting'
      ? 'border-sky-400 shadow-[0_8px_30px_rgba(14,165,233,0.52)]'
      : 'border-sky-300/70 shadow-[0_6px_22px_rgba(15,23,42,0.35)]';

  const toTrimPctX = (origX: number): string => {
    if (!cutout) return `${origX * 100}%`;
    return `${(((origX * cutout.natW - cutout.trimX) / cutout.trimW) * 100).toFixed(2)}%`;
  };
  const toTrimPctY = (origY: number): string => {
    if (!cutout) return `${origY * 100}%`;
    return `${(((origY * cutout.natH - cutout.trimY) / cutout.trimH) * 100).toFixed(2)}%`;
  };
  const toTrimWidthPct = (origW: number): string => {
    if (!cutout) return `${origW * 100}%`;
    return `${(((origW * cutout.natW) / cutout.trimW) * 100).toFixed(2)}%`;
  };
  const toTrimHeightPct = (origH: number): string => {
    if (!cutout) return `${origH * 100}%`;
    return `${(((origH * cutout.natH) / cutout.trimH) * 100).toFixed(2)}%`;
  };

  const aspectRatio = cutout ? `${cutout.trimW} / ${cutout.trimH}` : '315 / 1016';

  return (
    <div
      onClick={onClick}
      data-testid="tg-assistant-3d-stage"
      data-character-model={characterModel}
      title="TG AI Asistan — Soru sormak için tıklayın"
      className={`relative flex items-end justify-center cursor-pointer select-none ${className}`}
    >
      {/* Background TG Yazar Kasa POS Crest Badge ("Arka Plan Rozeti") */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute ${spec.bgBadgeClass} z-0 flex items-center justify-center`}
      >
        {isSpeaking && (
          <span className="absolute inset-[-7px] rounded-full border-2 border-sky-400/60 animate-ping" />
        )}
        <div
          className={`relative w-full h-full rounded-full bg-slate-950/85 backdrop-blur-md border-2 p-1.5 transition-all duration-300 ${badgeRingClass}`}
        >
          <img
            src={TG_EMBLEM_SRC}
            alt="TG Yazar Kasa POS Rozeti"
            draggable={false}
            className="w-full h-full object-contain rounded-full"
          />
        </div>
      </div>

      {/* Cutout Character Wrapper sized tightly to actual character silhouette */}
      <div
        style={{ aspectRatio }}
        className={`relative z-10 h-full max-w-full transition-transform duration-300 origin-bottom ${
          isSpeaking || animState === 'talking'
            ? '-translate-y-1 scale-[1.02]'
            : animState === 'greeting'
            ? '-translate-y-0.5 scale-[1.015]'
            : 'translate-y-0 scale-100 hover:-translate-y-0.5'
        }`}
      >
        {cutout ? (
          <>
            <img
              src={cutout.dataUrl}
              alt={spec.label}
              draggable={false}
              className="w-full h-full object-contain drop-shadow-[0_12px_20px_rgba(2,6,23,0.42)]"
            />

            {/* Chest Blazer / Blouse TG POS Crest Pin ("Ceket / Yaka Rozeti") */}
            <div
              aria-hidden="true"
              style={{
                left: toTrimPctX(spec.chestPin.cx),
                top: toTrimPctY(spec.chestPin.cy),
                width: toTrimWidthPct(spec.chestPin.size),
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 aspect-square rounded-full bg-slate-950/95 border border-sky-300/80 shadow-[0_2px_6px_rgba(2,6,23,0.65)] p-[1.5px] overflow-hidden"
            >
              <img
                src={TG_EMBLEM_SRC}
                alt=""
                draggable={false}
                className="w-full h-full object-cover rounded-full"
              />
            </div>

            {/* Lanyard Metallic Clip */}
            <div
              aria-hidden="true"
              style={{
                left: toTrimPctX(spec.idCard.cx),
                top: toTrimPctY(spec.idCard.clipY),
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 w-[8px] h-[5px] rounded-[2px] bg-gradient-to-b from-slate-200 to-slate-400 border border-slate-500/70 shadow-sm z-20"
            />

            {/* Prominent Corporate TG Yazar Kasa POS Hanging ID Card ("Kimlik Kartı") */}
            <div
              data-testid="tg-assistant-id-card"
              style={{
                left: toTrimPctX(spec.idCard.cx),
                top: toTrimPctY(spec.idCard.cy),
                width: toTrimWidthPct(spec.idCard.w),
                height: toTrimHeightPct(spec.idCard.h),
              }}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 z-20 rounded-[5px] bg-white border border-sky-200 shadow-[0_4px_12px_rgba(2,6,23,0.55)] p-[1.5px] overflow-hidden flex items-center justify-center"
            >
              <div className="w-full h-full rounded-[3px] bg-slate-950 overflow-hidden flex items-center justify-center">
                <img
                  src={TG_EMBLEM_SRC}
                  alt="TG Yazar Kasa POS Kimlik Kartı"
                  draggable={false}
                  className="w-full h-full object-contain"
                />
              </div>
            </div>
          </>
        ) : (
          <div className="w-full h-full flex items-end justify-center pb-4">
            <div className="w-12 h-12 rounded-full bg-slate-900/70 border border-sky-400/50 animate-pulse" />
          </div>
        )}
      </div>
    </div>
  );
};
