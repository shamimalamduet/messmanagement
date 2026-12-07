import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Loader2,
  RefreshCw,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { compressReceiptImageFile, compressReceiptVideoFrame } from '../utils/rosterAndMedia';

interface ReceiptPhotoPickerProps {
  label?: string;
  value?: string;
  onChange: (dataUrl: string | undefined) => void;
  onBusyChange?: (busy: boolean) => void;
  onNotify?: (message: string, type?: 'success' | 'info' | 'error') => void;
  onPreview?: (dataUrl: string) => void;
  compact?: boolean;
}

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

  const [compressing, setCompressing] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);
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
        setCameraError('এই ব্রাউজারে সরাসরি ক্যামেরা সমর্থিত নয়। নিচের বাটন থেকে ডিভাইস ক্যামেরা খুলুন।');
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
          // Fallback to any available video device if preferred facingMode fails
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
          setCameraError('ক্যামেরা চালু করা যায়নি। নিচের বাটন দিয়ে ডিভাইস ক্যামেরা বা ছবি বেছে নিন।');
        }
      } finally {
        setCameraLoading(false);
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (cameraOpen && !capturedPreview) {
      void startCameraStream(facingMode);
    } else {
      stopCameraStream();
    }
    return () => {
      stopCameraStream();
    };
  }, [cameraOpen, capturedPreview, facingMode, startCameraStream, stopCameraStream]);

  const closeCameraModal = useCallback(() => {
    stopCameraStream();
    setCapturedPreview(null);
    setCameraError(null);
    setCameraOpen(false);
  }, [stopCameraStream]);

  const handleFilePicked = async (file: File | undefined, inputEl: HTMLInputElement | null) => {
    if (!file) return;
    setBusy(true);
    try {
      const compressed = await compressReceiptImageFile(file);
      onChange(compressed);
      onNotify?.('🧾 রশিদের ছবি সংযুক্ত হয়েছে!', 'success');
      if (cameraOpen) closeCameraModal();
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'রশিদের ছবি আপলোড করা যায়নি।', 'error');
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
    setCapturedPreview(null);
    setCameraError(null);
    setCameraOpen(true);
  };

  const handleCaptureSnapshot = () => {
    if (!videoRef.current) return;
    try {
      const compressed = compressReceiptVideoFrame(videoRef.current);
      stopCameraStream();
      setCapturedPreview(compressed);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'ছবি তোলা যায়নি।', 'error');
    }
  };

  const handleUseCaptured = () => {
    if (!capturedPreview) return;
    onChange(capturedPreview);
    onNotify?.('📸 ক্যামেরায় তোলা রশিদের ছবি সংযুক্ত হয়েছে!', 'success');
    closeCameraModal();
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
            <span className="truncate">{compressing ? 'কমপ্রেস হচ্ছে...' : 'ছবি আপলোড'}</span>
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

      {/* Live Camera Capture Modal */}
      {cameraOpen && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="রশিদের ছবি তুলুন"
        >
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl overflow-hidden shadow-2xl text-white">
            {/* Modal Header */}
            <div className="px-4 py-3 flex items-center justify-between gap-2 border-b border-slate-800">
              <div className="flex items-center gap-2 min-w-0">
                <Camera className="w-4 h-4 text-teal-400 shrink-0" />
                <span className="text-sm font-semibold truncate">রশিদ / মেমোর ছবি তুলুন</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!capturedPreview && !cameraError && (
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

            {/* Viewfinder / Captured Preview / Error */}
            <div className="relative bg-black aspect-[3/4] max-h-[62vh] w-full flex items-center justify-center overflow-hidden">
              {capturedPreview ? (
                <img
                  src={capturedPreview}
                  alt="তোলা রশিদের প্রিভিউ"
                  className="w-full h-full object-contain bg-black"
                />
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
            <div className="px-4 py-3.5 bg-slate-900 border-t border-slate-800 space-y-2.5">
              {capturedPreview ? (
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setCapturedPreview(null)}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <RotateCcw className="w-4 h-4" />
                    আবার তুলুন
                  </button>
                  <button
                    type="button"
                    onClick={handleUseCaptured}
                    className="min-h-[42px] px-4 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    ছবি সংযুক্ত করুন
                  </button>
                </div>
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
