import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Loader2,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  RotateCcw,
  Save,
  ShoppingBasket,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import {
  AppSettings,
  BazaarEntry,
  DailyMealEntry,
  MealUpdateLog,
  Member,
} from '../types';
import { calculateDailySummary } from '../utils/calculations';
import {
  checkIsLateEntry,
  formatBengaliDate,
  formatMealCount,
  formatMealNum,
  formatTaka,
  formatTime12Bn,
  getDhakaClockDisplay,
  getDhakaDateString,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  shiftDateString,
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildDailyReportText,
  buildMailtoUrl,
  buildWhatsAppShareUrl,
  CapturedReportPng,
  captureReportCardPng,
  copyTextToClipboard,
  formatUpdateLogSentence,
} from '../utils/exports';

interface BorderPortalViewProps {
  members: Member[];
  mealsByDate: Record<string, Record<string, DailyMealEntry>>;
  updateLogsByDate?: Record<string, MealUpdateLog[]>;
  bazaarEntries: BazaarEntry[];
  settings: AppSettings;
  isPreviewFromManager?: boolean;
  onExitPreview?: () => void;
  userEmail?: string | null;
  onSignOut?: () => void;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
  onSaveMealAndDeposit: (payload: {
    date: string;
    memberId: string;
    morning: number | null;
    noon: number | null;
    night: number | null;
    depositAmount: number | null;
    depositNote?: string;
    forceUpdateLog?: boolean;
    isExistingEdit?: boolean;
  }) => {
    saved: boolean;
    shouldOfferEmail: boolean;
    updateLog?: MealUpdateLog;
  };
  onAddBazaar: (entry: {
    date: string;
    memberId: string;
    description: string;
    amount: number;
    addToDeposit: boolean;
  }) => void;
}

type PortalMode = 'meal' | 'bazaar';
const QUICK_VALUES = [0, 0.5, 1, 2];

