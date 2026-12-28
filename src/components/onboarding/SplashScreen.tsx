import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Volume2, VolumeX, FastForward, ShieldCheck } from 'lucide-react';
import { audioService } from '../../services/audioService';
import { assistantEventBus } from '../../services/assistantEventBus';
import { APP_VERSION } from '../../shared/appVersion';

interface SplashScreenProps {
  onComplete: () => void;
}

const OPENING_LOGO_AUDIO_SRC = '/assets/aistudio/universfield-clean-logo-reveal-139678_42622cd3.mp3';

const BOOT_STEPS = [
  { pct: 0, text: 'GÜVENLİ ÖDEME ÇEKİRDEĞİ BAŞLATILIYOR...' },
  { pct: 32, text: 'GİB / E-BELGE & MALİ MÜHÜR DOĞRULANIYOR...' },
  { pct: 68, text: 'DONANIM & ÖKC TERMİNAL ARAYÜZÜ HAZIRLANIYOR...' },
  { pct: 92, text: 'SİSTEM HAZIR • TG YAZAR KASA POS' },
];

function getStepTextForProgress(pct: number): string {
  for (let i = BOOT_STEPS.length - 1; i >= 0; i--) {
    if (pct >= BOOT_STEPS[i].pct) return BOOT_STEPS[i].text;
  }
  return BOOT_STEPS[0].text;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoCardRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const finishedRef = useRef(false);
  const audioStartedRef = useRef(false);

  const [progress, setProgress] = useState(8);
  const [statusText, setStatusText] = useState(BOOT_STEPS[0].text);
  const [exiting, setExiting] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(audioService.enabled);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const finishSplash = useCallback(() => {
    assistantEventBus.unlockAudioSync();
    if (finishedRef.current) return;
    finishedRef.current = true;
    const audio = audioRef.current;
    if (audio) {
      try {
        audio.pause();
      } catch {
        // ignore
      }
    }
    setProgress(100);
    setStatusText(BOOT_STEPS[BOOT_STEPS.length - 1].text);
    setExiting(true);
    window.setTimeout(() => {
      onComplete();
    }, 280);
  }, [onComplete]);

  const tryPlayLogoAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || finishedRef.current || !audioService.enabled) return;
    audio.muted = false;
    audio.volume = 0.92;
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          audioStartedRef.current = true;
          setAudioBlocked(false);
        })
        .catch(() => {
          setAudioBlocked(true);
        });
    } else {
      audioStartedRef.current = true;
      setAudioBlocked(false);
    }
  }, []);

  // Lightweight GPU-friendly particle network canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let animId = 0;
    let w = 0;
    let h = 0;
    const MAX_DIST_SQ = 120 * 120;
    let particles: { x: number; y: number; vx: number; vy: number; r: number }[] = [];

    const resizeCanvas = () => {
      w = canvas.width = window.innerWidth;
      h = canvas.height = window.innerHeight;
      const count = Math.min(28, Math.max(14, Math.floor((w * h) / 42000)));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        vx: (Math.random() - 0.5) * 0.32,
        vy: (Math.random() - 0.5) * 0.32,
        r: Math.random() * 1.4 + 0.7,
      }));
    };

    const drawParticles = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.42)';
      ctx.lineWidth = 0.75;

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > w) p.vx *= -1;
        if (p.y < 0 || p.y > h) p.vy *= -1;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < MAX_DIST_SQ) {
            const alpha = (1 - distSq / MAX_DIST_SQ) * 0.13;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(56, 189, 248, ${alpha.toFixed(3)})`;
            ctx.stroke();
          }
        }
      }
      animId = window.requestAnimationFrame(drawParticles);
    };

    window.addEventListener('resize', resizeCanvas, { passive: true });
    resizeCanvas();
    animId = window.requestAnimationFrame(drawParticles);

    return () => {
      window.removeEventListener('resize', resizeCanvas);
      window.cancelAnimationFrame(animId);
    };
  }, []);

  // rAF-throttled mouse 3D tilt (zero getBoundingClientRect reflows per event)
  useEffect(() => {
    let rafId = 0;
    let lastX = 0;
    let lastY = 0;
    let scheduled = false;

    const applyTilt = () => {
      scheduled = false;
      if (exiting || !logoCardRef.current) return;
      const cx = window.innerWidth / 2;
      const cy = window.innerHeight / 2;
      const rx = Math.max(-8, Math.min(8, ((lastY - cy) / 36) * -1));
      const ry = Math.max(-8, Math.min(8, (lastX - cx) / 36));
      logoCardRef.current.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
    };

    const handleMouseMove = (e: MouseEvent) => {
      lastX = e.clientX;
      lastY = e.clientY;
      if (!scheduled) {
        scheduled = true;
        rafId = window.requestAnimationFrame(applyTilt);
      }
    };

    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [exiting]);

  // Opening logo music playback synced with splash progress & clean exit
  useEffect(() => {
    finishedRef.current = false;
    audioStartedRef.current = false;

    const audio = audioRef.current;
    if (audio) {
      audio.currentTime = 0;
      audio.muted = !audioService.enabled;
    }

    if (audioService.enabled) {
      tryPlayLogoAudio();
    }

    // Unlock and start audio on the first gesture if autoplay was blocked
    const onFirstGesture = () => {
      assistantEventBus.unlockAudioSync();
      if (!audioStartedRef.current && audioService.enabled) {
        tryPlayLogoAudio();
      }
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true, once: true });
    window.addEventListener('keydown', onFirstGesture, { passive: true, once: true });

    // Smooth visual progress fallback if audio autoplay is blocked or muted
    const fallbackStart = Date.now();
    const fallbackDurationMs = 4600;
    const tickId = window.setInterval(() => {
      if (finishedRef.current) return;
      const el = audioRef.current;
      if (el && !el.paused && el.duration && Number.isFinite(el.duration) && el.duration > 0) {
        const pct = Math.min(99, Math.max(8, Math.round((el.currentTime / el.duration) * 100)));
        setProgress(pct);
        setStatusText(getStepTextForProgress(pct));
      } else {
        const elapsed = Date.now() - fallbackStart;
        const pct = Math.min(98, Math.max(8, Math.round((elapsed / fallbackDurationMs) * 100)));
        setProgress(pct);
        setStatusText(getStepTextForProgress(pct));
        if (elapsed >= fallbackDurationMs) {
          finishSplash();
        }
      }
    }, 80);

    // Hard safety cap so splash never hangs even if audio fails to emit 'ended'
    const safetyTimer = window.setTimeout(() => {
      finishSplash();
    }, 10500);

    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('keydown', onFirstGesture);
      window.clearInterval(tickId);
      window.clearTimeout(safetyTimer);
      if (audio) {
        try {
          audio.pause();
        } catch {
          // ignore
        }
      }
    };
  }, [finishSplash, tryPlayLogoAudio]);

  const handleToggleSound = () => {
    assistantEventBus.unlockAudioSync();
    const next = !soundEnabled;
    audioService.enabled = next;
    setSoundEnabled(next);
    const audio = audioRef.current;
    if (audio) {
      audio.muted = !next;
      if (next && audio.paused && !finishedRef.current) {
        tryPlayLogoAudio();
      }
    }
  };

  return (
    <section
      id="splash-screen"
      data-testid="tg-splash-screen"
      aria-label="TG Yazar Kasa POS Kurumsal Açılış"
      onPointerDown={() => {
        assistantEventBus.unlockAudioSync();
        if (audioBlocked && soundEnabled) {
          tryPlayLogoAudio();
        }
      }}
      className={`fixed inset-0 z-[100] flex flex-col items-center justify-center p-6 select-none overflow-hidden transition-all duration-300 ease-out ${
        exiting ? 'opacity-0 scale-[1.02] pointer-events-none' : 'opacity-100 scale-100'
      }`}
      style={{
        background:
          'radial-gradient(circle at 50% 45%, rgba(6, 20, 54, 0.96) 0%, rgba(2, 7, 20, 1) 80%)',
      }}
    >
      {/* Opening logo reveal audio */}
      <audio
        ref={audioRef}
        src={OPENING_LOGO_AUDIO_SRC}
        preload="auto"
        autoPlay
        playsInline
        onPlay={() => {
          audioStartedRef.current = true;
          setAudioBlocked(false);
        }}
        onEnded={finishSplash}
        onError={() => {
          // Audio failed to load; fallback progress interval completes splash cleanly
          setAudioBlocked(false);
        }}
      />

      {/* Live Network Particle Canvas */}
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none z-0"
      />

      {/* Ambient Breathing Glow */}
      <div className="splash-ambient-glow z-[1]" />

      {/* Top Controls (Sound + Skip) */}
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={handleToggleSound}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center gap-1.5 cursor-pointer transition-colors ${
            audioBlocked && soundEnabled
              ? 'bg-sky-600/85 hover:bg-sky-500 border-sky-300 text-white animate-pulse'
              : 'bg-slate-900/80 hover:bg-slate-800 border-slate-700/80 text-slate-200'
          }`}
        >
          {soundEnabled ? (
            <Volume2 className="w-3.5 h-3.5 text-sky-300" />
          ) : (
            <VolumeX className="w-3.5 h-3.5 text-slate-400" />
          )}
          <span>
            {!soundEnabled ? 'Ses: Kapalı' : audioBlocked ? 'Sesi Başlat' : 'Ses: Açık'}
          </span>
        </button>

        <button
          type="button"
          data-testid="splash-skip-btn"
          onClick={finishSplash}
          className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-200 flex items-center gap-1 cursor-pointer transition-colors"
        >
          <span>Geç</span>
          <FastForward className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* 3D Interactive Telemetry Stage */}
      <div className="relative z-10 flex flex-col items-center">
        <div
          className="relative w-[260px] h-[260px] sm:w-[280px] sm:h-[280px] flex items-center justify-center"
          style={{ perspective: '1000px' }}
        >
          <svg
            className="splash-orbital-svg absolute -inset-[26px] w-[calc(100%+52px)] h-[calc(100%+52px)] pointer-events-none"
            viewBox="0 0 300 300"
            fill="none"
          >
            <defs>
              <linearGradient id="tgSplashRingGrad" x1="0" y1="0" x2="300" y2="300">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.85" />
                <stop offset="50%" stopColor="#2563eb" stopOpacity="0.15" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.85" />
              </linearGradient>
            </defs>
            <circle
              className="splash-ring-pulse"
              cx="150"
              cy="150"
              r="120"
              stroke="#38bdf8"
              strokeWidth="1"
              strokeOpacity="0.45"
            />
            <circle
              className="splash-ring-outer"
              cx="150"
              cy="150"
              r="140"
              stroke="url(#tgSplashRingGrad)"
              strokeWidth="1.2"
              strokeDasharray="14 8 4 8"
            />
            <circle
              className="splash-ring-inner"
              cx="150"
              cy="150"
              r="126"
              stroke="#60a5fa"
              strokeWidth="1"
              strokeOpacity="0.35"
              strokeDasharray="46 18 8 18"
            />
          </svg>

          {/* Instant Transparent PNG Logo */}
          <div
            ref={logoCardRef}
            className="splash-logo-float-wrap relative w-[220px] h-[220px] sm:w-[236px] sm:h-[236px] flex items-center justify-center"
          >
            <img
              src="/assets/aistudio/tg-logo-seffaf_8af6fcf2.png"
              alt="TG Yazar Kasa POS Logosu"
              loading="eager"
              decoding="sync"
              fetchPriority="high"
              className="splash-logo-png w-full h-full object-contain block"
            />
            <div className="splash-logo-shine-mask" aria-hidden="true">
              <div className="splash-shine-beam" />
            </div>
          </div>
        </div>

        {/* Brand Metadata + 4-Stage Telemetry Bar */}
        <div className="splash-brand-meta mt-5 text-center">
          <p className="text-[11px] font-mono uppercase tracking-[0.26em] text-sky-400/90">
            Kurumsal Ödeme Terminali
          </p>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white mt-1.5">
            TG YAZAR KASA POS
          </h1>

          <div className="w-[min(300px,80vw)] h-[3px] bg-slate-400/15 rounded-full overflow-hidden mx-auto mt-4 mb-2.5">
            <div
              className="h-full rounded-full transition-[width] duration-200 ease-out"
              style={{
                width: `${progress}%`,
                background: 'linear-gradient(90deg, #2563eb, #38bdf8, #e0f2fe)',
                boxShadow: '0 0 14px rgba(56, 189, 248, 0.85)',
              }}
            />
          </div>

          <p className="text-[11px] sm:text-xs font-mono text-slate-400 tracking-wide min-h-[18px]">
            {statusText}
          </p>
        </div>
      </div>

      {/* Compliance Footer */}
      <div className="absolute bottom-5 left-0 right-0 z-10 flex items-center justify-center gap-2 text-[10px] sm:text-[11px] font-mono text-slate-400/90 tracking-wider">
        <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
        <span>v {APP_VERSION} • 256-BIT TLS • PCI-DSS READY • GİB E-BELGE</span>
      </div>
    </section>
  );
};
