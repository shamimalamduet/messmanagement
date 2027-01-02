import React, { useMemo, useState } from 'react';
import {
  Archive,
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Copy,
  Eraser,
  Lock,
  MessageCircle,
  Pencil,
  Scale,
  X,
} from 'lucide-react';
import { AppSettings, Member, MonthData, MonthlyArchive } from '../types';
import { calculateMonthlySummary, round2 } from '../utils/calculations';
import {
  formatBengaliMonth,
  formatTaka,
  toBnDigits,
  toEnDigits,
} from '../utils/dateAndFormat';
import { buildWhatsAppShareUrl, copyTextToClipboard } from '../utils/exports';
import { formatAlignedKeyValueBlock, wrapCodeBlock } from '../utils/textTable';
import { MemberAvatar } from './MemberAvatar';

interface DuesCarryForwardTabProps {
  members: Member[];
  activeMonth: MonthData;
  archives: Record<string, MonthlyArchive>;
  settings: AppSettings;
  isManagerLocked?: boolean;
  onRequireManagerLogin?: () => void;
  onUpdateOpeningBalance: (memberId: string, amount: number) => void;
  onBatchUpdateOpeningBalances: (nextOpening: Record<string, number>, message?: string) => void;
  onToggleMemberSettled: (memberId: string) => void;
  onOpenMonthlySummary?: () => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

/** Formats signed integer/decimal taka in Bengali digits with explicit + / - prefix. */
function formatSignedTaka(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded === 0) return formatTaka(0);
  const sign = rounded > 0 ? '+' : '-';
  return `${sign}${formatTaka(Math.abs(rounded))}`;
}

/** Sanitizes user input allowing Bengali/English digits, optional decimal, and optional leading +/- sign. */
function sanitizeSignedBnInput(raw: string): string {
  const en = toEnDigits(raw).replace(/−/g, '-').trim();
  let sign = '';
  let body = en;
  if (body.startsWith('+') || body.startsWith('-')) {
    sign = body[0];
    body = body.slice(1);
  }
  let cleaned = '';
  let hasDot = false;
  for (const ch of body) {
    if (ch >= '0' && ch <= '9') {
      cleaned += ch;
    } else if (ch === '.' && !hasDot) {
      hasDot = true;
      cleaned += '.';
    }
  }
  return `${sign}${toBnDigits(cleaned)}`;
}

/** Parses signed Bengali/English number string (returns NaN if invalid). */
function parseSignedBnOrEnNumber(raw: string): number {
  const en = toEnDigits(raw).replace(/−/g, '-').trim();
  if (en === '' || en === '+' || en === '-' || en === '.') return Number.NaN;
  const val = Number(en);
  return Number.isFinite(val) ? val : Number.NaN;
}

type ConfirmAction =
  | { type: 'clear_all' }
  | { type: 'import_prev'; monthKey: string; map: Record<string, number>; count: number }
  | null;