export const BorderPortalView: React.FC<BorderPortalViewProps> = ({
  members,
  mealsByDate,
  updateLogsByDate = {},
  bazaarEntries,
  settings,
  isPreviewFromManager = false,
  onExitPreview,
  userEmail,
  onSignOut,
  onToast,
  onSaveMealAndDeposit,
  onAddBazaar,
}) => {
  const reportCardRef = useRef<HTMLDivElement>(null);

  const activeMembers = useMemo(
    () => [...members].filter((m) => m.enabled).sort((a, b) => a.order - b.order),
    [members]
  );

  const [portalMode, setPortalMode] = useState<PortalMode>('meal');
  const [date, setDate] = useState<string>(() => getDhakaDateString());
  const [memberId, setMemberId] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('messkhata_border_last_member_id');
      if (saved && activeMembers.some((m) => m.id === saved)) return saved;
    } catch {
      // Ignore storage access errors
    }
    return activeMembers[0]?.id || '';
  });
  const [nowClock, setNowClock] = useState<string>(() => getDhakaClockDisplay());

  // Meal Entry state
  const [morningInput, setMorningInput] = useState<string>('');
  const [noonInput, setNoonInput] = useState<string>('');
  const [nightInput, setNightInput] = useState<string>('');
  const [depositInput, setDepositInput] = useState<string>('');
  const [markAsUpdateReport, setMarkAsUpdateReport] = useState<boolean>(false);
  const [lastSavedNotice, setLastSavedNotice] = useState<string | null>(null);
  const [lastMealWaText, setLastMealWaText] = useState<string | null>(null);
  const [lateEmailInfo, setLateEmailInfo] = useState<{
    subject: string;
    body: string;
    summaryText: string;
  } | null>(null);

  // Live Daily Report mode & PNG / WhatsApp Share State
  const [reportModeOverride, setReportModeOverride] = useState<'auto' | 'daily' | 'update'>('auto');
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [sharingWhatsApp, setSharingWhatsApp] = useState(false);
  const [preparedSharePng, setPreparedSharePng] = useState<CapturedReportPng | null>(null);
  const [waFallbackReady, setWaFallbackReady] = useState(false);
  const [canNativeFileShare, setCanNativeFileShare] = useState(false);
  const [copiedReportText, setCopiedReportText] = useState(false);

  // Bazaar Entry state
  const [bazaarDate, setBazaarDate] = useState<string>(() => getDhakaDateString());
  const [bazaarDesc, setBazaarDesc] = useState<string>('');
  const [bazaarAmount, setBazaarAmount] = useState<string>('');
  const [addToDeposit, setAddToDeposit] = useState<boolean>(true);
  const [bazaarSavedNotice, setBazaarSavedNotice] = useState<string | null>(null);
  const [lastBazaarWaText, setLastBazaarWaText] = useState<string | null>(null);

  useEffect(() => {
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === memberId)) {
      let preferredId = activeMembers[0].id;
      try {
        const saved = window.localStorage.getItem('messkhata_border_last_member_id');
        if (saved && activeMembers.some((m) => m.id === saved)) {
          preferredId = saved;
        }
      } catch {
        // Ignore storage errors
      }
      setMemberId(preferredId);
    }
  }, [activeMembers, memberId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(getDhakaClockDisplay());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const todayDhaka = getDhakaDateString();
  const selectedMember = activeMembers.find((m) => m.id === memberId);
  const dayMeals = mealsByDate[date] || {};
  const dayLogs = updateLogsByDate[date] || [];
  const hasUpdates = dayLogs.length > 0;
  const isUpdateMode =
    reportModeOverride === 'update' || (reportModeOverride === 'auto' && hasUpdates);
  const existingEntry = memberId ? dayMeals[memberId] : undefined;
  const hasExistingMealEntry = Boolean(
    existingEntry &&
      ((existingEntry.morning !== null && existingEntry.morning > 0) ||
        (existingEntry.noon !== null && existingEntry.noon > 0) ||
        (existingEntry.night !== null && existingEntry.night > 0) ||
        Boolean(existingEntry.updatedAt))
  );

  // Auto-prefill previously saved meals for selected member & date so user can edit directly
  useEffect(() => {
    setMorningInput(
      existingEntry?.morning !== null &&
        existingEntry?.morning !== undefined &&
        existingEntry.morning > 0
        ? toBnDigits(String(existingEntry.morning))
        : ''
    );
    setNoonInput(
      existingEntry?.noon !== null &&
        existingEntry?.noon !== undefined &&
        existingEntry.noon > 0
        ? toBnDigits(String(existingEntry.noon))
        : ''
    );
    setNightInput(
      existingEntry?.night !== null &&
        existingEntry?.night !== undefined &&
        existingEntry.night > 0
        ? toBnDigits(String(existingEntry.night))
        : ''
    );
    setDepositInput('');
    setMarkAsUpdateReport(false);
  }, [
    memberId,
    date,
    existingEntry?.morning,
    existingEntry?.noon,
    existingEntry?.night,
  ]);

  const dailySummary = useMemo(
    () => calculateDailySummary(members, dayMeals),
    [members, dayMeals]
  );

  const reportText = useMemo(
    () => buildDailyReportText(date, dailySummary, dayLogs, settings, isUpdateMode),
    [date, dailySummary, dayLogs, settings, isUpdateMode]
  );

  const whatsappTextUrl = useMemo(() => buildWhatsAppShareUrl(reportText), [reportText]);
  const directManagerWaUrl = useMemo(
    () =>
      settings.managerWhatsApp.trim()
        ? buildWhatsAppShareUrl(reportText, settings.managerWhatsApp)
        : null,
    [reportText, settings.managerWhatsApp]
  );

  const lateStatus = useMemo(
    () =>
      checkIsLateEntry(date, settings.cutoffTimes, settings.morningDeadline, {
        morning: true,
        noon: true,
        night: true,
      }),
    [date, settings.cutoffTimes, settings.morningDeadline, nowClock]
  );

  // Selected member's recent bazaar entries (latest 5)
  const memberRecentBazaar = useMemo(
    () =>
      [...bazaarEntries]
        .filter((b) => b.memberId === memberId)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5),
    [bazaarEntries, memberId]
  );

  // Clear cached PNG when report inputs change
  useEffect(() => {
    setPreparedSharePng(null);
    setWaFallbackReady(false);
  }, [date, mealsByDate, updateLogsByDate, isUpdateMode]);

  const parseOptionalNum = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const num = parseBnOrEnNumber(trimmed);
    if (Number.isNaN(num) || num < 0) return null;
    return Math.round(num * 100) / 100;
  };

  const clearMealInputs = () => {
    setMorningInput('');
    setNoonInput('');
    setNightInput('');
    setDepositInput('');
    setMarkAsUpdateReport(false);
  };

  const notify = useCallback(
    (msg: string, type: 'success' | 'info' | 'error' = 'success') => {
      onToast?.(msg, type);
    },
    [onToast]
  );

  const captureReportCanvas = useCallback(async (): Promise<CapturedReportPng> => {
    return captureReportCardPng(reportCardRef.current, {
      dateStr: date,
      summary: dailySummary,
      updateLogs: dayLogs,
      settings,
      isUpdateMode,
      clockDisplay: nowClock,
    });
  }, [date, dailySummary, dayLogs, settings, isUpdateMode, nowClock]);

  const triggerPngDownload = (dataUrl: string, fileName: string) => {
    const link = document.createElement('a');
    link.download = fileName;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const copyBlobToClipboard = async (blob: Blob): Promise<boolean> => {
    try {
      if (navigator.clipboard && 'ClipboardItem' in window) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  const handleDownloadReportPng = useCallback(async () => {
    setDownloadingPng(true);
    try {
      const captured = await captureReportCanvas();
      triggerPngDownload(captured.dataUrl, captured.fileName);
      notify(
        isUpdateMode
          ? '🖼️ আপডেট রিপোর্ট PNG ইমেজ ডাউনলোড হয়েছে!'
          : '🖼️ দৈনিক মিল রিপোর্ট PNG ইমেজ ডাউনলোড হয়েছে!',
        'success'
      );
    } catch (err) {
      console.error('Border portal PNG capture failed:', err);
      notify('ইমেজ তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setDownloadingPng(false);
    }
  }, [captureReportCanvas, isUpdateMode, notify]);

  const handleSharePreparedNative = async (captured: CapturedReportPng) => {
    const pngFile = new File([captured.blob], captured.fileName, { type: 'image/png' });
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };
    if (typeof nav.share !== 'function' || !nav.canShare?.({ files: [pngFile] })) {
      return false;
    }
    await nav.share({
      files: [pngFile],
      title: `${isUpdateMode ? 'আপডেট রিপোর্ট' : 'দৈনিক মিল রিপোর্ট'} (${formatBengaliDate(
        date
      )}) — ${settings.messName}`,
      text: `${isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট'} — ${formatBengaliDate(
        date
      )}`,
    });
    return true;
  };

  const handleShareReportWhatsApp = async () => {
    // If already prepared on previous tap, invoke native share immediately within user gesture
    if (preparedSharePng && canNativeFileShare) {
      try {
        const shared = await handleSharePreparedNative(preparedSharePng);
        if (shared) {
          notify('📲 PNG রিপোর্ট WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!', 'success');
          return;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }

    setSharingWhatsApp(true);
    setWaFallbackReady(false);
    try {
      const captured = await captureReportCanvas();
      setPreparedSharePng(captured);

      const pngFile = new File([captured.blob], captured.fileName, { type: 'image/png' });
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      const supportsFileShare =
        typeof nav.share === 'function' && Boolean(nav.canShare?.({ files: [pngFile] }));
      setCanNativeFileShare(supportsFileShare);

      if (supportsFileShare) {
        try {
          await handleSharePreparedNative(captured);
          notify('📲 PNG রিপোর্ট WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!', 'success');
          return;
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            return;
          }
          // Fall through if NotAllowedError (gesture expired during render) or iframe restriction
        }
      }

      const copiedImg = await copyBlobToClipboard(captured.blob);
      triggerPngDownload(captured.dataUrl, captured.fileName);
      setWaFallbackReady(true);

      if (copiedImg) {
        notify(
          '🖼️ PNG ইমেজ কপি ও ডাউনলোড হয়েছে! WhatsApp-এ গিয়ে Paste (Ctrl+V) বা ছবি অ্যাটাচ করুন।',
          'success'
        );
      } else {
        notify(
          '🖼️ PNG ইমেজ ডাউনলোড হয়েছে! এখন WhatsApp খুলে ছবিটি অ্যাটাচ করে পাঠান।',
          'info'
        );
      }
    } catch (err) {
      console.error('Border portal WhatsApp PNG share failed:', err);
      notify('PNG ইমেজ শেয়ার করতে সমস্যা হয়েছে। টেক্সট শেয়ার ব্যবহার করুন।', 'error');
      setWaFallbackReady(true);
    } finally {
      setSharingWhatsApp(false);
    }
  };

  const handleCopyReportText = async () => {
    const ok = await copyTextToClipboard(reportText);
    if (ok) {
      setCopiedReportText(true);
      notify('📋 রিপোর্ট টেক্সট কপি হয়েছে!', 'success');
      window.setTimeout(() => setCopiedReportText(false), 2000);
    } else {
      notify('টেক্সট কপি করা যায়নি।', 'error');
    }
  };

  const persistBorderMember = (id: string) => {
    try {
      if (id) window.localStorage.setItem('messkhata_border_last_member_id', id);
    } catch {
      // Ignore storage errors
    }
  };

  const handleMealSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberId) return;

    const mVal = parseOptionalNum(morningInput);
    const nVal = parseOptionalNum(noonInput);
    const niVal = parseOptionalNum(nightInput);
    const depVal = parseOptionalNum(depositInput);

    if (
      !hasExistingMealEntry &&
      mVal === null &&
      nVal === null &&
      niVal === null &&
      (depVal === null || depVal <= 0)
    ) {
      return;
    }

    persistBorderMember(memberId);

    const res = onSaveMealAndDeposit({
      date,
      memberId,
      morning: mVal,
      noon: nVal,
      night: niVal,
      depositAmount: depVal && depVal > 0 ? depVal : null,
      depositNote: 'বর্ডার পোর্টাল থেকে জমা',
      forceUpdateLog: markAsUpdateReport,
      isExistingEdit: hasExistingMealEntry,
    });

    if (res.saved) {
      const wasMarkedUpdate = markAsUpdateReport || Boolean(res.updateLog) || hasExistingMealEntry;
      setDepositInput('');
      setMarkAsUpdateReport(false);
      if (markAsUpdateReport || Boolean(res.updateLog)) {
        setReportModeOverride('update');
      }
      const memberLabel = selectedMember?.name || 'সদস্য';
      const mealParts = [
        mVal !== null || hasExistingMealEntry ? `সকাল: ${formatMealNum(mVal)}` : null,
        nVal !== null || hasExistingMealEntry ? `দুপুর: ${formatMealNum(nVal)}` : null,
        niVal !== null || hasExistingMealEntry ? `রাত: ${formatMealNum(niVal)}` : null,
        depVal && depVal > 0 ? `জমা: ${formatTaka(depVal)}` : null,
      ].filter(Boolean);
      setLastSavedNotice(
        `${memberLabel} — ${formatBengaliDate(date)} তারিখের ${
          wasMarkedUpdate ? 'আপডেট ' : ''
        }এন্ট্রি সংরক্ষিত হয়েছে।`
      );
      setLastMealWaText(
        `${wasMarkedUpdate ? '🔄 *মিল আপডেট' : '🍽️ *মিল এন্ট্রি'} (${
          settings.messName
        })*\nসদস্য: ${memberLabel}\nতারিখ: ${formatBengaliDate(
          date
        )}\n${mealParts.join(' | ')}`
      );
      if (res.shouldOfferEmail && res.updateLog) {
        const sentence = formatUpdateLogSentence(res.updateLog);
        setLateEmailInfo({
          subject: `🔄 মিল আপডেট অ্যালার্ট (${formatBengaliDate(date)}) — ${settings.messName}`,
          body: `সম্মানিত ম্যানেজার,\n\nসময়সীমা পার হওয়ার পর নিচের মিল এন্ট্রি/আপডেট দেওয়া হয়েছে:\n\n• ${sentence}\n• তারিখ: ${formatBengaliDate(date)}\n\n— ${settings.messName}`,
          summaryText: sentence,
        });
      } else if (res.updateLog) {
        const sentence = formatUpdateLogSentence(res.updateLog);
        setLateEmailInfo({
          subject: `🔄 মিল আপডেট রিপোর্ট (${formatBengaliDate(date)}) — ${settings.messName}`,
          body: `সম্মানিত ম্যানেজার,\n\nনিচের মিল আপডেট দেওয়া হয়েছে:\n\n• ${sentence}\n• তারিখ: ${formatBengaliDate(date)}\n\n— ${settings.messName}`,
          summaryText: sentence,
        });
      } else {
        setLateEmailInfo(null);
      }
    }
  };

  const handleBazaarSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseBnOrEnNumber(bazaarAmount);
    if (!memberId || Number.isNaN(amt) || amt <= 0) return;

    const cleanDesc = toBnDigits(bazaarDesc.trim() || 'দৈনিক বাজার');
    const cleanAmt = Math.round(amt * 100) / 100;
    const memberLabel = selectedMember?.name || 'সদস্য';

    onAddBazaar({
      date: bazaarDate,
      memberId,
      description: cleanDesc,
      amount: cleanAmt,
      addToDeposit,
    });

    setBazaarSavedNotice(
      `${memberLabel} — ${cleanDesc} (${formatTaka(cleanAmt)}) বাজার এন্ট্রি যুক্ত হয়েছে।`
    );
    setLastBazaarWaText(
      `🛒 *বাজার এন্ট্রি (${settings.messName})*\nবাজারকারী: ${memberLabel}\nতারিখ: ${formatBengaliDate(
        bazaarDate
      )}\nবিবরণ: ${cleanDesc}\nমোট খরচ: ${formatTaka(cleanAmt)}`
    );
    setBazaarDesc('');
    setBazaarAmount('');
  };

  const hasMealInput =
    morningInput.trim() !== '' ||
    noonInput.trim() !== '' ||
    nightInput.trim() !== '' ||
    (depositInput.trim() !== '' && parseBnOrEnNumber(depositInput) > 0);
  const canSubmitMeal = hasMealInput || hasExistingMealEntry;

  const latestLogsToShow = dayLogs.slice(-4).reverse();

  return (
    <div className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col">
      {/* Minimal Distraction-Free Header (NO navigation menus) */}
      <header className="bg-white border-b border-slate-200 px-4 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
              {settings.messName}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-0.5">
              <span>বর্ডার এন্ট্রি পোর্টাল</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-teal-700 font-semibold">
                <Clock className="w-3.5 h-3.5" />
                {nowClock}
              </span>
            </div>
          </div>

          {isPreviewFromManager && onExitPreview ? (
            <button
              type="button"
              onClick={onExitPreview}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 transition"
            >
              ম্যানেজার প্যানেলে ফিরুন
            </button>
          ) : onSignOut ? (
            <button
              type="button"
              onClick={onSignOut}
              title={userEmail || 'সাইন আউট'}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              সাইন আউট
            </button>
          ) : null}
        </div>
      </header>

      {/* Main Centered Fresh Interface */}
      <main className="flex-1 w-full max-w-2xl mx-auto px-4 py-6 space-y-5">
        {/* Clean 2-Option Segmented Mode Switch: ONLY Meal Entry & Bazaar Entry */}
        <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setPortalMode('meal')}
            className={`min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition ${
              portalMode === 'meal'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <UtensilsCrossed className="w-4 h-4 shrink-0" />
            <span>মিল এন্ট্রি</span>
          </button>

          <button
            type="button"
            onClick={() => setPortalMode('bazaar')}
            className={`min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition ${
              portalMode === 'bazaar'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <ShoppingBasket className="w-4 h-4 shrink-0" />
            <span>বাজার এন্ট্রি</span>
          </button>
        </div>

        {/* Shared Member Selection Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <label
            htmlFor="border-member-select"
            className="block text-sm font-bold text-slate-900"
          >
            আপনার নাম নির্বাচন করুন
          </label>
          {activeMembers.length === 0 ? (
            <p className="text-sm text-slate-500">কোনো সক্রিয় বর্ডার পাওয়া যায়নি।</p>
          ) : (
            <select
              id="border-member-select"
              value={memberId}
              onChange={(e) => {
                setMemberId(e.target.value);
                persistBorderMember(e.target.value);
                setLastSavedNotice(null);
                setBazaarSavedNotice(null);
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
            >
              {activeMembers.map((m) => {
                const entry = dayMeals[m.id];
                const hasEntry = Boolean(
                  entry &&
                    ((entry.morning !== null && entry.morning > 0) ||
                      (entry.noon !== null && entry.noon > 0) ||
                      (entry.night !== null && entry.night > 0))
                );
                return (
                  <option key={m.id} value={m.id}>
                    {m.name} {hasEntry ? '✓' : ''}
                  </option>
                );
              })}
            </select>
          )}
        </section>

        {/* MODE 1: MEAL ENTRY + LIVE ALL-BORDERS REPORT */}
        {portalMode === 'meal' && activeMembers.length > 0 && (
          <>
            <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-100">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">দৈনিক মিল এন্ট্রি</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    সময়সীমা: {formatTime12Bn(settings.morningDeadline || '10:00')} ·{' '}
                    {hasExistingMealEntry
                      ? 'পূর্বের মিল লোড হয়েছে — প্রয়োজনমতো পরিবর্তন করে আপডেট করুন'
                      : '০ বা খালি রাখলে রিপোর্টে (-) দেখাবে'}
                  </p>
                </div>
                {hasMealInput && (
                  <button
                    type="button"
                    onClick={clearMealInputs}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1.5 rounded-lg hover:bg-slate-100 shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    মুছুন
                  </button>
                )}
              </div>

              {date === todayDhaka && lateStatus.isLate && (
                <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium leading-relaxed">
                  ⏰ নির্ধারিত সময় ({formatTime12Bn(lateStatus.passedCutoff || settings.morningDeadline)}) অতিক্রম করেছে। এখন এন্ট্রি বা পরিবর্তন করলে লেট এন্ট্রি হিসেবে আপডেট রিপোর্টে যুক্ত হবে।
                </div>
              )}

              <form onSubmit={handleMealSubmit} className="space-y-4">
                {/* Date Picker with Quick Prev/Next/Today */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <label
                      htmlFor="border-meal-date"
                      className="block text-sm font-semibold text-slate-800"
                    >
                      তারিখ নির্বাচন করুন
                    </label>
                    <span className="text-xs font-medium text-teal-700">
                      {formatBengaliDate(date)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setDate(shiftDateString(date, -1))}
                      aria-label="পূর্বের দিন"
                      className="min-h-[46px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shrink-0 transition"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="relative flex-1">
                      <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="border-meal-date"
                        type="date"
                        value={date}
                        onChange={(e) => e.target.value && setDate(e.target.value)}
                        className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setDate(shiftDateString(date, 1))}
                      aria-label="পরের দিন"
                      className="min-h-[46px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 shrink-0 transition"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    {date !== todayDhaka && (
                      <button
                        type="button"
                        onClick={() => setDate(todayDhaka)}
                        className="min-h-[46px] px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-800 whitespace-nowrap shrink-0 transition"
                      >
                        আজ
                      </button>
                    )}
                  </div>
                </div>

                {/* Current Saved Meals Summary for Selected Border */}
                <div className="space-y-2">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-600">আপনার সংরক্ষিত মিল:</span>
                    <div className="flex items-center gap-2.5 text-slate-700 font-mono-num">
                      <span>
                        সকাল: <strong className="text-slate-900">{formatMealNum(existingEntry?.morning)}</strong>
                      </span>
                      <span>·</span>
                      <span>
                        দুপুর: <strong className="text-slate-900">{formatMealNum(existingEntry?.noon)}</strong>
                      </span>
                      <span>·</span>
                      <span>
                        রাত: <strong className="text-slate-900">{formatMealNum(existingEntry?.night)}</strong>
                      </span>
                    </div>
                  </div>
                  {hasExistingMealEntry && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-xs font-medium text-teal-900">
                      ✓ আপনার পূর্বের এন্ট্রি অটো লোড হয়েছে — প্রয়োজনমতো পরিবর্তন করে আপডেট করুন।
                    </div>
                  )}
                </div>

                {/* 3 Meal Slots with Quick-Tap Buttons */}
                <div className="space-y-3.5">
                  {(
                    [
                      {
                        key: 'morning',
                        label: 'সকাল (Breakfast)',
                        value: morningInput,
                        setter: setMorningInput,
                        saved: existingEntry?.morning,
                      },
                      {
                        key: 'noon',
                        label: 'দুপুর (Lunch)',
                        value: noonInput,
                        setter: setNoonInput,
                        saved: existingEntry?.noon,
                      },
                      {
                        key: 'night',
                        label: 'রাত (Dinner)',
                        value: nightInput,
                        setter: setNightInput,
                        saved: existingEntry?.night,
                      },
                    ] as const
                  ).map((field) => (
                    <div
                      key={field.key}
                      className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/80 space-y-2.5"
                    >
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor={`portal-${field.key}`}
                          className="text-sm font-semibold text-slate-800"
                        >
                          {field.label}
                        </label>
                        <span className="text-xs font-medium text-slate-700 tabular-nums">
                          আগের মান: {formatMealNum(field.saved)}
                        </span>
                      </div>

                      <input
                        id={`portal-${field.key}`}
                        type="text"
                        inputMode="decimal"
                        placeholder="ঐচ্ছিক (০, ০.৫, ১, ২ বা 0, 0.5, 1, 2)"
                        value={field.value}
                        onChange={(e) =>
                          field.setter(sanitizeBnNumberInput(e.target.value, true))
                        }
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-semibold font-mono-num text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                      />

                      <div className="grid grid-cols-4 gap-2">
                        {QUICK_VALUES.map((qv) => {
                          const selected =
                            field.value !== '' && parseBnOrEnNumber(field.value) === qv;
                          return (
                            <button
                              key={qv}
                              type="button"
                              onClick={() =>
                                field.setter(selected ? '' : toBnDigits(String(qv)))
                              }
                              className={`min-h-[42px] rounded-lg text-sm font-semibold font-mono-num transition active:scale-95 ${
                                selected
                                  ? 'bg-teal-700 text-white border border-teal-700 shadow-xs'
                                  : 'bg-white text-slate-800 border border-slate-300 hover:border-teal-500 hover:text-teal-800'
                              }`}
                            >
                              {toBnDigits(String(qv))}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Optional Daily Deposit */}
                <div className="p-3.5 rounded-xl bg-teal-50/60 border border-teal-200 space-y-2">
                  <label
                    htmlFor="portal-deposit"
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-900"
                  >
                    <Wallet className="w-4 h-4 text-teal-700" />
                    আজকের টাকা জমা (ঐচ্ছিক, ৳)
                  </label>
                  <input
                    id="portal-deposit"
                    type="text"
                    inputMode="decimal"
                    placeholder="যদি আজ টাকা জমা দেন (যেমন: ৫০০ বা 500)"
                    value={depositInput}
                    onChange={(e) => setDepositInput(sanitizeBnNumberInput(e.target.value, true))}
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-teal-300 bg-white text-base font-semibold font-mono-num text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                  />
                </div>

                {/* Explicit Update Report Toggle */}
                <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={markAsUpdateReport}
                    onChange={(e) => setMarkAsUpdateReport(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                  />
                  <span className="text-xs text-slate-800 leading-relaxed">
                    <strong className="text-rose-800">🔄 আপডেট রিপোর্ট হিসেবে যুক্ত করুন</strong>{' '}
                    (আগের মিল পরিবর্তন করলে বা নতুন আপডেট হিসেবে জানাতে চাইলে টিক দিন)
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={!canSubmitMeal}
                  className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white disabled:bg-slate-200 disabled:text-slate-600 disabled:border disabled:border-slate-300 disabled:cursor-not-allowed font-bold text-base flex items-center justify-center gap-2 transition active:scale-[0.99]"
                >
                  <Save className="w-5 h-5" />
                  {hasExistingMealEntry
                    ? 'আপডেট করুন'
                    : markAsUpdateReport
                    ? '🔄 আপডেটসহ মিল সেভ করুন'
                    : 'মিল সেভ করুন'}
                </button>
              </form>

              {lastSavedNotice && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm font-medium space-y-2.5">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{lastSavedNotice}</span>
                  </div>
                  {lastMealWaText && (
                    <a
                      href={buildWhatsAppShareUrl(lastMealWaText, settings.managerWhatsApp)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      ম্যানেজারকে WhatsApp-এ নিশ্চিতকরণ পাঠান
                    </a>
                  )}
                </div>
              )}

              {lateEmailInfo && settings.managerEmails.trim() !== '' && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5">
                  <div className="text-xs font-bold text-rose-800">
                    মিল আপডেট — ম্যানেজারকে Gmail-এ জানান
                  </div>
                  <p className="text-xs text-rose-700">{lateEmailInfo.summaryText}</p>
                  <a
                    href={buildMailtoUrl(
                      settings.managerEmails,
                      lateEmailInfo.subject,
                      lateEmailInfo.body
                    )}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[40px] px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition"
                  >
                    <Mail className="w-4 h-4" />
                    ম্যানেজারকে Gmail-এ পাঠান
                  </a>
                </div>
              )}
            </section>

            {/* LIVE ALL-BORDERS DAILY / UPDATE REPORT + PNG DOWNLOAD & WHATSAPP SHARE */}
            <section className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    সকল বর্ডারের দৈনিক ও আপডেট মিল রিপোর্ট
                  </h3>
                  <p className="text-xs text-slate-600">
                    {formatBengaliDate(date)} · এন্ট্রি: {toBnDigits(dailySummary.enteredCount)}/
                    {toBnDigits(dailySummary.activeMemberCount)} জন
                  </p>
                </div>

                {/* Report Card Type Toggle: Daily vs Update Report */}
                <div className="inline-flex items-center rounded-xl bg-white border border-slate-300 p-1 gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setReportModeOverride('daily')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      !isUpdateMode
                        ? 'bg-blue-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    🍽️ দৈনিক রিপোর্ট
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportModeOverride('update')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                      isUpdateMode
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    🔄 আপডেট রিপোর্ট{hasUpdates ? ` (${toBnDigits(dayLogs.length)})` : ''}
                  </button>
                </div>
              </div>

              {/* Shareable Report Card (Explicit inline hex/rgb styles for html2canvas safety) */}
              <div
                ref={reportCardRef}
                style={{
                  width: '100%',
                  backgroundColor: '#ffffff',
                  borderRadius: '18px',
                  border: '1px solid #cbd5e1',
                  overflow: 'hidden',
                  color: '#0f172a',
                  fontFamily: "'Hind Siliguri', sans-serif",
                }}
              >
                {/* Header Banner */}
                <div
                  style={{
                    backgroundColor: isUpdateMode ? '#d93025' : '#1a73e8',
                    color: '#ffffff',
                    padding: '18px 18px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: '20px', fontWeight: 700, lineHeight: 1.35 }}>
                        {isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট'}
                      </div>
                      <div style={{ fontSize: '13.5px', fontWeight: 600, color: '#f8fafc', marginTop: '3px', lineHeight: 1.35 }}>
                        {settings.messName}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div style={{ fontSize: '14px', fontWeight: 600, lineHeight: 1.35 }}>
                        {formatBengaliDate(date)}
                      </div>
                      <div style={{ fontSize: '12px', fontWeight: 500, color: '#f1f5f9', marginTop: '2px' }}>
                        এন্ট্রি: {toBnDigits(dailySummary.enteredCount)}/
                        {toBnDigits(dailySummary.activeMemberCount)} জন
                      </div>
                    </div>
                  </div>
                </div>

                {/* Body */}
                <div style={{ padding: '14px 16px 16px 16px', backgroundColor: '#ffffff' }}>
                  {isUpdateMode && (
                    <div
                      style={{
                        backgroundColor: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: '12px',
                        padding: '11px 13px',
                        marginBottom: '13px',
                        color: '#7f1d1d',
                      }}
                    >
                      <div style={{ fontSize: '13px', fontWeight: 700, marginBottom: '4px' }}>
                        ⚠️ সর্বশেষ মিল পরিবর্তন / লেট এন্ট্রি:
                      </div>
                      {latestLogsToShow.length > 0 ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                          {latestLogsToShow.map((log) => (
                            <div key={log.id} style={{ fontSize: '12.5px', fontWeight: 500, lineHeight: 1.45, color: '#7f1d1d' }}>
                              • {formatUpdateLogSentence(log)}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div style={{ fontSize: '12.5px', fontWeight: 500, color: '#991b1b' }}>
                          সর্বশেষ মিল আপডেট অনুযায়ী পূর্ণাঙ্গ তালিকা নিচে দেওয়া হলো।
                        </div>
                      )}
                    </div>
                  )}

                  {/* 4 Summary Stat Boxes */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                      gap: '8px',
                      marginBottom: '13px',
                    }}
                  >
                    <div
                      style={{
                        backgroundColor: '#fffbeb',
                        border: '1px solid #fde68a',
                        borderRadius: '12px',
                        padding: '8px 4px',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#92400e' }}>সকাল</div>
                      <div
                        style={{
                          fontSize: '19px',
                          fontWeight: 700,
                          color: '#b45309',
                          marginTop: '2px',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatMealCount(dailySummary.totalMorning)}
                      </div>
                    </div>

                    <div
                      style={{
                        backgroundColor: '#ecfdf5',
                        border: '1px solid #a7f3d0',
                        borderRadius: '12px',
                        padding: '8px 4px',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#065f46' }}>দুপুর</div>
                      <div
                        style={{
                          fontSize: '19px',
                          fontWeight: 700,
                          color: '#047857',
                          marginTop: '2px',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatMealCount(dailySummary.totalNoon)}
                      </div>
                    </div>

                    <div
                      style={{
                        backgroundColor: '#eef2ff',
                        border: '1px solid #c7d2fe',
                        borderRadius: '12px',
                        padding: '8px 4px',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#3730a3' }}>রাত</div>
                      <div
                        style={{
                          fontSize: '19px',
                          fontWeight: 700,
                          color: '#4338ca',
                          marginTop: '2px',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatMealCount(dailySummary.totalNight)}
                      </div>
                    </div>

                    <div
                      style={{
                        backgroundColor: isUpdateMode ? '#fef2f2' : '#eff6ff',
                        border: isUpdateMode ? '1px solid #fca5a5' : '1px solid #bfdbfe',
                        borderRadius: '12px',
                        padding: '8px 4px',
                        textAlign: 'center',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 600,
                          color: isUpdateMode ? '#991b1b' : '#1e40af',
                        }}
                      >
                        সর্বমোট
                      </div>
                      <div
                        style={{
                          fontSize: '19px',
                          fontWeight: 700,
                          color: isUpdateMode ? '#d93025' : '#1a73e8',
                          marginTop: '2px',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatMealCount(dailySummary.grandTotal)}
                      </div>
                    </div>
                  </div>

                  {/* All Borders Meal Table */}
                  <div
                    style={{
                      border: '1px solid #e2e8f0',
                      borderRadius: '12px',
                      overflow: 'hidden',
                    }}
                  >
                    <table
                      style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        fontSize: '13px',
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            backgroundColor: '#f1f5f9',
                            color: '#334155',
                            borderBottom: '1px solid #cbd5e1',
                          }}
                        >
                          <th
                            style={{
                              textAlign: 'left',
                              padding: '9px 10px',
                              fontWeight: 700,
                            }}
                          >
                            মেম্বারের নাম
                          </th>
                          <th style={{ textAlign: 'center', padding: '9px 6px', fontWeight: 700 }}>
                            সকাল
                          </th>
                          <th style={{ textAlign: 'center', padding: '9px 6px', fontWeight: 700 }}>
                            দুপুর
                          </th>
                          <th style={{ textAlign: 'center', padding: '9px 6px', fontWeight: 700 }}>
                            রাত
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailySummary.rows.map((row, index) => {
                          const isCurrent = row.member.id === memberId;
                          return (
                            <tr
                              key={row.member.id}
                              onClick={() => {
                                setMemberId(row.member.id);
                                persistBorderMember(row.member.id);
                              }}
                              style={{
                                backgroundColor: isCurrent
                                  ? '#f0fdfa'
                                  : index % 2 === 0
                                  ? '#ffffff'
                                  : '#f8fafc',
                                borderBottom:
                                  index < dailySummary.rows.length - 1
                                    ? '1px solid #e2e8f0'
                                    : 'none',
                                cursor: 'pointer',
                              }}
                            >
                                <td
                                  style={{
                                    padding: '8px 10px',
                                    fontWeight: isCurrent ? 700 : 600,
                                    color: isCurrent ? '#0f766e' : '#0f172a',
                                  }}
                                >
                                  {row.member.name}
                                  {row.isLate ? (
                                    <span
                                      style={{
                                        marginLeft: '5px',
                                        fontSize: '11px',
                                        color: '#b45309',
                                        fontWeight: 700,
                                      }}
                                    >
                                      (⏰ লেট)
                                    </span>
                                  ) : null}
                                </td>
                                <td
                                  style={{
                                    textAlign: 'center',
                                    padding: '8px 6px',
                                    color: row.morning !== null ? '#0f172a' : '#475569',
                                    fontWeight: row.morning !== null ? 700 : 500,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {formatMealNum(row.morning)}
                                </td>
                                <td
                                  style={{
                                    textAlign: 'center',
                                    padding: '8px 6px',
                                    color: row.noon !== null ? '#0f172a' : '#475569',
                                    fontWeight: row.noon !== null ? 700 : 500,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {formatMealNum(row.noon)}
                                </td>
                                <td
                                  style={{
                                    textAlign: 'center',
                                    padding: '8px 6px',
                                    color: row.night !== null ? '#0f172a' : '#475569',
                                    fontWeight: row.night !== null ? 700 : 500,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {formatMealNum(row.night)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr
                            style={{
                              backgroundColor: '#f1f5f9',
                              borderTop: '2px solid #94a3b8',
                              fontWeight: 700,
                              color: '#0f172a',
                            }}
                          >
                            <td style={{ padding: '9px 10px' }}>সর্বমোট মিল</td>
                            <td
                              style={{
                                textAlign: 'center',
                                padding: '9px 6px',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatMealCount(dailySummary.totalMorning)}
                            </td>
                            <td
                              style={{
                                textAlign: 'center',
                                padding: '9px 6px',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatMealCount(dailySummary.totalNoon)}
                            </td>
                            <td
                              style={{
                                textAlign: 'center',
                                padding: '9px 6px',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatMealCount(dailySummary.totalNight)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Card Footer Stamp */}
                    <div
                      style={{
                        marginTop: '11px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#475569',
                      }}
                    >
                      <span>তৈরির সময়: {nowClock} (ঢাকা)</span>
                      <span>মোট মিল: {formatMealCount(dailySummary.grandTotal)}</span>
                    </div>
                  </div>
                </div>

                {/* Report PNG Download & WhatsApp Share Action Bar */}
                <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleDownloadReportPng}
                      disabled={downloadingPng}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99]"
                    >
                      {downloadingPng ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      🖼️ ইমেজ ডাউনলোড (PNG পোট্রেট)
                    </button>

                    <button
                      type="button"
                      onClick={handleShareReportWhatsApp}
                      disabled={sharingWhatsApp}
                      className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99]"
                    >
                      {sharingWhatsApp ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <MessageCircle className="w-4 h-4" />
                      )}
                      📲 WhatsApp-এ শেয়ার করুন (PNG)
                    </button>
                  </div>

                {waFallbackReady && (
                  <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2.5">
                    <p className="text-xs text-emerald-900 leading-relaxed">
                      🖼️ PNG ইমেজটি কপি ও ডাউনলোড হয়েছে। নিচের বাটনে ক্লিক করে WhatsApp খুলে{' '}
                      <strong>Paste (Ctrl+V)</strong> বা ডাউনলোড করা ছবি অ্যাটাচ করুন:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {preparedSharePng && canNativeFileShare && (
                        <button
                          type="button"
                          onClick={() => void handleSharePreparedNative(preparedSharePng)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                        >
                          📲 এখনই শেয়ার শিট খুলুন (PNG)
                        </button>
                      )}
                      <a
                        href={directManagerWaUrl || 'https://web.whatsapp.com/'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        {settings.managerWhatsApp.trim()
                          ? `ম্যানেজার WhatsApp (${settings.managerWhatsApp})`
                          : 'WhatsApp খুলুন'}
                      </a>
                      <a
                        href={whatsappTextUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        টেক্সটসহ শেয়ার করুন
                      </a>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyReportText}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition"
                  >
                    {copiedReportText ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedReportText ? 'রিপোর্ট টেক্সট কপি হয়েছে' : 'রিপোর্ট টেক্সট কপি'}
                  </button>

                  <a
                    href={whatsappTextUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-semibold text-emerald-800 inline-flex items-center gap-1.5 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    WhatsApp-এ টেক্সট পাঠান
                  </a>
                </div>
              </div>
            </section>
          </>
        )}

        {/* MODE 2: BAZAAR ENTRY */}
        {portalMode === 'bazaar' && activeMembers.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="pb-4 border-b border-slate-100">
              <h2 className="text-lg font-bold text-slate-900">দৈনিক বাজার এন্ট্রি</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                আজকের বাজারের বিবরণ ও মোট খরচ এন্ট্রি দিন
              </p>
            </div>

            <form onSubmit={handleBazaarSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="portal-bazaar-date"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  বাজারের তারিখ
                </label>
                <input
                  id="portal-bazaar-date"
                  type="date"
                  value={bazaarDate}
                  onChange={(e) => e.target.value && setBazaarDate(e.target.value)}
                  required
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <div>
                <label
                  htmlFor="portal-bazaar-desc"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  বাজারের বিবরণ
                </label>
                <input
                  id="portal-bazaar-desc"
                  type="text"
                  placeholder="যেমন: চাল, ডাল, মাছ, মুরগি, সবজি..."
                  value={bazaarDesc}
                  onChange={(e) => setBazaarDesc(e.target.value)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <div>
                <label
                  htmlFor="portal-bazaar-amount"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  মোট বাজার খরচ (৳)
                </label>
                <input
                  id="portal-bazaar-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="যেমন: ১২০০ বা 1200"
                  value={bazaarAmount}
                  onChange={(e) => setBazaarAmount(sanitizeBnNumberInput(e.target.value, true))}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-bold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addToDeposit}
                  onChange={(e) => setAddToDeposit(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <strong>আমার জমা হিসেবেও যুক্ত করুন</strong> (নিজের টাকায় বাজার করলে টিক রাখুন)
                </span>
              </label>

              <button
                type="submit"
                className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-base flex items-center justify-center gap-2 transition active:scale-[0.99]"
              >
                <Plus className="w-5 h-5" />
                বাজার এন্ট্রি সেভ করুন
              </button>
            </form>

            {bazaarSavedNotice && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm font-medium space-y-2.5">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{bazaarSavedNotice}</span>
                </div>
                {lastBazaarWaText && (
                  <a
                    href={buildWhatsAppShareUrl(lastBazaarWaText, settings.managerWhatsApp)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    ম্যানেজারকে WhatsApp-এ বাজারের তথ্য পাঠান
                  </a>
                )}
              </div>
            )}

            {/* Selected Border's Recent Bazaar Entries */}
            {memberRecentBazaar.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <h3 className="text-xs font-bold text-slate-600">
                  আপনার সাম্প্রতিক বাজার এন্ট্রি
                </h3>
                <div className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {memberRecentBazaar.map((item) => (
                    <div
                      key={item.id}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          {item.description}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatBengaliDate(item.date).split(',')[0]}
                        </div>
                      </div>
                      <div className="font-mono-num font-bold text-teal-800 whitespace-nowrap">
                        {formatTaka(item.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
