import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Crop,
  Loader2,
  Maximize2,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  captureVideoFrameForCrop,
  cropAndCompressReceiptDataUrl,
  detectReceiptCropRect,
  NormalizedCropRect,
  readReceiptFileForCrop,
  rotateReceiptImage90,
} from '../utils/rosterAndMedia';

interface ReceiptPhotoPickerProps {
  label?: string;
  value?: string;
  onChange: (dataUrl: string | undefined) => void;
  onBusyChange?: (busy: boolean) => void;
  onNotify?: (message: string, type?: 'success' | 'info' | 'error') => void;
  onPreview?: (dataUrl: string) => void;
  compact?: boolean;
}

type DragHandle =
  | 'move'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'n'
  | 's'
  | 'e'
  | 'w';

interface DragSession {
  handle: DragHandle;
  startX: number;
  startY: number;
  originRect: NormalizedCropRect;
  boxWidth: number;
  boxHeight: number;
}

const DEFAULT_CROP: NormalizedCropRect = { x: 0.08, y: 0.06, w: 0.84, h: 0.88 };
const FULL_CROP: NormalizedCropRect = { x: 0, y: 0, w: 1, h: 1 };
const MIN_CROP_SIZE = 0.14;

export const ReceiptPhotoPicker: React.FC<ReceiptPhotoPickerProps> = ({
  label = 'রশিদ / মেমোর ছবি (ঐচ্ছিক)',
  value,
  onChange,
  onBusyChange,
  onNotify,
  onPreview,
  compact = false,
}) => {
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const nativeCameraInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cropStageRef = useRef<HTMLDivElement>(null);
  const dragSessionRef = useRef<DragSession | null>(null);

  const [compressing, setCompressing] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [capturedRaw, setCapturedRaw] = useState<string | null>(null);
  const [captureSourceKind, setCaptureSourceKind] = useState<'camera' | 'file'>('camera');
  const [cropRect, setCropRect] = useState<NormalizedCropRect>(DEFAULT_CROP);
  const [detectingCrop, setDetectingCrop] = useState(false);
  const [applyingCrop, setApplyingCrop] = useState(false);
  const [internalPreviewOpen, setInternalPreviewOpen] = useState(false);

  const stopCameraStream = useCallback(() => {
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const setBusy = useCallback(
    (busy: boolean) => {
      setCompressing(busy);
      onBusyChange?.(busy);
    },
    [onBusyChange]
  );

  const startCameraStream = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCameraStream();
      setCameraLoading(true);
      setCameraError(null);

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setCameraLoading(false);
        setCameraError(
          'এই ব্রাউজারে সরাসরি ক্যামেরা সমর্থিত নয়। নিচের বাটন থেকে ডিভাইস ক্যামেরা খুলুন।'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1280 },
              height: { ideal: 960 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {
            // Autoplay promise may settle once metadata loads
          });
        }
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'ক্যামেরার অনুমতি পাওয়া যায়নি। ব্রাউজার সেটিংস থেকে অনুমতি দিন অথবা নিচের বাটন ব্যবহার করুন।'
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setCameraError('এই ডিভাইসে কোনো ক্যামেরা পাওয়া যায়নি। নিচ থেকে ছবি আপলোড করুন।');
        } else {
          setCameraError(
            'ক্যামেরা চালু করা যায়নি। নিচের বাটন দিয়ে ডিভাইস ক্যামেরা বা ছবি বেছে নিন।'
          );
        }
      } finally {
        setCameraLoading(false);
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (cameraOpen && !capturedRaw) {
      void startCameraStream(facingMode);
    } else {
      stopCameraStream();
    }
    return () => {
      stopCameraStream();
    };
  }, [cameraOpen, capturedRaw, facingMode, startCameraStream, stopCameraStream]);

  const closeCameraModal = useCallback(() => {
    stopCameraStream();
    dragSessionRef.current = null;
    setCapturedRaw(null);
    setCameraError(null);
    setCameraOpen(false);
  }, [stopCameraStream]);

  const openAutoCropForImage = useCallback(
    async (rawDataUrl: string, sourceKind: 'camera' | 'file') => {
      stopCameraStream();
      setCaptureSourceKind(sourceKind);
      setCapturedRaw(rawDataUrl);
      setCropRect(DEFAULT_CROP);
      setCameraError(null);
      setCameraOpen(true);
      setDetectingCrop(true);
      try {
        const detected = await detectReceiptCropRect(rawDataUrl);
        setCropRect(detected);
      } finally {
        setDetectingCrop(false);
      }
    },
    [stopCameraStream]
  );

  const handleFilePicked = async (file: File | undefined, inputEl: HTMLInputElement | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const rawDataUrl = await readReceiptFileForCrop(file);
      await openAutoCropForImage(rawDataUrl, 'file');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'রশিদের ছবি খোলা যায়নি।', 'error');
    } finally {
      setBusy(false);
      if (inputEl) inputEl.value = '';
    }
  };

  const handleOpenCamera = () => {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      nativeCameraInputRef.current?.click();
      return;
    }
    setCapturedRaw(null);
    setCameraError(null);
    setCaptureSourceKind('camera');
    setCameraOpen(true);
  };

  const handleCaptureSnapshot = () => {
    if (!videoRef.current) return;
    try {
      const raw = captureVideoFrameForCrop(videoRef.current);
      void openAutoCropForImage(raw, 'camera');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'ছবি তোলা যায়নি।', 'error');
    }
  };

  const handleReRunAutoCrop = async () => {
    if (!capturedRaw || detectingCrop) return;
    setDetectingCrop(true);
    try {
      const detected = await detectReceiptCropRect(capturedRaw);
      setCropRect(detected);
    } finally {
      setDetectingCrop(false);
    }
  };

  const handleRotateCaptured = async () => {
    if (!capturedRaw || detectingCrop || applyingCrop) return;
    setDetectingCrop(true);
    try {
      const rotated = await rotateReceiptImage90(capturedRaw);
      setCapturedRaw(rotated);
      const detected = await detectReceiptCropRect(rotated);
      setCropRect(detected);
    } catch {
      onNotify?.('ছবি ঘোরানো যায়নি।', 'error');
    } finally {
      setDetectingCrop(false);
    }
  };

  const handleUseCaptured = async () => {
    if (!capturedRaw || applyingCrop) return;
    setApplyingCrop(true);
    setBusy(true);
    try {
      const croppedDataUrl = await cropAndCompressReceiptDataUrl(capturedRaw, cropRect);
      onChange(croppedDataUrl);
      onNotify?.('✂️ ক্রপ করা রশিদের ছবি সংযুক্ত হয়েছে!', 'success');
      closeCameraModal();
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'ক্রপ করা ছবি সেভ করা যায়নি।',
        'error'
      );
    } finally {
      setApplyingCrop(false);
      setBusy(false);
    }
  };

  const handleRetake = () => {
    if (captureSourceKind === 'file') {
      closeCameraModal();
      uploadInputRef.current?.click();
      return;
    }
    setCapturedRaw(null);
  };

  const startCropDrag = (handle: DragHandle, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const stageEl = cropStageRef.current;
    if (!stageEl) return;
    const rect = stageEl.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    dragSessionRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      originRect: { ...cropRect },
      boxWidth: rect.width,
      boxHeight: rect.height,
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;

      const dx = (moveEvent.clientX - session.startX) / session.boxWidth;
      const dy = (moveEvent.clientY - session.startY) / session.boxHeight;
      const orig = session.originRect;
      const origRight = orig.x + orig.w;
      const origBottom = orig.y + orig.h;

      if (session.handle === 'move') {
        const nextX = Math.max(0, Math.min(1 - orig.w, orig.x + dx));
        const nextY = Math.max(0, Math.min(1 - orig.h, orig.y + dy));
        setCropRect({ x: nextX, y: nextY, w: orig.w, h: orig.h });
        return;
      }

      let left = orig.x;
      let top = orig.y;
      let right = origRight;
      let bottom = origBottom;

      if (session.handle.includes('w')) {
        left = Math.max(0, Math.min(origRight - MIN_CROP_SIZE, orig.x + dx));
      }
      if (session.handle.includes('e')) {
        right = Math.min(1, Math.max(orig.x + MIN_CROP_SIZE, origRight + dx));
      }
      if (session.handle.includes('n')) {
        top = Math.max(0, Math.min(origBottom - MIN_CROP_SIZE, orig.y + dy));
      }
      if (session.handle.includes('s')) {
        bottom = Math.min(1, Math.max(orig.y + MIN_CROP_SIZE, origBottom + dy));
      }

      setCropRect({
        x: left,
        y: top,
        w: Math.max(MIN_CROP_SIZE, right - left),
        h: Math.max(MIN_CROP_SIZE, bottom - top),
      });
    };

    const handlePointerUp = () => {
      dragSessionRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  };

  const handleClear = () => {
    onChange(undefined);
    if (uploadInputRef.current) uploadInputRef.current.value = '';
    if (nativeCameraInputRef.current) nativeCameraInputRef.current.value = '';
  };

  const handleThumbClick = () => {
    if (!value) return;
    if (onPreview) onPreview(value);
    else setInternalPreviewOpen(true);
  };

  const cropAreaPct = Math.round(cropRect.w * cropRect.h * 100);

  return (
    <div>
      {label && (
        <label className="block text-xs font-semibold text-slate-700 mb-1.5">{label}</label>
      )}

      {/* Hidden Gallery / File Picker */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        disabled={compressing}
        onChange={(e) => void handleFilePicked(e.target.files?.[0], e.target)}
      />

      {/* Hidden Native Device Camera Picker (environment / rear camera fallback) */}
      <input
        ref={nativeCameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        disabled={compressing}
        onChange={(e) => void handleFilePicked(e.target.files?.[0], e.target)}
      />

      {value ? (
        <div
          className={`flex items-center gap-2.5 rounded-xl border border-teal-200 bg-teal-50/50 ${
            compact ? 'p-2' : 'p-2.5'
          }`}
        >
          <img
            src={value}
            alt="রশিদের প্রিভিউ"
            onClick={handleThumbClick}
            className={`${
              compact ? 'w-11 h-11' : 'w-12 h-12'
            } rounded-lg object-cover border border-slate-200 cursor-pointer shrink-0 hover:opacity-90 transition`}
          />
          <div className="flex-1 min-w-0">
            <div className="text-xs text-teal-900 font-semibold truncate">রশিদ সংযুক্ত আছে</div>
            <button
              type="button"
              onClick={handleThumbClick}
              className="text-[11px] text-teal-700 hover:underline cursor-pointer"
            >
              বড় করে দেখুন
            </button>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={compressing}
              onClick={handleOpenCamera}
              title="ক্যামেরা দিয়ে নতুন ছবি তুলুন"
              className="p-1.5 rounded-lg border border-teal-200 bg-white text-teal-700 hover:bg-teal-50 transition cursor-pointer disabled:opacity-50"
            >
              <Camera className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={compressing}
              onClick={() => uploadInputRef.current?.click()}
              title="নতুন ছবি আপলোড করুন"
              className="p-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleClear}
              title="ছবি সরান"
              aria-label="ছবি সরান"
              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-100 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={compressing}
            onClick={() => uploadInputRef.current?.click()}
            className={`${
              compact ? 'min-h-[38px]' : 'min-h-[40px]'
            } px-2.5 py-2 rounded-xl border border-dashed border-slate-300 hover:border-teal-500 bg-slate-50 hover:bg-teal-50/40 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60`}
          >
            {compressing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700 shrink-0" />
            ) : (
              <Upload className="w-3.5 h-3.5 text-slate-600 shrink-0" />
            )}
            <span className="truncate">{compressing ? 'প্রস্তুত হচ্ছে...' : 'ছবি আপলোড'}</span>
          </button>

          <button
            type="button"
            disabled={compressing}
            onClick={handleOpenCamera}
            className={`${
              compact ? 'min-h-[38px]' : 'min-h-[40px]'
            } px-2.5 py-2 rounded-xl border border-dashed border-teal-400 hover:border-teal-600 bg-teal-50/60 hover:bg-teal-50 text-xs font-semibold text-teal-800 flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-60`}
          >
            <Camera className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span className="truncate">ক্যামেরায় তুলুন</span>
          </button>
        </div>
      )}

      {/* Live Camera Capture & Smart Auto-Crop Modal */}
      {cameraOpen && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="রশিদের ছবি তুলুন ও ক্রপ করুন"
        >
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl text-white">
            {/* Modal Header */}
            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                {capturedRaw ? (
                  <Crop className="w-4 h-4 text-teal-400 shrink-0" />
                ) : (
                  <Camera className="w-4 h-4 text-teal-400 shrink-0" />
                )}
                <span className="text-sm font-semibold truncate">
                  {capturedRaw
                    ? 'অটো ক্রপ — ভাউচারের অংশ নির্বাচন'
                    : 'রশিদ / মেমোর ছবি তুলুন'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!capturedRaw && !cameraError && (
                  <button
                    type="button"
                    onClick={() =>
                      setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                    }
                    title="ক্যামেরা পরিবর্তন (সামনে/পেছনে)"
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeCameraModal}
                  aria-label="বন্ধ করুন"
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 transition cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Viewfinder / Auto-Crop Canvas Stage / Error */}
            <div className="relative bg-black aspect-[3/4] max-h-[60vh] w-full flex items-center justify-center overflow-hidden select-none">
              {capturedRaw ? (
                <div className="w-full h-full flex items-center justify-center p-2 sm:p-3">
                  <div
                    ref={cropStageRef}
                    className="relative inline-flex items-center justify-center max-w-full max-h-full touch-none"
                  >
                    <img
                      src={capturedRaw}
                      alt="রশিদ ক্রপ প্রিভিউ"
                      draggable={false}
                      className="max-w-full max-h-[54vh] w-auto h-auto block rounded-md pointer-events-none select-none"
                    />

                    {/* Dimmed outside overlays (top, bottom, left, right) */}
                    <div
                      className="pointer-events-none absolute left-0 right-0 top-0 bg-slate-950/65"
                      style={{ height: `${cropRect.y * 100}%` }}
                    />
                    <div
                      className="pointer-events-none absolute left-0 right-0 bottom-0 bg-slate-950/65"
                      style={{ height: `${Math.max(0, (1 - cropRect.y - cropRect.h) * 100)}%` }}
                    />
                    <div
                      className="pointer-events-none absolute left-0 bg-slate-950/65"
                      style={{
                        top: `${cropRect.y * 100}%`,
                        height: `${cropRect.h * 100}%`,
                        width: `${cropRect.x * 100}%`,
                      }}
                    />
                    <div
                      className="pointer-events-none absolute right-0 bg-slate-950/65"
                      style={{
                        top: `${cropRect.y * 100}%`,
                        height: `${cropRect.h * 100}%`,
                        width: `${Math.max(0, (1 - cropRect.x - cropRect.w) * 100)}%`,
                      }}
                    />

                    {/* Interactive Selection Rectangle & Corner/Edge Drag Handles */}
                    <div
                      onPointerDown={(e) => startCropDrag('move', e)}
                      className="absolute border-2 border-teal-400 cursor-move shadow-[0_0_0_1px_rgba(0,0,0,0.45)] touch-none"
                      style={{
                        left: `${cropRect.x * 100}%`,
                        top: `${cropRect.y * 100}%`,
                        width: `${cropRect.w * 100}%`,
                        height: `${cropRect.h * 100}%`,
                      }}
                    >
                      {/* Rule-of-thirds inner grid lines */}
                      <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                        <div className="border-r border-b border-white/25" />
                        <div className="border-r border-b border-white/25" />
                        <div className="border-b border-white/25" />
                        <div className="border-r border-b border-white/25" />
                        <div className="border-r border-b border-white/25" />
                        <div className="border-b border-white/25" />
                        <div className="border-r border-white/25" />
                        <div className="border-r border-white/25" />
                        <div />
                      </div>

                      {/* 4 Corner Handles (large touch targets) */}
                      <button
                        type="button"
                        aria-label="উপর-বাম কর্নার"
                        onPointerDown={(e) => startCropDrag('nw', e)}
                        className="absolute -top-3 -left-3 w-7 h-7 flex items-center justify-center cursor-nwse-resize touch-none"
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-teal-400 border-2 border-white shadow" />
                      </button>
                      <button
                        type="button"
                        aria-label="উপর-ডান কর্নার"
                        onPointerDown={(e) => startCropDrag('ne', e)}
                        className="absolute -top-3 -right-3 w-7 h-7 flex items-center justify-center cursor-nesw-resize touch-none"
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-teal-400 border-2 border-white shadow" />
                      </button>
                      <button
                        type="button"
                        aria-label="নিচ-বাম কর্নার"
                        onPointerDown={(e) => startCropDrag('sw', e)}
                        className="absolute -bottom-3 -left-3 w-7 h-7 flex items-center justify-center cursor-nesw-resize touch-none"
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-teal-400 border-2 border-white shadow" />
                      </button>
                      <button
                        type="button"
                        aria-label="নিচ-ডান কর্নার"
                        onPointerDown={(e) => startCropDrag('se', e)}
                        className="absolute -bottom-3 -right-3 w-7 h-7 flex items-center justify-center cursor-nwse-resize touch-none"
                      >
                        <span className="w-3.5 h-3.5 rounded-full bg-teal-400 border-2 border-white shadow" />
                      </button>

                      {/* 4 Edge Midpoint Handles */}
                      <button
                        type="button"
                        aria-label="উপরের ধার"
                        onPointerDown={(e) => startCropDrag('n', e)}
                        className="absolute -top-2 left-1/2 -translate-x-1/2 w-10 h-4 flex items-center justify-center cursor-ns-resize touch-none"
                      >
                        <span className="w-6 h-1.5 rounded-full bg-teal-300 border border-white/80" />
                      </button>
                      <button
                        type="button"
                        aria-label="নিচের ধার"
                        onPointerDown={(e) => startCropDrag('s', e)}
                        className="absolute -bottom-2 left-1/2 -translate-x-1/2 w-10 h-4 flex items-center justify-center cursor-ns-resize touch-none"
                      >
                        <span className="w-6 h-1.5 rounded-full bg-teal-300 border border-white/80" />
                      </button>
                      <button
                        type="button"
                        aria-label="বামের ধার"
                        onPointerDown={(e) => startCropDrag('w', e)}
                        className="absolute top-1/2 -left-2 -translate-y-1/2 w-4 h-10 flex items-center justify-center cursor-ew-resize touch-none"
                      >
                        <span className="w-1.5 h-6 rounded-full bg-teal-300 border border-white/80" />
                      </button>
                      <button
                        type="button"
                        aria-label="ডানের ধার"
                        onPointerDown={(e) => startCropDrag('e', e)}
                        className="absolute top-1/2 -right-2 -translate-y-1/2 w-4 h-10 flex items-center justify-center cursor-ew-resize touch-none"
                      >
                        <span className="w-1.5 h-6 rounded-full bg-teal-300 border border-white/80" />
                      </button>
                    </div>

                    {detectingCrop && (
                      <div className="absolute inset-0 bg-slate-950/65 flex flex-col items-center justify-center gap-2 text-xs text-teal-200 rounded-md">
                        <Loader2 className="w-5 h-5 animate-spin text-teal-400" />
                        <span>ভাউচারের অংশ অটো শনাক্ত হচ্ছে...</span>
                      </div>
                    )}
                  </div>
                </div>
              ) : cameraError ? (
                <div className="p-6 text-center space-y-3 max-w-xs">
                  <div className="w-11 h-11 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">{cameraError}</p>
                  <div className="flex flex-col gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Camera className="w-4 h-4" />
                      ফোনের ক্যামেরা খুলুন
                    </button>
                    <button
                      type="button"
                      onClick={() => uploadInputRef.current?.click()}
                      className="min-h-[38px] px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      গ্যালারি থেকে ছবি দিন
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover"
                  />
                  {/* Subtle receipt corner guide */}
                  <div className="pointer-events-none absolute inset-6 border border-white/30 rounded-xl">
                    <span className="absolute -top-0.5 -left-0.5 w-5 h-5 border-t-2 border-l-2 border-teal-400 rounded-tl-lg" />
                    <span className="absolute -top-0.5 -right-0.5 w-5 h-5 border-t-2 border-r-2 border-teal-400 rounded-tr-lg" />
                    <span className="absolute -bottom-0.5 -left-0.5 w-5 h-5 border-b-2 border-l-2 border-teal-400 rounded-bl-lg" />
                    <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 border-b-2 border-r-2 border-teal-400 rounded-br-lg" />
                  </div>
                  {cameraLoading && (
                    <div className="absolute inset-0 bg-slate-950/70 flex flex-col items-center justify-center gap-2 text-xs text-slate-200">
                      <Loader2 className="w-6 h-6 animate-spin text-teal-400" />
                      <span>ক্যামেরা চালু হচ্ছে...</span>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Modal Footer Controls */}
            <div className="px-4 py-3 bg-slate-900 border-t border-slate-800 space-y-2.5">
              {capturedRaw ? (
                <>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
                    <span className="truncate">
                      অটো সিলেকশন ({cropAreaPct}%) — কোণা ধরে ছোট-বড় করতে পারবেন
                    </span>
                  </div>

                  {/* Quick Crop Tool Row */}
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={detectingCrop || applyingCrop}
                      onClick={() => void handleReRunAutoCrop()}
                      className="min-h-[34px] px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-teal-300 inline-flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-50"
                    >
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      অটো ক্রপ
                    </button>
                    <button
                      type="button"
                      disabled={detectingCrop || applyingCrop}
                      onClick={() => setCropRect(FULL_CROP)}
                      className="min-h-[34px] px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 inline-flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-50"
                    >
                      <Maximize2 className="w-3.5 h-3.5 shrink-0" />
                      পূর্ণ ছবি
                    </button>
                    <button
                      type="button"
                      disabled={detectingCrop || applyingCrop}
                      onClick={() => void handleRotateCaptured()}
                      className="min-h-[34px] px-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-slate-200 inline-flex items-center justify-center gap-1 transition cursor-pointer disabled:opacity-50"
                    >
                      <RotateCw className="w-3.5 h-3.5 shrink-0" />
                      ঘোরান ৯০°
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={applyingCrop}
                      onClick={handleRetake}
                      className="min-h-[42px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-4 h-4 shrink-0" />
                      {captureSourceKind === 'camera' ? 'আবার তুলুন' : 'অন্য ছবি'}
                    </button>
                    <button
                      type="button"
                      disabled={detectingCrop || applyingCrop}
                      onClick={() => void handleUseCaptured()}
                      className="min-h-[42px] px-3 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                    >
                      {applyingCrop ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <Check className="w-4 h-4 shrink-0" />
                      )}
                      ক্রপ ও সংযুক্ত
                    </button>
                  </div>
                </>
              ) : !cameraError ? (
                <>
                  <button
                    type="button"
                    disabled={cameraLoading}
                    onClick={handleCaptureSnapshot}
                    className="w-full min-h-[44px] px-5 rounded-xl bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                    ছবি তুলুন
                  </button>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
                    <button
                      type="button"
                      onClick={() => nativeCameraInputRef.current?.click()}
                      className="hover:text-teal-300 underline cursor-pointer"
                    >
                      ফোনের ক্যামেরা অ্যাপ ব্যবহার করুন
                    </button>
                    <button
                      type="button"
                      onClick={() => uploadInputRef.current?.click()}
                      className="hover:text-slate-200 underline cursor-pointer"
                    >
                      ফাইল আপলোড
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={closeCameraModal}
                  className="w-full min-h-[40px] rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
                >
                  বন্ধ করুন
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Built-in Lightbox Preview (when caller does not provide onPreview) */}
      {internalPreviewOpen && value && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setInternalPreviewOpen(false)}
        >
          <div
            className="relative max-w-lg w-full bg-white rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">রশিদ / মেমোর প্রিভিউ</span>
              <button
                type="button"
                onClick={() => setInternalPreviewOpen(false)}
                aria-label="বন্ধ করুন"
                className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-100 p-2 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={value}
                alt="রশিদ প্রিভিউ"
                className="max-w-full max-h-[70vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