export const DuesCarryForwardTab: React.FC<DuesCarryForwardTabProps> = ({
  members,
  activeMonth,
  archives,
  settings,
  isManagerLocked = false,
  onRequireManagerLogin,
  onUpdateOpeningBalance,
  onBatchUpdateOpeningBalances,
  onToggleMemberSettled,
  onOpenMonthlySummary,
  onToast,
}) => {
  const showMemberPhotos = settings.showMemberPhotos !== false;
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [draftAmount, setDraftAmount] = useState<string>('');
  const [selectedArchiveKey, setSelectedArchiveKey] = useState<string>('');
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  const guardManagerAction = (action: () => void) => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    action();
  };

  // All sorted non-manual archives first (newest first); fallback to all archives if none non-manual
  const archiveList = useMemo(() => {
    const entries = Object.entries(archives).filter(
      ([, arch]) => arch && typeof arch.monthKey === 'string'
    );
    const nonManual = entries.filter(([, arch]) => arch.backupType !== 'manual_backup');
    const source = nonManual.length > 0 ? nonManual : entries;
    return source.sort(([, a], [, b]) => {
      if (b.monthKey !== a.monthKey) return b.monthKey.localeCompare(a.monthKey);
      return (b.archivedAt || '').localeCompare(a.archivedAt || '');
    });
  }, [archives]);

  // Latest prior archived month (e.g., December when active month is January)
  const latestPriorArchiveEntry = useMemo(() => {
    const prior = archiveList.find(([, arch]) => arch.monthKey < activeMonth.monthKey);
    return prior || null;
  }, [archiveList, activeMonth.monthKey]);

  const activeArchiveEntry = useMemo(() => {
    if (selectedArchiveKey) {
      const found = archiveList.find(([key]) => key === selectedArchiveKey);
      if (found) return found;
    }
    return latestPriorArchiveEntry || archiveList[0] || null;
  }, [archiveList, selectedArchiveKey, latestPriorArchiveEntry]);

  // Active month live calculation
  const activeCalc = useMemo(
    () => calculateMonthlySummary(activeMonth, members),
    [activeMonth, members]
  );

  // Latest prior archive calculation (for reference column & 1-click import)
  const prevArchiveCalc = useMemo(() => {
    if (!latestPriorArchiveEntry) return null;
    const [, arch] = latestPriorArchiveEntry;
    const pMembers =
      Array.isArray(arch.membersSnapshot) && arch.membersSnapshot.length > 0
        ? arch.membersSnapshot
        : members;
    return {
      monthKey: arch.monthKey,
      calc: calculateMonthlySummary(arch, pMembers),
      settledSet: new Set(arch.settledMemberIds || []),
    };
  }, [latestPriorArchiveEntry, members]);

  const prevBalanceMap = useMemo(() => {
    const map = new Map<string, { balance: number; isSettled: boolean }>();
    if (!prevArchiveCalc) return map;
    for (const r of prevArchiveCalc.calc.rows) {
      map.set(r.member.id, {
        balance: Math.round(r.balance),
        isSettled: r.isSettled || prevArchiveCalc.settledSet.has(r.member.id),
      });
    }
    return map;
  }, [prevArchiveCalc]);

  const prevUnsettledImportMap = useMemo(() => {
    const map: Record<string, number> = {};
    if (!prevArchiveCalc) return map;
    for (const r of prevArchiveCalc.calc.rows) {
      const settled = r.isSettled || prevArchiveCalc.settledSet.has(r.member.id);
      const rounded = Math.round(r.balance);
      if (!settled && Math.abs(rounded) >= 1) {
        map[r.member.id] = rounded;
      }
    }
    return map;
  }, [prevArchiveCalc]);

  // Selected archive vault ledger calculation
  const selectedArchiveCalc = useMemo(() => {
    if (!activeArchiveEntry) return null;
    const [key, arch] = activeArchiveEntry;
    const aMembers =
      Array.isArray(arch.membersSnapshot) && arch.membersSnapshot.length > 0
        ? arch.membersSnapshot
        : members;
    const calc = calculateMonthlySummary(arch, aMembers);
    const settledSet = new Set(arch.settledMemberIds || []);
    let totalCredit = 0;
    let totalDue = 0;
    let settledCount = 0;
    let unsettledCount = 0;
    for (const r of calc.rows) {
      const bal = Math.round(r.balance);
      if (bal > 0) totalCredit = round2(totalCredit + bal);
      if (bal < 0) totalDue = round2(totalDue + Math.abs(bal));
      if (Math.abs(bal) >= 1) {
        if (r.isSettled || settledSet.has(r.member.id)) settledCount += 1;
        else unsettledCount += 1;
      }
    }
    return {
      archiveKey: key,
      archive: arch,
      calc,
      settledSet,
      totalCredit,
      totalDue,
      net: round2(totalCredit - totalDue),
      settledCount,
      unsettledCount,
    };
  }, [activeArchiveEntry, members]);

  // Active month opening-balance entries summary
  const attachedOpeningStats = useMemo(() => {
    const entries = Object.entries(activeMonth.openingBalances || {}).filter(
      ([, v]) => Math.abs(Number(v) || 0) >= 1
    );
    let totalPositive = 0;
    let totalNegative = 0;
    for (const [, v] of entries) {
      const n = Math.round(Number(v) || 0);
      if (n > 0) totalPositive += n;
      if (n < 0) totalNegative += Math.abs(n);
    }
    return {
      count: entries.length,
      totalPositive,
      totalNegative,
      net: totalPositive - totalNegative,
    };
  }, [activeMonth.openingBalances]);

  // KPI metrics for Active Month (counts only unsettled/বাকি balances so marking পরিশোধিত clears the due/credit immediately)
  const activeKpis = useMemo(() => {
    let totalWillReceive = 0;
    let totalWillPay = 0;
    let settledCount = 0;
    let pendingCount = 0;
    for (const r of activeCalc.rows) {
      const bal = Math.round(r.balance);
      if (Math.abs(bal) >= 1) {
        if (r.isSettled) {
          settledCount += 1;
          continue;
        }
        pendingCount += 1;
        if (bal > 0) totalWillReceive += bal;
        if (bal < 0) totalWillPay += Math.abs(bal);
      } else if (r.isSettled) {
        settledCount += 1;
      }
    }
    return {
      totalWillReceive,
      totalWillPay,
      net: totalWillReceive - totalWillPay,
      settledCount,
      pendingCount,
    };
  }, [activeCalc.rows]);

  // When active month has no balances yet, surface the prior archive KPI figures in a subtle subline
  const startInlineEdit = (memberId: string, currentOpening: number) => {
    guardManagerAction(() => {
      setEditingMemberId(memberId);
      const rounded = Math.round(currentOpening);
      setDraftAmount(rounded === 0 ? '' : sanitizeSignedBnInput(String(rounded)));
    });
  };

  const commitInlineEdit = (memberId: string) => {
    guardManagerAction(() => {
      const trimmed = draftAmount.trim();
      if (trimmed === '') {
        onUpdateOpeningBalance(memberId, 0);
        setEditingMemberId(null);
        setDraftAmount('');
        return;
      }
      const parsed = parseSignedBnOrEnNumber(trimmed);
      if (Number.isNaN(parsed)) {
        onToast('সঠিক সংখ্যা লিখুন (যেমন: +৫০০ বা -১০০০ বা ০)।', 'error');
        return;
      }
      onUpdateOpeningBalance(memberId, Math.round(parsed));
      setEditingMemberId(null);
      setDraftAmount('');
    });
  };

  const buildShareText = (mode: 'active' | 'archive') => {
    if (mode === 'archive' && selectedArchiveCalc) {
      const titleMonth = formatBengaliMonth(selectedArchiveCalc.archive.monthKey);
      const infoPairs: Array<[string, string]> = [
        ['মাস (রেফারেন্স)', titleMonth],
        ['মোট পাবে (+)', formatTaka(selectedArchiveCalc.totalCredit)],
        ['মোট দিবে (-)', formatTaka(selectedArchiveCalc.totalDue)],
        ['নিট জের', formatSignedTaka(selectedArchiveCalc.net)],
      ];
      const memberLines = selectedArchiveCalc.calc.rows
        .filter((r) => Math.abs(Math.round(r.balance)) >= 1)
        .map((r) => {
          const bal = Math.round(r.balance);
          const settled = r.isSettled || selectedArchiveCalc.settledSet.has(r.member.id);
          const label = bal > 0 ? 'পাবে' : 'দিবে';
          return `• ${r.member.name}: ${formatSignedTaka(bal)} (${label}${settled ? ' • পরিশোধিত' : ''})`;
        });
      return [
        `⚖️ *দেনা-পাওনা জের (আর্কাইভ) — ${settings.messName}*`,
        ...wrapCodeBlock(formatAlignedKeyValueBlock(infoPairs, { style: 'colon', minLabelWidth: 14 })),
        ...(memberLines.length > 0 ? ['📋 সদস্যভিত্তিক তালিকা:', ...memberLines] : ['কোনো বকেয়া নেই।']),
      ].join('\n');
    }

    const titleMonth = formatBengaliMonth(activeMonth.monthKey);
    const infoPairs: Array<[string, string]> = [
      ['চলতি মাস', titleMonth],
      ['মোট পাবে (+)', formatTaka(activeKpis.totalWillReceive)],
      ['মোট দিবে (-)', formatTaka(activeKpis.totalWillPay)],
      ['নিট জের', formatSignedTaka(activeKpis.net)],
      ['যুক্ত পূর্বের জের', `${toBnDigits(attachedOpeningStats.count)} জন`],
    ];
    const memberLines = activeCalc.rows
      .filter((r) => Math.abs(Math.round(r.balance)) >= 1 || Math.abs(Math.round(r.openingBalance)) >= 1)
      .map((r) => {
        const bal = Math.round(r.balance);
        const ob = Math.round(r.openingBalance);
        const obNote = ob !== 0 ? ` [পূর্বের জের: ${formatSignedTaka(ob)}]` : '';
        if (r.isSettled) {
          return `• ${r.member.name}: ৳০ (পরিশোধিত · মূল ${formatSignedTaka(bal)})${obNote}`;
        }
        return `• ${r.member.name}: ${formatSignedTaka(bal)}${obNote}`;
      });
    return [
      `⚖️ *দেনা-পাওনা ও জের — ${settings.messName}*`,
      ...wrapCodeBlock(formatAlignedKeyValueBlock(infoPairs, { style: 'colon', minLabelWidth: 16 })),
      ...(memberLines.length > 0 ? ['📋 সদস্যভিত্তিক বিবরণ:', ...memberLines] : ['কোনো বকেয়া বা জের নেই।']),
    ].join('\n');
  };

  const handleCopyShare = async (mode: 'active' | 'archive') => {
    const ok = await copyTextToClipboard(buildShareText(mode));
    if (ok) onToast('দেনা-পাওনা জেরের সারাংশ কপি হয়েছে।', 'success');
    else onToast('কপি করা যায়নি।', 'error');
  };

  const handleExecuteConfirm = () => {
    if (!confirmAction) return;
    if (confirmAction.type === 'clear_all') {
      onBatchUpdateOpeningBalances(
        {},
        `✅ ${formatBengaliMonth(activeMonth.monthKey)}-এর সব পূর্বের জের সরানো হয়েছে।`
      );
    } else if (confirmAction.type === 'import_prev') {
      onBatchUpdateOpeningBalances(
        confirmAction.map,
        `✅ ${formatBengaliMonth(confirmAction.monthKey)}-এর ${toBnDigits(confirmAction.count)} জন সদস্যের জের চলতি মাসে যুক্ত হয়েছে।`
      );
    }
    setConfirmAction(null);
  };

  const prevImportCount = Object.keys(prevUnsettledImportMap).length;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <Scale className="w-5 h-5 text-teal-700 shrink-0" />
            <span>দেনা-পাওনা জের ({formatBengaliMonth(activeMonth.monthKey)})</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            গত মাসের বকেয়া/পাওনা আলাদা রেফারেন্স হিসেবে এখানে সংরক্ষিত থাকে — চাইলে চলতি মাসে যুক্ত বা পরিষ্কার করতে পারবেন।
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyShare('active')}
            className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            কপি করুন
          </button>
          <a
            href={buildWhatsAppShareUrl(buildShareText('active'))}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            WhatsApp
          </a>
          {onOpenMonthlySummary && (
            <button
              type="button"
              onClick={onOpenMonthlySummary}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold transition cursor-pointer"
            >
              মাসিক সামারি
            </button>
          )}
        </div>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-emerald-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-emerald-800">মোট পাবে (+)</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-emerald-700 font-mono-num">
            {formatTaka(activeKpis.totalWillReceive)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {prevArchiveCalc
              ? `গত মাস (${formatBengaliMonth(prevArchiveCalc.monthKey)}): ${formatTaka(
                  Array.from(prevBalanceMap.values()).reduce(
                    (s, v) => (v.balance > 0 ? s + v.balance : s),
                    0
                  )
                )}`
              : 'চলতি মাসের মোট পাওনা'}
          </div>
        </div>

        <div className="bg-white border border-rose-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-rose-800">মোট দিবে (-)</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-rose-700 font-mono-num">
            {formatTaka(activeKpis.totalWillPay)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {prevArchiveCalc
              ? `গত মাস (${formatBengaliMonth(prevArchiveCalc.monthKey)}): ${formatTaka(
                  Array.from(prevBalanceMap.values()).reduce(
                    (s, v) => (v.balance < 0 ? s + Math.abs(v.balance) : s),
                    0
                  )
                )}`
              : 'চলতি মাসের মোট দেনা'}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-600">নিট জের</div>
          <div
            className={`mt-1 text-xl sm:text-2xl font-bold font-mono-num ${
              activeKpis.net > 0
                ? 'text-emerald-700'
                : activeKpis.net < 0
                ? 'text-rose-700'
                : 'text-slate-800'
            }`}
          >
            {formatSignedTaka(activeKpis.net)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {attachedOpeningStats.count > 0
              ? `পূর্বের জের যুক্ত: ${toBnDigits(attachedOpeningStats.count)} জন`
              : 'চলতি মাসে পূর্বের জের যুক্ত নেই'}
          </div>
        </div>

        <div className="bg-white border border-teal-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-teal-800">পরিশোধ অবস্থা</div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-teal-800 font-mono-num">
            {toBnDigits(activeKpis.settledCount)} / {toBnDigits(activeKpis.settledCount + activeKpis.pendingCount)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {activeKpis.pendingCount > 0
              ? `${toBnDigits(activeKpis.pendingCount)} জন সদস্যের লেনদেন বাকি`
              : 'কোনো অমীমাংসিত লেনদেন নেই'}
          </div>
        </div>
      </div>

      {/* Active-Month Status & Quick Action Bar */}
      <div
        className={`rounded-2xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
          attachedOpeningStats.count > 0
            ? 'bg-amber-50 border-amber-200'
            : 'bg-teal-50/70 border-teal-200'
        }`}
      >
        <div className="text-xs sm:text-sm leading-relaxed">
          {attachedOpeningStats.count > 0 ? (
            <div className="text-amber-950">
              <strong>
                চলতি মাস ({formatBengaliMonth(activeMonth.monthKey)})-এর মিল শিটে {toBnDigits(attachedOpeningStats.count)} জন সদস্যের পূর্বের জের যুক্ত আছে
              </strong>{' '}
              <span className="text-amber-800">
                (পাবে +{formatTaka(attachedOpeningStats.totalPositive)} • দিবে -{formatTaka(attachedOpeningStats.totalNegative)})।
                মাসিক সামারিতে “পাওনা / দেনা” পরিষ্কার রাখতে চাইলে নিচের বাটন দিয়ে সব জের সরিয়ে দিন — গত মাসের হিসাব নিচের রেফারেন্স ভল্টে নিরাপদ থাকবে।
              </span>
            </div>
          ) : (
            <div className="text-teal-950">
              <strong>
                চলতি মাস ({formatBengaliMonth(activeMonth.monthKey)}) জের-মুক্ত ও পরিষ্কার আছে।
              </strong>{' '}
              <span className="text-teal-800">
                মাসিক সামারিতে আগের মাসের কোনো জের যোগ হবে না। প্রয়োজন হলে এখান থেকে নির্দিষ্ট সদস্যের বা পুরো মাসের জের যুক্ত করতে পারবেন।
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {attachedOpeningStats.count > 0 && (
            <button
              type="button"
              onClick={() => guardManagerAction(() => setConfirmAction({ type: 'clear_all' }))}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <Eraser className="w-3.5 h-3.5" />
              চলতি মাসের সব জের সরান
            </button>
          )}
          {prevArchiveCalc && prevImportCount > 0 && (
            <button
              type="button"
              onClick={() =>
                guardManagerAction(() =>
                  setConfirmAction({
                    type: 'import_prev',
                    monthKey: prevArchiveCalc.monthKey,
                    map: prevUnsettledImportMap,
                    count: prevImportCount,
                  })
                )
              }
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              গত মাসের ({formatBengaliMonth(prevArchiveCalc.monthKey)}) জের আনুন
            </button>
          )}
        </div>
      </div>

      {/* Section 1: Active Month Member-by-Member Dues & Carry-Forward Editor */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              চলতি মাসের সদস্যভিত্তিক জের ও দেনা-পাওনা ({formatBengaliMonth(activeMonth.monthKey)})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              প্লাস (+) মানে সদস্য টাকা পাবে, মাইনাস (-) মানে সদস্য টাকা দিবে। ০ দিলে পূর্বের জের মুছে যাবে।
            </p>
          </div>
          {isManagerLocked && (
            <button
              type="button"
              onClick={() => onRequireManagerLogin?.()}
              className="min-h-[34px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              এডিট করতে লগইন করুন
            </button>
          )}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                <th className="py-3 px-4 text-left">সদস্য</th>
                <th className="py-3 px-3 text-right">
                  {prevArchiveCalc
                    ? `গত মাস (${formatBengaliMonth(prevArchiveCalc.monthKey)})`
                    : 'গত মাসের রেফারেন্স'}
                </th>
                <th className="py-3 px-3 text-right">চলতি মাসে যুক্ত জের</th>
                <th className="py-3 px-3 text-right">মিল ব্যালেন্স (জের ছাড়া)</th>
                <th className="py-3 px-3 text-right">চূড়ান্ত পাওনা / দেনা</th>
                <th className="py-3 px-4 text-center">অবস্থা</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {activeCalc.rows.map((r) => {
                const prevRef = prevBalanceMap.get(r.member.id);
                const ob = Math.round(r.openingBalance);
                const mealOnlyBalance = Math.round(r.totalCredit - r.totalPayable);
                const finalBal = Math.round(r.balance);
                const isEditing = editingMemberId === r.member.id;

                return (
                  <tr key={r.member.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5">
                        <MemberAvatar
                          name={r.member.name}
                          photoUrl={showMemberPhotos ? r.member.photoUrl : undefined}
                          size="sm"
                        />
                        <div>
                          <div className="font-semibold text-slate-900">{r.member.name}</div>
                          {!r.member.enabled && (
                            <div className="text-[11px] text-slate-400">নিষ্ক্রিয় সদস্য</div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td className="py-3 px-3 text-right font-mono-num">
                      {prevRef && Math.abs(prevRef.balance) >= 1 ? (
                        <div>
                          <span
                            className={`font-semibold ${
                              prevRef.balance > 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatSignedTaka(prevRef.balance)}
                          </span>
                          <div className="text-[11px] text-slate-500">
                            {prevRef.isSettled ? 'পরিশোধিত' : prevRef.balance > 0 ? 'পাবে' : 'দিবে'}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="py-3 px-3 text-right">
                      {isEditing ? (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <input
                            type="text"
                            inputMode="text"
                            value={draftAmount}
                            onChange={(e) => setDraftAmount(sanitizeSignedBnInput(e.target.value))}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitInlineEdit(r.member.id);
                              if (e.key === 'Escape') {
                                setEditingMemberId(null);
                                setDraftAmount('');
                              }
                            }}
                            placeholder="+৫০০ বা -১০০০"
                            autoFocus
                            className="w-28 min-h-[34px] px-2.5 rounded-lg border border-teal-500 bg-white text-right text-xs font-mono-num font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-200"
                          />
                          <button
                            type="button"
                            onClick={() => commitInlineEdit(r.member.id)}
                            title="সংরক্ষণ করুন"
                            className="w-8 h-8 rounded-lg bg-teal-700 hover:bg-teal-800 text-white inline-flex items-center justify-center cursor-pointer"
                          >
                            <Check className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMemberId(null);
                              setDraftAmount('');
                            }}
                            title="বাতিল"
                            className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="inline-flex items-center justify-end gap-2">
                          <span
                            className={`font-mono-num font-semibold ${
                              ob > 0
                                ? 'text-emerald-700'
                                : ob < 0
                                ? 'text-rose-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {ob === 0 ? '৳০' : formatSignedTaka(ob)}
                          </span>
                          <button
                            type="button"
                            onClick={() => startInlineEdit(r.member.id, r.openingBalance)}
                            title="জের এডিট করুন"
                            className="w-7 h-7 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </td>

                    <td className="py-3 px-3 text-right font-mono-num">
                      <span
                        className={
                          mealOnlyBalance > 0
                            ? 'text-emerald-700 font-medium'
                            : mealOnlyBalance < 0
                            ? 'text-rose-700 font-medium'
                            : 'text-slate-400'
                        }
                      >
                        {mealOnlyBalance === 0 ? '৳০' : formatSignedTaka(mealOnlyBalance)}
                      </span>
                    </td>

                    <td className="py-3 px-3 text-right font-mono-num">
                      {r.isSettled ? (
                        <div>
                          <span className="font-bold text-emerald-700">৳০</span>
                          <div className="text-[11px] text-slate-400 line-through">
                            {finalBal === 0 ? 'পরিশোধিত' : formatSignedTaka(finalBal)}
                          </div>
                        </div>
                      ) : (
                        <>
                          <span
                            className={`font-bold ${
                              finalBal > 0
                                ? 'text-emerald-700'
                                : finalBal < 0
                                ? 'text-rose-700'
                                : 'text-slate-500'
                            }`}
                          >
                            {finalBal === 0 ? '৳০' : formatSignedTaka(finalBal)}
                          </span>
                          {finalBal !== 0 && (
                            <div
                              className={`text-[11px] font-semibold ${
                                finalBal > 0 ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {finalBal > 0 ? 'টাকা পাবে' : 'টাকা দিবে'}
                            </div>
                          )}
                        </>
                      )}
                    </td>

                    <td className="py-3 px-4 text-center">
                      {Math.abs(finalBal) >= 1 || r.isSettled ? (
                        <button
                          type="button"
                          onClick={() => guardManagerAction(() => onToggleMemberSettled(r.member.id))}
                          className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer ${
                            r.isSettled
                              ? 'bg-emerald-600 text-white hover:bg-emerald-700 border border-emerald-600'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {r.isSettled ? 'পরিশোধিত' : 'বাকি'}
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">সমান</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-slate-100">
          {activeCalc.rows.map((r) => {
            const prevRef = prevBalanceMap.get(r.member.id);
            const ob = Math.round(r.openingBalance);
            const mealOnlyBalance = Math.round(r.totalCredit - r.totalPayable);
            const finalBal = Math.round(r.balance);
            const isEditing = editingMemberId === r.member.id;

            return (
              <div key={r.member.id} className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MemberAvatar
                      name={r.member.name}
                      photoUrl={showMemberPhotos ? r.member.photoUrl : undefined}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 truncate">
                        {r.member.name}
                      </div>
                      {prevRef && Math.abs(prevRef.balance) >= 1 && (
                        <div className="text-[11px] text-slate-500 font-mono-num">
                          গত মাস:{' '}
                          <span
                            className={`font-semibold ${
                              prevRef.balance > 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {formatSignedTaka(prevRef.balance)}
                          </span>
                          {prevRef.isSettled ? ' (পরিশোধিত)' : ''}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {r.isSettled ? (
                      <>
                        <div className="text-base font-bold font-mono-num text-emerald-700">
                          ৳০
                        </div>
                        <div className="text-[11px] text-slate-400 line-through">
                          {finalBal === 0 ? 'পরিশোধিত' : formatSignedTaka(finalBal)}
                        </div>
                      </>
                    ) : (
                      <>
                        <div
                          className={`text-base font-bold font-mono-num ${
                            finalBal > 0
                              ? 'text-emerald-700'
                              : finalBal < 0
                              ? 'text-rose-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {finalBal === 0 ? '৳০' : formatSignedTaka(finalBal)}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {finalBal > 0 ? 'টাকা পাবে' : finalBal < 0 ? 'টাকা দিবে' : 'সমান'}
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 rounded-xl p-2.5">
                  <div>
                    <div className="text-slate-500">যুক্ত পূর্বের জের</div>
                    <div
                      className={`font-mono-num font-bold mt-0.5 ${
                        ob > 0 ? 'text-emerald-700' : ob < 0 ? 'text-rose-700' : 'text-slate-600'
                      }`}
                    >
                      {ob === 0 ? '৳০' : formatSignedTaka(ob)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">মিল ব্যালেন্স (জের ছাড়া)</div>
                    <div
                      className={`font-mono-num font-bold mt-0.5 ${
                        mealOnlyBalance > 0
                          ? 'text-emerald-700'
                          : mealOnlyBalance < 0
                          ? 'text-rose-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {mealOnlyBalance === 0 ? '৳০' : formatSignedTaka(mealOnlyBalance)}
                    </div>
                  </div>
                </div>

                {isEditing ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      inputMode="text"
                      value={draftAmount}
                      onChange={(e) => setDraftAmount(sanitizeSignedBnInput(e.target.value))}
                      placeholder="+৫০০ বা -১০০০ (০=মুছুন)"
                      autoFocus
                      className="flex-1 min-h-[40px] px-3 rounded-xl border border-teal-500 bg-white text-sm font-mono-num font-semibold text-slate-900 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => commitInlineEdit(r.member.id)}
                      className="min-h-[40px] px-3 rounded-xl bg-teal-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      সেভ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMemberId(null);
                        setDraftAmount('');
                      }}
                      className="min-h-[40px] px-3 rounded-xl bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startInlineEdit(r.member.id, r.openingBalance)}
                      className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      জের এডিট করুন
                    </button>
                    {(Math.abs(finalBal) >= 1 || r.isSettled) && (
                      <button
                        type="button"
                        onClick={() => guardManagerAction(() => onToggleMemberSettled(r.member.id))}
                        className={`flex-1 min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                          r.isSettled
                            ? 'bg-emerald-600 text-white border border-emerald-600'
                            : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {r.isSettled ? 'পরিশোধিত' : 'বাকি'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Section 2: Permanent Previous-Month Reference Ledger (Archive Vault) */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Archive className="w-4 h-4 text-slate-600 shrink-0" />
              <span>গত মাসের দেনা-পাওনা রেফারেন্স খাতা (আর্কাইভ)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              নতুন মাস শুরু বা রিসেট করলেও আগের মাসের দেনা-পাওনার পূর্ণাঙ্গ রেকর্ড এখানে সংরক্ষিত থাকে।
            </p>
          </div>
          {archiveList.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                value={activeArchiveEntry?.[0] || ''}
                onChange={(e) => setSelectedArchiveKey(e.target.value)}
                className="min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
              >
                {archiveList.map(([key, arch]) => (
                  <option key={key} value={key}>
                    {formatBengaliMonth(arch.monthKey)}
                    {arch.backupType === 'manual_backup' ? ' (ব্যাকআপ)' : ''}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleCopyShare('archive')}
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                কপি
              </button>
            </div>
          )}
        </div>

        {!selectedArchiveCalc ? (
          <div className="p-8 text-center text-sm text-slate-500">
            এখনো কোনো পূর্ববর্তী মাসের আর্কাইভ রেকর্ড পাওয়া যায়নি। নতুন মাস শুরু বা ব্যাকআপ নিলে সেই মাসের দেনা-পাওনা এখানে দেখা যাবে।
          </div>
        ) : (
          <>
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
              <div>
                <span className="text-slate-500">মোট পাবে (+):</span>{' '}
                <strong className="text-emerald-700 font-mono-num">
                  {formatTaka(selectedArchiveCalc.totalCredit)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">মোট দিবে (-):</span>{' '}
                <strong className="text-rose-700 font-mono-num">
                  {formatTaka(selectedArchiveCalc.totalDue)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">নিট:</span>{' '}
                <strong
                  className={`font-mono-num ${
                    selectedArchiveCalc.net >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatSignedTaka(selectedArchiveCalc.net)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500">পরিশোধিত:</span>{' '}
                <strong className="text-slate-800 font-mono-num">
                  {toBnDigits(selectedArchiveCalc.settledCount)} জন
                </strong>
                {' • '}
                <span className="text-slate-500">বাকি:</span>{' '}
                <strong className="text-slate-800 font-mono-num">
                  {toBnDigits(selectedArchiveCalc.unsettledCount)} জন
                </strong>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-white border-b border-slate-200 text-xs font-bold text-slate-600">
                    <th className="py-2.5 px-4 text-left">সদস্য</th>
                    <th className="py-2.5 px-3 text-right">মোট খরচ</th>
                    <th className="py-2.5 px-3 text-right">মোট জমা/বাজার</th>
                    <th className="py-2.5 px-3 text-right">আর্কাইভ ব্যালেন্স</th>
                    <th className="py-2.5 px-3 text-center">অবস্থা</th>
                    <th className="py-2.5 px-4 text-right">একশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedArchiveCalc.calc.rows.map((r) => {
                    const bal = Math.round(r.balance);
                    const isSettled =
                      r.isSettled || selectedArchiveCalc.settledSet.has(r.member.id);
                    return (
                      <tr key={r.member.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          {r.member.name}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                          {formatTaka(Math.round(r.totalPayable))}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-slate-700">
                          {formatTaka(Math.round(r.totalCredit))}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono-num font-bold whitespace-nowrap ${
                            bal > 0
                              ? 'text-emerald-700'
                              : bal < 0
                              ? 'text-rose-700'
                              : 'text-slate-400'
                          }`}
                        >
                          {bal === 0 ? '৳০' : formatSignedTaka(bal)}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold ${
                              bal === 0
                                ? 'text-slate-400'
                                : isSettled
                                ? 'text-emerald-700'
                                : bal > 0
                                ? 'text-emerald-700'
                                : 'text-rose-700'
                            }`}
                          >
                            {bal === 0
                              ? 'সমান'
                              : isSettled
                              ? 'পরিশোধিত'
                              : bal > 0
                              ? 'টাকা পাবে'
                              : 'টাকা দিবে'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {Math.abs(bal) >= 1 ? (
                            <button
                              type="button"
                              onClick={() =>
                                guardManagerAction(() =>
                                  onUpdateOpeningBalance(r.member.id, bal)
                                )
                              }
                              className="min-h-[30px] px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              চলতি মাসে আনুন
                            </button>
                          ) : (
                            <span className="text-xs text-slate-300">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Confirmation Modal (in-app, no window.confirm) */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setConfirmAction(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-md w-full p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-900">
              {confirmAction.type === 'clear_all'
                ? 'চলতি মাসের সব পূর্বের জের সরাবেন?'
                : `${formatBengaliMonth(confirmAction.monthKey)}-এর জের চলতি মাসে আনবেন?`}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              {confirmAction.type === 'clear_all'
                ? `${formatBengaliMonth(activeMonth.monthKey)}-এর মিল শিট থেকে সব সদস্যের “পূর্বের জের” মুছে যাবে এবং “পাওনা / দেনা” পরিষ্কার দেখাবে। তবে গত মাসের আর্কাইভ হিসাব নিরাপদে সংরক্ষিত থাকবে।`
                : `অপরিশোধিত ${toBnDigits(confirmAction.count)} জন সদস্যের ব্যালেন্স ${formatBengaliMonth(activeMonth.monthKey)}-এর “পূর্বের জের” হিসেবে যুক্ত হবে। আগে কোনো জের থাকলে তা প্রতিস্থাপিত হবে।`}
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="min-h-[40px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleExecuteConfirm}
                className={`min-h-[40px] px-4 rounded-xl text-white text-xs font-semibold cursor-pointer ${
                  confirmAction.type === 'clear_all'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {confirmAction.type === 'clear_all' ? 'হ্যাঁ, সব জের সরান' : 'হ্যাঁ, জের আনুন'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
