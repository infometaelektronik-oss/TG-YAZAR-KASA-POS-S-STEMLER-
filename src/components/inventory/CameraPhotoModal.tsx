import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, RefreshCw, RotateCcw, X, AlertTriangle } from 'lucide-react';

interface CameraPhotoModalProps {
  isOpen: boolean;
  onCaptured: (compressedDataUrl: string) => void;
  onClose: () => void;
}

export const CameraPhotoModal: React.FC<CameraPhotoModalProps> = ({
  isOpen,
  onCaptured,
  onClose,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [sizeKb, setSizeKb] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
      setPreviewDataUrl(null);
      setSizeKb(null);
      return;
    }
    if (previewDataUrl) {
      stopTracks();
      return;
    }

    let cancelled = false;
    setErrorMsg(null);
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setErrorMsg('Tarayıcı kamera fotoğraf çekimini desteklemiyor.');
        return;
      }
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode }, width: { ideal: 1024 }, height: { ideal: 1024 } },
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
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err: any) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Kamera erişimi alınamadı.');
        }
      }
    })();

    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [isOpen, facingMode, previewDataUrl]);

  const handleCaptureFrame = () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) return;

    const maxDim = 480;
    const scale = Math.min(1, maxDim / Math.max(v.videoWidth, v.videoHeight));
    const width = Math.max(120, Math.round(v.videoWidth * scale));
    const height = Math.max(120, Math.round(v.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(v, 0, 0, width, height);
    // Compressed JPEG keeps product image fast & lightweight while preserving crisp detail
    const compressed = canvas.toDataURL('image/jpeg', 0.82);
    setPreviewDataUrl(compressed);
    setSizeKb(Math.round((compressed.length * 3) / 4 / 1024));
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3">
      <div className="bg-slate-900 text-white w-full max-w-md rounded-md border border-slate-700 shadow-2xl overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-extrabold">
            <Camera className="w-4 h-4 text-sky-400" />
            <span>Kameradan Ürün Fotoğrafı Çek</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-slate-800 text-slate-300 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-3">
          {errorMsg ? (
            <div className="p-3 rounded bg-red-950/70 border border-red-600 text-red-200 text-xs font-semibold flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 flex-shrink-0 text-red-400" />
              <span>{errorMsg}</span>
            </div>
          ) : previewDataUrl ? (
            <div className="space-y-1.5 text-center">
              <div className="rounded overflow-hidden bg-white border border-slate-700 aspect-square max-h-72 mx-auto flex items-center justify-center">
                <img src={previewDataUrl} alt="Çekilen Ürün" className="w-full h-full object-contain" />
              </div>
              {sizeKb !== null && (
                <div className="text-[11px] font-mono text-emerald-300 font-bold">
                  Optimize Edildi: ~{sizeKb} KB (480px Sıkıştırılmış JPEG)
                </div>
              )}
            </div>
          ) : (
            <div className="rounded overflow-hidden bg-black border border-slate-700 aspect-video flex items-center justify-center">
              <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
            </div>
          )}

          {!previewDataUrl ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                className="px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Kamera Değiştir</span>
              </button>
              <button
                type="button"
                disabled={Boolean(errorMsg)}
                onClick={handleCaptureFrame}
                className="flex-1 py-2 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>Fotoğraf Çek</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreviewDataUrl(null)}
                className="px-3 py-2 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Yeniden Çek</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onCaptured(previewDataUrl);
                  onClose();
                }}
                className="flex-1 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Check className="w-4 h-4" />
                <span>Bu Fotoğrafı Ürüne Kaydet</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
