import React, { useEffect, useRef, useState } from 'react';
import {
  AssistantAnimState,
  assistantEventBus,
  LipSyncFrame,
} from '../../services/assistantEventBus';
import walk1Src from '../../assets/images/assistant_walk_1_1798412286897.jpg';
import walk2Src from '../../assets/images/assistant_walk_2_1798412287453.jpg';
import walk3Src from '../../assets/images/assistant_walk_3_1798412287979.jpg';
import walk4Src from '../../assets/images/assistant_walk_4_1798412287307.jpg';

export type AssistantCharacterModel = 'model2';

interface TgAiAssistant3DProps {
  animState: AssistantAnimState;
  isSpeaking: boolean;
  isWalking?: boolean;
  characterModel?: AssistantCharacterModel;
  onClick?: () => void;
  className?: string;
}

const TG_EMBLEM_SRC = '/assets/aistudio/TG_Yazar_Kasa_POS__konu_85b31b65.png';
const CHARACTER_SRC = '/assets/aistudio/tg_pos_assistant_cutout.jpg';
const CHARACTER_LABEL = 'TG POS Kurumsal Asistan';

// Pixel-verified landmarks on original 848x1264 standing hero cutout
const MOUTH_LANDMARK = {
  cx: 0.419,
  cy: 0.109,
  tiltDeg: 12.2,
  patchOrigW: 68,
  patchOrigH: 60,
  patchCenterYOffset: 8,
  scale2x: 2,
};

const EYE_LANDMARKS = {
  left: { cx: 0.405, cy: 0.0745, w: 0.036, h: 0.0145, tiltDeg: 10 },
  right: { cx: 0.453, cy: 0.0802, w: 0.033, h: 0.0135, tiltDeg: 8 },
};

const VISEME_COUNT = 14;

// Alternating forward walk-cycle sequence (real left/right stepping gait ending in palm-present stop)
type WalkFrameKey = 'w1' | 'w2' | 'w1_alt' | 'w3' | 'w4';
const WALK_SEQUENCE: { key: WalkFrameKey; ms: number }[] = [
  { key: 'w1', ms: 290 },
  { key: 'w2', ms: 250 },
  { key: 'w1_alt', ms: 290 },
  { key: 'w2', ms: 250 },
  { key: 'w3', ms: 290 },
  { key: 'w2', ms: 250 },
  { key: 'w1_alt', ms: 290 },
  { key: 'w4', ms: 380 },
];

interface ProcessedHero {
  dataUrl: string;
  natW: number;
  natH: number;
  trimX: number;
  trimY: number;
  trimW: number;
  trimH: number;
  origNatW: number;
  origNatH: number;
  // Pre-rendered 14-frame photographic viseme bank for zero-stutter 60fps cross-fading
  visemeFrames: HTMLCanvasElement[];
  eyelidColor: string;
}

interface ProcessedWalkFrames {
  w1: string;
  w2: string;
  w1_alt: string;
  w3: string;
  w4: string;
}

let cachedHero: ProcessedHero | null = null;
let heroPending: Promise<ProcessedHero> | null = null;
let cachedWalk: ProcessedWalkFrames | null = null;
let walkPending: Promise<ProcessedWalkFrames> | null = null;

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(err);
    img.src = src;
  });
}

function sampleAvgRgb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r = 2
): { r: number; g: number; b: number } {
  const sx = Math.max(0, Math.round(x - r));
  const sy = Math.max(0, Math.round(y - r));
  const sz = r * 2 + 1;
  const d = ctx.getImageData(sx, sy, sz, sz).data;
  let sr = 0;
  let sg = 0;
  let sb = 0;
  const count = sz * sz;
  for (let i = 0; i < d.length; i += 4) {
    sr += d[i];
    sg += d[i + 1];
    sb += d[i + 2];
  }
  return {
    r: Math.round(sr / count),
    g: Math.round(sg / count),
    b: Math.round(sb / count),
  };
}

/**
 * Strips solid matte charcoal studio backdrop from any character portrait using
 * edge-connected BFS floodfill. Shared across hero & walk frames for seamless edges.
 */
