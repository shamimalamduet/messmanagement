import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  List,
  Loader2,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Settings2,
  SlidersHorizontal,
  Trash2,
  UserCheck,
  UserMinus,
  X,
} from 'lucide-react';
import { AppSettings, BazaarEntry, BazaarRosterConfig, MealLeave, Member } from '../types';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatTaka,
  getDhakaDateString,
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildWhatsAppShareUrl,
  captureBazaarRosterCalendarPng,
  CapturedReportPng,
  copyTextToClipboard,
  sharePngDirectlyToWhatsApp,
  triggerPngDownload,
} from '../utils/exports';
import {
  buildMonthlyRosterWhatsAppText,
  buildSmartMonthlyRosterPlan,
  getActiveLeaveForMember,
  getBazaarDutyMember,
  getRosterRotationPool,
} from '../utils/rosterAndMedia';

interface BazaarRosterCalendarProps {
  members: Member[];
  bazaarEntries: BazaarEntry[];
  mealLeaves: MealLeave[];
  activeMonthKey: string;
  settings: AppSettings;
  isManagerLocked?: boolean;
  onRequireManagerLogin?: () => void;
  onSaveRoster: (nextRoster: BazaarRosterConfig) => void;
  onAddMealLeave?: (leave: {
    memberId: string;
    startDate: string;
    endDate: string;
    reason?: string;
  }) => void;
  onDeleteMealLeave?: (leaveId: string) => void;
  onQuickEntryForDate?: (dateStr: string, memberId: string) => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const WEEKDAYS_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];
const SHORT_MONTHS_BN = [
  'জানু.',
  'ফেব্রু.',
  'মার্চ',
  'এপ্রি.',
  'মে',
  'জুন',
  'জুলা.',
  'আগ.',
  'সেপ্টে.',
  'অক্টো.',
  'নভে.',
  'ডিসে.',
];

function shortMemberName(name: string): string {
  return name.replace(/^[০-৯0-9]+\.\s*/, '').trim() || name;
}

