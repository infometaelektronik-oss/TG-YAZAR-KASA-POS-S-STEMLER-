import React, { useEffect, useRef, useState } from 'react';
import { BrowserMultiFormatReader } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { Camera, Flashlight, Focus, RefreshCw, X, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { BarcodeSymbology, classifyBarcodeSymbology } from '../../services/universalScanner';

interface CameraBarcodeModalProps {
  isOpen: boolean;
  title?: string;
  onDetected: (code: string, symbology: BarcodeSymbology) => void;
  onClose: () => void;
}

export const CameraBarcodeModal: React.FC<CameraBarcodeModalProps> = ({
  isOpen,
  title = 'Kamera ile Barkod / QR Tara',
  onDetected,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const resolvedRef = useRef(false);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [statusText, setStatusText] = useState('Kamera başlatılıyor...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [detectedBadge, setDetectedBadge] = useState<string | null>(null);

  const stopTracks = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopTracks();
      resolvedRef.current = false;
      setTorchOn(false);
      setDetectedBadge(null);
      return;
    }

    let cancelled = false;
    let rafTimer: any = null;
    resolvedRef.current = false;
    setErrorMsg(null);
    setStatusText('Kamera açılıyor...');

    const handleDecodeHit = (rawCode: string) => {
      const cleaned = rawCode.trim();
      if (!cleaned || resolvedRef.current || cancelled) return;
      resolvedRef.current = true;
      const symbology = classifyBarcodeSymbology(cleaned);
      setDetectedBadge(`${symbology}: ${cleaned}`);
      stopTracks();
      setTimeout(() => {
        if (!cancelled) {
          onDetected(cleaned, symbology);
          onClose();
        }
      }, 140);
    };

    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('Bu tarayıcıda kamera erişimi desteklenmiyor (HTTPS veya localhost gerekir).');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => {});
        }

        const track = stream.getVideoTracks()[0];
        if (track) {
          try {
            const caps = typeof track.getCapabilities === 'function' ? (track.getCapabilities() as any) : {};
            setTorchSupported(Boolean(caps?.torch));
            // Apply continuous autofocus & exposure compensation when hardware supports it
            const adv: any[] = [];
            if (Array.isArray(caps?.focusMode) && caps.focusMode.includes('continuous')) {
              adv.push({ focusMode: 'continuous' });
            }
            if (adv.length > 0) {
              await track.applyConstraints({ advanced: adv } as any).catch(() => {});
            }
          } catch {
            // ignore unsupported constraints
          }
        }

        setStatusText('Barkodu veya QR kodu çerçeve içine getirin (eğik açı desteklenir)...');

        const NativeDetector = (window as any).BarcodeDetector;
        let nativeDetector: any = null;
        if (NativeDetector) {
          try {
            nativeDetector = new NativeDetector({
              formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'],
            });
          } catch {
            nativeDetector = new NativeDetector();
          }
        }

        const hints = new Map();
        hints.set(DecodeHintType.TRY_HARDER, true);
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.ITF,
          BarcodeFormat.QR_CODE,
        ]);
        const zxingReader = new BrowserMultiFormatReader(hints);

        const scanFrame = async () => {
          if (cancelled || resolvedRef.current) return;
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (!v || v.readyState < 2 || v.videoWidth === 0) {
            rafTimer = setTimeout(scanFrame, 150);
            return;
          }

          try {
            if (nativeDetector) {
              const detected = await nativeDetector.detect(v);
              if (Array.isArray(detected) && detected.length > 0 && detected[0]?.rawValue) {
                handleDecodeHit(detected[0].rawValue);
                return;
              }
            }

            if (canvas) {
              const w = Math.min(720, v.videoWidth);
              const h = Math.round((w / v.videoWidth) * v.videoHeight);
              canvas.width = w;
              canvas.height = h;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                // Boost contrast slightly for low-light/angled barcodes
                ctx.filter = 'contrast(1.18) brightness(1.06)';
                ctx.drawImage(v, 0, 0, w, h);
                try {
                  const res = zxingReader.decodeFromCanvas(canvas);
                  if (res?.getText()) {
                    handleDecodeHit(res.getText());
                    return;
                  }
                } catch {
                  // No barcode in this frame yet
                }
              }
            }
          } catch {
            // continue scanning
          }

          rafTimer = setTimeout(scanFrame, 140);
        };

        rafTimer = setTimeout(scanFrame, 200);
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(
            err?.name === 'NotAllowedError'
              ? 'Kamera izni reddedildi. Tarayıcı ayarlarından kamera izni verin.'
              : err?.message || 'Kamera açılamadı.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      if (rafTimer) clearTimeout(rafTimer);
      stopTracks();
    };
  }, [isOpen, facingMode]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] } as any);
      setTorchOn(next);
    } catch {
      // ignore if unsupported
    }
  };

  const triggerManualFocus = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ focusMode: 'single-shot' }] } as any);
      setStatusText('Odak yenilendi...');
    } catch {
      setStatusText('Otomatik odak aktif');
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3">
      <div className="bg-slate-900 text-white w-full max-w-md rounded-md border border-slate-700 shadow-2xl overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-extrabold">
            <Camera className="w-4 h-4 text-emerald-400" />
            <span>{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-2.5">
          {errorMsg ? (
            <div className="p-3 rounded bg-red-950/70 border border-red-600 text-red-200 text-xs font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          ) : (
            <div className="relative rounded overflow-hidden bg-black border border-slate-700 aspect-video flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />
              {/* Reticle overlay */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-3/4 h-28 border-2 border-emerald-400/85 rounded-sm shadow-[0_0_0_9999px_rgba(0,0,0,0.35)] relative">
                  <div className="absolute inset-x-2 top-1/2 h-0.5 bg-red-500/80" />
                </div>
              </div>
              {detectedBadge && (
                <div className="absolute bottom-2 inset-x-3 px-3 py-1.5 rounded bg-emerald-700 text-white text-xs font-mono font-bold flex items-center justify-center gap-1.5 shadow">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{detectedBadge}</span>
                </div>
              )}
            </div>
          )}

          <div className="text-[11px] text-slate-300 font-medium text-center">{statusText}</div>

          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              className="py-2 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Kamera Çevir</span>
            </button>

            <button
              type="button"
              onClick={triggerManualFocus}
              className="py-2 px-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer"
            >
              <Focus className="w-3.5 h-3.5" />
              <span>Odakla</span>
            </button>

            <button
              type="button"
              disabled={!torchSupported}
              onClick={toggleTorch}
              className={`py-2 px-2 rounded border text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40 ${
                torchOn
                  ? 'bg-amber-500 text-slate-950 border-amber-300'
                  : 'bg-slate-800 hover:bg-slate-700 border-slate-600 text-white'
              }`}
            >
              <Flashlight className="w-3.5 h-3.5" />
              <span>{torchOn ? 'Flaş Açık' : 'Flaş'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