function stripStudioBackdropToCanvas(
  img: HTMLImageElement,
  maxHeight: number,
  clearElbowPocket = false
): {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  trimX: number;
  trimY: number;
  trimW: number;
  trimH: number;
} {
  const scale = img.naturalHeight > maxHeight ? maxHeight / img.naturalHeight : 1;
  const w = Math.max(160, Math.round(img.naturalWidth * scale));
  const h = Math.max(240, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas context unavailable');

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  const cornerCoords = [
    [2, 2],
    [w - 3, 2],
    [2, h - 3],
    [w - 3, h - 3],
    [Math.floor(w * 0.5), 2],
    [2, Math.floor(h * 0.5)],
    [w - 3, Math.floor(h * 0.5)],
  ];
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  for (const [sx, sy] of cornerCoords) {
    const p = (sy * w + sx) * 4;
    sumR += data[p];
    sumG += data[p + 1];
    sumB += data[p + 2];
  }
  const baseBgR = sumR / cornerCoords.length;
  const baseBgG = sumG / cornerCoords.length;
  const baseBgB = sumB / cornerCoords.length;
  const baseBgLum = (baseBgR + baseBgG + baseBgB) / 3;

  const total = w * h;
  const bgMask = new Uint8Array(total);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const isSeedBackdrop = (idx: number): boolean => {
    const p = idx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = (r + g + b) / 3;
    const dist = Math.hypot(r - baseBgR, g - baseBgG, b - baseBgB);
    return dist <= 24 && chroma <= 24 && Math.abs(lum - baseBgLum) <= 20;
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
    const p = nextIdx * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    const lum = (r + g + b) / 3;
    const dist = Math.hypot(r - baseBgR, g - baseBgG, b - baseBgB);
    const pp = parentIdx * 4;
    const step = Math.hypot(r - data[pp], g - data[pp + 1], b - data[pp + 2]);
    if (b - r > 22 || chroma > 21) return false;
    return dist <= 20 && step <= 12 && lum >= baseBgLum - 14 && lum <= baseBgLum + 14;
  };

  while (head < tail) {
    const curr = queue[head++];
    const cx = curr % w;
    const cy = Math.floor(curr / w);
    const nbrs = [
      cx > 0 ? curr - 1 : -1,
      cx + 1 < w ? curr + 1 : -1,
      cy > 0 ? curr - w : -1,
      cy + 1 < h ? curr + w : -1,
    ];
    for (const nIdx of nbrs) {
      if (nIdx < 0 || visited[nIdx]) continue;
      visited[nIdx] = 1;
      if (canSpreadTo(nIdx, curr)) {
        bgMask[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  if (clearElbowPocket) {
    for (let y = Math.floor(h * 0.22); y < Math.floor(h * 0.42); y++) {
      for (let x = Math.floor(w * 0.22); x < Math.floor(w * 0.4); x++) {
        const idx = y * w + x;
        if (bgMask[idx] || visited[idx]) continue;
        const p = idx * 4;
        const dist = Math.hypot(data[p] - baseBgR, data[p + 1] - baseBgG, data[p + 2] - baseBgB);
        if (dist <= 9) {
          bgMask[idx] = 1;
          visited[idx] = 1;
          queue[tail++] = idx;
          while (head < tail) {
            const curr = queue[head++];
            const cx = curr % w;
            const cy = Math.floor(curr / w);
            const nbrs = [
              cx > 0 ? curr - 1 : -1,
              cx + 1 < w ? curr + 1 : -1,
              cy > 0 ? curr - w : -1,
              cy + 1 < h ? curr + w : -1,
            ];
            for (const ni of nbrs) {
              if (ni < 0 || visited[ni]) continue;
              visited[ni] = 1;
              if (canSpreadTo(ni, curr)) {
                bgMask[ni] = 1;
                queue[tail++] = ni;
              }
            }
          }
        }
      }
    }
  }

  // Clear isolated gap pockets between thighs/ankles/arms
  {
    const compVisited = new Uint8Array(total);
    const compQueue = new Int32Array(2600);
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
        const dist = Math.hypot(r - baseBgR, g - baseBgG, b - baseBgB);
        if (chroma > 11 || b - r > 8 || lum < 24 || lum > baseBgLum + 7 || dist > 23) continue;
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
            const nChroma = Math.max(nr, ng, nb) - Math.min(nr, ng, nb);
            const nLum = (nr + ng + nb) / 3;
            const nDist = Math.hypot(nr - baseBgR, ng - baseBgG, nb - baseBgB);
            if (nChroma <= 12 && nb - nr <= 9 && nLum >= 24 && nLum <= baseBgLum + 7 && nDist <= 25) {
              if (cTail >= 2200) {
                aborted = true;
                break;
              }
              compVisited[ni] = 1;
              compQueue[cTail++] = ni;
            }
          }
          if (aborted) break;
        }
        if (!aborted && (cTail <= 60 || (touchesBg && cTail < 1800))) {
          for (let i = 0; i < cTail; i++) bgMask[compQueue[i]] = 1;
        }
      }
    }
  }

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
        const dist = Math.hypot(r - baseBgR, g - baseBgG, b - baseBgB);
        if (chroma <= 15 && dist < 35 && b - r <= 11) {
          const factor = Math.max(0.2, Math.min(1, (dist - 10) / 25));
          data[p + 3] = Math.round(255 * factor * (bgNeighbors >= 2 ? 0.7 : 0.9));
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

  return { canvas: outCanvas, w, h, trimX, trimY, trimW, trimH };
}

/**
 * Mirrors ONLY the legs/heels below the symmetric black skirt hem (~60% height)
 * around the exact skirt pixel centroid so we get a true alternating LEFT-RIGHT
 * walking gait while keeping her face, hair, blazer, and "TG POS" logo un-flipped!
 */
function createMirroredLegWalkDataUrl(srcCanvas: HTMLCanvasElement): string {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const splitY = Math.round(h * 0.6);

  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  if (!ctx) return srcCanvas.toDataURL('image/png');

  // Keep upper body (face, hair, "TG POS" logo, blazer, skirt top) 100% original
  ctx.drawImage(srcCanvas, 0, 0);

  // Measure horizontal center of the black skirt right at splitY
  const sCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
  let centerX = w / 2;
  if (sCtx) {
    const row = sCtx.getImageData(0, splitY, w, 1).data;
    let sumX = 0;
    let cnt = 0;
    for (let x = 0; x < w; x++) {
      if (row[x * 4 + 3] > 64) {
        sumX += x;
        cnt++;
      }
    }
    if (cnt > 10) centerX = sumX / cnt;
  }

  // Clear below splitY and draw horizontally mirrored legs centered cleanly beneath the skirt
  ctx.clearRect(0, splitY, w, h - splitY);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, splitY, w, h - splitY);
  ctx.clip();
  ctx.translate(centerX * 2, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(srcCanvas, 0, 0);
  ctx.restore();

  // Tiny soft blend band right on the black skirt hem for an invisible seam
  ctx.save();
  ctx.globalAlpha = 0.5;
  ctx.drawImage(srcCanvas, 0, splitY - 2, w, 4, 0, splitY - 2, w, 4);
  ctx.restore();

  return out.toDataURL('image/png');
}

/**
 * Pre-renders a 14-frame photographic viseme sprite bank ONCE at load time.
 * At 60fps during speech we simply cross-fade 2 sprites in GPU memory (~0.05ms/frame)
 * — zero strip slicing, zero gradient allocations, zero stuttering!
 */
function buildVisemeSpriteBank(img: HTMLImageElement): {
  visemeFrames: HTMLCanvasElement[];
  eyelidColor: string;
} {
  const origW = img.naturalWidth;
  const origH = img.naturalHeight;
  const s = MOUTH_LANDMARK.scale2x;
  const pw = MOUTH_LANDMARK.patchOrigW * s;
  const ph = MOUTH_LANDMARK.patchOrigH * s;
  const cx = pw / 2;
  const midY = ph / 2 - MOUTH_LANDMARK.patchCenterYOffset * s;

  const baseCanvas = document.createElement('canvas');
  baseCanvas.width = pw;
  baseCanvas.height = ph;
  const bctx = baseCanvas.getContext('2d', { willReadFrequently: true });
  if (!bctx) {
    return { visemeFrames: [], eyelidColor: 'rgb(210, 164, 136)' };
  }

  const mx = MOUTH_LANDMARK.cx * origW;
  const my = MOUTH_LANDMARK.cy * origH;
  const rad = (-MOUTH_LANDMARK.tiltDeg * Math.PI) / 180;

  bctx.save();
  bctx.translate(cx, midY);
  bctx.scale(s, s);
  bctx.rotate(rad);
  bctx.drawImage(img, -mx, -my);
  bctx.restore();

  const lipColor = sampleAvgRgb(bctx, cx, midY + 14, 3);
  const cavityColor = {
    r: Math.max(18, Math.round(lipColor.r * 0.22)),
    g: Math.max(5, Math.round(lipColor.g * 0.13)),
    b: Math.max(8, Math.round(lipColor.b * 0.16)),
  };

  // Sample natural eyelid skin tone
  const tmp = document.createElement('canvas');
  tmp.width = origW;
  tmp.height = origH;
  const tctx = tmp.getContext('2d', { willReadFrequently: true });
  let eyelidColor = 'rgb(210, 164, 136)';
  if (tctx) {
    tctx.drawImage(img, 0, 0);
    const lRgb = sampleAvgRgb(tctx, 0.405 * origW, 0.0685 * origH, 2);
    const rRgb = sampleAvgRgb(tctx, 0.453 * origW, 0.0752 * origH, 2);
    eyelidColor = `rgb(${Math.round((lRgb.r + rRgb.r) / 2)}, ${Math.round(
      (lRgb.g + rRgb.g) / 2
    )}, ${Math.round((lRgb.b + rRgb.b) / 2)})`;
  }

  const rx = 41;
  const maxDrop = 14;
  const visemeFrames: HTMLCanvasElement[] = [];

  for (let i = 0; i < VISEME_COUNT; i++) {
    const open = i / (VISEME_COUNT - 1); // 0.00 = closed lips, 1.00 = wide vowel
    const fc = document.createElement('canvas');
    fc.width = pw;
    fc.height = ph;
    const ctx = fc.getContext('2d');
    if (!ctx) continue;

    // 1) Base straightened face patch
    ctx.drawImage(baseCanvas, 0, 0);

    const dropCenter = open > 0.16 ? ((open - 0.16) / 0.84) * maxDrop : 0;

    if (dropCenter > 0.25) {
      // 2) Warm dark anatomical oral cavity right beneath her upper lip
      const cavH = Math.min(18, dropCenter + 5.5);
      const cavGrad = ctx.createRadialGradient(
        cx,
        midY + 2 + cavH * 0.36,
        2,
        cx,
        midY + 2 + cavH * 0.36,
        rx * 0.84
      );
      cavGrad.addColorStop(
        0,
        `rgba(${Math.max(8, cavityColor.r - 12)}, ${cavityColor.g}, ${cavityColor.b}, 0.96)`
      );
      cavGrad.addColorStop(
        0.65,
        `rgba(${cavityColor.r}, ${cavityColor.g + 4}, ${cavityColor.b + 5}, 0.92)`
      );
      cavGrad.addColorStop(1, `rgba(${cavityColor.r}, ${cavityColor.g}, ${cavityColor.b}, 0)`);

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, midY + 1 + cavH * 0.42, rx * 0.78, Math.max(3, cavH * 0.62), 0, 0, Math.PI * 2);
      ctx.fillStyle = cavGrad;
      ctx.fill();
      ctx.restore();

      // 3) Real cropped upper teeth peeking naturally under upper lip
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, midY - 1, rx * 0.68, 7.5, 0, 0, Math.PI);
      ctx.clip();
      ctx.drawImage(baseCanvas, 0, 0);
      const tShadow = ctx.createLinearGradient(0, midY - 5, 0, midY + 4);
      tShadow.addColorStop(0, 'rgba(38, 10, 14, 0.30)');
      tShadow.addColorStop(1, 'rgba(38, 10, 14, 0)');
      ctx.fillStyle = tShadow;
      ctx.fillRect(cx - rx, midY - 5, rx * 2, 9);
      ctx.restore();

      // Subtle lower teeth hint on wider open vowels
      if (open > 0.56) {
        const ltAlpha = Math.min(0.42, ((open - 0.56) / 0.44) * 0.42);
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(cx, midY + dropCenter + 1.5, rx * 0.42, 3.0, 0, Math.PI, Math.PI * 2);
        ctx.fillStyle = `rgba(242, 236, 234, ${ltAlpha.toFixed(2)})`;
        ctx.fill();
        ctx.restore();
      }

      // 4) Displace her real lower lip & chin slice downward with cosine corner anchoring
      const sliceTop = Math.round(midY + 6);
      const sliceH = ph - sliceTop;
      for (let x = Math.round(cx - rx * 1.18); x <= Math.round(cx + rx * 1.18); x += 2) {
        const nx = (x - cx) / (rx * 1.18);
        if (Math.abs(nx) >= 1) continue;
        const weight = Math.pow(Math.cos((nx * Math.PI) / 2), 1.35);
        const dy = dropCenter * weight;
        ctx.drawImage(
          baseCanvas,
          x,
          sliceTop,
          2,
          sliceH,
          x,
          sliceTop + dy,
          2,
          sliceH - dy * 0.18
        );
      }
    }

    // 5) Smooth lip-closure tint blended gracefully from frame 0 (closed) up to frame 3
    if (open < 0.28) {
      const closeAlpha = Math.pow(1 - open / 0.28, 1.15);
      const lipGrad = ctx.createRadialGradient(cx, midY + 1, 2, cx, midY + 1, rx * 0.9);
      lipGrad.addColorStop(
        0,
        `rgba(${lipColor.r}, ${lipColor.g}, ${lipColor.b}, ${(closeAlpha * 0.94).toFixed(2)})`
      );
      lipGrad.addColorStop(
        0.72,
        `rgba(${Math.round(lipColor.r * 0.9)}, ${Math.round(lipColor.g * 0.86)}, ${Math.round(
          lipColor.b * 0.86
        )}, ${(closeAlpha * 0.82).toFixed(2)})`
      );
      lipGrad.addColorStop(1, `rgba(${lipColor.r}, ${lipColor.g}, ${lipColor.b}, 0)`);

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, midY + 1.5, rx * 0.8, 7.6, 0, 0, Math.PI * 2);
      ctx.fillStyle = lipGrad;
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(cx - rx * 0.68, midY + 0.5);
      ctx.quadraticCurveTo(cx, midY + 3.2, cx + rx * 0.68, midY + 0.5);
      ctx.strokeStyle = `rgba(${cavityColor.r}, ${cavityColor.g}, ${cavityColor.b}, ${(
        closeAlpha * 0.68
      ).toFixed(2)})`;
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(cx, midY + 5.6, rx * 0.3, 1.8, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 224, 226, ${(closeAlpha * 0.26).toFixed(2)})`;
      ctx.fill();
      ctx.restore();
    }

    // 6) Feathered elliptical mask so edges disappear invisibly into her real cheeks/chin
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const maskGrad = ctx.createRadialGradient(
      cx,
      midY + 14,
      22,
      cx,
      midY + 14,
      Math.max(pw, ph) * 0.48
    );
    maskGrad.addColorStop(0, 'rgba(0,0,0,1)');
    maskGrad.addColorStop(0.68, 'rgba(0,0,0,0.95)');
    maskGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = maskGrad;
    ctx.fillRect(0, 0, pw, ph);
    ctx.restore();

    visemeFrames.push(fc);
  }

  return { visemeFrames, eyelidColor };
}

async function loadProcessedHero(): Promise<ProcessedHero> {
  if (cachedHero) return cachedHero;
  if (heroPending) return heroPending;
  heroPending = (async () => {
    const img = await loadImage(CHARACTER_SRC);
    const { visemeFrames, eyelidColor } = buildVisemeSpriteBank(img);
    const stripped = stripStudioBackdropToCanvas(img, 960, true);
    const res: ProcessedHero = {
      dataUrl: stripped.canvas.toDataURL('image/png'),
      natW: stripped.w,
      natH: stripped.h,
      trimX: stripped.trimX,
      trimY: stripped.trimY,
      trimW: stripped.trimW,
      trimH: stripped.trimH,
      origNatW: img.naturalWidth,
      origNatH: img.naturalHeight,
      visemeFrames,
      eyelidColor,
    };
    cachedHero = res;
    return res;
  })();
  try {
    return await heroPending;
  } finally {
    heroPending = null;
  }
}

async function loadProcessedWalkFrames(): Promise<ProcessedWalkFrames> {
  if (cachedWalk) return cachedWalk;
  if (walkPending) return walkPending;
  walkPending = (async () => {
    const [i1, i2, i3, i4] = await Promise.all([
      loadImage(walk1Src),
      loadImage(walk2Src),
      loadImage(walk3Src),
      loadImage(walk4Src),
    ]);
    const c1 = stripStudioBackdropToCanvas(i1, 860, false).canvas;
    const c2 = stripStudioBackdropToCanvas(i2, 860, false).canvas;
    const c3 = stripStudioBackdropToCanvas(i3, 860, false).canvas;
    const c4 = stripStudioBackdropToCanvas(i4, 860, false).canvas;
    const res: ProcessedWalkFrames = {
      w1: c1.toDataURL('image/png'),
      w2: c2.toDataURL('image/png'),
      w1_alt: createMirroredLegWalkDataUrl(c1),
      w3: c3.toDataURL('image/png'),
      w4: c4.toDataURL('image/png'),
    };
    cachedWalk = res;
    return res;
  })();
  try {
    return await walkPending;
  } finally {
    walkPending = null;
  }
}

/**
 * Buttery-smooth 60fps cross-fade between two pre-rendered photographic viseme frames.
 * Takes <0.05ms per frame on GPU compositing with zero slicing or jitter.
 */
function drawSmoothViseme(
  targetCanvas: HTMLCanvasElement,
  hero: ProcessedHero,
  frame: LipSyncFrame
): void {
  const frames = hero.visemeFrames;
  if (!frames.length) return;

  if (!frame.active && frame.openness < 0.015) {
    targetCanvas.style.opacity = '0';
    return;
  }

  const ctx = targetCanvas.getContext('2d');
  if (!ctx) return;

  const pw = targetCanvas.width;
  const ph = targetCanvas.height;
  const maxIdx = frames.length - 1;
  const pos = Math.max(0, Math.min(maxIdx, frame.openness * maxIdx));
  const i0 = Math.floor(pos);
  const i1 = Math.min(maxIdx, i0 + 1);
  const frac = pos - i0;

  targetCanvas.style.opacity = '1';
  ctx.clearRect(0, 0, pw, ph);

  ctx.globalAlpha = 1;
  ctx.drawImage(frames[i0], 0, 0);
  if (i1 !== i0 && frac > 0.01) {
    ctx.globalAlpha = frac;
    ctx.drawImage(frames[i1], 0, 0);
  }
  ctx.globalAlpha = 1;
}

export const TgAiAssistant3D: React.FC<TgAiAssistant3DProps> = ({
  animState,
  isSpeaking,
  isWalking = false,
  characterModel = 'model2',
  onClick,
  className = '',
}) => {
  const [hero, setHero] = useState<ProcessedHero | null>(() => cachedHero);
  const [walkFrames, setWalkFrames] = useState<ProcessedWalkFrames | null>(() => cachedWalk);
  const [walkIdx, setWalkIdx] = useState(0);
  const [isBlinking, setIsBlinking] = useState(false);

  const mouthCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const badgeGlowRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadProcessedHero()
      .then((res) => {
        if (!cancelled) setHero(res);
      })
      .catch(() => {
        if (!cancelled) setHero(null);
      });
    loadProcessedWalkFrames()
      .then((res) => {
        if (!cancelled) setWalkFrames(res);
      })
      .catch(() => {
        if (!cancelled) setWalkFrames(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Advance true alternating forward-walking stride sequence while approaching
  useEffect(() => {
    if (!isWalking || !walkFrames) return;
    let idx = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const step = () => {
      if (cancelled) return;
      setWalkIdx(idx);
      const waitMs = WALK_SEQUENCE[idx]?.ms ?? 260;
      if (idx < WALK_SEQUENCE.length - 1) {
        idx += 1;
        timer = setTimeout(step, waitMs);
      }
    };

    step();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isWalking, walkFrames]);

  // Real 60fps sample-locked lip-sync — ZERO body rocking, upright poised presentation!
  useEffect(() => {
    if (!hero) return;
    const unsub = assistantEventBus.subscribeLipSync((frame) => {
      if (mouthCanvasRef.current) {
        drawSmoothViseme(mouthCanvasRef.current, hero, frame);
      }
      if (badgeGlowRef.current) {
        badgeGlowRef.current.style.opacity = frame.active
          ? (0.5 + frame.energy * 0.5).toFixed(2)
          : '0.42';
      }
    });
    return unsub;
  }, [hero]);

  // Natural eyelid blink loop once standing
  useEffect(() => {
    if (isWalking) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    const scheduleBlink = () => {
      if (cancelled) return;
      timer = setTimeout(() => {
        if (cancelled) return;
        setIsBlinking(true);
        setTimeout(() => {
          if (cancelled) return;
          setIsBlinking(false);
          if (Math.random() < 0.24) {
            setTimeout(() => {
              if (cancelled) return;
              setIsBlinking(true);
              setTimeout(() => {
                if (!cancelled) {
                  setIsBlinking(false);
                  scheduleBlink();
                }
              }, 115);
            }, 130);
          } else {
            scheduleBlink();
          }
        }, 125);
      }, 3200 + Math.random() * 2600);
    };
    scheduleBlink();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [isWalking]);

  const badgeRingClass =
    animState === 'success'
      ? 'border-emerald-400/90 shadow-[0_8px_28px_rgba(16,185,129,0.45)]'
      : animState === 'warning'
      ? 'border-amber-400/90 shadow-[0_8px_28px_rgba(245,158,11,0.45)]'
      : isSpeaking || animState === 'talking' || animState === 'greeting'
      ? 'border-sky-400 shadow-[0_8px_32px_rgba(14,165,233,0.58)]'
      : 'border-sky-300/75 shadow-[0_6px_22px_rgba(15,23,42,0.35)]';

  const toTrimPctX = (origX: number): string => {
    if (!hero) return `${origX * 100}%`;
    return `${(((origX * hero.natW - hero.trimX) / hero.trimW) * 100).toFixed(2)}%`;
  };
  const toTrimPctY = (origY: number): string => {
    if (!hero) return `${origY * 100}%`;
    return `${(((origY * hero.natH - hero.trimY) / hero.trimH) * 100).toFixed(2)}%`;
  };
  const toTrimWidthPct = (origW: number): string => {
    if (!hero) return `${origW * 100}%`;
    return `${(((origW * hero.natW) / hero.trimW) * 100).toFixed(2)}%`;
  };
  const toTrimHeightPct = (origH: number): string => {
    if (!hero) return `${origH * 100}%`;
    return `${(((origH * hero.natH) / hero.trimH) * 100).toFixed(2)}%`;
  };

  const aspectRatio = hero ? `${hero.trimW} / ${hero.trimH}` : '2 / 3';
  const activeWalkKey: WalkFrameKey = WALK_SEQUENCE[walkIdx]?.key ?? 'w1';
  const activeWalkUrl = walkFrames ? walkFrames[activeWalkKey] : null;
  const showWalkLayer = Boolean(isWalking && activeWalkUrl);

  const mouthOrigNormW = hero ? MOUTH_LANDMARK.patchOrigW / hero.origNatW : 0.08;
  const mouthOrigNormH = hero ? MOUTH_LANDMARK.patchOrigH / hero.origNatH : 0.047;
  const mouthCenterOrigY = hero
    ? MOUTH_LANDMARK.cy + MOUTH_LANDMARK.patchCenterYOffset / hero.origNatH
    : MOUTH_LANDMARK.cy + 0.006;

  return (
    <div
      onClick={onClick}
      data-testid="tg-assistant-3d-stage"
      data-character-model={characterModel}
      title="TG AI Asistan — Soru sormak için tıklayın"
      className={`relative flex items-end justify-center cursor-pointer select-none ${className}`}
    >
      {/* Poised upright wrapper — whisper-subtle breathing when idle, ZERO rocking while talking */}
      <div
        style={{ aspectRatio }}
        className={`relative z-10 h-full max-w-full overflow-visible origin-bottom ${
          showWalkLayer ? '' : 'tg-ai-breathe'
        }`}
      >
        {/* Walking-stride frames (true alternating LEFT/RIGHT forward gait) */}
        {showWalkLayer && activeWalkUrl && (
          <img
            src={activeWalkUrl}
            alt={CHARACTER_LABEL}
            draggable={false}
            className="absolute inset-x-0 bottom-0 h-full w-full object-contain object-bottom drop-shadow-[0_16px_28px_rgba(2,6,23,0.62)] z-20"
          />
        )}

        {/* Standing Hero Layer (fades in smoothly right as she stops & raises her palm) */}
        <div
          className={`relative h-full w-full transition-opacity duration-250 ${
            showWalkLayer ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
        >
          {/* Floating Glowing TG POS Crest Emblem Anchored Directly Above Her Raised Open Palm */}
          <div
            aria-hidden="true"
            style={{
              left: toTrimPctX(0.745),
              top: toTrimPctY(0.185),
              width: toTrimWidthPct(0.285),
            }}
            className="tg-ai-badge-float pointer-events-none absolute aspect-square z-20 flex items-center justify-center"
          >
            <span
              ref={badgeGlowRef}
              aria-hidden="true"
              className="absolute -bottom-[28%] left-1/2 -translate-x-1/2 w-[82%] h-[50%] rounded-full bg-[radial-gradient(ellipse_at_bottom,rgba(56,189,248,0.72)_0%,rgba(14,165,233,0.2)_58%,transparent_80%)] blur-[3px] transition-opacity duration-150"
            />
            {isSpeaking && (
              <span className="absolute inset-[-8px] rounded-full border-2 border-sky-400/70 animate-ping" />
            )}
            <div
              className={`relative w-full h-full rounded-full bg-slate-950/90 backdrop-blur-md border-2 p-1 transition-all duration-300 ${badgeRingClass}`}
            >
              <img
                src={TG_EMBLEM_SRC}
                alt="TG Yazar Kasa POS Rozeti"
                draggable={false}
                className="w-full h-full object-contain rounded-full"
              />
            </div>
          </div>

          {hero ? (
            <>
              <img
                src={hero.dataUrl}
                alt={CHARACTER_LABEL}
                draggable={false}
                className="relative z-10 w-full h-full object-contain drop-shadow-[0_16px_28px_rgba(2,6,23,0.62)]"
              />

              {/* Natural Skin-Matched Blinking Eyelids */}
              {(['left', 'right'] as const).map((side) => {
                const eye = EYE_LANDMARKS[side];
                return (
                  <svg
                    key={side}
                    aria-hidden="true"
                    viewBox="0 0 100 44"
                    style={{
                      left: toTrimPctX(eye.cx),
                      top: toTrimPctY(eye.cy),
                      width: toTrimWidthPct(eye.w),
                      height: toTrimHeightPct(eye.h),
                      transform: `translate(-50%, -50%) rotate(${eye.tiltDeg}deg) scaleY(${
                        isBlinking ? 1.05 : 0.01
                      })`,
                      opacity: isBlinking ? 0.96 : 0,
                    }}
                    className="pointer-events-none absolute z-20 origin-top transition-all duration-75 ease-out"
                  >
                    <path d="M2,16 Q50,-2 98,16 Q50,42 2,16 Z" fill={hero.eyelidColor} />
                    <path
                      d="M4,18 Q50,40 96,18"
                      fill="none"
                      stroke="rgba(36, 22, 18, 0.85)"
                      strokeWidth="4.5"
                      strokeLinecap="round"
                    />
                  </svg>
                );
              })}

              {/* 60fps Pre-Rendered Photographic Viseme Cross-Fade Canvas (zero lag, zero stutter) */}
              <canvas
                ref={mouthCanvasRef}
                width={MOUTH_LANDMARK.patchOrigW * MOUTH_LANDMARK.scale2x}
                height={MOUTH_LANDMARK.patchOrigH * MOUTH_LANDMARK.scale2x}
                aria-hidden="true"
                style={{
                  left: toTrimPctX(MOUTH_LANDMARK.cx),
                  top: toTrimPctY(mouthCenterOrigY),
                  width: toTrimWidthPct(mouthOrigNormW),
                  height: toTrimHeightPct(mouthOrigNormH),
                  transform: `translate(-50%, -50%) rotate(${MOUTH_LANDMARK.tiltDeg}deg)`,
                  opacity: 0,
                }}
                className="pointer-events-none absolute z-20 transition-opacity duration-75"
              />
            </>
          ) : (
            <div className="w-full h-full flex items-end justify-center pb-4">
              <div className="w-12 h-12 rounded-full bg-slate-900/70 border border-sky-400/50 animate-pulse" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