function formatCompactDay(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return dateStr;
  const [, m, d] = parts;
  const mLabel = SHORT_MONTHS_BN[(m || 1) - 1] || '';
  return `${toBnDigits(d)} ${mLabel}`.trim();
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y || 2026, (m || 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getMonthDates(monthKey: string): string[] {
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const days = new Date(y, m, 0).getDate();
  const list: string[] = [];
  for (let d = 1; d <= days; d++) {
    list.push(`${yStr}-${mStr}-${String(d).padStart(2, '0')}`);
  }
  return list;
}

export const BazaarRosterCalendar: React.FC<BazaarRosterCalendarProps> = ({
  members,
  bazaarEntries,
  mealLeaves,
  activeMonthKey,
  settings,
  isManagerLocked = false,
  onRequireManagerLogin,
  onSaveRoster,
  onAddMealLeave,
  onDeleteMealLeave,
  onQuickEntryForDate,
  onToast,
}) => {
  const todayDhaka = getDhakaDateString();
  const [viewMonthKey, setViewMonthKey] = useState<string>(activeMonthKey);
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showOrderPanel, setShowOrderPanel] = useState(false);
  const [setupPanel, setSetupPanel] = useState<'none' | 'weekdays' | 'custom'>('none');
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([0, 2, 4]);
  const [customDraftDates, setCustomDraftDates] = useState<string[]>([]);
  const [customIntervalDays, setCustomIntervalDays] = useState<number>(3);
  const [customStartDay, setCustomStartDay] = useState<number>(1);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editCustomMap, setEditCustomMap] = useState<Record<string, string>>({});
  const [editAltMap, setEditAltMap] = useState<Record<string, string>>({});
  const [quickAddDate, setQuickAddDate] = useState<string>(todayDhaka);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [draftPrimaryId, setDraftPrimaryId] = useState<string>('');
  const [draftAlternateId, setDraftAlternateId] = useState<string>('');
  const [copiedSchedule, setCopiedSchedule] = useState(false);
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [sharingWaPng, setSharingWaPng] = useState(false);
  const [waPngFallback, setWaPngFallback] = useState<{
    whatsappUrl: string;
    directManagerWaUrl: string | null;
    captured: CapturedReportPng;
  } | null>(null);

  const activeMembers = useMemo(
    () => [...members].filter((m) => m.enabled).sort((a, b) => a.order - b.order),
    [members]
  );

  const roster: BazaarRosterConfig = useMemo(() => {
    const base = settings.bazaarRoster;
    return {
      enabled: base?.enabled ?? true,
      startDate: base?.startDate || `${activeMonthKey}-01`,
      memberOrder:
        base?.memberOrder && base.memberOrder.length > 0
          ? base.memberOrder
          : activeMembers.filter((m) => !m.name.includes('গেস্ট')).map((m) => m.id),
      scheduleMode: base?.scheduleMode === 'selected_days' ? 'selected_days' : 'all_days',
      scheduledDates: Array.isArray(base?.scheduledDates) ? base!.scheduledDates! : [],
      offDates: Array.isArray(base?.offDates) ? base!.offDates! : [],
      customAssignments: base?.customAssignments || {},
      alternateAssignments: base?.alternateAssignments || {},
    };
  }, [settings.bazaarRoster, activeMonthKey, activeMembers]);

  const rotationPool = useMemo(() => getRosterRotationPool(members, roster), [members, roster]);
  const memberById = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);

  const guardEdit = (fn: () => void) => {
    if (isManagerLocked) {
      if (onRequireManagerLogin) onRequireManagerLogin();
      else onToast('🔒 রোস্টার পরিবর্তন করতে ম্যানেজার Google লগইন প্রয়োজন।', 'error');
      return;
    }
    fn();
  };

  const monthDates = useMemo(() => getMonthDates(viewMonthKey), [viewMonthKey]);
  const leadingBlanks = useMemo(() => {
    const [y, m] = viewMonthKey.split('-').map(Number);
    return new Date(y, m - 1, 1).getDay();
  }, [viewMonthKey]);

  const bazaarByDate = useMemo(() => {
    const map: Record<string, BazaarEntry[]> = {};
    for (const b of bazaarEntries) {
      if (!map[b.date]) map[b.date] = [];
      map[b.date].push(b);
    }
    return map;
  }, [bazaarEntries]);

  const effectiveRoster: BazaarRosterConfig = useMemo(
    () =>
      isEditMode
        ? {
            ...roster,
            enabled: true,
            customAssignments: editCustomMap,
            alternateAssignments: editAltMap,
          }
        : { ...roster, enabled: true },
    [isEditMode, roster, editCustomMap, editAltMap]
  );

  const smartPlan = useMemo(
    () =>
      buildSmartMonthlyRosterPlan({
        monthKey: viewMonthKey,
        members,
        roster: effectiveRoster,
        mealLeaves,
        bazaarEntries,
      }),
    [viewMonthKey, members, effectiveRoster, mealLeaves, bazaarEntries]
  );

  const dayDutyMap = smartPlan.byDate;
  const scheduledCountInMonth = smartPlan.scheduledCount;
  const completedCountInMonth = smartPlan.completedCount;
  const matchedCountInMonth = smartPlan.matchedCount;
  const alternateActingCount = smartPlan.alternateActingCount;
  const rebalancedCount = smartPlan.rebalancedCount;
  const swapEvents = smartPlan.swapEvents;

  const hasUnresolvedSwap = useMemo(
    () => swapEvents.some((ev) => ev.adjustedFutureDate === null),
    [swapEvents]
  );

  // Sync custom multi-select dates when switching month while custom panel is open
  useEffect(() => {
    if (setupPanel !== 'custom') return;
    const current = monthDates.filter((d) => smartPlan.byDate[d]?.isScheduled);
    setCustomDraftDates(current);
  }, [viewMonthKey, setupPanel]);

  const handleToggleEditMode = () => {
    if (isEditMode) {
      setIsEditMode(false);
      return;
    }
    guardEdit(() => {
      setEditCustomMap({ ...(roster.customAssignments || {}) });
      setEditAltMap({ ...(roster.alternateAssignments || {}) });
      setIsEditMode(true);
      setSetupPanel('none');
    });
  };

  const handleSaveInlineEdits = () => {
    guardEdit(() => {
      const cleanedCustom: Record<string, string> = {};
      for (const [k, v] of Object.entries(editCustomMap)) {
        if (v) cleanedCustom[k] = v;
      }
      const cleanedAlt: Record<string, string> = {};
      for (const [k, v] of Object.entries(editAltMap)) {
        if (v && v !== cleanedCustom[k]) cleanedAlt[k] = v;
      }
      onSaveRoster({
        ...roster,
        enabled: true,
        customAssignments: cleanedCustom,
        alternateAssignments: cleanedAlt,
      });
      setIsEditMode(false);
      onToast('✅ ক্যালেন্ডারের রোস্টার পরিবর্তন সংরক্ষণ হয়েছে।', 'success');
    });
  };

  const handleResetMonthOverridesInDraft = () => {
    const nextCustom: Record<string, string> = {};
    for (const [k, v] of Object.entries(editCustomMap)) {
      if (!k.startsWith(`${viewMonthKey}-`)) nextCustom[k] = v;
    }
    const nextAlt: Record<string, string> = {};
    for (const [k, v] of Object.entries(editAltMap)) {
      if (!k.startsWith(`${viewMonthKey}-`)) nextAlt[k] = v;
    }
    setEditCustomMap(nextCustom);
    setEditAltMap(nextAlt);
    onToast(
      `↺ ${formatBengaliMonth(viewMonthKey)}-এর কাস্টম নাম রিসেট করা হয়েছে। সংরক্ষণ করতে "সংরক্ষণ করুন" চাপুন।`,
      'info'
    );
  };

  const handleApplyRebalancePermanently = (forceIncludeCustom = false) => {
    guardEdit(() => {
      const planToApply = buildSmartMonthlyRosterPlan({
        monthKey: viewMonthKey,
        members,
        roster,
        mealLeaves,
        bazaarEntries,
        includeCustomFutureSlots: forceIncludeCustom,
      });
      const nextCustom = { ...(roster.customAssignments || {}) };
      const nextAlt = { ...(roster.alternateAssignments || {}) };
      let changed = 0;

      for (const d of monthDates) {
        const day = planToApply.byDate[d];
        if (day?.rebalanceReason && day.primaryMember) {
          nextCustom[d] = day.primaryMember.id;
          if (nextAlt[d] === day.primaryMember.id) {
            delete nextAlt[d];
          }
          changed += 1;
        }
      }

      if (changed === 0) {
        onToast('সমন্বয় করার মতো পরবর্তী খালি পালা পাওয়া যায়নি।', 'info');
        return;
      }

      onSaveRoster({
        ...roster,
        enabled: true,
        customAssignments: nextCustom,
        alternateAssignments: nextAlt,
      });
      onToast(
        `✅ বিকল্প বাজার অনুযায়ী পরবর্তী ${toBnDigits(changed)}টি পালা স্থায়ীভাবে আপডেট হয়েছে।`,
        'success'
      );
    });
  };

  // Add a single date to the calendar
  const handleAddDateToRoster = (dateStr: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return;
    guardEdit(() => {
      if (roster.scheduleMode === 'selected_days') {
        const nextScheduled = Array.from(new Set([...(roster.scheduledDates || []), dateStr])).sort(
          (a, b) => a.localeCompare(b)
        );
        onSaveRoster({ ...roster, enabled: true, scheduledDates: nextScheduled });
      } else {
        const nextOff = (roster.offDates || []).filter((d) => d !== dateStr);
        onSaveRoster({ ...roster, enabled: true, offDates: nextOff });
      }
      onToast(`📅 ${formatBengaliDate(dateStr).split(',')[0]} বাজারের দিন হিসেবে যুক্ত হয়েছে।`, 'success');
    });
  };

  // Delete / remove a single date from the calendar
  const handleDeleteDateFromRoster = (dateStr: string) => {
    guardEdit(() => {
      const nextCustom = { ...(roster.customAssignments || {}) };
      const nextAlt = { ...(roster.alternateAssignments || {}) };
      delete nextCustom[dateStr];
      delete nextAlt[dateStr];

      if (roster.scheduleMode === 'selected_days') {
        const nextScheduled = (roster.scheduledDates || []).filter((d) => d !== dateStr);
        onSaveRoster({
          ...roster,
          scheduledDates: nextScheduled,
          customAssignments: nextCustom,
          alternateAssignments: nextAlt,
        });
      } else {
        const nextOff = Array.from(new Set([...(roster.offDates || []), dateStr])).sort((a, b) =>
          a.localeCompare(b)
        );
        onSaveRoster({
          ...roster,
          offDates: nextOff,
          customAssignments: nextCustom,
          alternateAssignments: nextAlt,
        });
      }
      onToast(`🗑️ ${formatBengaliDate(dateStr).split(',')[0]} তারিখ বাজার রোস্টার থেকে বাদ দেওয়া হয়েছে।`, 'info');
    });
  };

  // Quick monthly preset generators
  const applyPreset = (preset: 'daily' | 'every_2_days' | 'clear_month') => {
    guardEdit(() => {
      const otherMonthScheduled = (roster.scheduledDates || []).filter(
        (d) => !d.startsWith(`${viewMonthKey}-`)
      );
      const otherMonthOff = (roster.offDates || []).filter(
        (d) => !d.startsWith(`${viewMonthKey}-`)
      );

      if (preset === 'daily') {
        onSaveRoster({
          ...roster,
          enabled: true,
          scheduleMode: 'all_days',
          offDates: otherMonthOff,
        });
        setSetupPanel('none');
        onToast(`✅ ${formatBengaliMonth(viewMonthKey)}-এ প্রতিদিন বাজার রোস্টার চালু হয়েছে।`, 'success');
        return;
      }

      if (preset === 'every_2_days') {
        const picked = monthDates.filter((_, idx) => idx % 2 === 0);
        onSaveRoster({
          ...roster,
          enabled: true,
          scheduleMode: 'selected_days',
          scheduledDates: [...otherMonthScheduled, ...picked].sort((a, b) => a.localeCompare(b)),
        });
        setSetupPanel('none');
        onToast(
          `✅ একদিন পরপর (${toBnDigits(picked.length)} দিন) বাজার তারিখ যুক্ত হয়েছে।`,
          'success'
        );
        return;
      }

      // clear_month
      onSaveRoster({
        ...roster,
        enabled: true,
        scheduleMode: 'selected_days',
        scheduledDates: otherMonthScheduled,
      });
      setSetupPanel('none');
      onToast(`🧹 ${formatBengaliMonth(viewMonthKey)}-এর সব বাজার তারিখ মুছে ফেলা হয়েছে।`, 'info');
    });
  };

  const weekdayPreviewDates = useMemo(() => {
    if (selectedWeekdays.length === 0) return [];
    const set = new Set(selectedWeekdays);
    return monthDates.filter((d) => {
      const [y, m, day] = d.split('-').map(Number);
      return set.has(new Date(y, m - 1, day).getDay());
    });
  }, [monthDates, selectedWeekdays]);

  const handleApplySelectedWeekdays = () => {
    if (selectedWeekdays.length === 0) {
      onToast('কমপক্ষে ১টি বার নির্বাচন করুন।', 'error');
      return;
    }
    guardEdit(() => {
      const otherMonthScheduled = (roster.scheduledDates || []).filter(
        (d) => !d.startsWith(`${viewMonthKey}-`)
      );
      const sortedDays = [...selectedWeekdays].sort((a, b) => a - b);
      const label = sortedDays.map((wd) => WEEKDAYS_BN[wd]).join(', ');
      onSaveRoster({
        ...roster,
        enabled: true,
        scheduleMode: 'selected_days',
        scheduledDates: [...otherMonthScheduled, ...weekdayPreviewDates].sort((a, b) =>
          a.localeCompare(b)
        ),
      });
      setSetupPanel('none');
      onToast(
        `✅ ${label} (${toBnDigits(weekdayPreviewDates.length)} দিন) বাজার তারিখ যুক্ত হয়েছে।`,
        'success'
      );
    });
  };

  const handleOpenWeekdaysPanel = () => {
    if (setupPanel === 'weekdays') {
      setSetupPanel('none');
      return;
    }
    // Pre-detect weekdays if the current month already has specific weekdays scheduled
    const scheduled = monthDates.filter((d) => dayDutyMap[d]?.isScheduled);
    if (scheduled.length > 0 && scheduled.length < monthDates.length) {
      const wdCount = new Map<number, number>();
      const wdTotal = new Map<number, number>();
      for (const d of monthDates) {
        const [y, m, day] = d.split('-').map(Number);
        const wd = new Date(y, m - 1, day).getDay();
        wdTotal.set(wd, (wdTotal.get(wd) || 0) + 1);
      }
      for (const d of scheduled) {
        const [y, m, day] = d.split('-').map(Number);
        const wd = new Date(y, m - 1, day).getDay();
        wdCount.set(wd, (wdCount.get(wd) || 0) + 1);
      }
      const fullWeekdays = Array.from(wdTotal.entries())
        .filter(([wd, total]) => (wdCount.get(wd) || 0) === total)
        .map(([wd]) => wd);
      if (fullWeekdays.length > 0) {
        setSelectedWeekdays(fullWeekdays);
      }
    }
    setSetupPanel('weekdays');
  };

  const handleOpenCustomPanel = () => {
    if (setupPanel === 'custom') {
      setSetupPanel('none');
      return;
    }
    setCustomDraftDates(monthDates.filter((d) => dayDutyMap[d]?.isScheduled));
    setSetupPanel('custom');
  };

  const handleFillCustomInterval = () => {
    const step = Math.max(1, Math.min(15, Number(customIntervalDays) || 1));
    const startIdx = Math.max(0, Math.min(monthDates.length - 1, (Number(customStartDay) || 1) - 1));
    const picked: string[] = [];
    for (let i = startIdx; i < monthDates.length; i += step) {
      picked.push(monthDates[i]);
    }
    setCustomDraftDates(picked);
  };

  const handleSaveCustomDates = () => {
    guardEdit(() => {
      const otherMonthScheduled = (roster.scheduledDates || []).filter(
        (d) => !d.startsWith(`${viewMonthKey}-`)
      );
      const uniquePicked = Array.from(new Set(customDraftDates)).sort((a, b) => a.localeCompare(b));
      onSaveRoster({
        ...roster,
        enabled: true,
        scheduleMode: 'selected_days',
        scheduledDates: [...otherMonthScheduled, ...uniquePicked].sort((a, b) => a.localeCompare(b)),
      });
      setSetupPanel('none');
      onToast(
        `✅ কাস্টম ${toBnDigits(uniquePicked.length)} দিন বাজার রোস্টারে সংরক্ষণ হয়েছে।`,
        'success'
      );
    });
  };

  // Sync modal draft selects when a date is opened
  useEffect(() => {
    if (!selectedDate) return;
    setDraftPrimaryId(roster.customAssignments?.[selectedDate] || '');
    setDraftAlternateId(roster.alternateAssignments?.[selectedDate] || '');
  }, [selectedDate, roster.customAssignments, roster.alternateAssignments]);

  // Save primary & alternate shopper selections for the selected date
  const handleSaveDayAssignment = (dateStr: string, closeAfter = true) => {
    guardEdit(() => {
      const nextCustom = { ...(roster.customAssignments || {}) };
      const nextAlt = { ...(roster.alternateAssignments || {}) };
      if (!draftPrimaryId) {
        delete nextCustom[dateStr];
      } else {
        nextCustom[dateStr] = draftPrimaryId;
      }
      if (!draftAlternateId || (draftPrimaryId && draftAlternateId === draftPrimaryId)) {
        delete nextAlt[dateStr];
      } else {
        nextAlt[dateStr] = draftAlternateId;
      }
      onSaveRoster({
        ...roster,
        enabled: true,
        customAssignments: nextCustom,
        alternateAssignments: nextAlt,
      });
      if (closeAfter) {
        onToast(
          `✅ ${formatBengaliDate(dateStr).split(',')[0]}-এর বাজার ডিউটি যুক্ত হয়েছে।`,
          'success'
        );
        setSelectedDate(null);
      }
    });
  };

  // Rotation order manipulation
  const moveOrderMember = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= rotationPool.length) return;
    guardEdit(() => {
      const next = [...rotationPool];
      [next[idx], next[target]] = [next[target], next[idx]];
      onSaveRoster({ ...roster, memberOrder: next });
    });
  };

  const toggleMemberInOrder = (memberId: string) => {
    guardEdit(() => {
      const exists = rotationPool.includes(memberId);
      const next = exists
        ? rotationPool.filter((id) => id !== memberId)
        : [...rotationPool, memberId];
      if (next.length === 0) {
        onToast('কমপক্ষে ১ জন সদস্য রোস্টারে থাকতে হবে।', 'error');
        return;
      }
      onSaveRoster({ ...roster, memberOrder: next });
    });
  };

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

  const waText = useMemo(
    () =>
      buildMonthlyRosterWhatsAppText({
        messName: settings.messName,
        monthKey: viewMonthKey,
        members,
        roster: effectiveRoster,
        mealLeaves,
        bazaarEntries,
      }),
    [settings.messName, viewMonthKey, members, effectiveRoster, mealLeaves, bazaarEntries, fontsReadyTick]
  );

  const handleCopySchedule = async () => {
    const ok = await copyTextToClipboard(waText);
    if (ok) {
      setCopiedSchedule(true);
      onToast('📋 বাজার রোস্টার তালিকা কপি হয়েছে!', 'success');
      window.setTimeout(() => setCopiedSchedule(false), 2000);
    } else {
      onToast('কপি করা যায়নি।', 'error');
    }
  };

  const buildRosterPngPayload = () => ({
    messName: settings.messName,
    monthKey: viewMonthKey,
    leadingBlanks,
    scheduledCount: scheduledCountInMonth,
    completedCount: completedCountInMonth,
    alternateActingCount,
    rebalancedCount,
    days: monthDates.map((dateStr) => {
      const dayNum = Number(dateStr.split('-')[2]);
      const duty = dayDutyMap[dateStr];
      return {
        dateStr,
        dayNum,
        isToday: dateStr === todayDhaka,
        isScheduled: Boolean(duty?.isScheduled),
        primaryName: duty?.primaryMember ? shortMemberName(duty.primaryMember.name) : null,
        alternateName: duty?.alternateMember ? shortMemberName(duty.alternateMember.name) : null,
        isAlternateActing: Boolean(duty?.isAlternateActing),
        isCustomOverride: Boolean(duty?.isCustomOverride),
        completedAmount: duty?.actualBazaarTotal || 0,
        actualShoppers: (duty?.actualShoppers || []).map((s) => ({
          name: shortMemberName(s.member?.name || s.memberId),
          amount: s.amount,
        })),
        completionStatus: duty?.completionStatus || 'pending',
        rebalanceNote: duty?.rebalanceReason
          ? `${formatCompactDay(duty.rebalanceReason.coveredDate)} বদলি`
          : null,
      };
    }),
  });

  const handleDownloadRosterPng = async () => {
    setDownloadingPng(true);
    try {
      const captured = await captureBazaarRosterCalendarPng(buildRosterPngPayload());
      triggerPngDownload(captured.dataUrl, captured.fileName);
      onToast('বাজার রোস্টার ক্যালেন্ডার PNG ডাউনলোড হয়েছে!', 'success');
    } catch (err) {
      console.error('Roster PNG capture failed:', err);
      onToast('রোস্টার PNG তৈরি করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setDownloadingPng(false);
    }
  };

  const handleShareRosterWhatsAppPng = async () => {
    setSharingWaPng(true);
    setWaPngFallback(null);
    try {
      const captured = await captureBazaarRosterCalendarPng(buildRosterPngPayload());
      const outcome = await sharePngDirectlyToWhatsApp({
        captured,
        title: `বাজার ডিউটি রোস্টার — ${formatBengaliMonth(viewMonthKey)}`,
        shareCaption: `বাজার ডিউটি রোস্টার ক্যালেন্ডার (${formatBengaliMonth(viewMonthKey)}) — ${settings.messName}`,
        whatsappText: waText,
        managerWhatsApp: settings.managerWhatsApp,
      });

      if (outcome.status === 'shared_native') {
        onToast('রোস্টার ক্যালেন্ডার PNG WhatsApp-এ শেয়ার হয়েছে!', 'success');
      } else if (outcome.status === 'fallback_downloaded') {
        setWaPngFallback({
          whatsappUrl: outcome.whatsappUrl,
          directManagerWaUrl: outcome.directManagerWaUrl,
          captured,
        });
        onToast(
          outcome.copiedToClipboard
            ? 'রোস্টার PNG কপি ও ডাউনলোড হয়েছে! WhatsApp খুলে Paste (Ctrl+V) করুন।'
            : 'রোস্টার PNG ডাউনলোড হয়েছে! WhatsApp খুলে ছবিটি অ্যাটাচ করুন।',
          'success'
        );
      }
    } catch (err) {
      console.error('Roster WhatsApp PNG share failed:', err);
      onToast('WhatsApp-এ PNG শেয়ার করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSharingWaPng(false);
    }
  };

  const handleRetryNativeShare = async (captured: CapturedReportPng) => {
    const pngFile = new File([captured.blob], captured.fileName, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (data?: ShareData) => boolean };
    if (typeof nav.share === 'function' && nav.canShare?.({ files: [pngFile] })) {
      try {
        await nav.share({
          files: [pngFile],
          title: `বাজার ডিউটি রোস্টার — ${formatBengaliMonth(viewMonthKey)}`,
          text: `বাজার ডিউটি রোস্টার ক্যালেন্ডার (${formatBengaliMonth(viewMonthKey)})`,
        });
        onToast('রোস্টার PNG শেয়ার সম্পন্ন হয়েছে!', 'success');
      } catch {
        // User cancelled or blocked
      }
    }
  };

  // Suppress unused prop lint while preserving backwards-compatible prop interface
  void onQuickEntryForDate;

  // Live preview of selected date using draft dropdown values
  const previewRoster = useMemo<BazaarRosterConfig>(() => {
    if (!selectedDate) return { ...roster, enabled: true };
    const nextCustom = { ...(roster.customAssignments || {}) };
    const nextAlt = { ...(roster.alternateAssignments || {}) };
    if (!draftPrimaryId) delete nextCustom[selectedDate];
    else nextCustom[selectedDate] = draftPrimaryId;
    if (!draftAlternateId || (draftPrimaryId && draftAlternateId === draftPrimaryId)) {
      delete nextAlt[selectedDate];
    } else {
      nextAlt[selectedDate] = draftAlternateId;
    }
    return {
      ...roster,
      enabled: true,
      customAssignments: nextCustom,
      alternateAssignments: nextAlt,
    };
  }, [roster, selectedDate, draftPrimaryId, draftAlternateId]);

  const selectedSmartDuty = selectedDate ? dayDutyMap[selectedDate] || null : null;
  const selectedDuty = useMemo(() => {
    if (!selectedDate) return null;
    const raw = getBazaarDutyMember(selectedDate, members, previewRoster, mealLeaves);
    // Preserve smart auto-rebalance when the user hasn't picked a manual custom primary for this date
    if (!draftPrimaryId && selectedSmartDuty?.rebalanceReason && selectedSmartDuty.primaryMember) {
      return {
        ...raw,
        primaryMember: selectedSmartDuty.primaryMember,
        alternateMember: draftAlternateId ? raw.alternateMember : selectedSmartDuty.alternateMember,
        primaryOnLeave: selectedSmartDuty.primaryOnLeave,
        alternateOnLeave: draftAlternateId ? raw.alternateOnLeave : selectedSmartDuty.alternateOnLeave,
        isAlternateActing: draftAlternateId
          ? Boolean(selectedSmartDuty.primaryOnLeave && raw.alternateMember)
          : selectedSmartDuty.isAlternateActing,
        member: draftAlternateId
          ? selectedSmartDuty.primaryOnLeave && raw.alternateMember
            ? raw.alternateMember
            : selectedSmartDuty.primaryMember
          : selectedSmartDuty.member,
      };
    }
    return raw;
  }, [selectedDate, members, previewRoster, mealLeaves, draftPrimaryId, draftAlternateId, selectedSmartDuty]);
  const selectedPrimaryLeave =
    selectedDate && selectedDuty?.primaryMember
      ? getActiveLeaveForMember(mealLeaves, selectedDuty.primaryMember.id, selectedDate)
      : undefined;
  const selectedDayBazaar = selectedDate ? bazaarByDate[selectedDate] || [] : [];

  return (
    <div className="space-y-4">
      {/* Header & Controls Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <CalendarIcon className="w-5 h-5 text-teal-700 shrink-0" />
              <span>বাজার ডিউটি রোস্টার ক্যালেন্ডার</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              যেকোনো তারিখে ক্লিক করে বাজার যুক্ত বা ডিলিট করুন। রোস্টার অনুযায়ী মূল ও বিকল্প (অলটারনেট) নাম স্বয়ংক্রিয়ভাবে বসবে — মূল সদস্য মেসে না থাকলে (ছুটিতে থাকলে) অলটারনেটের দায়িত্ব হবে।
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer">
              <input
                type="checkbox"
                checked={roster.enabled}
                onChange={(e) =>
                  guardEdit(() => onSaveRoster({ ...roster, enabled: e.target.checked }))
                }
                className="h-4 w-4 rounded text-teal-700 focus:ring-teal-600"
              />
              <span>রোস্টার ব্যানার চালু</span>
            </label>
            <button
              type="button"
              onClick={handleToggleEditMode}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                isEditMode
                  ? 'bg-indigo-600 border-indigo-600 text-white hover:bg-indigo-700'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {isManagerLocked && !isEditMode ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Pencil className="w-3.5 h-3.5" />
              )}
              <span>{isEditMode ? 'এডিট বন্ধ করুন' : 'ক্যালেন্ডার এডিট'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowOrderPanel((v) => !v)}
              className={`min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                showOrderPanel
                  ? 'bg-teal-50 border-teal-300 text-teal-900'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>রোস্টার ক্রম ({toBnDigits(rotationPool.length)} জন)</span>
            </button>
          </div>
        </div>

        {/* Month Navigation + View Toggle + Share */}
        <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setViewMonthKey((mk) => shiftMonthKey(mk, -1))}
              aria-label="পূর্বের মাস"
              className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 shrink-0 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="flex-1 sm:flex-none px-3 py-1.5 rounded-xl bg-slate-900 text-white text-sm font-bold min-w-0 sm:min-w-[148px] text-center truncate">
              {formatBengaliMonth(viewMonthKey)}
            </div>
            <button
              type="button"
              onClick={() => setViewMonthKey((mk) => shiftMonthKey(mk, 1))}
              aria-label="পরের মাস"
              className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 shrink-0 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            {viewMonthKey !== activeMonthKey && (
              <button
                type="button"
                onClick={() => setViewMonthKey(activeMonthKey)}
                className="min-h-[38px] px-2.5 sm:px-3 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 whitespace-nowrap shrink-0 cursor-pointer"
              >
                চলতি মাস
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl bg-slate-100 p-1 gap-0.5">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  viewMode === 'grid'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" />
                ক্যালেন্ডার
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  viewMode === 'list'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                তালিকা
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleDownloadRosterPng()}
              disabled={downloadingPng}
              className="min-h-[36px] px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 disabled:opacity-60 text-xs font-semibold text-teal-800 inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              {downloadingPng ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              PNG
            </button>
            <button
              type="button"
              onClick={() => void handleShareRosterWhatsAppPng()}
              disabled={sharingWaPng}
              className="min-h-[36px] px-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition"
            >
              {sharingWaPng ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <MessageCircle className="w-3.5 h-3.5" />
              )}
              WhatsApp (PNG)
            </button>
            <button
              type="button"
              onClick={() => void handleCopySchedule()}
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedSchedule ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedSchedule ? 'কপি হয়েছে' : 'টেক্সট কপি'}
            </button>
            <a
              href={buildWhatsAppShareUrl(waText)}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              টেক্সট শেয়ার
            </a>
          </div>
        </div>

        {/* WhatsApp PNG Share Fallback Helper (for desktop browsers without native file share) */}
        {waPngFallback && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
            <span>
              রোস্টার PNG কপি ও ডাউনলোড হয়েছে। WhatsApp খুলে <strong>Paste (Ctrl+V)</strong> বা ছবিটি অ্যাটাচ করুন।
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {typeof navigator !== 'undefined' &&
                typeof (navigator as Navigator & { share?: unknown }).share === 'function' && (
                  <button
                    type="button"
                    onClick={() => void handleRetryNativeShare(waPngFallback.captured)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                  >
                    শেয়ার শিট
                  </button>
                )}
              <a
                href={waPngFallback.directManagerWaUrl || 'https://web.whatsapp.com/'}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[32px] px-2.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white font-semibold inline-flex items-center gap-1"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp খুলুন
              </a>
              <a
                href={waPngFallback.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[32px] px-2.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 font-semibold inline-flex items-center"
              >
                টেক্সট পাঠান
              </a>
              <button
                type="button"
                onClick={() => setWaPngFallback(null)}
                aria-label="বন্ধ করুন"
                className="p-1 rounded-lg text-emerald-800 hover:bg-emerald-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Quick Add Date + Preset Schedule Generators */}
        <div className="space-y-2.5 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-semibold text-slate-600 mr-0.5">দ্রুত সেটআপ:</span>
              <button
                type="button"
                onClick={() => applyPreset('daily')}
                className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-teal-50 hover:border-teal-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                প্রতিদিন
              </button>
              <button
                type="button"
                onClick={() => applyPreset('every_2_days')}
                className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-teal-50 hover:border-teal-300 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                একদিন পরপর
              </button>
              <button
                type="button"
                onClick={handleOpenWeekdaysPanel}
                className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  setupPanel === 'weekdays'
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-300'
                }`}
              >
                <CalendarIcon className="w-3.5 h-3.5" />
                বার নির্বাচন করুন
              </button>
              <button
                type="button"
                onClick={handleOpenCustomPanel}
                className={`min-h-[32px] px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 cursor-pointer transition ${
                  setupPanel === 'custom'
                    ? 'bg-teal-700 border-teal-700 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:bg-teal-50 hover:border-teal-300'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                কাস্টম
              </button>
              <button
                type="button"
                onClick={() => applyPreset('clear_month')}
                className="min-h-[32px] px-2.5 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-xs font-semibold text-rose-700 cursor-pointer"
              >
                সব মুছুন
              </button>
            </div>

            <div className="flex items-center gap-1.5 w-full sm:w-auto">
              <input
                type="date"
                value={quickAddDate}
                onChange={(e) => setQuickAddDate(e.target.value)}
                className="flex-1 min-w-0 sm:flex-none min-h-[34px] px-2.5 rounded-lg border border-slate-300 text-xs font-medium bg-white tabular-nums"
              />
              <button
                type="button"
                onClick={() => {
                  if (quickAddDate) {
                    setViewMonthKey(quickAddDate.slice(0, 7));
                    handleAddDateToRoster(quickAddDate);
                  }
                }}
                className="min-h-[34px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                তারিখ যুক্ত
              </button>
            </div>
          </div>

          {/* Weekday Selector Panel */}
          {setupPanel === 'weekdays' && (
            <div className="p-3.5 rounded-xl bg-teal-50/60 border border-teal-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-teal-950">
                  সপ্তাহের কোন কোন বার বাজার হবে নির্বাচন করুন ({formatBengaliMonth(viewMonthKey)})
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setSelectedWeekdays([0, 2, 4])}
                    className="px-2 py-0.5 rounded border border-teal-200 bg-white hover:bg-teal-100 text-teal-800 font-semibold cursor-pointer"
                  >
                    রবি/মঙ্গল/বৃহঃ
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedWeekdays([1, 3, 6])}
                    className="px-2 py-0.5 rounded border border-teal-200 bg-white hover:bg-teal-100 text-teal-800 font-semibold cursor-pointer"
                  >
                    শনি/সোম/বুধ
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedWeekdays([5, 6])}
                    className="px-2 py-0.5 rounded border border-teal-200 bg-white hover:bg-teal-100 text-teal-800 font-semibold cursor-pointer"
                  >
                    শুক্র/শনি
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {WEEKDAYS_BN.map((wd, idx) => {
                  const active = selectedWeekdays.includes(idx);
                  return (
                    <button
                      key={wd}
                      type="button"
                      onClick={() =>
                        setSelectedWeekdays((prev) =>
                          prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
                        )
                      }
                      className={`min-h-[36px] min-w-[56px] px-3 rounded-lg border text-xs font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                        active
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-300 text-slate-700 hover:border-teal-400 hover:bg-white'
                      }`}
                    >
                      {active && <Check className="w-3 h-3" />}
                      {wd}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-teal-200/70">
                <span className="text-xs text-teal-900">
                  নির্বাচিত:{' '}
                  <strong className="font-mono-num">
                    {toBnDigits(weekdayPreviewDates.length)} দিন
                  </strong>
                  {selectedWeekdays.length > 0 && (
                    <span className="text-teal-800/80 ml-1">
                      ({[...selectedWeekdays]
                        .sort((a, b) => a - b)
                        .map((i) => WEEKDAYS_BN[i])
                        .join(', ')})
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSetupPanel('none')}
                    className="min-h-[32px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="button"
                    onClick={handleApplySelectedWeekdays}
                    disabled={selectedWeekdays.length === 0}
                    className="min-h-[32px] px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    প্রয়োগ করুন
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Custom Date Multi-Select & Interval Panel */}
          {setupPanel === 'custom' && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-900">
                  কাস্টম বাজারের তারিখ নির্বাচন ({formatBengaliMonth(viewMonthKey)})
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-slate-600">প্রতি</span>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={customIntervalDays}
                    onChange={(e) => setCustomIntervalDays(Math.max(1, Number(e.target.value) || 1))}
                    className="w-12 min-h-[28px] px-1.5 text-center rounded-md border border-slate-300 bg-white font-mono-num text-xs"
                  />
                  <span className="text-slate-600">দিন পরপর (শুরু</span>
                  <input
                    type="number"
                    min={1}
                    max={monthDates.length}
                    value={customStartDay}
                    onChange={(e) =>
                      setCustomStartDay(
                        Math.max(1, Math.min(monthDates.length, Number(e.target.value) || 1))
                      )
                    }
                    className="w-12 min-h-[28px] px-1.5 text-center rounded-md border border-slate-300 bg-white font-mono-num text-xs"
                  />
                  <span className="text-slate-600">তাং)</span>
                  <button
                    type="button"
                    onClick={handleFillCustomInterval}
                    className="min-h-[28px] px-2.5 rounded-md border border-teal-300 bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-semibold cursor-pointer"
                  >
                    বসান
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1 max-w-md">
                {WEEKDAYS_BN.map((wd) => (
                  <div
                    key={wd}
                    className="text-center text-[10px] font-bold text-slate-500 py-0.5"
                  >
                    {wd}
                  </div>
                ))}
                {Array.from({ length: leadingBlanks }).map((_, i) => (
                  <div key={`cblank-${i}`} />
                ))}
                {monthDates.map((dateStr) => {
                  const dayNum = Number(dateStr.split('-')[2]);
                  const picked = customDraftDates.includes(dateStr);
                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onClick={() =>
                        setCustomDraftDates((prev) =>
                          prev.includes(dateStr)
                            ? prev.filter((x) => x !== dateStr)
                            : [...prev, dateStr]
                        )
                      }
                      className={`h-8 rounded-lg border text-xs font-bold font-bn-num transition cursor-pointer ${
                        picked
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-teal-400'
                      }`}
                    >
                      {toBnDigits(dayNum)}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-200">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-700">
                    নির্বাচিত:{' '}
                    <strong className="font-mono-num text-slate-900">
                      {toBnDigits(customDraftDates.length)} দিন
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setCustomDraftDates([...monthDates])}
                    className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                  >
                    সব সিলেক্ট
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomDraftDates([])}
                    className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                  >
                    খালি করুন
                  </button>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSetupPanel('none')}
                    className="min-h-[32px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveCustomDates}
                    className="min-h-[32px] px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    তারিখ সংরক্ষণ
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Inline Edit Mode Sticky Bar */}
        {isEditMode && (
          <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex flex-wrap items-center justify-between gap-2 text-xs text-indigo-950">
            <div className="flex items-center gap-2 font-semibold">
              <Pencil className="w-4 h-4 text-indigo-700 shrink-0" />
              <span>
                এডিট মোড চালু — ক্যালেন্ডারের যেকোনো তারিখের মূল ও বিকল্প বাজারকারী সরাসরি পরিবর্তন করুন।
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetMonthOverridesInDraft}
                className="min-h-[32px] px-2.5 rounded-lg border border-indigo-200 bg-white hover:bg-indigo-100 text-indigo-900 font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                রোটেশন রিসেট
              </button>
              <button
                type="button"
                onClick={() => setIsEditMode(false)}
                className="min-h-[32px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleSaveInlineEdits}
                className="min-h-[32px] px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                সংরক্ষণ করুন
              </button>
            </div>
          </div>
        )}

        {/* Summary Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2">
          <span>
            নির্ধারিত:{' '}
            <strong className="text-slate-900 font-mono-num">
              {toBnDigits(scheduledCountInMonth)} দিন
            </strong>
          </span>
          <span>·</span>
          <span>
            সম্পন্ন:{' '}
            <strong className="text-emerald-700 font-mono-num">
              {toBnDigits(completedCountInMonth)} দিন
            </strong>
            {matchedCountInMonth > 0 && (
              <span className="text-[11px] text-slate-500 ml-1">
                (রোস্টার ✓ {toBnDigits(matchedCountInMonth)})
              </span>
            )}
          </span>
          <span>·</span>
          <span>
            অলটারনেট দায়িত্ব:{' '}
            <strong
              className={`font-mono-num ${
                alternateActingCount > 0 ? 'text-amber-700' : 'text-slate-800'
              }`}
            >
              {toBnDigits(alternateActingCount)} দিন
            </strong>
          </span>
          {rebalancedCount > 0 && (
            <>
              <span>·</span>
              <span>
                বদলি সমন্বয়:{' '}
                <strong className="text-violet-700 font-mono-num">
                  {toBnDigits(rebalancedCount)} দিন
                </strong>
              </span>
            </>
          )}
          <span className="ml-auto hidden lg:inline-flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" /> সম্পন্ন ✓
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> বিকল্প / বদলি
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-violet-600 inline-block" /> বদলি সমন্বয় ↺
            </span>
          </span>
        </div>

        {/* Automatic Alternate-Shopping Rebalance Notice */}
        {swapEvents.length > 0 && (
          <div className="p-3 rounded-xl bg-violet-50/75 border border-violet-200 flex flex-wrap items-start justify-between gap-2.5 text-xs text-violet-950">
            <div className="space-y-1 min-w-0 flex-1">
              <div className="font-bold flex items-center gap-1.5 text-violet-900">
                <ArrowLeftRight className="w-3.5 h-3.5 text-violet-700 shrink-0" />
                <span>অলটারনেট বাজার অনুযায়ী পরবর্তী প্ল্যান স্বয়ংক্রিয় সমন্বয়</span>
              </div>
              <div className="space-y-0.5 text-[11.5px] text-violet-900/90">
                {swapEvents.map((ev) => {
                  const planned = ev.plannedMember
                    ? shortMemberName(ev.plannedMember.name)
                    : 'অনির্ধারিত';
                  const actual = ev.actualMember
                    ? shortMemberName(ev.actualMember.name)
                    : 'অন্য সদস্য';
                  return (
                    <div key={`${ev.coveredDate}-${ev.actualMember?.id || 'x'}`}>
                      • <strong>{formatCompactDay(ev.coveredDate)}:</strong> {planned}-এর বদলে{' '}
                      <strong>{actual}</strong> বাজার করেছেন
                      {ev.adjustedFutureDate ? (
                        <>
                          {' '}
                          → <strong>{formatCompactDay(ev.adjustedFutureDate)}</strong>-এর পালা{' '}
                          <strong>{planned}</strong>-কে দেওয়া হয়েছে।
                        </>
                      ) : (
                        <span className="text-amber-800">
                          {' '}
                          (এই মাসে {actual}-এর পরবর্তী খালি পালা পাওয়া যায়নি)
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            {!isEditMode && (rebalancedCount > 0 || hasUnresolvedSwap) && (
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {rebalancedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => handleApplyRebalancePermanently(false)}
                    className="min-h-[32px] px-3 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    স্থায়ীভাবে সেভ করুন
                  </button>
                )}
                {hasUnresolvedSwap && (
                  <button
                    type="button"
                    onClick={() => handleApplyRebalancePermanently(true)}
                    className="min-h-[32px] px-2.5 rounded-lg border border-violet-300 bg-white hover:bg-violet-100 text-violet-900 text-[11.5px] font-semibold cursor-pointer"
                  >
                    কাস্টম দিনসহ সমন্বয়
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* Collapsible Rotation Order Editor */}
        {showOrderPanel && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-900">
                রোস্টার ঘূর্ণন ক্রম ও শুরুর তারিখ
              </div>
              {roster.scheduleMode !== 'selected_days' && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600 font-medium">শুরুর তারিখ:</span>
                  <input
                    type="date"
                    value={roster.startDate}
                    onChange={(e) => {
                      if (!e.target.value) return;
                      guardEdit(() => onSaveRoster({ ...roster, startDate: e.target.value }));
                    }}
                    className="min-h-[32px] px-2 rounded-lg border border-slate-300 bg-white text-xs tabular-nums"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {rotationPool.map((id, idx) => {
                const m = memberById.get(id);
                if (!m) return null;
                return (
                  <div
                    key={id}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs"
                  >
                    <span className="font-semibold text-slate-800 truncate">
                      <span className="font-mono-num text-teal-700 mr-1.5">
                        {toBnDigits(idx + 1)}.
                      </span>
                      {shortMemberName(m.name)}
                    </span>
                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => moveOrderMember(idx, -1)}
                        className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        aria-label="উপরে তুলুন"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === rotationPool.length - 1}
                        onClick={() => moveOrderMember(idx, 1)}
                        className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 cursor-pointer"
                        aria-label="নিচে নামান"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleMemberInOrder(id)}
                        className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                        aria-label="রোস্টার থেকে বাদ দিন"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {activeMembers.some((m) => !rotationPool.includes(m.id)) && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-semibold text-slate-500">বাদ থাকা সদস্য:</span>
                {activeMembers
                  .filter((m) => !rotationPool.includes(m.id))
                  .map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleMemberInOrder(m.id)}
                      className="px-2.5 py-1 rounded-lg border border-dashed border-slate-300 bg-white hover:border-teal-500 hover:text-teal-800 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                      {shortMemberName(m.name)}
                    </button>
                  ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Calendar Grid View */}
      {viewMode === 'grid' ? (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <div className="min-w-[680px]">
              {/* Weekday Header Row */}
              <div className="grid grid-cols-7 bg-slate-50 border-b border-slate-200">
                {WEEKDAYS_BN.map((wd, i) => (
                  <div
                    key={wd}
                    className={`py-2.5 text-center text-xs font-bold ${
                      i === 5 || i === 6 ? 'text-rose-700' : 'text-slate-700'
                    }`}
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {/* Calendar Cells */}
              <div className="grid grid-cols-7 divide-x divide-y divide-slate-200 border-b border-slate-200">
                {Array.from({ length: leadingBlanks }).map((_, i) => (
                  <div key={`blank-${i}`} className="min-h-[106px] bg-slate-50/50" />
                ))}

                {monthDates.map((dateStr) => {
                  const dayNum = Number(dateStr.split('-')[2]);
                  const duty = dayDutyMap[dateStr];
                  const isToday = dateStr === todayDhaka;
                  const status = duty?.completionStatus || 'pending';
                  const actualShoppers = duty?.actualShoppers || [];
                  const gasTotal = duty?.gasTotal || 0;

                  const cellToneClass = isToday
                    ? 'bg-teal-50/60 ring-2 ring-inset ring-teal-500'
                    : status === 'matched'
                      ? 'bg-emerald-50/70 hover:bg-emerald-50'
                      : status === 'alternate_done'
                        ? 'bg-amber-50/75 hover:bg-amber-50'
                        : status === 'unscheduled_done'
                          ? 'bg-emerald-50/45 hover:bg-emerald-50/70'
                          : !duty?.isScheduled
                            ? 'bg-slate-50/70 hover:bg-slate-100/80'
                            : duty.rebalanceReason
                              ? 'bg-violet-50/55 hover:bg-violet-50'
                              : duty.isAlternateActing
                                ? 'bg-amber-50/65 hover:bg-amber-50'
                                : 'bg-white hover:bg-teal-50/30';

                  return (
                    <div
                      key={dateStr}
                      onClick={() => {
                        if (!isEditMode) setSelectedDate(dateStr);
                      }}
                      className={`min-h-[118px] p-2 flex flex-col justify-between gap-1 transition relative group ${
                        isEditMode ? 'cursor-default' : 'cursor-pointer'
                      } ${cellToneClass}`}
                    >
                      {/* Top row: Date number + status checkmark + quick actions */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span
                            className={`text-sm font-extrabold font-bn-num leading-none ${
                              isToday
                                ? 'text-teal-800'
                                : status === 'matched'
                                  ? 'text-emerald-900'
                                  : status === 'alternate_done'
                                    ? 'text-amber-950'
                                    : duty?.isScheduled
                                      ? 'text-slate-900'
                                      : 'text-slate-400'
                            }`}
                          >
                            {toBnDigits(dayNum)}
                          </span>
                          {isToday && (
                            <span className="text-[9.5px] font-bold bg-teal-700 text-white px-1 py-0.5 rounded leading-none">
                              আজ
                            </span>
                          )}
                          {!isEditMode && status === 'matched' && (
                            <span
                              title="রোস্টার অনুযায়ী বাজার সম্পন্ন"
                              className="inline-flex items-center text-emerald-600"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 fill-emerald-100" />
                            </span>
                          )}
                          {!isEditMode && status === 'alternate_done' && (
                            <span className="text-[9px] font-bold bg-amber-200/90 text-amber-950 px-1 py-0.5 rounded leading-none">
                              বদলি ✓
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {duty?.isScheduled ? (
                            <>
                              {!isEditMode && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSelectedDate(dateStr);
                                  }}
                                  title="এই দিন এডিট করুন"
                                  aria-label="এডিট করুন"
                                  className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition cursor-pointer"
                                >
                                  <Pencil className="w-3 h-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleDeleteDateFromRoster(dateStr);
                                }}
                                title="এই দিনের বাজার বাদ দিন"
                                aria-label="বাজার বাদ দিন"
                                className={`${
                                  isEditMode ? 'opacity-100' : 'opacity-65 sm:opacity-0 group-hover:opacity-100'
                                } p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer`}
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAddDateToRoster(dateStr);
                              }}
                              title="এই দিনে বাজার যুক্ত করুন"
                              aria-label="বাজার যুক্ত করুন"
                              className="p-0.5 rounded text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Middle content: Inline Edit Mode vs Normal Display */}
                      {isEditMode && duty?.isScheduled ? (
                        <div
                          className="space-y-1 my-auto"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <select
                            aria-label={`${toBnDigits(dayNum)} তারিখ মূল বাজারকারী`}
                            value={editCustomMap[dateStr] || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditCustomMap((prev) => {
                                const next = { ...prev };
                                if (!val) delete next[dateStr];
                                else next[dateStr] = val;
                                return next;
                              });
                              if (val && editAltMap[dateStr] === val) {
                                setEditAltMap((prev) => {
                                  const next = { ...prev };
                                  delete next[dateStr];
                                  return next;
                                });
                              }
                            }}
                            className="w-full h-6 px-1 rounded border border-indigo-300 bg-white text-[10.5px] font-semibold text-slate-900"
                          >
                            <option value="">
                              অটো ({duty.primaryMember ? shortMemberName(duty.primaryMember.name) : '-'})
                            </option>
                            {activeMembers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {shortMemberName(m.name)}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label={`${toBnDigits(dayNum)} তারিখ বিকল্প বাজারকারী`}
                            value={editAltMap[dateStr] || ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditAltMap((prev) => {
                                const next = { ...prev };
                                if (!val) delete next[dateStr];
                                else next[dateStr] = val;
                                return next;
                              });
                            }}
                            className="w-full h-5 px-1 rounded border border-slate-300 bg-slate-50 text-[9.5px] text-slate-700"
                          >
                            <option value="">
                              বিকল্প: অটো ({duty.alternateMember ? shortMemberName(duty.alternateMember.name) : '-'})
                            </option>
                            {activeMembers
                              .filter((m) => m.id !== (editCustomMap[dateStr] || duty.primaryMember?.id))
                              .map((m) => (
                                <option key={m.id} value={m.id}>
                                  বিকল্প: {shortMemberName(m.name)}
                                </option>
                              ))}
                          </select>
                          {actualShoppers.length > 0 && (
                            <div className="text-[9.5px] font-semibold text-emerald-700 truncate font-mono-num">
                              ✓ {actualShoppers.map((s) => shortMemberName(s.member?.name || s.memberId)).join(', ')}{' '}
                              {formatTaka(Math.round(duty.actualBazaarTotal))}
                            </div>
                          )}
                        </div>
                      ) : status === 'matched' && duty?.primaryMember ? (
                        <div className="space-y-1 my-auto">
                          {actualShoppers.map((s) => (
                            <div
                              key={s.memberId}
                              className="px-1.5 py-1 rounded-md bg-emerald-100/90 border border-emerald-300 text-emerald-950 leading-tight"
                            >
                              <div className="text-[11px] font-bold truncate flex items-center gap-1">
                                <span className="text-emerald-700 shrink-0">✓</span>
                                <span className="truncate">
                                  {shortMemberName(s.member?.name || s.memberId)}
                                </span>
                              </div>
                              <div className="text-[10px] font-extrabold text-emerald-800 font-mono-num mt-0.5">
                                {formatTaka(Math.round(s.amount))}
                              </div>
                            </div>
                          ))}
                          <div className="text-[9px] font-semibold text-emerald-700 px-0.5 leading-none">
                            রোস্টার অনুযায়ী
                          </div>
                        </div>
                      ) : status === 'alternate_done' ? (
                        <div className="space-y-1 my-auto">
                          {duty?.primaryMember && (
                            <div className="text-[9.5px] text-slate-500 line-through truncate leading-tight px-0.5">
                              মূল: {shortMemberName(duty.primaryMember.name)}
                            </div>
                          )}
                          {actualShoppers.map((s) => (
                            <div
                              key={s.memberId}
                              className="px-1.5 py-1 rounded-md bg-amber-100 border border-amber-300 text-amber-950 leading-tight"
                            >
                              <div className="text-[11px] font-bold truncate">
                                ✓ {shortMemberName(s.member?.name || s.memberId)}
                              </div>
                              <div className="text-[10px] font-extrabold text-amber-900 font-mono-num mt-0.5">
                                {formatTaka(Math.round(s.amount))}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : status === 'unscheduled_done' ? (
                        <div className="space-y-1 my-auto">
                          {actualShoppers.map((s) => (
                            <div
                              key={s.memberId}
                              className="px-1.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-950 leading-tight"
                            >
                              <div className="text-[10.5px] font-bold truncate">
                                ✓ {shortMemberName(s.member?.name || s.memberId)}
                              </div>
                              <div className="text-[9.5px] font-bold text-emerald-800 font-mono-num mt-0.5">
                                {formatTaka(Math.round(s.amount))}
                              </div>
                            </div>
                          ))}
                        </div>
                      ) : duty?.isScheduled && duty.primaryMember ? (
                        <div className="space-y-1 my-auto">
                          {duty.isAlternateActing && duty.alternateMember ? (
                            <>
                              <div className="text-[10px] text-rose-700 line-through truncate leading-tight">
                                {shortMemberName(duty.primaryMember.name)} (নেই)
                              </div>
                              <div className="px-1.5 py-1 rounded-md bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950 truncate leading-tight">
                                🔄 {shortMemberName(duty.alternateMember.name)}
                              </div>
                              <div className="text-[9.5px] font-semibold text-amber-800 leading-none">
                                অলটারনেট দায়িত্ব
                              </div>
                            </>
                          ) : (
                            <>
                              <div
                                className={`px-1.5 py-1 rounded-md text-[11px] font-bold truncate leading-tight ${
                                  duty.rebalanceReason
                                    ? 'bg-violet-100/90 border border-violet-300 text-violet-950'
                                    : duty.isCustomOverride
                                      ? 'bg-indigo-50 border border-indigo-200 text-indigo-900'
                                      : 'bg-teal-50 border border-teal-200 text-teal-900'
                                }`}
                              >
                                {duty.rebalanceReason ? '↺ ' : ''}
                                {shortMemberName(duty.primaryMember.name)}
                              </div>
                              {duty.rebalanceReason ? (
                                <div className="text-[9.5px] font-semibold text-violet-800 truncate leading-tight px-0.5">
                                  {formatCompactDay(duty.rebalanceReason.coveredDate)} বদলি সমন্বয়
                                </div>
                              ) : (
                                duty.alternateMember && (
                                  <div className="text-[10px] text-slate-600 truncate leading-tight px-0.5">
                                    বিকল্প:{' '}
                                    <span className="font-semibold text-slate-700">
                                      {shortMemberName(duty.alternateMember.name)}
                                    </span>
                                  </div>
                                )
                              )}
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="my-auto text-center text-[10px] text-slate-400 font-medium">
                          বাজার নেই
                        </div>
                      )}

                      {/* Optional quiet gas cylinder note */}
                      {gasTotal > 0 && (
                        <div className="text-[9px] text-slate-500 font-mono-num truncate px-0.5">
                          গ্যাস: {formatTaka(Math.round(gasTotal))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="px-4 py-2.5 bg-slate-50 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>
              {isEditMode
                ? 'এডিট শেষে উপরের "সংরক্ষণ করুন" বাটনে ক্লিক করুন।'
                : '💡 যেকোনো তারিখে ক্লিক করে বা "ক্যালেন্ডার এডিট" চালু করে মূল/বিকল্প নাম পরিবর্তন করুন। রোস্টার অনুযায়ী বাজার হলে স্বয়ংক্রিয়ভাবে ✓ পড়বে।'}
            </span>
            <span className="sm:hidden font-semibold text-teal-700">
              ← বামে-ডানে স্ক্রল করুন অথবা &ldquo;তালিকা&rdquo; ভিউ দেখুন →
            </span>
          </div>
        </section>
      ) : (
        /* Mobile-Friendly List View */
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden divide-y divide-slate-100">
          {monthDates.map((dateStr) => {
            const duty = dayDutyMap[dateStr];
            const isToday = dateStr === todayDhaka;
            const status = duty?.completionStatus || 'pending';
            const actualShoppers = duty?.actualShoppers || [];
            const gasTotal = duty?.gasTotal || 0;
            const [y, m, d] = dateStr.split('-').map(Number);
            const wd = WEEKDAYS_BN[new Date(y, m - 1, d).getDay()];

            return (
              <div
                key={dateStr}
                onClick={() => {
                  if (!isEditMode) setSelectedDate(dateStr);
                }}
                className={`px-4 py-3 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 transition ${
                  isEditMode ? 'cursor-default' : 'cursor-pointer'
                } ${
                  isToday
                    ? 'bg-teal-50/70'
                    : status === 'matched'
                      ? 'bg-emerald-50/55 hover:bg-emerald-50'
                      : status === 'alternate_done'
                        ? 'bg-amber-50/60 hover:bg-amber-50'
                        : duty?.rebalanceReason
                          ? 'bg-violet-50/45 hover:bg-violet-50'
                          : duty?.isAlternateActing
                            ? 'bg-amber-50/50 hover:bg-amber-50'
                            : duty?.isScheduled
                              ? 'hover:bg-slate-50'
                              : 'bg-slate-50/40 text-slate-400 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div
                    className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 border ${
                      isToday
                        ? 'bg-teal-700 text-white border-teal-700'
                        : status === 'matched'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : status === 'alternate_done'
                            ? 'bg-amber-500 text-white border-amber-500'
                            : duty?.isScheduled
                              ? 'bg-slate-50 text-slate-900 border-slate-200'
                              : 'bg-white text-slate-400 border-slate-200'
                    }`}
                  >
                    <span className="text-base font-extrabold font-bn-num leading-none">
                      {toBnDigits(d)}
                    </span>
                    <span className="text-[10px] font-semibold mt-0.5">{wd}</span>
                  </div>

                  {isEditMode && duty?.isScheduled ? (
                    <div
                      className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 flex-1 max-w-md"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <select
                        value={editCustomMap[dateStr] || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditCustomMap((prev) => {
                            const next = { ...prev };
                            if (!val) delete next[dateStr];
                            else next[dateStr] = val;
                            return next;
                          });
                          if (val && editAltMap[dateStr] === val) {
                            setEditAltMap((prev) => {
                              const next = { ...prev };
                              delete next[dateStr];
                              return next;
                            });
                          }
                        }}
                        className="min-h-[34px] px-2 rounded-lg border border-indigo-300 bg-white text-xs font-semibold text-slate-900"
                      >
                        <option value="">
                          মূল: অটো ({duty.primaryMember ? shortMemberName(duty.primaryMember.name) : '-'})
                        </option>
                        {activeMembers.map((mm) => (
                          <option key={mm.id} value={mm.id}>
                            মূল: {shortMemberName(mm.name)}
                          </option>
                        ))}
                      </select>
                      <select
                        value={editAltMap[dateStr] || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditAltMap((prev) => {
                            const next = { ...prev };
                            if (!val) delete next[dateStr];
                            else next[dateStr] = val;
                            return next;
                          });
                        }}
                        className="min-h-[34px] px-2 rounded-lg border border-slate-300 bg-slate-50 text-xs text-slate-700"
                      >
                        <option value="">
                          বিকল্প: অটো ({duty.alternateMember ? shortMemberName(duty.alternateMember.name) : '-'})
                        </option>
                        {activeMembers
                          .filter((mm) => mm.id !== (editCustomMap[dateStr] || duty.primaryMember?.id))
                          .map((mm) => (
                            <option key={mm.id} value={mm.id}>
                              বিকল্প: {shortMemberName(mm.name)}
                            </option>
                          ))}
                      </select>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      {status === 'matched' && duty?.primaryMember ? (
                        <>
                          <div className="text-sm font-bold text-emerald-950 truncate flex items-center gap-1.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                            <span>
                              {actualShoppers
                                .map(
                                  (s) =>
                                    `${shortMemberName(s.member?.name || s.memberId)} (${formatTaka(
                                      Math.round(s.amount)
                                    )})`
                                )
                                .join(', ')}
                            </span>
                          </div>
                          <div className="text-xs text-emerald-700 font-medium truncate">
                            রোস্টার অনুযায়ী সম্পন্ন
                          </div>
                        </>
                      ) : status === 'alternate_done' ? (
                        <>
                          <div className="text-sm font-bold text-amber-950 truncate">
                            ✓{' '}
                            {actualShoppers
                              .map(
                                (s) =>
                                  `${shortMemberName(s.member?.name || s.memberId)} (${formatTaka(
                                    Math.round(s.amount)
                                  )})`
                              )
                              .join(', ')}{' '}
                            <span className="text-[11px] font-semibold text-amber-800">
                              (বদলি ✓)
                            </span>
                          </div>
                          {duty?.primaryMember && (
                            <div className="text-xs text-slate-500 line-through truncate">
                              নির্ধারিত: {shortMemberName(duty.primaryMember.name)}
                            </div>
                          )}
                        </>
                      ) : status === 'unscheduled_done' ? (
                        <>
                          <div className="text-sm font-bold text-emerald-900 truncate">
                            ✓{' '}
                            {actualShoppers
                              .map(
                                (s) =>
                                  `${shortMemberName(s.member?.name || s.memberId)} (${formatTaka(
                                    Math.round(s.amount)
                                  )})`
                              )
                              .join(', ')}
                          </div>
                          <div className="text-xs text-slate-500">রোস্টারের বাইরে বাজার হয়েছে</div>
                        </>
                      ) : duty?.isScheduled && duty.primaryMember ? (
                        duty.isAlternateActing && duty.alternateMember ? (
                          <>
                            <div className="text-sm font-bold text-amber-950 truncate">
                              🔄 {duty.alternateMember.name}{' '}
                              <span className="text-[11px] font-semibold text-amber-800">
                                (অলটারনেট দায়িত্ব)
                              </span>
                            </div>
                            <div className="text-xs text-rose-700 line-through truncate">
                              মূল: {shortMemberName(duty.primaryMember.name)} (মেসে নেই)
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="text-sm font-bold text-slate-900 truncate">
                              {duty.rebalanceReason && (
                                <span className="text-violet-700 mr-1">↺</span>
                              )}
                              {duty.primaryMember.name}
                            </div>
                            <div className="text-xs text-slate-600 truncate">
                              {duty.rebalanceReason ? (
                                <span className="text-violet-800 font-semibold">
                                  {formatCompactDay(duty.rebalanceReason.coveredDate)}-এর বদলি সমন্বয়
                                  {duty.rebalanceReason.swappedFromMember
                                    ? ` (${shortMemberName(duty.rebalanceReason.swappedFromMember.name)}-এর পালা)`
                                    : ''}
                                </span>
                              ) : (
                                <>
                                  অলটারনেট:{' '}
                                  <strong className="text-slate-800">
                                    {duty.alternateMember
                                      ? shortMemberName(duty.alternateMember.name)
                                      : 'নির্ধারিত নেই'}
                                  </strong>
                                </>
                              )}
                            </div>
                          </>
                        )
                      ) : (
                        <div className="text-xs font-medium text-slate-400">
                          এই দিন বাজার নেই — যুক্ত করতে ট্যাপ করুন
                        </div>
                      )}
                      {gasTotal > 0 && (
                        <div className="text-[11px] text-slate-500 font-mono-num mt-0.5">
                          গ্যাস সিলিন্ডার: {formatTaka(Math.round(gasTotal))}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="shrink-0 flex items-center gap-1">
                  {duty?.isScheduled ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteDateFromRoster(dateStr);
                      }}
                      aria-label="বাজার বাদ দিন"
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAddDateToRoster(dateStr);
                      }}
                      aria-label="বাজার যুক্ত করুন"
                      className="px-2.5 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      যুক্ত
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* Day Detail / Edit Modal */}
      {selectedDate && selectedDuty && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSelectedDate(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {formatBengaliDate(selectedDate)}
                </h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  বাজার ডিউটি ও অলটারনেট দায়িত্ব ব্যবস্থাপনা
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!selectedDuty.isScheduled ? (
              <div className="space-y-3">
                <div className="p-5 rounded-xl bg-slate-50 border border-slate-200 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-700">
                    এই তারিখে কোনো বাজার নির্ধারিত নেই।
                  </p>
                  <button
                    type="button"
                    onClick={() => handleAddDateToRoster(selectedDate)}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    এই তারিখে বাজার যুক্ত করুন
                  </button>
                </div>
                {selectedDayBazaar.length > 0 && (
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                    <div className="text-xs font-bold text-emerald-900">
                      ✓ এই তারিখের সংরক্ষিত বাজার:
                    </div>
                    {selectedDayBazaar.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between text-xs text-emerald-950"
                      >
                        <span className="truncate">
                          {shortMemberName(memberById.get(b.memberId)?.name || b.memberId)} —{' '}
                          {b.description}
                        </span>
                        <strong className="font-mono-num shrink-0 ml-2">
                          {formatTaka(b.amount)}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                {/* Active Responsible / Completion Banner */}
                <div
                  className={`p-3.5 rounded-xl border ${
                    selectedSmartDuty?.completionStatus === 'matched'
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                      : selectedSmartDuty?.completionStatus === 'alternate_done'
                        ? 'bg-amber-50 border-amber-300 text-amber-950'
                        : !draftPrimaryId && selectedSmartDuty?.rebalanceReason
                          ? 'bg-violet-50 border-violet-300 text-violet-950'
                          : selectedDuty.isAlternateActing
                            ? 'bg-amber-50 border-amber-300 text-amber-950'
                            : 'bg-teal-50 border-teal-200 text-teal-950'
                  }`}
                >
                  <div className="text-[11px] font-bold uppercase tracking-wide opacity-85 flex items-center gap-1.5">
                    {selectedSmartDuty?.completionStatus === 'matched' ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                        <span>রোস্টার অনুযায়ী বাজার সম্পন্ন ✓</span>
                      </>
                    ) : selectedSmartDuty?.completionStatus === 'alternate_done' ? (
                      <>
                        <ArrowLeftRight className="w-3.5 h-3.5 text-amber-700" />
                        <span>বিকল্প সদস্য বাজার করেছেন (বদলি ✓)</span>
                      </>
                    ) : !draftPrimaryId && selectedSmartDuty?.rebalanceReason ? (
                      <>
                        <ArrowLeftRight className="w-3.5 h-3.5 text-violet-700" />
                        <span>বদলি সমন্বয়কৃত দায়িত্বপ্রাপ্ত</span>
                      </>
                    ) : selectedDuty.isAlternateActing ? (
                      <>
                        <RefreshCw className="w-3.5 h-3.5 text-amber-700" />
                        <span>অলটারনেট দায়িত্বপ্রাপ্ত (মূল সদস্য মেসে নেই)</span>
                      </>
                    ) : (
                      <>
                        <UserCheck className="w-3.5 h-3.5 text-teal-700" />
                        <span>বর্তমান দায়িত্বপ্রাপ্ত বাজারকারী</span>
                      </>
                    )}
                  </div>
                  <div className="text-base font-extrabold mt-1">
                    {selectedSmartDuty?.completionStatus === 'alternate_done' &&
                    selectedSmartDuty.actualShoppers.length > 0
                      ? selectedSmartDuty.actualShoppers
                          .map(
                            (s) =>
                              `${shortMemberName(s.member?.name || s.memberId)} — ${formatTaka(
                                Math.round(s.amount)
                              )}`
                          )
                          .join(', ')
                      : selectedSmartDuty?.completionStatus === 'matched'
                        ? `${selectedDuty.primaryMember?.name || 'নির্ধারিত নেই'} — ${formatTaka(
                            Math.round(selectedSmartDuty.actualBazaarTotal)
                          )}`
                        : selectedDuty.member?.name || 'নির্ধারিত নেই'}
                  </div>
                  {selectedSmartDuty?.completionStatus === 'alternate_done' &&
                    selectedSmartDuty.primaryMember && (
                      <div className="text-xs text-amber-900 mt-0.5">
                        নির্ধারিত ছিলেন{' '}
                        <strong className="line-through">
                          {shortMemberName(selectedSmartDuty.primaryMember.name)}
                        </strong>
                        । পরবর্তী পালা স্বয়ংক্রিয়ভাবে সমন্বয় করা হয়েছে।
                      </div>
                    )}
                  {!draftPrimaryId && selectedSmartDuty?.rebalanceReason && (
                    <div className="text-xs text-violet-900 mt-0.5">
                      ↺{' '}
                      <strong>
                        {formatCompactDay(selectedSmartDuty.rebalanceReason.coveredDate)}
                      </strong>
                      -এ{' '}
                      <strong>
                        {selectedSmartDuty.rebalanceReason.swappedFromMember
                          ? shortMemberName(selectedSmartDuty.rebalanceReason.swappedFromMember.name)
                          : 'বিকল্প সদস্য'}
                      </strong>{' '}
                      বাজার করায় এই পালাটি পরিবর্তন হয়েছে।
                    </div>
                  )}
                  {selectedSmartDuty?.completionStatus === 'pending' &&
                    selectedDuty.isAlternateActing &&
                    selectedDuty.primaryMember && (
                      <div className="text-xs text-rose-800 mt-0.5">
                        মূল বাজারকারী{' '}
                        <strong className="line-through">
                          {shortMemberName(selectedDuty.primaryMember.name)}
                        </strong>{' '}
                        এই দিন ছুটিতে / মেসের বাইরে আছেন।
                      </div>
                    )}
                </div>

                {/* Primary Shopper Select */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    মূল বাজারকারী
                  </label>
                  <select
                    value={draftPrimaryId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftPrimaryId(val);
                      if (val && draftAlternateId === val) setDraftAlternateId('');
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900"
                  >
                    <option value="">
                      রোস্টার অনুযায়ী (অটো
                      {!selectedDuty.isCustomOverride && selectedDuty.primaryMember
                        ? ` — ${shortMemberName(selectedDuty.primaryMember.name)}`
                        : ''}
                      )
                    </option>
                    {activeMembers.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Alternate Shopper Select */}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    অলটারনেট (বিকল্প) বাজারকারী
                  </label>
                  <select
                    value={draftAlternateId}
                    onChange={(e) => setDraftAlternateId(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900"
                  >
                    <option value="">
                      রোস্টার অনুযায়ী (অটো
                      {!selectedDuty.isAlternateCustomOverride && selectedDuty.alternateMember
                        ? ` — ${shortMemberName(selectedDuty.alternateMember.name)}`
                        : ''}
                      )
                    </option>
                    {activeMembers
                      .filter((m) => m.id !== selectedDuty.primaryMember?.id)
                      .map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">
                    মূল সদস্য মেসে না থাকলে স্বয়ংক্রিয়ভাবে এই অলটারনেট সদস্যের ওপর দায়িত্ব চলে যাবে।
                  </p>
                </div>

                {/* Toggle Primary Member Away / Not in Mess */}
                {selectedDuty.primaryMember && (onAddMealLeave || onDeleteMealLeave) && (
                  <div className="pt-1">
                    {selectedPrimaryLeave ? (
                      onDeleteMealLeave && (
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteMealLeave(selectedPrimaryLeave.id);
                          }}
                          className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4" />
                          <span>
                            {shortMemberName(selectedDuty.primaryMember.name)} মেসে আছেন (ছুটি বাতিল করুন)
                          </span>
                        </button>
                      )
                    ) : (
                      onAddMealLeave && (
                        <button
                          type="button"
                          onClick={() => {
                            onAddMealLeave({
                              memberId: selectedDuty.primaryMember!.id,
                              startDate: selectedDate,
                              endDate: selectedDate,
                              reason: 'মেসে নেই (বাজার অলটারনেটে স্থানান্তর)',
                            });
                          }}
                          className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <UserMinus className="w-4 h-4 text-amber-700" />
                          <span>
                            {shortMemberName(selectedDuty.primaryMember.name)} মেসে নেই → অলটারনেটকে দায়িত্ব দিন
                          </span>
                        </button>
                      )
                    )}
                  </div>
                )}

                {/* Existing Bazaar entries recorded on this date */}
                {selectedDayBazaar.length > 0 && (
                  <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
                    <div className="text-xs font-bold text-emerald-900">
                      ✓ এই তারিখের সংরক্ষিত বাজার:
                    </div>
                    {selectedDayBazaar.map((b) => (
                      <div
                        key={b.id}
                        className="flex items-center justify-between text-xs text-emerald-950"
                      >
                        <span className="truncate">
                          {shortMemberName(memberById.get(b.memberId)?.name || b.memberId)} —{' '}
                          {b.description}
                        </span>
                        <strong className="font-mono-num shrink-0 ml-2">
                          {formatTaka(b.amount)}
                        </strong>
                      </div>
                    ))}
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => handleSaveDayAssignment(selectedDate, true)}
                    className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {isManagerLocked ? <Lock className="w-3.5 h-3.5" /> : <Check className="w-4 h-4" />}
                    যুক্ত করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteDateFromRoster(selectedDate);
                      setSelectedDate(null);
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {isManagerLocked ? <Lock className="w-3.5 h-3.5" /> : <Trash2 className="w-4 h-4" />}
                    দিন ডিলিট
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
