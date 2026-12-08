import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  List,
  Lock,
  MessageCircle,
  Plus,
  RefreshCw,
  Settings2,
  ShoppingBasket,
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
import { buildWhatsAppShareUrl, copyTextToClipboard } from '../utils/exports';
import {
  buildMonthlyRosterWhatsAppText,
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

function shortMemberName(name: string): string {
  return name.replace(/^[০-৯0-9]+\.\s*/, '').trim() || name;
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
  const [quickAddDate, setQuickAddDate] = useState<string>(todayDhaka);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [copiedSchedule, setCopiedSchedule] = useState(false);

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

  const dayDutyMap = useMemo(() => {
    const map: Record<string, ReturnType<typeof getBazaarDutyMember>> = {};
    for (const d of monthDates) {
      map[d] = getBazaarDutyMember(d, members, { ...roster, enabled: true }, mealLeaves);
    }
    return map;
  }, [monthDates, members, roster, mealLeaves]);

  const scheduledCountInMonth = useMemo(
    () => monthDates.filter((d) => dayDutyMap[d]?.isScheduled).length,
    [monthDates, dayDutyMap]
  );
  const alternateActingCount = useMemo(
    () => monthDates.filter((d) => dayDutyMap[d]?.isAlternateActing).length,
    [monthDates, dayDutyMap]
  );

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
  const applyPreset = (preset: 'daily' | 'every_2_days' | 'sun_tue_thu' | 'clear_month') => {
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
        onToast(
          `✅ একদিন পরপর (${toBnDigits(picked.length)} দিন) বাজার তারিখ যুক্ত হয়েছে।`,
          'success'
        );
        return;
      }

      if (preset === 'sun_tue_thu') {
        const picked = monthDates.filter((d) => {
          const [y, m, day] = d.split('-').map(Number);
          const wd = new Date(y, m - 1, day).getDay();
          return wd === 0 || wd === 2 || wd === 4; // রবি, মঙ্গল, বৃহঃ
        });
        onSaveRoster({
          ...roster,
          enabled: true,
          scheduleMode: 'selected_days',
          scheduledDates: [...otherMonthScheduled, ...picked].sort((a, b) => a.localeCompare(b)),
        });
        onToast(
          `✅ রবি, মঙ্গল ও বৃহস্পতিবার (${toBnDigits(picked.length)} দিন) যুক্ত হয়েছে।`,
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
      onToast(`🧹 ${formatBengaliMonth(viewMonthKey)}-এর সব বাজার তারিখ মুছে ফেলা হয়েছে।`, 'info');
    });
  };

  // Primary & Alternate custom assignment updates
  const handleSetDayPrimary = (dateStr: string, memberId: string) => {
    guardEdit(() => {
      const nextCustom = { ...(roster.customAssignments || {}) };
      const nextAlt = { ...(roster.alternateAssignments || {}) };
      if (!memberId) {
        delete nextCustom[dateStr];
      } else {
        nextCustom[dateStr] = memberId;
        if (nextAlt[dateStr] === memberId) delete nextAlt[dateStr];
      }
      onSaveRoster({
        ...roster,
        enabled: true,
        customAssignments: nextCustom,
        alternateAssignments: nextAlt,
      });
    });
  };

  const handleSetDayAlternate = (dateStr: string, memberId: string) => {
    guardEdit(() => {
      const nextAlt = { ...(roster.alternateAssignments || {}) };
      if (!memberId) {
        delete nextAlt[dateStr];
      } else {
        nextAlt[dateStr] = memberId;
      }
      onSaveRoster({ ...roster, enabled: true, alternateAssignments: nextAlt });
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
        roster: { ...roster, enabled: true },
        mealLeaves,
      }),
    [settings.messName, viewMonthKey, members, roster, mealLeaves, fontsReadyTick]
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

  const selectedDuty = selectedDate
    ? getBazaarDutyMember(selectedDate, members, { ...roster, enabled: true }, mealLeaves)
    : null;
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
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewMonthKey((mk) => shiftMonthKey(mk, -1))}
              aria-label="পূর্বের মাস"
              className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white text-sm font-bold min-w-[148px] text-center">
              {formatBengaliMonth(viewMonthKey)}
            </div>
            <button
              type="button"
              onClick={() => setViewMonthKey((mk) => shiftMonthKey(mk, 1))}
              aria-label="পরের মাস"
              className="min-h-[38px] min-w-[38px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 flex items-center justify-center text-slate-700 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            {viewMonthKey !== activeMonthKey && (
              <button
                type="button"
                onClick={() => setViewMonthKey(activeMonthKey)}
                className="min-h-[38px] px-3 rounded-xl border border-teal-200 bg-teal-50 text-teal-800 text-xs font-semibold hover:bg-teal-100 cursor-pointer"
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
              onClick={() => void handleCopySchedule()}
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedSchedule ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              {copiedSchedule ? 'কপি হয়েছে' : 'কপি'}
            </button>
            <a
              href={buildWhatsAppShareUrl(waText)}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[36px] px-3 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp শেয়ার
            </a>
          </div>
        </div>

        {/* Quick Add Date + Preset Schedule Generators */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-3 border-t border-slate-100">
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
              onClick={() => applyPreset('sun_tue_thu')}
              className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-teal-50 hover:border-teal-300 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              রবি/মঙ্গল/বৃহঃ
            </button>
            <button
              type="button"
              onClick={() => applyPreset('clear_month')}
              className="min-h-[32px] px-2.5 rounded-lg border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-xs font-semibold text-rose-700 cursor-pointer"
            >
              সব মুছুন
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              value={quickAddDate}
              onChange={(e) => setQuickAddDate(e.target.value)}
              className="min-h-[34px] px-2.5 rounded-lg border border-slate-300 text-xs font-medium bg-white tabular-nums"
            />
            <button
              type="button"
              onClick={() => {
                if (quickAddDate) {
                  setViewMonthKey(quickAddDate.slice(0, 7));
                  handleAddDateToRoster(quickAddDate);
                }
              }}
              className="min-h-[34px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              তারিখ যুক্ত
            </button>
          </div>
        </div>

        {/* Summary Strip */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-xl px-3.5 py-2">
          <span>
            নির্ধারিত বাজারের দিন:{' '}
            <strong className="text-slate-900 font-mono-num">
              {toBnDigits(scheduledCountInMonth)} দিন
            </strong>
          </span>
          <span>·</span>
          <span>
            অলটারনেট দায়িত্বপ্রাপ্ত (মূল সদস্য মেসে নেই):{' '}
            <strong
              className={`font-mono-num ${
                alternateActingCount > 0 ? 'text-amber-700' : 'text-slate-800'
              }`}
            >
              {toBnDigits(alternateActingCount)} দিন
            </strong>
          </span>
          <span className="ml-auto hidden sm:inline-flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 inline-block" /> মূল বাজারকারী
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" /> অলটারনেট দায়িত্ব
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" /> বাজার সম্পন্ন
            </span>
          </span>
        </div>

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
                  const entries = bazaarByDate[dateStr] || [];
                  const dayTotal = entries.reduce((s, e) => s + (Number(e.amount) || 0), 0);
                  const hasDoneBazaar = entries.length > 0;

                  return (
                    <div
                      key={dateStr}
                      onClick={() => setSelectedDate(dateStr)}
                      className={`min-h-[108px] p-2 flex flex-col justify-between gap-1 cursor-pointer transition relative group ${
                        isToday
                          ? 'bg-teal-50/60 ring-2 ring-inset ring-teal-500'
                          : !duty?.isScheduled
                            ? 'bg-slate-50/70 hover:bg-slate-100/80'
                            : duty.isAlternateActing
                              ? 'bg-amber-50/65 hover:bg-amber-50'
                              : 'bg-white hover:bg-teal-50/30'
                      }`}
                    >
                      {/* Top row: Date number + quick add/delete */}
                      <div className="flex items-center justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <span
                            className={`text-sm font-extrabold font-bn-num leading-none ${
                              isToday
                                ? 'text-teal-800'
                                : duty?.isScheduled
                                  ? 'text-slate-900'
                                  : 'text-slate-400'
                            }`}
                          >
                            {toBnDigits(dayNum)}
                          </span>
                          {isToday && (
                            <span className="text-[10px] font-bold bg-teal-700 text-white px-1.5 py-0.5 rounded">
                              আজ
                            </span>
                          )}
                        </div>

                        {duty?.isScheduled ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteDateFromRoster(dateStr);
                            }}
                            title="এই দিনের বাজার বাদ দিন"
                            aria-label="বাজার বাদ দিন"
                            className="opacity-70 sm:opacity-0 group-hover:opacity-100 p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddDateToRoster(dateStr);
                            }}
                            title="এই দিনে বাজার যুক্ত করুন"
                            aria-label="বাজার যুক্ত করুন"
                            className="p-1 rounded text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      {/* Middle: Primary & Alternate Names */}
                      {duty?.isScheduled && duty.primaryMember ? (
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
                                  duty.isCustomOverride
                                    ? 'bg-indigo-50 border border-indigo-200 text-indigo-900'
                                    : 'bg-teal-50 border border-teal-200 text-teal-900'
                                }`}
                              >
                                {shortMemberName(duty.primaryMember.name)}
                              </div>
                              {duty.alternateMember && (
                                <div className="text-[10px] text-slate-600 truncate leading-tight px-0.5">
                                  বিকল্প:{' '}
                                  <span className="font-semibold text-slate-700">
                                    {shortMemberName(duty.alternateMember.name)}
                                  </span>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      ) : (
                        <div className="my-auto text-center text-[10px] text-slate-400 font-medium">
                          বাজার নেই
                        </div>
                      )}

                      {/* Bottom: Completed Bazaar Badge */}
                      {hasDoneBazaar && (
                        <div className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-1.5 py-0.5 flex items-center justify-between gap-1 font-mono-num">
                          <CheckCircle2 className="w-2.5 h-2.5 shrink-0 text-emerald-600" />
                          <span className="truncate">{formatTaka(Math.round(dayTotal))}</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="px-4 py-2.5 bg-slate-50 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>💡 যেকোনো তারিখে ক্লিক করে মূল/বিকল্প নাম পরিবর্তন, ছুটি মার্ক বা বাজার ডিলিট/যুক্ত করুন।</span>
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
            const entries = bazaarByDate[dateStr] || [];
            const dayTotal = entries.reduce((s, e) => s + (Number(e.amount) || 0), 0);
            const [y, m, d] = dateStr.split('-').map(Number);
            const wd = WEEKDAYS_BN[new Date(y, m - 1, d).getDay()];

            return (
              <div
                key={dateStr}
                onClick={() => setSelectedDate(dateStr)}
                className={`px-4 py-3 flex items-center justify-between gap-3 cursor-pointer transition ${
                  isToday
                    ? 'bg-teal-50/70'
                    : duty?.isAlternateActing
                      ? 'bg-amber-50/50 hover:bg-amber-50'
                      : duty?.isScheduled
                        ? 'hover:bg-slate-50'
                        : 'bg-slate-50/40 text-slate-400 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center shrink-0 border ${
                      isToday
                        ? 'bg-teal-700 text-white border-teal-700'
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

                  <div className="min-w-0">
                    {duty?.isScheduled && duty.primaryMember ? (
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
                            {duty.primaryMember.name}
                          </div>
                          <div className="text-xs text-slate-600 truncate">
                            অলটারনেট:{' '}
                            <strong className="text-slate-800">
                              {duty.alternateMember
                                ? shortMemberName(duty.alternateMember.name)
                                : 'নির্ধারিত নেই'}
                            </strong>
                          </div>
                        </>
                      )
                    ) : (
                      <div className="text-xs font-medium text-slate-400">
                        এই দিন বাজার নেই — যুক্ত করতে ট্যাপ করুন
                      </div>
                    )}
                    {entries.length > 0 && (
                      <div className="text-[11px] font-semibold text-emerald-700 mt-0.5 font-mono-num">
                        ✓ বাজার সম্পন্ন: {formatTaka(Math.round(dayTotal))}
                      </div>
                    )}
                  </div>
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
            ) : (
              <div className="space-y-4">
                {/* Active Responsible Banner */}
                <div
                  className={`p-3.5 rounded-xl border ${
                    selectedDuty.isAlternateActing
                      ? 'bg-amber-50 border-amber-300 text-amber-950'
                      : 'bg-teal-50 border-teal-200 text-teal-950'
                  }`}
                >
                  <div className="text-[11px] font-bold uppercase tracking-wide opacity-80 flex items-center gap-1.5">
                    {selectedDuty.isAlternateActing ? (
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
                    {selectedDuty.member?.name || 'নির্ধারিত নেই'}
                  </div>
                  {selectedDuty.isAlternateActing && selectedDuty.primaryMember && (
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
                    value={roster.customAssignments?.[selectedDate] || ''}
                    onChange={(e) => handleSetDayPrimary(selectedDate, e.target.value)}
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
                    value={roster.alternateAssignments?.[selectedDate] || ''}
                    onChange={(e) => handleSetDayAlternate(selectedDate, e.target.value)}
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
                  {onQuickEntryForDate && selectedDuty.member && (
                    <button
                      type="button"
                      onClick={() => {
                        onQuickEntryForDate(selectedDate, selectedDuty.member!.id);
                        setSelectedDate(null);
                      }}
                      className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ShoppingBasket className="w-4 h-4" />
                      বাজার এন্ট্রি দিন
                    </button>
                  )}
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
