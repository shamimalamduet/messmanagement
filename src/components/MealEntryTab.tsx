import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarOff,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  CopyPlus,
  Download,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  Plus,
  Power,
  RotateCcw,
  Save,
  ShoppingBasket,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  AppSettings,
  DailyMealEntry,
  DepositEntry,
  MealLeave,
  MealUpdateLog,
  Member,
} from '../types';
import { calculateDailySummary } from '../utils/calculations';
import { MemberAvatar } from './MemberAvatar';
import {
  getActiveLeaveForMember,
  getBazaarDutyMember,
  getLeavesOnDate,
} from '../utils/rosterAndMedia';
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
  captureReportCardPng,
  copyTextToClipboard,
  formatUpdateLogSentence,
  getBorderPortalUrl,
} from '../utils/exports';

interface MealEntryTabProps {
  selectedDate: string;
  onChangeDate: (date: string) => void;
  members: Member[];
  mealsByDate: Record<string, Record<string, DailyMealEntry>>;
  updateLogsByDate: Record<string, MealUpdateLog[]>;
  deposits: DepositEntry[];
  mealLeaves?: MealLeave[];
  settings: AppSettings;
  scrollToReportToken?: number;
  isManagerLocked?: boolean;
  onRequireManagerLogin?: () => void;
  onSaveMealAndDeposit: (payload: {
    date: string;
    memberId: string;
    morning: number | null;
    noon: number | null;
    night: number | null;
    depositAmount: number | null;
    depositNote?: string;
    isExistingEdit?: boolean;
  }) => {
    saved: boolean;
    shouldOfferEmail: boolean;
    updateLog?: MealUpdateLog;
  };
  onCopyYesterdayMeals?: (targetDate: string) => void;
  onAddMealLeave?: (leave: {
    memberId: string;
    startDate: string;
    endDate: string;
    reason?: string;
  }) => void;
  onDeleteMealLeave?: (leaveId: string) => void;
  onToggleBorderPortal?: (enabled: boolean) => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const QUICK_VALUES = [0, 0.5, 1, 2];

export const MealEntryTab: React.FC<MealEntryTabProps> = ({
  selectedDate,
  onChangeDate,
  members,
  mealsByDate,
  updateLogsByDate,
  deposits,
  mealLeaves = [],
  settings,
  scrollToReportToken = 0,
  isManagerLocked = false,
  onRequireManagerLogin,
  onSaveMealAndDeposit,
  onCopyYesterdayMeals,
  onAddMealLeave,
  onDeleteMealLeave,
  onToggleBorderPortal,
  onToast,
}) => {
  const reportSectionRef = useRef<HTMLElement>(null);
  const reportCardRef = useRef<HTMLDivElement>(null);

  const activeMembers = useMemo(
    () => [...members].filter((m) => m.enabled).sort((a, b) => a.order - b.order),
    [members]
  );

  // Popup Modal state for Meal Entry
  const [isEntryModalOpen, setIsEntryModalOpen] = useState<boolean>(false);
  const [selectedMemberId, setSelectedMemberId] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('messkhata_entry_last_member_id');
      if (saved && activeMembers.some((m) => m.id === saved)) return saved;
    } catch {
      // Ignore storage access errors
    }
    return activeMembers[0]?.id || '';
  });
  const [morningInput, setMorningInput] = useState<string>('');
  const [noonInput, setNoonInput] = useState<string>('');
  const [nightInput, setNightInput] = useState<string>('');
  const [depositInput, setDepositInput] = useState<string>('');
  const [nowClock, setNowClock] = useState<string>(() => getDhakaClockDisplay());
  const [borderLinkCopied, setBorderLinkCopied] = useState<boolean>(false);
  const [lastEmailAlert, setLastEmailAlert] = useState<{
    subject: string;
    body: string;
    summaryText: string;
  } | null>(null);

  // Report Card & Share State
  const [downloading, setDownloading] = useState(false);
  const [sharingWhatsApp, setSharingWhatsApp] = useState(false);
  const [sendingEmailPng, setSendingEmailPng] = useState(false);
  const [waFallbackReady, setWaFallbackReady] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [copiedEmailText, setCopiedEmailText] = useState(false);
  const [showTextPreview, setShowTextPreview] = useState(false);
  const [textPreviewTab, setTextPreviewTab] = useState<'whatsapp' | 'email'>('whatsapp');
  const [fontsReadyTick, setFontsReadyTick] = useState(0);

  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (active) setFontsReadyTick((t) => t + 1);
      });
    }
    return () => {
      active = false;
    };
  }, []);

  // Leave modal, Copy-Yesterday confirm, Future-Date confirm states
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [leaveMemberId, setLeaveMemberId] = useState<string>('');
  const [leaveStartDate, setLeaveStartDate] = useState<string>(() => getDhakaDateString());
  const [leaveEndDate, setLeaveEndDate] = useState<string>(() => shiftDateString(getDhakaDateString(), 2));
  const [leaveReason, setLeaveReason] = useState<string>('');
  const [confirmCopyOpen, setConfirmCopyOpen] = useState(false);
  const [pendingFutureSubmit, setPendingFutureSubmit] = useState<{
    morning: number | null;
    noon: number | null;
    night: number | null;
    depositAmount: number | null;
  } | null>(null);

  const todayDhaka = getDhakaDateString();
  const isFutureDate = selectedDate > todayDhaka;
  const yesterdayDate = shiftDateString(selectedDate, -1);
  const yesterdayMeals = mealsByDate[yesterdayDate] || {};
  const yesterdayEnteredCount = useMemo(
    () =>
      Object.values(yesterdayMeals).filter(
        (e) =>
          (e.morning !== null && e.morning > 0) ||
          (e.noon !== null && e.noon > 0) ||
          (e.night !== null && e.night > 0)
      ).length,
    [yesterdayMeals]
  );

  const leavesToday = useMemo(
    () => getLeavesOnDate(mealLeaves, selectedDate),
    [mealLeaves, selectedDate]
  );
  const selectedMemberLeave = useMemo(
    () => getActiveLeaveForMember(mealLeaves, selectedMemberId, selectedDate),
    [mealLeaves, selectedMemberId, selectedDate]
  );
  const selectedMemberYesterday = selectedMemberId ? yesterdayMeals[selectedMemberId] : undefined;
  const dutyToday = useMemo(
    () => getBazaarDutyMember(selectedDate, members, settings.bazaarRoster, mealLeaves),
    [selectedDate, members, settings.bazaarRoster, mealLeaves]
  );
  const dutyTomorrow = useMemo(
    () =>
      getBazaarDutyMember(
        shiftDateString(selectedDate, 1),
        members,
        settings.bazaarRoster,
        mealLeaves
      ),
    [selectedDate, members, settings.bazaarRoster, mealLeaves]
  );

  const dayMeals = mealsByDate[selectedDate] || {};
  const dayLogs = updateLogsByDate[selectedDate] || [];
  const hasUpdates = dayLogs.length > 0;
  // Single smart report mode: automatically displays Update Report banner when updates/late entries exist
  const isUpdateMode = hasUpdates;

  useEffect(() => {
    if (scrollToReportToken > 0) {
      reportSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollToReportToken]);

  // Close modal with Escape key
  useEffect(() => {
    if (!isEntryModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsEntryModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEntryModalOpen]);

  // Keep selectedMemberId valid if member list changes (preferring last used member)
  useEffect(() => {
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === selectedMemberId)) {
      let preferredId = activeMembers[0].id;
      try {
        const saved = window.localStorage.getItem('messkhata_entry_last_member_id');
        if (saved && activeMembers.some((m) => m.id === saved)) {
          preferredId = saved;
        }
      } catch {
        // Ignore storage errors
      }
      setSelectedMemberId(preferredId);
    }
  }, [activeMembers, selectedMemberId]);

  // Live Asia/Dhaka clock every 30s
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(getDhakaClockDisplay());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const dailySummary = useMemo(
    () => calculateDailySummary(members, dayMeals),
    [members, dayMeals]
  );

  const existingEntry = selectedMemberId ? dayMeals[selectedMemberId] : undefined;
  const hasExistingMealEntry = Boolean(
    existingEntry &&
      ((existingEntry.morning !== null && existingEntry.morning > 0) ||
        (existingEntry.noon !== null && existingEntry.noon > 0) ||
        (existingEntry.night !== null && existingEntry.night > 0) ||
        Boolean(existingEntry.updatedAt))
  );

  // Auto-prefill previous saved meals whenever opening the modal or changing member/date
  useEffect(() => {
    if (!isEntryModalOpen) return;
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
  }, [
    isEntryModalOpen,
    selectedMemberId,
    selectedDate,
    existingEntry?.morning,
    existingEntry?.noon,
    existingEntry?.night,
  ]);

  // Deposits on selectedDate mapped by memberId
  const depositsOnDate = useMemo(() => {
    const map: Record<string, number> = {};
    for (const d of deposits) {
      if (d.date === selectedDate) {
        map[d.memberId] = (map[d.memberId] || 0) + d.amount;
      }
    }
    return map;
  }, [deposits, selectedDate]);

  const totalDepositOnDate = useMemo(
    () => Object.values(depositsOnDate).reduce((sum, amt) => sum + amt, 0),
    [depositsOnDate]
  );

  // Check deadline status for today
  const lateStatus = useMemo(
    () =>
      checkIsLateEntry(selectedDate, settings.cutoffTimes, settings.morningDeadline, {
        morning: true,
        noon: true,
        night: true,
      }),
    [selectedDate, settings.cutoffTimes, settings.morningDeadline, nowClock]
  );

  const reportText = useMemo(
    () =>
      buildDailyReportText(selectedDate, dailySummary, dayLogs, settings, isUpdateMode, {
        format: 'whatsapp',
      }),
    [selectedDate, dailySummary, dayLogs, settings, isUpdateMode, fontsReadyTick]
  );

  const emailReportText = useMemo(
    () =>
      buildDailyReportText(selectedDate, dailySummary, dayLogs, settings, isUpdateMode, {
        format: 'email',
      }),
    [selectedDate, dailySummary, dayLogs, settings, isUpdateMode, fontsReadyTick]
  );

  const whatsappUrl = useMemo(() => buildWhatsAppShareUrl(reportText), [reportText]);
  const directManagerWaUrl = useMemo(
    () =>
      settings.managerWhatsApp.trim()
        ? buildWhatsAppShareUrl(reportText, settings.managerWhatsApp)
        : null,
    [reportText, settings.managerWhatsApp]
  );

  const emailSubject = isUpdateMode
    ? `🔄 আপডেট রিপোর্ট (${formatBengaliDate(selectedDate)}) — ${settings.messName}`
    : `🍽️ দৈনিক মিল রিপোর্ট (${formatBengaliDate(selectedDate)}) — ${settings.messName}`;

  const mailtoUrl = useMemo(
    () => buildMailtoUrl(settings.managerEmails, emailSubject, emailReportText),
    [settings.managerEmails, emailSubject, emailReportText]
  );

  const handleCopyBorderLink = async () => {
    const url = getBorderPortalUrl();
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setBorderLinkCopied(true);
      onToast('🔗 বর্ডার এন্ট্রি লিংক কপি হয়েছে!', 'success');
      window.setTimeout(() => setBorderLinkCopied(false), 2200);
    } else {
      onToast('লিংক কপি করা যায়নি। সেটিংস থেকে ম্যানুয়ালি কপি করুন।', 'error');
    }
  };

  const parseOptionalMeal = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const num = parseBnOrEnNumber(trimmed);
    if (Number.isNaN(num) || num < 0) return null;
    return Math.round(num * 100) / 100;
  };

  const handleClearFields = () => {
    setMorningInput('');
    setNoonInput('');
    setNightInput('');
    setDepositInput('');
  };

  const persistSelectedMember = (id: string) => {
    try {
      if (id) window.localStorage.setItem('messkhata_entry_last_member_id', id);
    } catch {
      // Ignore storage errors
    }
  };

  const handleOpenEntryModal = (memberId?: string) => {
    let targetId = memberId || selectedMemberId;
    if (!targetId) {
      try {
        const saved = window.localStorage.getItem('messkhata_entry_last_member_id');
        if (saved && activeMembers.some((m) => m.id === saved)) targetId = saved;
      } catch {
        // Ignore storage errors
      }
    }
    if (!targetId) targetId = activeMembers[0]?.id || '';

    if (targetId && targetId !== selectedMemberId) {
      setSelectedMemberId(targetId);
    }
    persistSelectedMember(targetId);

    const targetEntry = targetId ? dayMeals[targetId] : undefined;
    setMorningInput(
      targetEntry?.morning !== null &&
        targetEntry?.morning !== undefined &&
        targetEntry.morning > 0
        ? toBnDigits(String(targetEntry.morning))
        : ''
    );
    setNoonInput(
      targetEntry?.noon !== null && targetEntry?.noon !== undefined && targetEntry.noon > 0
        ? toBnDigits(String(targetEntry.noon))
        : ''
    );
    setNightInput(
      targetEntry?.night !== null && targetEntry?.night !== undefined && targetEntry.night > 0
        ? toBnDigits(String(targetEntry.night))
        : ''
    );
    setDepositInput('');
    setIsEntryModalOpen(true);
  };

  const executeMealSave = (vals: {
    morning: number | null;
    noon: number | null;
    night: number | null;
    depositAmount: number | null;
  }) => {
    persistSelectedMember(selectedMemberId);

    const result = onSaveMealAndDeposit({
      date: selectedDate,
      memberId: selectedMemberId,
      morning: vals.morning,
      noon: vals.noon,
      night: vals.night,
      depositAmount: vals.depositAmount,
      depositNote: 'হোম পেজ থেকে দৈনিক জমা',
      isExistingEdit: hasExistingMealEntry,
    });

    if (result.saved) {
      handleClearFields();
      setIsEntryModalOpen(false);
      setPendingFutureSubmit(null);
      if (result.shouldOfferEmail && result.updateLog) {
        const sentence = formatUpdateLogSentence(result.updateLog);
        const subject = `🔄 মিল আপডেট অ্যালার্ট (${formatBengaliDate(selectedDate)}) — ${settings.messName}`;
        const waLine = settings.managerWhatsApp.trim()
          ? `\n• ম্যানেজার WhatsApp: ${settings.managerWhatsApp.trim()}`
          : '';
        const body = `সম্মানিত ম্যানেজার,\n\nসময়সীমা পার হওয়ার পর নিচের মিল এন্ট্রি/আপডেট সম্পন্ন হয়েছে:\n\n• ${sentence}\n• তারিখ: ${formatBengaliDate(
          selectedDate
        )}${waLine}\n\n(সংযুক্ত PNG রিপোর্ট ছবিটি দেখুন)\n\n— ${settings.messName}`;
        setLastEmailAlert({
          subject,
          body,
          summaryText: sentence,
        });
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMemberId) return;

    const mVal = parseOptionalMeal(morningInput);
    const nVal = parseOptionalMeal(noonInput);
    const niVal = parseOptionalMeal(nightInput);
    const depVal = parseOptionalMeal(depositInput);

    if (
      !hasExistingMealEntry &&
      mVal === null &&
      nVal === null &&
      niVal === null &&
      (depVal === null || depVal <= 0)
    ) {
      return;
    }

    const payload = {
      morning: mVal,
      noon: nVal,
      night: niVal,
      depositAmount: depVal && depVal > 0 ? depVal : null,
    };

    if (settings.warnFutureDateEntry !== false && selectedDate > todayDhaka) {
      setPendingFutureSubmit(payload);
      return;
    }

    executeMealSave(payload);
  };

  const handleFillSingleYesterday = () => {
    if (!selectedMemberYesterday) {
      onToast('গতকাল এই সদস্যের কোনো মিল এন্ট্রি পাওয়া যায়নি।', 'info');
      return;
    }
    setMorningInput(
      selectedMemberYesterday.morning !== null && selectedMemberYesterday.morning > 0
        ? toBnDigits(String(selectedMemberYesterday.morning))
        : ''
    );
    setNoonInput(
      selectedMemberYesterday.noon !== null && selectedMemberYesterday.noon > 0
        ? toBnDigits(String(selectedMemberYesterday.noon))
        : ''
    );
    setNightInput(
      selectedMemberYesterday.night !== null && selectedMemberYesterday.night > 0
        ? toBnDigits(String(selectedMemberYesterday.night))
        : ''
    );
    onToast('গতকালের মিল বসানো হয়েছে — যাচাই করে সেভ করুন।', 'info');
  };

  const handleOpenLeaveModal = () => {
    setLeaveMemberId(selectedMemberId || activeMembers[0]?.id || '');
    setLeaveStartDate(selectedDate);
    setLeaveEndDate(shiftDateString(selectedDate, 2));
    setLeaveReason('');
    setIsLeaveModalOpen(true);
  };

  const handleLeaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddMealLeave || !leaveMemberId || !leaveStartDate || !leaveEndDate) return;
    if (leaveEndDate < leaveStartDate) {
      onToast('শেষের তারিখ শুরুর তারিখের আগে হতে পারবে না।', 'error');
      return;
    }
    onAddMealLeave({
      memberId: leaveMemberId,
      startDate: leaveStartDate,
      endDate: leaveEndDate,
      reason: leaveReason.trim() || undefined,
    });
    setLeaveReason('');
  };

  const captureReportCanvas = useCallback(async () => {
    return captureReportCardPng(reportCardRef.current, {
      dateStr: selectedDate,
      summary: dailySummary,
      updateLogs: dayLogs,
      settings,
      isUpdateMode,
      clockDisplay: nowClock,
    });
  }, [selectedDate, dailySummary, dayLogs, settings, isUpdateMode, nowClock]);

  const triggerPngDownload = (dataUrl: string, fileName: string) => {
    const link = document.createElement('a');
    link.download = fileName;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const triggerMailtoHref = (href: string) => {
    const link = document.createElement('a');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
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

  const handleDownloadImage = useCallback(async () => {
    setDownloading(true);
    try {
      const captured = await captureReportCanvas();
      if (!captured) return;
      triggerPngDownload(captured.dataUrl, captured.fileName);
      onToast('🖼️ রিপোর্ট কার্ড PNG ইমেজ ডাউনলোড হয়েছে!', 'success');
    } catch (err) {
      console.error('html2canvas capture failed:', err);
      onToast('ইমেজ তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setDownloading(false);
    }
  }, [captureReportCanvas, onToast]);

  const handleShareWhatsAppPng = async () => {
    setSharingWhatsApp(true);
    setWaFallbackReady(false);
    try {
      const captured = await captureReportCanvas();
      if (!captured) return;

      const pngFile = new File([captured.blob], captured.fileName, { type: 'image/png' });

      // 1. Mobile & supported browsers: Native Web Share API with PNG image file attached
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      if (typeof nav.share === 'function' && nav.canShare?.({ files: [pngFile] })) {
        try {
          await nav.share({
            files: [pngFile],
            title: emailSubject,
            text: `${isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট'} — ${formatBengaliDate(
              selectedDate
            )}`,
          });
          onToast('📲 PNG ইমেজ শেয়ার সম্পন্ন হয়েছে!', 'success');
          return;
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            return;
          }
        }
      }

      // 2. Desktop / iframe fallback: copy PNG image to clipboard AND download PNG cleanly
      const copiedImageToClipboard = await copyBlobToClipboard(captured.blob);
      triggerPngDownload(captured.dataUrl, captured.fileName);
      setWaFallbackReady(true);

      if (copiedImageToClipboard) {
        onToast(
          '🖼️ PNG ইমেজ কপি ও ডাউনলোড হয়েছে! WhatsApp-এ গিয়ে Paste (Ctrl+V) করে পাঠান।',
          'success'
        );
      } else {
        onToast(
          '🖼️ PNG ইমেজ ডাউনলোড হয়েছে! এখন WhatsApp খুলে ছবিটি অ্যাটাচ করে পাঠান।',
          'info'
        );
      }
    } catch (err) {
      console.error('WhatsApp PNG share failed:', err);
      onToast('PNG ইমেজ শেয়ার করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setSharingWhatsApp(false);
    }
  };

  const handleSendEmailWithPng = async (customMailto?: string) => {
    setSendingEmailPng(true);
    try {
      const captured = await captureReportCanvas();
      if (captured) {
        const copiedImg = await copyBlobToClipboard(captured.blob);
        triggerPngDownload(captured.dataUrl, captured.fileName);
        onToast(
          copiedImg
            ? '📧 PNG ইমেজ কপি ও ডাউনলোড হয়েছে এবং Gmail ওপেন হচ্ছে — ছবিটি Paste/Attach করে পাঠান!'
            : '📧 PNG ইমেজ ডাউনলোড হয়েছে এবং Gmail ওপেন হচ্ছে — ছবিটি Attach করে পাঠান!',
          'success'
        );
      }
      triggerMailtoHref(customMailto || mailtoUrl);
    } catch (err) {
      console.error('Email PNG dispatch failed:', err);
      triggerMailtoHref(customMailto || mailtoUrl);
    } finally {
      setSendingEmailPng(false);
    }
  };

  const handleCopyText = async () => {
    const ok = await copyTextToClipboard(reportText);
    if (ok) {
      setCopiedText(true);
      onToast('📋 রিপোর্ট টেক্সট কপি হয়েছে! এখন WhatsApp-এ পেস্ট করতে পারবেন।', 'success');
      window.setTimeout(() => setCopiedText(false), 2000);
    } else {
      onToast('টেক্সট কপি করা যায়নি।', 'error');
    }
  };

  const hasAnyInput =
    morningInput.trim() !== '' ||
    noonInput.trim() !== '' ||
    nightInput.trim() !== '' ||
    (depositInput.trim() !== '' && parseBnOrEnNumber(depositInput) > 0);
  const canSubmit = hasAnyInput || hasExistingMealEntry;

  const latestLogsToShow = dayLogs.slice(-5).reverse();

  return (
    <div className="space-y-5">
      {/* Top Context & Action Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3.5 sm:gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-medium text-slate-500">
            <span className="inline-flex items-center gap-1.5 text-teal-700 font-semibold">
              <Clock className="w-3.5 h-3.5" />
              ঢাকা সময়: {nowClock}
            </span>
            <span aria-hidden="true">·</span>
            <span>সময়সীমা: {formatTime12Bn(settings.morningDeadline || '10:00')}</span>
            <span aria-hidden="true">·</span>
            <span>
              এন্ট্রি: {toBnDigits(dailySummary.enteredCount)}/
              {toBnDigits(dailySummary.activeMemberCount)} জন
            </span>
            {totalDepositOnDate > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-teal-700 font-semibold">
                  আজকের জমা: {formatTaka(totalDepositOnDate)}
                </span>
              </>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {formatBengaliDate(selectedDate)}
          </h2>
          {isFutureDate && (
            <p className="text-xs sm:text-sm text-amber-700 font-medium inline-flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              সতর্কতা: এটি ভবিষ্যতের তারিখ — ভুল করে অগ্রিম মিল এন্ট্রি দেবেন না।
            </p>
          )}
          {selectedDate === todayDhaka && lateStatus.isLate && (
            <p className="text-xs sm:text-sm text-amber-700 font-medium">
              ⏰ নির্ধারিত সময় ({formatTime12Bn(lateStatus.passedCutoff || settings.morningDeadline)}) অতিক্রম করেছে — এখন এন্ট্রি বা পরিবর্তন করলে লেট এন্ট্রি হিসেবে আপডেট রিপোর্টে যুক্ত হবে।
            </p>
          )}
          {settings.borderPortalEnabled === false && (
            <p className="text-xs sm:text-sm text-rose-700 font-semibold inline-flex items-center gap-1.5">
              <Power className="w-3.5 h-3.5 shrink-0" />
              বর্ডার পোর্টালে নতুন মিল এন্ট্রি বর্তমানে বন্ধ আছে।
            </p>
          )}
        </div>

        {/* Right Controls: মিল এন্ট্রি + গতকালের কপি + ছুটি + বর্ডার লিংক + Date Stepper */}
        <div className="flex flex-col lg:flex-row lg:flex-wrap items-stretch lg:items-center justify-start lg:justify-end gap-2.5 w-full lg:w-auto">
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => handleOpenEntryModal()}
              className="min-h-[44px] px-3 sm:px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition active:scale-95 shadow-xs"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span className="truncate">মিল এন্ট্রি</span>
            </button>

            {onCopyYesterdayMeals && (
              <button
                type="button"
                onClick={() => {
                  if (yesterdayEnteredCount === 0) {
                    onToast('গতকাল কোনো মিল এন্ট্রি পাওয়া যায়নি।', 'info');
                    return;
                  }
                  setConfirmCopyOpen(true);
                }}
                title="গতকালের সকল সক্রিয় বর্ডারের মিল কপি করুন (ছুটির সদস্য বাদে)"
                className="min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition active:scale-95"
              >
                <CopyPlus className="w-4 h-4 text-teal-700 shrink-0" />
                <span className="truncate">গতকাল কপি</span>
              </button>
            )}

            {onAddMealLeave && (
              <button
                type="button"
                onClick={handleOpenLeaveModal}
                className="min-h-[44px] px-2.5 sm:px-3 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition active:scale-95"
              >
                <CalendarOff className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="truncate">
                  ছুটি{leavesToday.length > 0 ? ` (${toBnDigits(leavesToday.length)})` : ''}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={handleCopyBorderLink}
              className={`min-h-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition active:scale-95 ${
                borderLinkCopied
                  ? 'bg-emerald-600 border-emerald-600 text-white'
                  : 'bg-teal-50 border-teal-200 text-teal-800 hover:bg-teal-100'
              }`}
            >
              {borderLinkCopied ? (
                <Check className="w-4 h-4 shrink-0" />
              ) : (
                <Link2 className="w-4 h-4 shrink-0" />
              )}
              <span className="truncate">{borderLinkCopied ? 'লিংক কপি হয়েছে' : 'বর্ডার লিংক কপি'}</span>
            </button>

            {onToggleBorderPortal && (
              <button
                type="button"
                onClick={() => onToggleBorderPortal(settings.borderPortalEnabled === false)}
                title={
                  settings.borderPortalEnabled === false
                    ? 'ক্লিক করলে বর্ডার পোর্টাল চালু হবে এবং সবাই মিল দিতে পারবে'
                    : 'ক্লিক করলে বর্ডার পোর্টাল বন্ধ হবে এবং নতুন কেউ মিল দিতে পারবে না'
                }
                className={`min-h-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition active:scale-95 cursor-pointer ${
                  settings.borderPortalEnabled === false
                    ? 'bg-rose-600 border-rose-700 text-white hover:bg-rose-700'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                }`}
              >
                <Power className="w-4 h-4 shrink-0" />
                <span className="truncate">
                  {settings.borderPortalEnabled === false ? 'পোর্টাল বন্ধ' : 'পোর্টাল চালু'}
                </span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 w-full lg:w-auto shrink-0">
            <button
              type="button"
              onClick={() => onChangeDate(shiftDateString(selectedDate, -1))}
              aria-label="পূর্বের দিন"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 active:scale-95 transition shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="relative flex-1 min-w-0 lg:flex-none">
              <Calendar className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => e.target.value && onChangeDate(e.target.value)}
                aria-label="তারিখ নির্বাচন"
                className="w-full min-w-0 min-h-[44px] pl-9 pr-2.5 sm:pr-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600 tabular-nums"
              />
            </div>

            <button
              type="button"
              onClick={() => onChangeDate(shiftDateString(selectedDate, 1))}
              aria-label="পরের দিন"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 active:scale-95 transition shrink-0"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {selectedDate !== todayDhaka && (
              <button
                type="button"
                onClick={() => onChangeDate(todayDhaka)}
                className="min-h-[44px] px-3 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 whitespace-nowrap shrink-0 transition"
              >
                আজ
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Compact Contextual Strip: Today's Bazaar Duty Roster & Active Leaves */}
      {(dutyToday.member || leavesToday.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {dutyToday.member && (
            <div
              className={`rounded-2xl px-4 py-3 flex items-center justify-between gap-3 border ${
                dutyToday.isAlternateActing
                  ? 'bg-amber-50/85 border-amber-300'
                  : 'bg-teal-50/75 border-teal-200'
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 ${
                    dutyToday.isAlternateActing ? 'bg-amber-600' : 'bg-teal-700'
                  }`}
                >
                  <ShoppingBasket className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div
                    className={`text-[11px] font-semibold ${
                      dutyToday.isAlternateActing ? 'text-amber-800' : 'text-teal-700'
                    }`}
                  >
                    {selectedDate === todayDhaka ? 'আজকের বাজার ডিউটি' : 'নির্বাচিত দিনের বাজার ডিউটি'}
                    {dutyToday.isAlternateActing
                      ? ' · 🔄 অলটারনেট দায়িত্ব'
                      : dutyToday.isCustomOverride
                        ? ' · নির্ধারিত'
                        : ''}
                  </div>
                  <div className="text-sm font-bold text-slate-900 truncate flex items-center gap-1.5">
                    <MemberAvatar
                      member={dutyToday.member}
                      show={settings.showMemberPhotos !== false}
                      size="xs"
                    />
                    <span className="truncate">{dutyToday.member.name}</span>
                  </div>
                  {dutyToday.isAlternateActing && dutyToday.primaryMember ? (
                    <div className="text-[11px] text-rose-700 truncate">
                      মূল: <span className="line-through">{dutyToday.primaryMember.name}</span> (মেসে নেই)
                    </div>
                  ) : dutyToday.alternateMember ? (
                    <div className="text-[11px] text-slate-600 truncate">
                      অলটারনেট (বিকল্প): <strong className="text-slate-800">{dutyToday.alternateMember.name}</strong>
                    </div>
                  ) : null}
                </div>
              </div>
              {dutyTomorrow.member && (
                <div className="text-right shrink-0">
                  <div className="text-[11px] text-slate-500">পরের দিন</div>
                  <div className="text-xs font-semibold text-slate-700">
                    {dutyTomorrow.member.name}
                  </div>
                </div>
              )}
            </div>
          )}

          {leavesToday.length > 0 && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-amber-800 inline-flex items-center gap-1">
                  <CalendarOff className="w-3.5 h-3.5" />
                  ছুটিতে / মিল অফ আছেন ({toBnDigits(leavesToday.length)} জন)
                </div>
                <div className="text-xs font-medium text-amber-950 truncate mt-0.5">
                  {leavesToday
                    .map((l) => members.find((m) => m.id === l.memberId)?.name || 'সদস্য')
                    .join(', ')}
                </div>
              </div>
              {onAddMealLeave && (
                <button
                  type="button"
                  onClick={handleOpenLeaveModal}
                  className="text-xs font-semibold text-amber-800 hover:underline whitespace-nowrap shrink-0"
                >
                  পরিচালনা
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Post-Cutoff Late Update Email Alert Banner */}
      {lastEmailAlert && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-bold text-rose-800">
              সময়সীমা পার হওয়ার পর আপডেট শনাক্ত হয়েছে
            </div>
            <p className="text-xs text-rose-700 leading-relaxed">{lastEmailAlert.summaryText}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                handleSendEmailWithPng(
                  buildMailtoUrl(
                    settings.managerEmails,
                    lastEmailAlert.subject,
                    lastEmailAlert.body
                  )
                )
              }
              className="min-h-[38px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition"
            >
              <Mail className="w-3.5 h-3.5" />
              ম্যানেজারকে Gmail-এ PNG পাঠান
            </button>
            <button
              type="button"
              onClick={() => setLastEmailAlert(null)}
              aria-label="বন্ধ করুন"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-rose-700 hover:bg-rose-100 transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Single-Page Layout: Live Daily Report Card (Left) + Share & PNG Dispatch Actions (Right) */}
      <section ref={reportSectionRef} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN: Single Live Interactive Daily Report Card */}
        <div className="lg:col-span-7 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              লাইভ দৈনিক মিল রিপোর্ট
              {hasUpdates && (
                <span className="ml-2 text-xs font-semibold text-blue-700">
                  · {toBnDigits(dayLogs.length)} টি আপডেট
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-500">
              সদস্যের নামের উপর ক্লিক করে মিল আপডেট করুন
            </p>
          </div>

          {/* Shareable Report Graphic (Explicit hex/rgb inline styles for html2canvas safety) */}
          <div className="flex justify-center">
            <div
              ref={reportCardRef}
              style={{
                width: '100%',
                backgroundColor: '#ffffff',
                borderRadius: '18px',
                border: '1px solid #e2e8f0',
                overflow: 'hidden',
                color: '#0f172a',
                fontFamily: "'Hind Siliguri', sans-serif",
              }}
            >
              {/* Header Banner: Always Normal Blue (#1a73e8) */}
              <div
                style={{
                  backgroundColor: '#1a73e8',
                  color: '#ffffff',
                  padding: '16px 16px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: '10px',
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '18px', fontWeight: 700, lineHeight: 1.35 }}>
                      {isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট'}
                    </div>
                    <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#f8fafc', marginTop: '3px', lineHeight: 1.35 }}>
                      {settings.messName}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', flexShrink: 0 }}>
                    <div style={{ fontSize: '13.5px', fontWeight: 600, lineHeight: 1.35 }}>
                      {formatBengaliDate(selectedDate)}
                    </div>
                    <div style={{ fontSize: '11.5px', fontWeight: 500, color: '#f1f5f9', marginTop: '2px' }}>
                      এন্ট্রি: {toBnDigits(dailySummary.enteredCount)}/
                      {toBnDigits(dailySummary.activeMemberCount)} জন
                    </div>
                  </div>
                </div>
              </div>

              {/* Body */}
              <div style={{ padding: '16px 18px 18px 18px', backgroundColor: '#ffffff' }}>
                {/* 4 Summary Stat Boxes */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                    gap: '9px',
                    marginBottom: '15px',
                  }}
                >
                  <div
                    style={{
                      backgroundColor: '#fffbeb',
                      border: '1px solid #fde68a',
                      borderRadius: '12px',
                      padding: '9px 6px',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: '12px', fontWeight: 600, color: '#92400e' }}>সকাল</div>
                    <div
                      style={{
                        fontSize: '21px',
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
                      padding: '9px 6px',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: '12px', fontWeight: 600, color: '#065f46' }}>দুপুর</div>
                    <div
                      style={{
                        fontSize: '21px',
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
                      padding: '9px 6px',
                      textAlign: 'center',
                    }}
                  >
                    <div style={{ fontSize: '12px', fontWeight: 600, color: '#3730a3' }}>রাত</div>
                    <div
                      style={{
                        fontSize: '21px',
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
                      backgroundColor: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      borderRadius: '12px',
                      padding: '9px 6px',
                      textAlign: 'center',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#1e40af',
                      }}
                    >
                      সর্বমোট
                    </div>
                    <div
                      style={{
                        fontSize: '21px',
                        fontWeight: 700,
                        color: '#1a73e8',
                        marginTop: '2px',
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      {formatMealCount(dailySummary.grandTotal)}
                    </div>
                  </div>
                </div>

                {/* Detailed Member Striped Table (Clicking a row opens Meal Entry Popup for that member) */}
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
                      fontSize: '13.5px',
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
                            padding: '10px 12px',
                            fontWeight: 700,
                          }}
                        >
                          মেম্বারের নাম
                        </th>
                        <th style={{ textAlign: 'center', padding: '10px 8px', fontWeight: 700 }}>
                          সকাল
                        </th>
                        <th style={{ textAlign: 'center', padding: '10px 8px', fontWeight: 700 }}>
                          দুপুর
                        </th>
                        <th style={{ textAlign: 'center', padding: '10px 8px', fontWeight: 700 }}>
                          রাত
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {dailySummary.rows.map((row, index) => (
                        <tr
                          key={row.member.id}
                          onClick={() => handleOpenEntryModal(row.member.id)}
                          title="মিল আপডেট করতে ক্লিক করুন"
                          style={{
                            backgroundColor: index % 2 === 0 ? '#ffffff' : '#f8fafc',
                            borderBottom:
                              index < dailySummary.rows.length - 1
                                ? '1px solid #e2e8f0'
                                : 'none',
                            cursor: 'pointer',
                          }}
                        >
                          <td
                            style={{
                              padding: '9px 12px',
                              fontWeight: 600,
                              color: '#0f172a',
                            }}
                          >
                            <span
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '7px',
                                verticalAlign: 'middle',
                              }}
                            >
                              <MemberAvatar
                                member={row.member}
                                show={settings.showMemberPhotos !== false}
                                size="xs"
                              />
                              <span>{row.member.name}</span>
                            </span>
                            {getActiveLeaveForMember(mealLeaves, row.member.id, selectedDate) &&
                            row.total === 0 ? (
                              <span
                                style={{
                                  marginLeft: '6px',
                                  fontSize: '11px',
                                  color: '#92400e',
                                  backgroundColor: '#fef3c7',
                                  padding: '1px 6px',
                                  borderRadius: '6px',
                                  fontWeight: 600,
                                }}
                              >
                                ছুটি
                              </span>
                            ) : null}
                            {row.isLate ? (
                              <span
                                style={{
                                  marginLeft: '6px',
                                  fontSize: '11.5px',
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
                              padding: '9px 8px',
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
                              padding: '9px 8px',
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
                              padding: '9px 8px',
                              color: row.night !== null ? '#0f172a' : '#475569',
                              fontWeight: row.night !== null ? 700 : 500,
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {formatMealNum(row.night)}
                          </td>
                        </tr>
                      ))}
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
                        <td style={{ padding: '10px 12px' }}>সর্বমোট মিল</td>
                        <td
                          style={{
                            textAlign: 'center',
                            padding: '10px 8px',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatMealCount(dailySummary.totalMorning)}
                        </td>
                        <td
                          style={{
                            textAlign: 'center',
                            padding: '10px 8px',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatMealCount(dailySummary.totalNoon)}
                        </td>
                        <td
                          style={{
                            textAlign: 'center',
                            padding: '10px 8px',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {formatMealCount(dailySummary.totalNight)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Highlighted Update / Late Entry Log Box (placed at bottom of report) */}
                {isUpdateMode && latestLogsToShow.length > 0 && (
                  <div
                    style={{
                      backgroundColor: '#f8fafc',
                      border: '1px solid #cbd5e1',
                      borderRadius: '12px',
                      padding: '12px 14px',
                      marginTop: '14px',
                      color: '#334155',
                    }}
                  >
                    <div style={{ fontSize: '13.5px', fontWeight: 700, marginBottom: '5px', color: '#0f172a' }}>
                      ⚠️ সর্বশেষ মিল পরিবর্তন / লেট এন্ট্রি:
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                      {latestLogsToShow.map((log) => (
                        <div key={log.id} style={{ fontSize: '13px', fontWeight: 500, lineHeight: 1.45, color: '#334155' }}>
                          • {formatUpdateLogSentence(log)}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Card Footer Stamp */}
                <div
                  style={{
                    marginTop: '12px',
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
          </div>
        </div>

        {/* RIGHT COLUMN: Report Share, PNG Download & Email/WhatsApp Dispatch Panel */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5">
            <div>
              <h3 className="text-base font-bold text-slate-900">রিপোর্ট শেয়ার ও ডাউনলোড</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                মোবাইলে দেখার উপযোগী পোট্রেট PNG ইমেজ তৈরি করে এক ক্লিকে WhatsApp বা ম্যানেজার ইমেইলে পাঠান
              </p>
            </div>

            {/* 1. PNG Download */}
            <button
              type="button"
              onClick={handleDownloadImage}
              disabled={downloading}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99]"
            >
              {downloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              🖼️ ইমেজ ডাউনলোড (PNG পোট্রেট)
            </button>

            {/* 2. WhatsApp PNG Image Share */}
            <button
              type="button"
              onClick={handleShareWhatsAppPng}
              disabled={sharingWhatsApp}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99]"
            >
              {sharingWhatsApp ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <MessageCircle className="w-4 h-4" />
              )}
              📲 WhatsApp-এ শেয়ার করুন (PNG ইমেজ)
            </button>

            {waFallbackReady && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                <p className="text-xs text-emerald-900 leading-relaxed">
                  🖼️ PNG ইমেজটি কপি ও ডাউনলোড হয়েছে। নিচের বাটনে ক্লিক করে WhatsApp খুলে সরাসরি{' '}
                  <strong>Paste (Ctrl+V)</strong> বা ডাউনলোড করা ছবি অ্যাটাচ করুন:
                </p>
                <div className="flex flex-wrap gap-2">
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
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => {
                      const isMobile =
                        typeof navigator !== 'undefined' &&
                        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
                      if (isMobile && typeof navigator.share === 'function') {
                        e.preventDefault();
                        void navigator.share({ text: reportText }).catch(() => {
                          void copyTextToClipboard(reportText);
                        });
                        return;
                      }
                      void copyTextToClipboard(reportText);
                    }}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                  >
                    টেক্সটসহ খুলুন
                  </a>
                </div>
              </div>
            )}

            {/* 3. Gmail Send with PNG Download/Copy + Manager WhatsApp Number */}
            <button
              type="button"
              onClick={() => handleSendEmailWithPng()}
              disabled={sendingEmailPng}
              className="w-full min-h-[48px] px-4 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99]"
            >
              {sendingEmailPng ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Mail className="w-4 h-4" />
              )}
              📧 Gmail-এ পাঠান (PNG ও WhatsApp নম্বরসহ)
            </button>

            {/* Manager Contact Summary */}
            <div className="text-xs text-slate-500 space-y-0.5 bg-slate-50 border border-slate-200/80 rounded-xl p-3">
              <div>
                <span className="font-semibold text-slate-700">ম্যানেজার ইমেইল:</span>{' '}
                {settings.managerEmails.trim() || 'সেটিংস থেকে যুক্ত করুন'}
              </div>
              <div>
                <span className="font-semibold text-slate-700">ম্যানেজার WhatsApp:</span>{' '}
                <span className="font-mono-num">
                  {settings.managerWhatsApp.trim() || 'সেটিংস থেকে যুক্ত করুন'}
                </span>
              </div>
            </div>

            {/* 4. Copy Text */}
            <button
              type="button"
              onClick={handleCopyText}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold text-sm flex items-center justify-center gap-2 transition"
            >
              {copiedText ? (
                <Check className="w-4 h-4 text-teal-600" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              {copiedText ? 'টেক্সট কপি হয়েছে' : '📋 রিপোর্ট টেক্সট কপি করুন'}
            </button>

            {/* Collapsible Text Preview Toggle */}
            <div className="pt-1 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowTextPreview((v) => !v)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5 py-1 transition"
              >
                {showTextPreview ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                WhatsApp ও ইমেইল টেক্সট প্রিভিউ {showTextPreview ? 'লুকান' : 'দেখুন'}
              </button>

              {showTextPreview && (
                <div className="mt-2 bg-slate-50 border border-slate-200 rounded-xl overflow-hidden">
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 bg-white border-b border-slate-200">
                    <div className="flex items-center gap-3 text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setTextPreviewTab('whatsapp')}
                        className={`py-1 border-b-2 transition cursor-pointer ${
                          textPreviewTab === 'whatsapp'
                            ? 'border-emerald-600 text-emerald-700'
                            : 'border-transparent text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        WhatsApp
                      </button>
                      <button
                        type="button"
                        onClick={() => setTextPreviewTab('email')}
                        className={`py-1 border-b-2 transition cursor-pointer ${
                          textPreviewTab === 'email'
                            ? 'border-slate-900 text-slate-900'
                            : 'border-transparent text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        ইমেইল (Gmail)
                      </button>
                    </div>
                    {textPreviewTab === 'email' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextToClipboard(emailReportText);
                          if (ok) {
                            setCopiedEmailText(true);
                            onToast('📧 ইমেইল টেক্সট কপি হয়েছে!', 'success');
                            window.setTimeout(() => setCopiedEmailText(false), 2000);
                          }
                        }}
                        className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedEmailText ? (
                          <Check className="w-3 h-3 text-teal-600" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                        {copiedEmailText ? 'কপি হয়েছে' : 'ইমেইল কপি'}
                      </button>
                    )}
                  </div>
                  <div className="p-3.5 max-h-72 overflow-auto">
                    <pre
                      className={`text-xs sm:text-sm text-slate-800 whitespace-pre leading-relaxed ${
                        textPreviewTab === 'email'
                          ? 'font-report-email font-normal'
                          : 'font-report-mono font-medium'
                      }`}
                    >
                      {textPreviewTab === 'email' ? emailReportText : reportText}
                    </pre>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* POPUP MODAL: Daily Meal Entry Form */}
      {isEntryModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="meal-entry-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsEntryModalOpen(false);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
              <div>
                <h3 id="meal-entry-modal-title" className="text-lg font-bold text-slate-900">
                  দৈনিক মিল এন্ট্রি
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {formatBengaliDate(selectedDate)} ·{' '}
                  {hasExistingMealEntry
                    ? 'পূর্বের মিল লোড হয়েছে — প্রয়োজনমতো পরিবর্তন করে আপডেট করুন'
                    : 'সকাল, দুপুর ও রাতের মিল দিন (০ বা খালি = -)'}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                {hasAnyInput && (
                  <button
                    type="button"
                    onClick={handleClearFields}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 px-2.5 py-1.5 rounded-lg hover:bg-slate-100 whitespace-nowrap transition"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    মুছুন
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsEntryModalOpen(false)}
                  aria-label="পপআপ বন্ধ করুন"
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Modal Scrollable Form Body */}
            <div className="p-5 overflow-y-auto">
              {activeMembers.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-500">
                  কোনো সক্রিয় বর্ডার নেই। অনুগ্রহ করে সেটিংস থেকে মেম্বার সক্রিয় বা যুক্ত করুন।
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {/* Date Picker inside Popup */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="modal-meal-date"
                        className="block text-sm font-semibold text-slate-800"
                      >
                        তারিখ নির্বাচন করুন
                      </label>
                      <span className="text-xs font-medium text-teal-700">
                        {formatBengaliDate(selectedDate)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onChangeDate(shiftDateString(selectedDate, -1))}
                        aria-label="পূর্বের দিন"
                        className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition shrink-0"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <div className="relative flex-1">
                        <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="modal-meal-date"
                          type="date"
                          value={selectedDate}
                          onChange={(e) => {
                            if (e.target.value) {
                              onChangeDate(e.target.value);
                            }
                          }}
                          className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => onChangeDate(shiftDateString(selectedDate, 1))}
                        aria-label="পরের দিন"
                        className="min-h-[44px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 transition shrink-0"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                      {selectedDate !== todayDhaka && (
                        <button
                          type="button"
                          onClick={() => onChangeDate(todayDhaka)}
                          className="min-h-[44px] px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-800 whitespace-nowrap shrink-0 transition"
                        >
                          আজ
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Member Dropdown */}
                  <div>
                    <label
                      htmlFor="modal-member-select"
                      className="block text-sm font-semibold text-slate-800 mb-1.5"
                    >
                      মেম্বার নির্বাচন করুন
                    </label>
                    <div className="flex items-center gap-2">
                      {selectedMemberId && (
                        <MemberAvatar
                          member={activeMembers.find((m) => m.id === selectedMemberId)}
                          show={settings.showMemberPhotos !== false}
                          size="sm"
                        />
                      )}
                      <select
                        id="modal-member-select"
                        value={selectedMemberId}
                        onChange={(e) => {
                          setSelectedMemberId(e.target.value);
                          persistSelectedMember(e.target.value);
                        }}
                        className="flex-1 min-w-0 min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm sm:text-base font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                      >
                      {activeMembers.map((m) => {
                        const entry = dayMeals[m.id];
                        const hasEntry = Boolean(
                          entry &&
                            ((entry.morning !== null && entry.morning > 0) ||
                              (entry.noon !== null && entry.noon > 0) ||
                              (entry.night !== null && entry.night > 0))
                        );
                        const isOnLeave = Boolean(
                          getActiveLeaveForMember(mealLeaves, m.id, selectedDate)
                        );
                        return (
                          <option key={m.id} value={m.id}>
                            {m.name} {m.isManager ? '(ম্যানেজার)' : ''}{' '}
                            {isOnLeave ? '[ছুটি]' : ''} {hasEntry ? '✓' : ''}
                          </option>
                        );
                      })}
                      </select>
                    </div>

                    {selectedMemberLeave && (
                      <div className="mt-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-medium text-amber-900">
                        🏖️ এই সদস্য {formatBengaliDate(selectedMemberLeave.startDate).split(',')[0]} থেকে{' '}
                        {formatBengaliDate(selectedMemberLeave.endDate).split(',')[0]} পর্যন্ত ছুটিতে আছেন
                        {selectedMemberLeave.reason ? ` (${selectedMemberLeave.reason})` : ''}।
                      </div>
                    )}

                    {selectedMemberYesterday && (
                      <div className="mt-2 flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
                        <span className="text-slate-600">
                          গতকাল: স {formatMealNum(selectedMemberYesterday.morning)} · দু{' '}
                          {formatMealNum(selectedMemberYesterday.noon)} · রা{' '}
                          {formatMealNum(selectedMemberYesterday.night)}
                        </span>
                        <button
                          type="button"
                          onClick={handleFillSingleYesterday}
                          className="font-semibold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <CopyPlus className="w-3.5 h-3.5" />
                          গতকালের মিল বসান
                        </button>
                      </div>
                    )}

                    {/* Current saved state */}
                    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600">
                      <span className="font-medium text-slate-700">বর্তমান সংরক্ষিত:</span>
                      <span>
                        সকাল{' '}
                        <strong className="text-slate-900 font-mono-num">
                          {formatMealNum(existingEntry?.morning)}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        দুপুর{' '}
                        <strong className="text-slate-900 font-mono-num">
                          {formatMealNum(existingEntry?.noon)}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        রাত{' '}
                        <strong className="text-slate-900 font-mono-num">
                          {formatMealNum(existingEntry?.night)}
                        </strong>
                      </span>
                      {(depositsOnDate[selectedMemberId] || 0) > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-teal-700 font-semibold">
                            আজকের জমা {formatTaka(depositsOnDate[selectedMemberId])}
                          </span>
                        </>
                      )}
                    </div>
                    {hasExistingMealEntry && (
                      <div className="mt-2 px-3 py-2 rounded-lg bg-teal-50 border border-teal-200 text-xs font-medium text-teal-900">
                        ✓ পূর্বের সংরক্ষিত মিল অটো বসানো হয়েছে — প্রয়োজনমতো পরিবর্তন করে আপডেট করুন।
                      </div>
                    )}
                  </div>

                  {/* 3 Meal Numeric Inputs with Quick-Tap Buttons */}
                  <div className="space-y-3">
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
                        className="p-3 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor={`modal-meal-${field.key}`}
                            className="text-sm font-semibold text-slate-800"
                          >
                            {field.label}
                          </label>
                          <span className="text-xs font-medium text-slate-700 tabular-nums">
                            আগের মান: {formatMealNum(field.saved)}
                          </span>
                        </div>

                        <input
                          id={`modal-meal-${field.key}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="ঐচ্ছিক (০, ০.৫, ১, ২ বা 0, 0.5, 1, 2)"
                          value={field.value}
                          onChange={(e) =>
                            field.setter(sanitizeBnNumberInput(e.target.value, true))
                          }
                          className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-semibold text-slate-900 font-mono-num placeholder:font-sans placeholder:font-normal placeholder:text-slate-500 placeholder:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                        />

                        <div className="grid grid-cols-4 gap-2">
                          {QUICK_VALUES.map((qv) => {
                            const isSelected =
                              field.value !== '' && parseBnOrEnNumber(field.value) === qv;
                            return (
                              <button
                                key={qv}
                                type="button"
                                onClick={() =>
                                  field.setter(isSelected ? '' : toBnDigits(String(qv)))
                                }
                                className={`min-h-[38px] rounded-lg text-sm font-semibold font-mono-num transition active:scale-95 ${
                                  isSelected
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

                  {/* Optional Daily Deposit Input */}
                  <div className="p-3 rounded-xl bg-teal-50/60 border border-teal-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="modal-daily-deposit"
                        className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-900"
                      >
                        <Wallet className="w-4 h-4 text-teal-700" />
                        আজকের টাকা জমা (ঐচ্ছিক)
                      </label>
                      <span className="text-xs font-medium text-teal-800">৳ টাকায়</span>
                    </div>
                    <input
                      id="modal-daily-deposit"
                      type="text"
                      inputMode="decimal"
                      placeholder="যদি আজ টাকা জমা দেন (যেমন: ৫০০ বা 500)"
                      value={depositInput}
                      onChange={(e) => setDepositInput(sanitizeBnNumberInput(e.target.value, true))}
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-teal-300 bg-white text-base font-semibold text-slate-900 font-mono-num placeholder:font-sans placeholder:font-normal placeholder:text-slate-500 placeholder:text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>

                  {/* Modal Action Buttons */}
                  <div className="flex items-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsEntryModalOpen(false)}
                      className="flex-1 min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-sm transition"
                    >
                      বাতিল
                    </button>
                    <button
                      type="submit"
                      disabled={!canSubmit}
                      className="flex-[2] min-h-[46px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white disabled:bg-slate-200 disabled:text-slate-600 disabled:border disabled:border-slate-300 disabled:cursor-not-allowed font-semibold text-sm flex items-center justify-center gap-2 transition active:scale-[0.99]"
                    >
                      <Save className="w-4 h-4" />
                      {hasExistingMealEntry ? 'আপডেট করুন' : 'মিল সেভ করুন'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: Future Date Meal Entry Warning */}
      {pendingFutureSubmit && (
        <div
          className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ভবিষ্যতের তারিখে মিল সেভ করবেন?
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  <strong>{formatBengaliDate(selectedDate)}</strong> এখনো আসেনি। আপনি কি নিশ্চিতভাবে
                  এই তারিখে{' '}
                  <strong>
                    {activeMembers.find((m) => m.id === selectedMemberId)?.name || 'সদস্য'}
                  </strong>
                  -এর মিল এন্ট্রি সংরক্ষণ করতে চান?
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingFutureSubmit(null)}
                className="flex-1 min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 transition"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => executeMealSave(pendingFutureSubmit)}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold transition"
              >
                হ্যাঁ, সেভ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRMATION MODAL: Copy Yesterday's Meals for All Active Borders */}
      {confirmCopyOpen && onCopyYesterdayMeals && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmCopyOpen(false);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
                <CopyPlus className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">গতকালের মিল কপি করবেন?</h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  <strong>{formatBengaliDate(yesterdayDate).split(',')[0]}</strong> তারিখের{' '}
                  <strong>{toBnDigits(yesterdayEnteredCount)} জন</strong> সদস্যের মিল{' '}
                  <strong>{formatBengaliDate(selectedDate).split(',')[0]}</strong> তারিখে কপি করা
                  হবে। যাদের আগে থেকেই এন্ট্রি আছে বা যারা ছুটিতে আছেন তাদের বাদ দেওয়া হবে।
                </p>
                {isFutureDate && (
                  <p className="text-xs font-semibold text-amber-700 mt-2">
                    ⚠️ সতর্কতা: নির্বাচিত তারিখটি ভবিষ্যতের তারিখ।
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmCopyOpen(false)}
                className="flex-1 min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800 transition"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  onCopyYesterdayMeals(selectedDate);
                  setConfirmCopyOpen(false);
                }}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold transition"
              >
                হ্যাঁ, কপি করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: Meal-Off / Leave Manager */}
      {isLeaveModalOpen && onAddMealLeave && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsLeaveModalOpen(false);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  ছুটি / মিল অফ ব্যবস্থাপনা
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ছুটিতে থাকা সদস্যরা গতকালের মিল কপি থেকে স্বয়ংক্রিয়ভাবে বাদ যাবেন
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsLeaveModalOpen(false)}
                aria-label="বন্ধ করুন"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              <form onSubmit={handleLeaveSubmit} className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
                <div className="text-xs font-bold text-slate-700">নতুন ছুটি যুক্ত করুন</div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">সদস্য</label>
                  <select
                    value={leaveMemberId}
                    onChange={(e) => setLeaveMemberId(e.target.value)}
                    required
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900"
                  >
                    {activeMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      শুরুর তারিখ
                    </label>
                    <input
                      type="date"
                      value={leaveStartDate}
                      onChange={(e) => setLeaveStartDate(e.target.value)}
                      required
                      className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      শেষের তারিখ
                    </label>
                    <input
                      type="date"
                      value={leaveEndDate}
                      min={leaveStartDate}
                      onChange={(e) => setLeaveEndDate(e.target.value)}
                      required
                      className="w-full min-h-[40px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold tabular-nums"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    কারণ (ঐচ্ছিক)
                  </label>
                  <input
                    type="text"
                    placeholder="যেমন: বাড়ি যাওয়া, অফিস ট্যুর..."
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
                >
                  <CalendarOff className="w-4 h-4" />
                  ছুটি সংরক্ষণ করুন
                </button>
              </form>

              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">
                  সংরক্ষিত ছুটির তালিকা ({toBnDigits(mealLeaves.length)} টি)
                </div>
                {mealLeaves.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center border border-dashed border-slate-200 rounded-xl">
                    বর্তমানে কোনো ছুটি যুক্ত করা নেই।
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {[...mealLeaves]
                      .sort((a, b) => b.startDate.localeCompare(a.startDate))
                      .map((lv) => {
                        const mem = members.find((m) => m.id === lv.memberId);
                        const isActiveOnSelected =
                          lv.startDate <= selectedDate && selectedDate <= lv.endDate;
                        return (
                          <div
                            key={lv.id}
                            className={`px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs ${
                              isActiveOnSelected ? 'bg-amber-50/70' : 'bg-white'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">
                                {mem?.name || 'সদস্য'}
                                {isActiveOnSelected && (
                                  <span className="ml-1.5 text-[10px] font-semibold text-amber-800 bg-amber-200/70 px-1.5 py-0.5 rounded">
                                    চলমান
                                  </span>
                                )}
                              </div>
                              <div className="text-slate-600 mt-0.5">
                                {formatBengaliDate(lv.startDate).split(',')[0]} —{' '}
                                {formatBengaliDate(lv.endDate).split(',')[0]}
                                {lv.reason ? ` · ${lv.reason}` : ''}
                              </div>
                            </div>
                            {onDeleteMealLeave && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (isManagerLocked) {
                                    onRequireManagerLogin?.();
                                    return;
                                  }
                                  onDeleteMealLeave(lv.id);
                                }}
                                aria-label="ছুটি মুছুন"
                                className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0 transition"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
