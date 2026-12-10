import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  showFallbackAlways?: boolean;
  isPortal?: boolean;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  showFallbackAlways = false,
  isPortal = false,
  onToast,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  if (isInstalled) {
    return null;
  }

  const appLabel = isPortal ? 'বর্ডার পোর্টাল অ্যাপ' : 'মেসখাতা ম্যানেজার অ্যাপ';
  const isOnPortalRoute =
    typeof window !== 'undefined' &&
    window.location.pathname.toLowerCase().startsWith('/border');

  const handleInstallClick = async () => {
    if (isPortal && !isOnPortalRoute) {
      if (typeof window !== 'undefined') {
        window.location.assign('/border/');
      }
      return;
    }
    if (isInstallable) {
      const ok = await install();
      if (ok && onToast) {
        onToast(`📱 ${appLabel} সফলভাবে ইনস্টল হয়েছে!`, 'success');
      }
      return;
    }
    setShowGuideModal(true);
  };

  if (!isInstallable && !isIOS && !showFallbackAlways) {
    return null;
  }

  const buttonClass = compact
    ? isPortal
      ? 'inline-flex items-center gap-1.5 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800 px-2.5 py-2 text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap'
      : 'inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 px-2.5 py-2 text-xs font-semibold transition cursor-pointer shrink-0 whitespace-nowrap'
    : isPortal
      ? 'inline-flex items-center justify-center gap-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white px-4 py-2.5 text-sm font-semibold transition cursor-pointer shadow-xs'
      : 'inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-4 py-2.5 text-sm font-semibold transition cursor-pointer shadow-xs';

  return (
    <>
      <button
        type="button"
        onClick={() => void handleInstallClick()}
        title={`${appLabel} হিসেবে ইনস্টল করুন`}
        className={buttonClass}
      >
        {isIOS ? <Smartphone className="w-4 h-4 shrink-0" /> : <Download className="w-4 h-4 shrink-0" />}
        <span className={compact ? 'hidden sm:inline' : ''}>
          {isInstallable
            ? isPortal
              ? 'পোর্টাল ইনস্টল'
              : 'অ্যাপ ইনস্টল'
            : isIOS
              ? 'হোম স্ক্রিনে যোগ'
              : 'অ্যাপ ইনস্টল গাইড'}
        </span>
      </button>

      {showGuideModal && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuideModal(false);
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    isPortal ? 'bg-sky-50 text-sky-700' : 'bg-teal-50 text-teal-700'
                  }`}
                >
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {appLabel} ইনস্টল করুন
                  </h3>
                  <p className="text-xs text-slate-500">
                    {isPortal
                      ? 'শুধুমাত্র মিল, মিল অফ ও বাজার এন্ট্রির জন্য আলাদা অ্যাপ'
                      : 'প্লে-স্টোর ছাড়াই সরাসরি হোম স্ক্রিনে ব্যবহার করুন'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 transition cursor-pointer"
                aria-label="বন্ধ করুন"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-xs sm:text-sm text-slate-700 space-y-2 list-decimal pl-5 leading-relaxed">
                <li>
                  Safari ব্রাউজারের নিচে <strong>Share (শেয়ার)</strong> আইকনে ট্যাপ করুন।
                </li>
                <li>
                  নিচে স্ক্রল করে <strong>Add to Home Screen</strong> নির্বাচন করুন।
                </li>
                <li>
                  উপরে <strong>Add</strong> চাপুন — অ্যাপটি আলাদা আইকন হিসেবে হোম স্ক্রিনে চলে আসবে।
                </li>
              </ol>
            ) : (
              <ol className="text-xs sm:text-sm text-slate-700 space-y-2 list-decimal pl-5 leading-relaxed">
                <li>
                  Chrome/Edge ব্রাউজারের উপরে ডানপাশে <strong>মেনু (⋮)</strong> আইকনে ট্যাপ করুন।
                </li>
                <li>
                  <strong>Install app</strong> বা <strong>Add to Home screen</strong> চাপুন।
                </li>
                <li>
                  <strong>Install</strong> নিশ্চিত করলে এটি আলাদা অ্যাপ হিসেবে চালু হবে।
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 py-2.5 text-sm font-semibold transition cursor-pointer"
            >
              বুঝেছি
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="no-print fixed bottom-20 sm:bottom-4 left-4 z-50 flex items-center gap-2 rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white shadow-lg">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>অফলাইন মোড — সংরক্ষিত ডেটা দেখানো হচ্ছে</span>
    </div>
  );
};
