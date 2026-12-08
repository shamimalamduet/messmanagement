import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  PieChart as PieChartIcon,
  Receipt,
  TrendingUp,
  Users,
  Utensils,
} from 'lucide-react';
import { Member, MonthData, MonthlyArchive } from '../types';
import {
  calculateMonthlySummary,
  MonthlyCalculationResult,
  round2,
} from '../utils/calculations';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatMealCount,
  formatTaka,
  toBnDigits,
} from '../utils/dateAndFormat';

interface MonthlyAnalyticsChartsProps {
  activeMonth: MonthData;
  archives: Record<string, MonthlyArchive>;
  members: Member[];
  selectedMonthKey: string; // 'ACTIVE' or archived YYYY-MM
  onSelectMonthKey?: (key: string) => void;
}

interface MonthSnapshot {
  id: string; // 'ACTIVE' or archive monthKey
  monthKey: string;
  isActive: boolean;
  label: string;
  shortLabel: string;
  data: MonthData;
  members: Member[];
  calc: MonthlyCalculationResult;
}

type ComparisonLens = 'cost_vs_bill' | 'meals_and_rate' | 'expense_heads';
type MemberChartLens = 'meals' | 'total_bill' | 'balance';
type DailyChartMode = 'both' | 'meals' | 'bazaar';

const SERIES_PALETTE = [
  '#0f766e', // deep teal
  '#d97706', // warm amber
  '#1d4ed8', // cobalt blue
  '#7c3aed', // indigo violet
  '#be123c', // crimson rose
  '#047857', // emerald
  '#0369a1', // sky blue
  '#b45309', // burnt orange
  '#475569', // slate
  '#9333ea', // purple
];

function compactLabel(name: string): string {
  return name.replace(/^[০-৯0-9]+\.\s*/, '').trim() || name;
}

function shortBnMonth(monthKey: string): string {
  const parts = monthKey.split('-');
  if (parts.length !== 2) return monthKey;
  const full = formatBengaliMonth(monthKey);
  const [mName, yr] = full.split(' ');
  if (!mName || !yr) return full;
  return `${mName.slice(0, 4)} '${yr.slice(-2)}`;
}

function formatCompactMoney(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 100000) return `৳${toBnDigits((val / 100000).toFixed(1))}L`;
  if (abs >= 1000) return `৳${toBnDigits((val / 1000).toFixed(1))}k`;
  return `৳${toBnDigits(Math.round(val))}`;
}

export const MonthlyAnalyticsCharts: React.FC<MonthlyAnalyticsChartsProps> = ({
  activeMonth,
  archives,
  members,
  selectedMonthKey,
  onSelectMonthKey,
}) => {
  // 1. Build unified chronologically sorted month snapshots (Closed Archives + Live Active Month)
  // Strictly exclude discarded `current_reset` backups so pre-reset data never pollutes live charts.
  const allSnapshots: MonthSnapshot[] = useMemo(() => {
    const byMonthKey = new Map<string, MonthSnapshot>();

    for (const [key, arch] of Object.entries(archives)) {
      const isResetBackup = arch.backupType === 'current_reset' || key.includes('__reset_');
      const isManualBackup = arch.backupType === 'manual_backup' || key.includes('__backup_');
      if (isResetBackup || isManualBackup) continue;
      const mKey = arch.monthKey || key;
      if (mKey === activeMonth.monthKey) continue;
      const mList = arch.membersSnapshot?.length ? arch.membersSnapshot : members;
      byMonthKey.set(mKey, {
        id: key,
        monthKey: mKey,
        isActive: false,
        label: formatBengaliMonth(mKey),
        shortLabel: shortBnMonth(mKey),
        data: arch,
        members: mList,
        calc: calculateMonthlySummary(arch, mList),
      });
    }

    // Active month is always the single source of truth for activeMonth.monthKey
    byMonthKey.set(activeMonth.monthKey, {
      id: 'ACTIVE',
      monthKey: activeMonth.monthKey,
      isActive: true,
      label: formatBengaliMonth(activeMonth.monthKey),
      shortLabel: shortBnMonth(activeMonth.monthKey),
      data: activeMonth,
      members,
      calc: calculateMonthlySummary(activeMonth, members),
    });

    return Array.from(byMonthKey.values()).sort((a, b) =>
      a.monthKey.localeCompare(b.monthKey)
    );
  }, [activeMonth, archives, members]);

  // Multi-month comparison selection state
  const [includedMonthKeys, setIncludedMonthKeys] = useState<string[]>(() =>
    allSnapshots.map((s) => s.monthKey)
  );
  const hasAnyFinancialData = useMemo(
    () =>
      allSnapshots.some(
        (s) =>
          s.calc.totalBazaarCost > 0 ||
          s.calc.totalFixedExpenses > 0 ||
          s.calc.grandTotalCredit > 0
      ),
    [allSnapshots]
  );
  const [comparisonLens, setComparisonLens] = useState<ComparisonLens>(() =>
    hasAnyFinancialData ? 'cost_vs_bill' : 'meals_and_rate'
  );
  const [memberChartLens, setMemberChartLens] = useState<MemberChartLens>(() =>
    hasAnyFinancialData ? 'total_bill' : 'meals'
  );
  const [userPickedComparisonLens, setUserPickedComparisonLens] = useState(false);
  const [userPickedMemberLens, setUserPickedMemberLens] = useState(false);
  const [dailyChartMode, setDailyChartMode] = useState<DailyChartMode>('both');

  // Auto-align default lens when live Firestore data arrives (unless user manually picked a lens)
  useEffect(() => {
    if (!userPickedComparisonLens) {
      setComparisonLens(hasAnyFinancialData ? 'cost_vs_bill' : 'meals_and_rate');
    }
    if (!userPickedMemberLens) {
      setMemberChartLens(hasAnyFinancialData ? 'total_bill' : 'meals');
    }
  }, [hasAnyFinancialData, userPickedComparisonLens, userPickedMemberLens]);

  // Interactive hover/tap indices
  const [hoveredMonthIdx, setHoveredMonthIdx] = useState<number | null>(null);
  const [hoveredDonutKey, setHoveredDonutKey] = useState<string | null>(null);
  const [lockedDonutKey, setLockedDonutKey] = useState<string | null>(null);
  const [donutValueMode, setDonutValueMode] = useState<'total' | 'per_person'>('total');
  const [hoveredDailyIdx, setHoveredDailyIdx] = useState<number | null>(null);
  const [selectedMemberId, setSelectedMemberId] = useState<string>('ALL');

  // Keep includedMonthKeys synced if new months appear (e.g. archive added/removed)
  useEffect(() => {
    const validSet = new Set(allSnapshots.map((s) => s.monthKey));
    setIncludedMonthKeys((prev) => {
      const filtered = prev.filter((k) => validSet.has(k));
      const newAdditions = allSnapshots
        .map((s) => s.monthKey)
        .filter((k) => !prev.includes(k));
      const next = [...filtered, ...newAdditions];
      return next.length > 0 ? next : allSnapshots.map((s) => s.monthKey);
    });
    setHoveredMonthIdx(null);
    setHoveredDailyIdx(null);
    setHoveredDonutKey(null);
    setLockedDonutKey(null);
  }, [allSnapshots]);

  const comparedSnapshots = useMemo(() => {
    const set = new Set(includedMonthKeys);
    const list = allSnapshots.filter((s) => set.has(s.monthKey));
    return list.length > 0 ? list : allSnapshots;
  }, [allSnapshots, includedMonthKeys]);

  // Determine focus month (synced from parent selectedMonthKey or fallback to live active month)
  const focusSnapshot: MonthSnapshot = useMemo(() => {
    if (selectedMonthKey === 'ACTIVE') {
      const act = allSnapshots.find((s) => s.isActive);
      if (act) return act;
    } else {
      const matched = allSnapshots.find(
        (s) => s.id === selectedMonthKey || s.monthKey === selectedMonthKey
      );
      if (matched) return matched;
    }
    const actFallback = allSnapshots.find((s) => s.isActive);
    return actFallback || comparedSnapshots[comparedSnapshots.length - 1] || allSnapshots[0];
  }, [allSnapshots, comparedSnapshots, selectedMonthKey]);

  const handleFocusMonthClick = (snap: MonthSnapshot) => {
    if (onSelectMonthKey) {
      onSelectMonthKey(snap.isActive ? 'ACTIVE' : snap.id);
    }
  };

  const toggleMonthInComparison = (monthKey: string) => {
    setIncludedMonthKeys((prev) => {
      if (prev.includes(monthKey)) {
        if (prev.length <= 1) return prev; // Keep at least 1 month
        return prev.filter((k) => k !== monthKey);
      }
      return [...prev, monthKey];
    });
  };

  const selectLastNMonths = (n: number | 'ALL') => {
    if (n === 'ALL') {
      setIncludedMonthKeys(allSnapshots.map((s) => s.monthKey));
    } else {
      setIncludedMonthKeys(allSnapshots.slice(-n).map((s) => s.monthKey));
    }
  };

  // 2. Aggregate Multi-Month KPI Metrics
  const multiStats = useMemo(() => {
    const count = comparedSnapshots.length || 1;
    const totalMeals = comparedSnapshots.reduce((s, x) => s + x.calc.grandMeals, 0);
    const totalBazaar = comparedSnapshots.reduce((s, x) => s + x.calc.totalBazaarCost, 0);
    const totalFixed = comparedSnapshots.reduce((s, x) => s + x.calc.totalFixedExpenses, 0);
    const totalCost = comparedSnapshots.reduce((s, x) => s + x.calc.grandTotalCost, 0);
    const totalDeposit = comparedSnapshots.reduce((s, x) => s + x.calc.grandTotalCredit, 0);

    const mealRates = comparedSnapshots
      .map((x) => x.calc.mealRate)
      .filter((r) => r > 0);
    const avgMealRate =
      totalMeals > 0 ? totalBazaar / totalMeals : 0;
    const minRate = mealRates.length > 0 ? Math.min(...mealRates) : 0;
    const maxRate = mealRates.length > 0 ? Math.max(...mealRates) : 0;

    // Delta of focus month vs previous month in chronological order
    const focusIdx = allSnapshots.findIndex((s) => s.monthKey === focusSnapshot.monthKey);
    const prevSnap = focusIdx > 0 ? allSnapshots[focusIdx - 1] : null;
    const costDeltaPct =
      prevSnap && prevSnap.calc.grandTotalCost > 0
        ? ((focusSnapshot.calc.grandTotalCost - prevSnap.calc.grandTotalCost) /
            prevSnap.calc.grandTotalCost) *
          100
        : null;
    const rateDelta =
      prevSnap && prevSnap.calc.mealRate > 0 && focusSnapshot.calc.mealRate > 0
        ? focusSnapshot.calc.mealRate - prevSnap.calc.mealRate
        : null;

    return {
      count,
      avgMonthlyCost: totalCost / count,
      avgBazaar: totalBazaar / count,
      avgFixed: totalFixed / count,
      totalCost,
      totalBazaar,
      totalFixed,
      totalDeposit,
      totalMeals,
      avgMealRate,
      minRate,
      maxRate,
      costDeltaPct,
      rateDelta,
      prevSnap,
    };
  }, [allSnapshots, comparedSnapshots, focusSnapshot]);

  // 3. Unique Expense Head names across compared months (for Multi-Month Stacked Bill Chart)
  const expenseHeadSeries = useMemo(() => {
    const map = new Map<string, { name: string; totalAcrossMonths: number }>();
    for (const snap of comparedSnapshots) {
      for (const hc of snap.calc.expenseHeadCalcs) {
        const key = hc.head.name.trim();
        const prev = map.get(key) || { name: key, totalAcrossMonths: 0 };
        prev.totalAcrossMonths += hc.effectiveTotal;
        map.set(key, prev);
      }
    }
    return Array.from(map.values())
      .sort((a, b) => b.totalAcrossMonths - a.totalAcrossMonths)
      .map((item, idx) => ({
        ...item,
        color: SERIES_PALETTE[(idx + 1) % SERIES_PALETTE.length],
      }));
  }, [comparedSnapshots]);

  // 4. Focus Month Expense & Bill Donut Slices (Meal/Bazaar + EVERY Fixed Head, Total & Per-Person)
  const focusDonutSlices = useMemo(() => {
    const activeCount = Math.max(1, focusSnapshot.calc.rows.length);
    const mealEatersCount = focusSnapshot.calc.rows.filter((r) => r.totalMeals > 0).length;
    const bazaarAmt = Math.max(0, Number(focusSnapshot.calc.totalBazaarCost) || 0);
    const bazaarParticipants = mealEatersCount > 0 ? mealEatersCount : activeCount;
    const bazaarPerPerson =
      bazaarAmt > 0 && bazaarParticipants > 0 ? bazaarAmt / bazaarParticipants : 0;

    interface RawSliceItem {
      key: string;
      label: string;
      amount: number;
      perPerson: number;
      participantCount: number;
      color: string;
      subNote: string;
      isPendingSplit: boolean;
      isMeal: boolean;
    }

    const rawItems: RawSliceItem[] = [
      {
        key: '__bazaar__',
        label: 'মিল / বাজার খরচ',
        amount: bazaarAmt,
        perPerson: bazaarPerPerson,
        participantCount: bazaarParticipants,
        color: '#0f766e',
        subNote:
          focusSnapshot.calc.mealRate > 0
            ? `প্রতি মিল ৳${toBnDigits(focusSnapshot.calc.mealRate.toFixed(1))} · ${toBnDigits(
                bazaarParticipants
              )} জন`
            : `${toBnDigits(bazaarParticipants)} জন`,
        isPendingSplit: false,
        isMeal: true,
      },
    ];

    focusSnapshot.calc.expenseHeadCalcs.forEach((hc, idx) => {
      const rawHeadAmt = Math.max(0, Number(hc.head.amount) || 0);
      const amt = hc.effectiveTotal > 0 ? hc.effectiveTotal : rawHeadAmt;
      const participants =
        hc.participatingMemberIds.length > 0 ? hc.participatingMemberIds.length : activeCount;
      const perPerson =
        hc.perPersonShare > 0
          ? hc.perPersonShare
          : amt > 0 && participants > 0
          ? amt / participants
          : 0;
      const isPendingSplit = hc.effectiveTotal === 0 && rawHeadAmt > 0;

      rawItems.push({
        key: hc.head.id,
        label: hc.head.name,
        amount: amt,
        perPerson,
        participantCount: participants,
        color: SERIES_PALETTE[(idx + 1) % SERIES_PALETTE.length],
        subNote: isPendingSplit
          ? `মিল এন্ট্রি হলে ভাগ হবে (গড় ${toBnDigits(participants)} জনে)`
          : `${toBnDigits(participants)} জনে ভাগ`,
        isPendingSplit,
        isMeal: false,
      });
    });

    const totalAmount = rawItems.reduce((s, i) => s + i.amount, 0);
    const totalPerPerson = rawItems.reduce((s, i) => s + i.perPerson, 0);
    const fixedPerPerson = Math.max(0, totalPerPerson - bazaarPerPerson);
    const metricTotal = donutValueMode === 'per_person' ? totalPerPerson : totalAmount;

    const positiveItems = rawItems
      .filter((i) => (donutValueMode === 'per_person' ? i.perPerson > 0 : i.amount > 0))
      .sort((a, b) =>
        donutValueMode === 'per_person' ? b.perPerson - a.perPerson : b.amount - a.amount
      );
    const zeroItems = rawItems.filter((i) =>
      donutValueMode === 'per_person' ? i.perPerson <= 0 : i.amount <= 0
    );

    let cumulativePct = 0;
    const slices = positiveItems.map((item) => {
      const metricVal = donutValueMode === 'per_person' ? item.perPerson : item.amount;
      const pct = metricTotal > 0 ? (metricVal / metricTotal) * 100 : 0;
      const startPct = cumulativePct;
      cumulativePct += pct;
      return { ...item, metricVal, pct, startPct };
    });

    return {
      total: totalAmount,
      totalPerPerson,
      bazaarPerPerson,
      fixedPerPerson,
      metricTotal,
      mealRate: focusSnapshot.calc.mealRate,
      slices,
      zeroItems,
    };
  }, [focusSnapshot, donutValueMode]);

  // 5. Focus Month Member Chart Rows
  const memberChartRows = useMemo(() => {
    const rows = [...focusSnapshot.calc.rows];
    if (memberChartLens === 'meals') {
      return rows.sort((a, b) => b.totalMeals - a.totalMeals);
    }
    if (memberChartLens === 'total_bill') {
      return rows.sort((a, b) => b.totalPayable - a.totalPayable);
    }
    return rows.sort((a, b) => b.balance - a.balance);
  }, [focusSnapshot, memberChartLens]);

  // 6. Focus Month Daily Timeline Data (Meals Morning/Noon/Night + Daily Bazaar)
  const dailyTimelineData = useMemo(() => {
    const bazaarByDate: Record<string, { total: number; items: string[] }> = {};
    for (const b of focusSnapshot.data.bazaarEntries || []) {
      if (!bazaarByDate[b.date]) bazaarByDate[b.date] = { total: 0, items: [] };
      bazaarByDate[b.date].total += Number(b.amount) || 0;
      bazaarByDate[b.date].items.push(`${b.description} (৳${toBnDigits(Math.round(b.amount))})`);
    }

    const dateSet = new Set<string>([
      ...Object.keys(focusSnapshot.data.mealsByDate || {}),
      ...Object.keys(bazaarByDate),
    ]);

    const sortedDates = Array.from(dateSet)
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort((a, b) => a.localeCompare(b));

    const points = sortedDates.map((dateStr) => {
      const dayMap = focusSnapshot.data.mealsByDate?.[dateStr] || {};
      let morning = 0;
      let noon = 0;
      let night = 0;
      for (const entry of Object.values(dayMap)) {
        morning += entry.morning ?? 0;
        noon += entry.noon ?? 0;
        night += entry.night ?? 0;
      }
      const totalMeals = round2(morning + noon + night);
      const baz = bazaarByDate[dateStr] || { total: 0, items: [] };
      const dayNum = Number(dateStr.split('-')[2] || 0);
      return {
        dateStr,
        dayLabel: toBnDigits(dayNum),
        fullDateBn: formatBengaliDate(dateStr),
        morning: round2(morning),
        noon: round2(noon),
        night: round2(night),
        totalMeals,
        bazaarCost: round2(baz.total),
        bazaarItems: baz.items,
      };
    });

    // Keep only days that actually have meals or bazaar activity
    const activePoints = points.filter((p) => p.totalMeals > 0 || p.bazaarCost > 0);
    const maxDailyMeals = Math.max(1, ...activePoints.map((p) => p.totalMeals));
    const maxDailyBazaar = Math.max(1, ...activePoints.map((p) => p.bazaarCost));
    const avgDailyMeals =
      activePoints.length > 0
        ? activePoints.reduce((s, p) => s + p.totalMeals, 0) / activePoints.length
        : 0;
    const peakMealDay = activePoints.reduce(
      (best, cur) => (cur.totalMeals > best.totalMeals ? cur : best),
      activePoints[0] || {
        dateStr: '',
        dayLabel: '—',
        fullDateBn: '—',
        morning: 0,
        noon: 0,
        night: 0,
        totalMeals: 0,
        bazaarCost: 0,
        bazaarItems: [],
      }
    );

    return {
      points: activePoints,
      maxDailyMeals,
      maxDailyBazaar,
      avgDailyMeals,
      peakMealDay,
    };
  }, [focusSnapshot]);

  // 7. Member Pool across all compared months (for Member Multi-Month Trend Matrix)
  const allMemberChoices = useMemo(() => {
    const map = new Map<string, Member>();
    for (const snap of comparedSnapshots) {
      for (const r of snap.calc.rows) {
        if (!map.has(r.member.id)) map.set(r.member.id, r.member);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.order - b.order);
  }, [comparedSnapshots]);

  // Chart 1 Geometry (SVG Multi-Month Comparison — strictly real data, zero fake scales)
  const multiChartGeom = useMemo(() => {
    const width = 920;
    const height = 330;
    const padL = 70;
    const padT = 30;
    const padB = 50;

    let rawMaxLeft = 0;
    let rawMaxRight = 0;

    if (comparisonLens === 'cost_vs_bill') {
      rawMaxLeft = Math.max(
        0,
        ...comparedSnapshots.flatMap((s) => [
          s.calc.totalBazaarCost,
          s.calc.totalFixedExpenses,
          s.calc.grandTotalCost,
          s.calc.grandTotalCredit,
        ])
      );
    } else if (comparisonLens === 'meals_and_rate') {
      rawMaxLeft = Math.max(0, ...comparedSnapshots.map((s) => s.calc.grandMeals));
      rawMaxRight = Math.max(0, ...comparedSnapshots.map((s) => s.calc.mealRate));
    } else {
      rawMaxLeft = Math.max(
        0,
        ...comparedSnapshots.map((s) => s.calc.totalFixedExpenses)
      );
    }

    const hasRealLeftData = rawMaxLeft > 0;
    const hasRealRateData = comparisonLens === 'meals_and_rate' && rawMaxRight > 0;
    const padR = hasRealRateData ? 70 : 28;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const n = Math.max(1, comparedSnapshots.length);
    const slotW = plotW / n;

    // Exact ceiling strictly derived from real data
    const niceMaxLeft = hasRealLeftData ? Math.ceil(rawMaxLeft * 1.15) : 0;
    const niceMaxRight = hasRealRateData ? Math.ceil(rawMaxRight * 1.15) : 0;

    return {
      width,
      height,
      padL,
      padR,
      padT,
      padB,
      plotW,
      plotH,
      slotW,
      niceMaxLeft,
      niceMaxRight,
      hasRealLeftData,
      hasRealRateData,
    };
  }, [comparedSnapshots, comparisonLens]);

  return (
    <div className="no-print space-y-6">
      {/* ================================================================= */}
      {/* TOP FILTER & ANALYTICAL CONTROL BAR                               */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <BarChart3 className="w-5 h-5 text-teal-700 shrink-0" />
              <span>মাসিক ও বহুমাসিক গ্রাফ বিশ্লেষণ</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              তুলনা করার জন্য নিচ থেকে এক বা একাধিক মাস বেছে নিন · বিস্তারিত দেখতে যেকোনো মাসের বারে ক্লিক করুন
            </p>
          </div>

          {/* Preset Month Range Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => selectLastNMonths('ALL')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${
                includedMonthKeys.length === allSnapshots.length
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              সব মাস ({toBnDigits(allSnapshots.length)})
            </button>
            {allSnapshots.length >= 3 && (
              <button
                type="button"
                onClick={() => selectLastNMonths(3)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${
                  includedMonthKeys.length === 3 &&
                  includedMonthKeys.join(',') ===
                    allSnapshots
                      .slice(-3)
                      .map((s) => s.monthKey)
                      .join(',')
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                সর্বশেষ ৩ মাস
              </button>
            )}
            {allSnapshots.length >= 6 && (
              <button
                type="button"
                onClick={() => selectLastNMonths(6)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border transition whitespace-nowrap ${
                  includedMonthKeys.length === 6
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                সর্বশেষ ৬ মাস
              </button>
            )}
          </div>
        </div>

        {/* Multi-Month Checkboxes / Interactive Selector */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-slate-100">
          <span className="text-xs font-semibold text-slate-500 mr-1">
            তুলনায় যুক্ত মাস:
          </span>
          {allSnapshots.map((snap) => {
            const isIncluded = includedMonthKeys.includes(snap.monthKey);
            const isFocus = snap.monthKey === focusSnapshot.monthKey;
            return (
              <button
                key={snap.monthKey}
                type="button"
                onClick={() => toggleMonthInComparison(snap.monthKey)}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                  isIncluded
                    ? 'bg-teal-50 border-teal-300 text-teal-900'
                    : 'bg-slate-50 border-slate-200 text-slate-500 hover:text-slate-800'
                }`}
              >
                <span
                  className={`w-3.5 h-3.5 rounded border inline-flex items-center justify-center text-[10px] ${
                    isIncluded
                      ? 'bg-teal-700 border-teal-700 text-white'
                      : 'bg-white border-slate-300 text-transparent'
                  }`}
                >
                  ✓
                </span>
                <span>{snap.label}</span>
                {snap.isActive && (
                  <span className="text-xs font-medium text-teal-700">· চলতি</span>
                )}
                {isFocus && (
                  <span className="text-xs font-medium text-amber-700">· ফোকাস</span>
                )}
              </button>
            );
          })}
          {allSnapshots.length === 1 && (
            <span className="text-xs text-slate-500 ml-1">
              · প্রতি মাসে “নতুন মাস শুরু (রিসেট)” করলে পূর্বের সব মাসের তুলনামূলক ট্রেন্ড এখানে স্বয়ংক্রিয়ভাবে যুক্ত হবে
            </span>
          )}
        </div>
      </section>

      {/* ================================================================= */}
      {/* 4-COLUMN EXECUTIVE ANALYTICAL KPI STRIP                           */}
      {/* ================================================================= */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-slate-900 border border-slate-900 rounded-2xl p-4 sm:p-5 text-white">
          <div className="text-xs font-medium text-slate-300">
            ফোকাস মাস ({focusSnapshot.label}) মোট খরচ
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num tracking-tight">
            {formatTaka(Math.round(focusSnapshot.calc.grandTotalCost))}
          </div>
          <div className="mt-1.5 text-xs text-slate-200 tabular-nums">
            বাজার {formatTaka(Math.round(focusSnapshot.calc.totalBazaarCost))} + ফিক্সড বিল{' '}
            {formatTaka(Math.round(focusSnapshot.calc.totalFixedExpenses))}
          </div>
          {multiStats.count > 1 && (
            <div className="mt-1 text-xs text-slate-400 tabular-nums">
              {multiStats.costDeltaPct !== null ? (
                <span>
                  পূর্বের মাসের তুলনায়{' '}
                  {multiStats.costDeltaPct >= 0 ? '+' : ''}
                  {toBnDigits(multiStats.costDeltaPct.toFixed(1))}%
                </span>
              ) : (
                <span>
                  {toBnDigits(multiStats.count)} মাসের গড়:{' '}
                  {formatTaka(Math.round(multiStats.avgMonthlyCost))}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">
            গড় ও ফোকাস মিল রেট
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-teal-800 font-mono-num">
            ৳{toBnDigits(focusSnapshot.calc.mealRate.toFixed(2))}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {multiStats.count > 1 && multiStats.maxRate > 0 ? (
              <span>
                গড় ৳{toBnDigits(multiStats.avgMealRate.toFixed(2))} · সর্বনিম্ন ৳
                {toBnDigits(multiStats.minRate.toFixed(1))} – সর্বোচ্চ ৳
                {toBnDigits(multiStats.maxRate.toFixed(1))}
              </span>
            ) : (
              <span>
                বাজার {formatTaka(Math.round(focusSnapshot.calc.totalBazaarCost))} ÷{' '}
                {toBnDigits(formatMealCount(focusSnapshot.calc.grandMeals))} মিল
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">
            নির্বাচিত {toBnDigits(multiStats.count)} মাসের মোট মিল
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num">
            {toBnDigits(formatMealCount(multiStats.totalMeals))}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            ফোকাস মাস: সকাল {toBnDigits(formatMealCount(focusSnapshot.calc.grandMorning))} ·
            দুপুর {toBnDigits(formatMealCount(focusSnapshot.calc.grandNoon))} · রাত{' '}
            {toBnDigits(formatMealCount(focusSnapshot.calc.grandNight))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-xs font-medium text-slate-500">
            বাজার বনাম ফিক্সড বিল অনুপাত
          </div>
          <div className="mt-2 text-2xl sm:text-3xl font-bold text-amber-700 font-mono-num">
            {formatTaka(Math.round(focusSnapshot.calc.totalFixedExpenses))}
          </div>
          <div className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {focusSnapshot.calc.grandTotalCost > 0 ? (
              <span>
                বাজার{' '}
                {toBnDigits(
                  Math.round(
                    (focusSnapshot.calc.totalBazaarCost /
                      focusSnapshot.calc.grandTotalCost) *
                      100
                  )
                )}
                % · ফিক্সড বিল{' '}
                {toBnDigits(
                  Math.round(
                    (focusSnapshot.calc.totalFixedExpenses /
                      focusSnapshot.calc.grandTotalCost) *
                      100
                  )
                )}
                %
              </span>
            ) : (
              <span>এখনো কোনো খরচ যুক্ত হয়নি</span>
            )}
          </div>
        </div>
      </section>

      {/* ================================================================= */}
      {/* CHART 1 (FOCAL ANCHOR): MULTI-MONTH COMPARATIVE GRAPH             */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-teal-700 shrink-0" />
              <span>মাসভিত্তিক তুলনামূলক গ্রাফ</span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              {comparisonLens === 'cost_vs_bill' &&
                'প্রতি মাসে বাজার খরচ, গ্যাস ও ফিক্সড বিল, সর্বমোট খরচ এবং মোট জমার তুলনা'}
              {comparisonLens === 'meals_and_rate' &&
                'প্রতি মাসে সকাল-দুপুর-রাত মিলের সংখ্যা (বার) এবং মিল রেটের পরিবর্তন (লাল রেখা)'}
              {comparisonLens === 'expense_heads' &&
                'গ্যাস, খালাদের বেতন, বিদ্যুৎ, বাসা ভাড়া ও অন্যান্য বিলের মাসওয়ারি তুলনা'}
            </p>
          </div>

          {/* Segmented Metric Lens Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full md:w-fit overflow-x-auto">
            <button
              type="button"
              onClick={() => {
                setUserPickedComparisonLens(true);
                setComparisonLens('cost_vs_bill');
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                comparisonLens === 'cost_vs_bill'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              খরচ ও জমা তুলনা
            </button>
            <button
              type="button"
              onClick={() => {
                setUserPickedComparisonLens(true);
                setComparisonLens('meals_and_rate');
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                comparisonLens === 'meals_and_rate'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              মিল ও মিল রেট
            </button>
            <button
              type="button"
              onClick={() => {
                setUserPickedComparisonLens(true);
                setComparisonLens('expense_heads');
              }}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition ${
                comparisonLens === 'expense_heads'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              খাতভিত্তিক বিল
            </button>
          </div>
        </div>

        {/* Interactive Legend */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-700">
          {comparisonLens === 'cost_vs_bill' && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#0f766e]" />
                বাজার খরচ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#d97706]" />
                গ্যাস ও ফিক্সড বিল
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#0f172a]" />
                সর্বমোট খরচ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#059669]" />
                মোট জমা
              </span>
            </>
          )}
          {comparisonLens === 'meals_and_rate' && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#0284c7]" />
                সকাল মিল
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#0f766e]" />
                দুপুর মিল
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-xs bg-[#334155]" />
                রাত মিল
              </span>
              <span className="inline-flex items-center gap-1.5 font-semibold text-rose-700">
                <span className="w-4 h-0.5 bg-[#dc2626]" />
                মিল রেট (৳)
              </span>
            </>
          )}
          {comparisonLens === 'expense_heads' &&
            expenseHeadSeries.map((eh) => (
              <span key={eh.name} className="inline-flex items-center gap-1.5">
                <span
                  className="w-3 h-3 rounded-xs"
                  style={{ backgroundColor: eh.color }}
                />
                {eh.name}
              </span>
            ))}
        </div>

        {/* SVG Chart Container with Fixed-Height Zero-Shift Hover Inspection Bar */}
        <div className="relative">
          {multiChartGeom.hasRealLeftData && (
            <div className="relative mb-3 min-h-[40px]">
              <div
                aria-hidden={hoveredMonthIdx !== null}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-500 text-xs flex items-center justify-between gap-2 ${
                  hoveredMonthIdx !== null ? 'invisible' : 'visible'
                }`}
              >
                <span>যেকোনো মাসের ওপর মাউস রাখলে বিস্তারিত দেখাবে</span>
                <span className="hidden sm:inline text-slate-400">ক্লিক করে মাস ফোকাস করুন</span>
              </div>

              {hoveredMonthIdx !== null && comparedSnapshots[hoveredMonthIdx] && (
                <div className="absolute inset-x-0 top-0 z-10 pointer-events-none min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs shadow-md flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="font-bold">
                    {comparedSnapshots[hoveredMonthIdx].label} (
                    {comparedSnapshots[hoveredMonthIdx].monthKey})
                  </div>
                  {comparisonLens === 'cost_vs_bill' && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num">
                      <span>
                        বাজার:{' '}
                        {formatTaka(
                          Math.round(comparedSnapshots[hoveredMonthIdx].calc.totalBazaarCost)
                        )}
                      </span>
                      <span>
                        ফিক্সড বিল:{' '}
                        {formatTaka(
                          Math.round(
                            comparedSnapshots[hoveredMonthIdx].calc.totalFixedExpenses
                          )
                        )}
                      </span>
                      <span className="text-amber-300 font-bold">
                        মোট খরচ:{' '}
                        {formatTaka(
                          Math.round(comparedSnapshots[hoveredMonthIdx].calc.grandTotalCost)
                        )}
                      </span>
                      <span className="text-emerald-300 font-bold">
                        মোট জমা:{' '}
                        {formatTaka(
                          Math.round(comparedSnapshots[hoveredMonthIdx].calc.grandTotalCredit)
                        )}
                      </span>
                    </div>
                  )}
                  {comparisonLens === 'meals_and_rate' && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num">
                      <span>
                        সকাল:{' '}
                        {toBnDigits(
                          formatMealCount(comparedSnapshots[hoveredMonthIdx].calc.grandMorning)
                        )}
                      </span>
                      <span>
                        দুপুর:{' '}
                        {toBnDigits(
                          formatMealCount(comparedSnapshots[hoveredMonthIdx].calc.grandNoon)
                        )}
                      </span>
                      <span>
                        রাত:{' '}
                        {toBnDigits(
                          formatMealCount(comparedSnapshots[hoveredMonthIdx].calc.grandNight)
                        )}
                      </span>
                      <span className="text-teal-300 font-bold">
                        মোট মিল:{' '}
                        {toBnDigits(
                          formatMealCount(comparedSnapshots[hoveredMonthIdx].calc.grandMeals)
                        )}
                      </span>
                      <span className="text-rose-300 font-bold">
                        মিল রেট: ৳
                        {toBnDigits(comparedSnapshots[hoveredMonthIdx].calc.mealRate.toFixed(2))}
                      </span>
                    </div>
                  )}
                  {comparisonLens === 'expense_heads' && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-num">
                      {comparedSnapshots[hoveredMonthIdx].calc.expenseHeadCalcs
                        .filter((h) => h.effectiveTotal > 0)
                        .map((h) => (
                          <span key={h.head.id}>
                            {h.head.name}: {formatTaka(Math.round(h.effectiveTotal))}
                          </span>
                        ))}
                      <span className="text-amber-300 font-bold">
                        মোট:{' '}
                        {formatTaka(
                          Math.round(
                            comparedSnapshots[hoveredMonthIdx].calc.totalFixedExpenses
                          )
                        )}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {!multiChartGeom.hasRealLeftData ? (
            <div className="py-12 px-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2">
              <BarChart3 className="w-8 h-8 text-slate-400 mx-auto" />
              <div className="text-sm sm:text-base font-bold text-slate-800">
                {comparisonLens === 'cost_vs_bill' &&
                  'নির্বাচিত মাসে এখনো কোনো বাজার, বিল বা জমা এন্ট্রি নেই'}
                {comparisonLens === 'meals_and_rate' &&
                  'নির্বাচিত মাসে এখনো কোনো মিল এন্ট্রি নেই'}
                {comparisonLens === 'expense_heads' &&
                  'নির্বাচিত মাসে এখনো কোনো গ্যাস বা ফিক্সড বিল এন্ট্রি নেই'}
              </div>
              <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">
                বাস্তব ডেটা যুক্ত করলেই এখানে অটোমেটিক রিয়েল-টাইম গ্রাফ তৈরি হবে।
              </p>
              {comparisonLens !== 'meals_and_rate' && multiStats.totalMeals > 0 && (
                <button
                  type="button"
                  onClick={() => setComparisonLens('meals_and_rate')}
                  className="mt-1 min-h-[38px] px-4 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold transition"
                >
                  বাস্তব মিলের গ্রাফ দেখুন ({toBnDigits(formatMealCount(multiStats.totalMeals))} মিল)
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <svg
                viewBox={`0 0 ${multiChartGeom.width} ${multiChartGeom.height}`}
                className="w-full min-w-[600px] h-auto select-none"
                role="img"
                aria-label="মাসিক তুলনামূলক গ্রাফ"
                onMouseLeave={() => setHoveredMonthIdx(null)}
              >
                {/* Horizontal Grid Lines + Left Y-Axis Labels */}
                {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                  const y = multiChartGeom.padT + multiChartGeom.plotH * (1 - frac);
                  const val = multiChartGeom.niceMaxLeft * frac;
                  return (
                    <g key={`grid-${frac}`} className="pointer-events-none">
                      <line
                        x1={multiChartGeom.padL}
                        x2={multiChartGeom.width - multiChartGeom.padR}
                        y1={y}
                        y2={y}
                        stroke={frac === 0 ? '#94a3b8' : '#e2e8f0'}
                        strokeDasharray={frac === 0 ? undefined : '4 4'}
                        strokeWidth={1}
                      />
                      <text
                        x={multiChartGeom.padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        fontSize="13"
                        fontWeight="600"
                        fill="#475569"
                        className="font-mono-num"
                      >
                        {comparisonLens === 'meals_and_rate'
                          ? toBnDigits(Math.round(val))
                          : formatCompactMoney(val)}
                      </text>

                      {multiChartGeom.hasRealRateData && (
                        <text
                          x={multiChartGeom.width - multiChartGeom.padR + 8}
                          y={y + 4}
                          textAnchor="start"
                          fontSize="13"
                          fontWeight="600"
                          fill="#dc2626"
                          className="font-mono-num"
                        >
                          ৳{toBnDigits(Math.round(multiChartGeom.niceMaxRight * frac))}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Bars per Month */}
                {comparedSnapshots.map((snap, idx) => {
                  const cx =
                    multiChartGeom.padL + multiChartGeom.slotW * idx + multiChartGeom.slotW / 2;
                  const isFocus = snap.monthKey === focusSnapshot.monthKey;
                  const isHovered = hoveredMonthIdx === idx;
                  const groupMaxW = Math.min(130, multiChartGeom.slotW * 0.72);

                  const baselineY = multiChartGeom.padT + multiChartGeom.plotH;
                  const scaleLeft = (v: number) =>
                    multiChartGeom.niceMaxLeft > 0
                      ? (Math.max(0, v) / multiChartGeom.niceMaxLeft) * multiChartGeom.plotH
                      : 0;

                  return (
                    <g
                      key={snap.monthKey}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredMonthIdx(idx)}
                      onClick={() => {
                        setHoveredMonthIdx(idx);
                        handleFocusMonthClick(snap);
                      }}
                    >
                      {/* Full contiguous hit area (no dead gaps between slots) */}
                      <rect
                        x={multiChartGeom.padL + multiChartGeom.slotW * idx}
                        y={multiChartGeom.padT}
                        width={multiChartGeom.slotW}
                        height={multiChartGeom.plotH + multiChartGeom.padB}
                        fill="transparent"
                      />
                      {/* Subtle Highlight Backdrop on Hover or Focus */}
                      <rect
                        x={multiChartGeom.padL + multiChartGeom.slotW * idx + 4}
                        y={multiChartGeom.padT}
                        width={Math.max(10, multiChartGeom.slotW - 8)}
                        height={multiChartGeom.plotH}
                        rx={8}
                        className="pointer-events-none"
                        fill={
                          isHovered
                            ? 'rgba(15, 118, 110, 0.08)'
                            : isFocus
                            ? 'rgba(15, 23, 42, 0.035)'
                            : 'transparent'
                        }
                      />

                      {comparisonLens === 'cost_vs_bill' && (() => {
                        const series = [
                          { val: snap.calc.totalBazaarCost, color: '#0f766e' },
                          { val: snap.calc.totalFixedExpenses, color: '#d97706' },
                          { val: snap.calc.grandTotalCost, color: '#0f172a' },
                          { val: snap.calc.grandTotalCredit, color: '#059669' },
                        ];
                        const barGap = 5;
                        const barW = Math.max(
                          10,
                          Math.min(28, (groupMaxW - barGap * (series.length - 1)) / series.length)
                        );
                        const totalGroupW =
                          barW * series.length + barGap * (series.length - 1);
                        const startX = cx - totalGroupW / 2;

                        return series.map((s, sIdx) => {
                          const h = scaleLeft(s.val);
                          const x = startX + sIdx * (barW + barGap);
                          const y = baselineY - h;
                          return (
                            <g key={`c-${sIdx}`}>
                              <rect
                                x={x}
                                y={y}
                                width={barW}
                                height={Math.max(h > 0 ? 3 : 0, h)}
                                rx={3}
                                fill={s.color}
                              />
                              {comparedSnapshots.length <= 4 && s.val > 0 && (
                                <text
                                  x={x + barW / 2}
                                  y={Math.max(multiChartGeom.padT + 12, y - 6)}
                                  textAnchor="middle"
                                  fontSize="12"
                                  fontWeight="700"
                                  fill="#1e293b"
                                  className="font-mono-num"
                                >
                                  {formatCompactMoney(s.val)}
                                </text>
                              )}
                            </g>
                          );
                        });
                      })()}

                      {comparisonLens === 'meals_and_rate' && (() => {
                        const barW = Math.min(54, Math.max(20, groupMaxW * 0.48));
                        const x = cx - barW / 2;
                        const hMorning = scaleLeft(snap.calc.grandMorning);
                        const hNoon = scaleLeft(snap.calc.grandNoon);
                        const hNight = scaleLeft(snap.calc.grandNight);
                        const yNight = baselineY - hNight;
                        const yNoon = yNight - hNoon;
                        const yMorning = yNoon - hMorning;

                        return (
                          <g>
                            {hNight > 0 && (
                              <rect
                                x={x}
                                y={yNight}
                                width={barW}
                                height={hNight}
                                fill="#334155"
                              />
                            )}
                            {hNoon > 0 && (
                              <rect
                                x={x}
                                y={yNoon}
                                width={barW}
                                height={hNoon}
                                fill="#0f766e"
                              />
                            )}
                            {hMorning > 0 && (
                              <rect
                                x={x}
                                y={yMorning}
                                width={barW}
                                height={hMorning}
                                rx={3}
                                fill="#0284c7"
                              />
                            )}
                            {snap.calc.grandMeals > 0 && (
                              <text
                                x={cx}
                                y={Math.max(multiChartGeom.padT + 12, yMorning - 7)}
                                textAnchor="middle"
                                fontSize="13"
                                fontWeight="700"
                                fill="#0f172a"
                                className="font-mono-num"
                              >
                                {toBnDigits(formatMealCount(snap.calc.grandMeals))} মিল
                              </text>
                            )}
                          </g>
                        );
                      })()}

                      {comparisonLens === 'expense_heads' && (() => {
                        const barW = Math.min(58, Math.max(22, groupMaxW * 0.52));
                        const x = cx - barW / 2;
                        let currentY = baselineY;
                        const segments = expenseHeadSeries.map((series) => {
                          const match = snap.calc.expenseHeadCalcs.find(
                            (hc) => hc.head.name.trim() === series.name
                          );
                          const val = match ? match.effectiveTotal : 0;
                          const h = scaleLeft(val);
                          currentY -= h;
                          return { name: series.name, val, y: currentY, h, color: series.color };
                        });

                        return (
                          <g>
                            {segments.map((seg) =>
                              seg.h > 0 ? (
                                <rect
                                  key={seg.name}
                                  x={x}
                                  y={seg.y}
                                  width={barW}
                                  height={seg.h}
                                  fill={seg.color}
                                />
                              ) : null
                            )}
                            {snap.calc.totalFixedExpenses > 0 && (
                              <text
                                x={cx}
                                y={Math.max(multiChartGeom.padT + 12, currentY - 7)}
                                textAnchor="middle"
                                fontSize="13"
                                fontWeight="700"
                                fill="#0f172a"
                                className="font-mono-num"
                              >
                                {formatCompactMoney(snap.calc.totalFixedExpenses)}
                              </text>
                            )}
                          </g>
                        );
                      })()}

                      {/* X-axis Month Label */}
                      <text
                        x={cx}
                        y={baselineY + 20}
                        textAnchor="middle"
                        fontSize="13.5"
                        fontWeight={isFocus ? '700' : '600'}
                        fill={isFocus ? '#0f766e' : '#334155'}
                      >
                        {comparedSnapshots.length <= 5 ? snap.label : snap.shortLabel}
                      </text>
                      {isFocus && (
                        <text
                          x={cx}
                          y={baselineY + 37}
                          textAnchor="middle"
                          fontSize="12"
                          fontWeight="700"
                          fill="#0f766e"
                        >
                          ফোকাস
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Meal Rate Polyline Overlay (ONLY rendered when real mealRate > 0) */}
                {multiChartGeom.hasRealRateData && (() => {
                  const pts = comparedSnapshots
                    .map((snap, idx) => {
                      if (snap.calc.mealRate <= 0) return null;
                      const cx =
                        multiChartGeom.padL + multiChartGeom.slotW * idx + multiChartGeom.slotW / 2;
                      const y =
                        multiChartGeom.padT +
                        multiChartGeom.plotH -
                        (snap.calc.mealRate / multiChartGeom.niceMaxRight) * multiChartGeom.plotH;
                      return { x: cx, y, rate: snap.calc.mealRate };
                    })
                    .filter((p): p is { x: number; y: number; rate: number } => Boolean(p));

                  const pathD = pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
                    .join(' ');

                  return (
                    <g className="pointer-events-none">
                      {pts.length > 1 && (
                        <path
                          d={pathD}
                          fill="none"
                          stroke="#dc2626"
                          strokeWidth={2.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                      {pts.map((p, i) => (
                        <g key={`rate-pt-${i}`}>
                          <circle
                            cx={p.x}
                            cy={p.y}
                            r={5.5}
                            fill="#ffffff"
                            stroke="#dc2626"
                            strokeWidth={2.5}
                          />
                          <text
                            x={p.x}
                            y={p.y - 11}
                            textAnchor="middle"
                            fontSize="12.5"
                            fontWeight="700"
                            fill="#dc2626"
                            className="font-mono-num"
                          >
                            ৳{toBnDigits(p.rate.toFixed(1))}
                          </text>
                        </g>
                      ))}
                    </g>
                  );
                })()}
              </svg>
            </div>
          )}
        </div>
      </section>

      {/* ================================================================= */}
      {/* FOCUS MONTH 2-COLUMN SPLIT: EXPENSE DONUT + MEMBER BREAKDOWN      */}
      {/* ================================================================= */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* LEFT: EXPENSE & BILL BREAKDOWN DONUT (All Expenses + Per-Person Share) */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 pb-3 border-b border-slate-100">
            <div>
              <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <PieChartIcon className="w-4 h-4 text-teal-700 shrink-0" />
                <span>খরচ ও বিলের বণ্টন — {focusSnapshot.label}</span>
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                মিল খরচ, খালাদের বেতন, গ্যাস, ইলেকট্রিক, ইন্টারনেটসহ সকল খাত ও জনপ্রতি হিসাব
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit shrink-0">
              <button
                type="button"
                onClick={() => setDonutValueMode('total')}
                className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  donutValueMode === 'total'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                মোট খরচ
              </button>
              <button
                type="button"
                onClick={() => setDonutValueMode('per_person')}
                className={`min-h-[30px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition cursor-pointer ${
                  donutValueMode === 'per_person'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                জনপ্রতি (পার পার্সন)
              </button>
            </div>
          </div>

          {focusDonutSlices.total <= 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-8 text-center space-y-3">
              <Receipt className="w-8 h-8 text-slate-300" />
              <div>
                <div className="text-sm font-semibold text-slate-700">
                  এই মাসে এখনো কোনো বাজার বা বিল এন্ট্রি নেই
                </div>
                <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                  “বাজার ও জমা” বা “খরচের খাত” অংশে টাকার পরিমাণ বসালেই এখানে মোট ও জনপ্রতি বণ্টন চার্ট দেখা যাবে।
                </p>
              </div>
              {focusDonutSlices.zeroItems.length > 0 && (
                <div className="w-full pt-3 border-t border-slate-100 flex flex-wrap items-center justify-center gap-1.5">
                  {focusDonutSlices.zeroItems.map((item) => (
                    <span
                      key={item.key}
                      className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 bg-slate-50 border border-slate-200 px-2 py-1 rounded-lg"
                    >
                      <span
                        className="w-2 h-2 rounded-xs shrink-0 opacity-60"
                        style={{ backgroundColor: item.color }}
                      />
                      {item.label}: ৳০
                    </span>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-[196px_1fr] gap-5 items-center flex-1">
                {/* SVG Donut Chart */}
                <div className="relative flex items-center justify-center mx-auto">
                  <svg
                    viewBox="0 0 180 180"
                    className="w-48 h-48 -rotate-90"
                    onMouseLeave={() => setHoveredDonutKey(null)}
                  >
                    <circle
                      cx="90"
                      cy="90"
                      r="64"
                      fill="none"
                      stroke="#f1f5f9"
                      strokeWidth="26"
                      className="pointer-events-none"
                    />
                    {focusDonutSlices.slices.map((slice) => {
                      const circumference = 2 * Math.PI * 64;
                      const dashLen = (slice.pct / 100) * circumference;
                      const dashOffset = -((slice.startPct / 100) * circumference);
                      const activeKey = hoveredDonutKey || lockedDonutKey;
                      const isActiveSlice = activeKey === slice.key;
                      const isDimmed = Boolean(activeKey && activeKey !== slice.key);

                      return (
                        <g key={slice.key}>
                          <circle
                            cx="90"
                            cy="90"
                            r="64"
                            fill="none"
                            stroke={slice.color}
                            strokeOpacity={isDimmed ? 0.35 : 1}
                            strokeWidth={isActiveSlice ? 30 : 25}
                            strokeDasharray={`${dashLen} ${circumference}`}
                            strokeDashoffset={dashOffset}
                            className="pointer-events-none transition-[stroke-opacity,stroke-width] duration-150"
                          />
                          {/* Constant-width invisible hit arc prevents edge hover flicker */}
                          <circle
                            cx="90"
                            cy="90"
                            r="64"
                            fill="none"
                            stroke="transparent"
                            strokeWidth={34}
                            strokeDasharray={`${dashLen} ${circumference}`}
                            strokeDashoffset={dashOffset}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredDonutKey(slice.key)}
                            onClick={() =>
                              setLockedDonutKey((prev) => (prev === slice.key ? null : slice.key))
                            }
                          />
                        </g>
                      );
                    })}
                  </svg>

                  {/* Donut Center Value */}
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                    {(() => {
                      const activeKey = hoveredDonutKey || lockedDonutKey;
                      const activeSlice = focusDonutSlices.slices.find((s) => s.key === activeKey);
                      if (activeSlice) {
                        return (
                          <>
                            <div className="text-[11px] font-bold text-slate-600 truncate max-w-[106px]">
                              {activeSlice.label}
                            </div>
                            <div className="text-base font-extrabold text-slate-950 font-bn-num leading-tight mt-0.5">
                              {donutValueMode === 'per_person'
                                ? `${formatTaka(Math.round(activeSlice.perPerson))}/জন`
                                : formatTaka(Math.round(activeSlice.amount))}
                            </div>
                            <div className="text-[11px] font-semibold text-slate-600 font-bn-num">
                              {donutValueMode === 'per_person'
                                ? `মোট ${formatTaka(Math.round(activeSlice.amount))}`
                                : `${formatTaka(Math.round(activeSlice.perPerson))}/জন`}
                            </div>
                            <div className="text-[11px] font-bold text-teal-700 font-bn-num">
                              {toBnDigits(activeSlice.pct.toFixed(1))}%
                            </div>
                          </>
                        );
                      }
                      return (
                        <>
                          <div className="text-[11px] font-semibold text-slate-600">
                            {donutValueMode === 'per_person' ? 'জনপ্রতি গড়' : 'মোট খরচ'}
                          </div>
                          <div className="text-base font-extrabold text-slate-950 font-bn-num leading-tight mt-0.5">
                            {donutValueMode === 'per_person'
                              ? formatTaka(Math.round(focusDonutSlices.totalPerPerson))
                              : formatTaka(Math.round(focusDonutSlices.total))}
                          </div>
                          <div className="text-[11px] font-semibold text-teal-700 font-bn-num mt-0.5">
                            {donutValueMode === 'per_person'
                              ? `মোট ${formatTaka(Math.round(focusDonutSlices.total))}`
                              : `গড় ${formatTaka(Math.round(focusDonutSlices.totalPerPerson))}/জন`}
                          </div>
                          <div className="text-[10px] text-slate-500 font-bn-num">
                            {toBnDigits(focusDonutSlices.slices.length)} সক্রিয় খাত
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Ranked All-Expenses Breakdown List (Positive + Zero/Pending) */}
                <div
                  className="space-y-2 max-h-[280px] overflow-y-auto pr-1"
                  onMouseLeave={() => setHoveredDonutKey(null)}
                >
                  {focusDonutSlices.slices.map((slice) => {
                    const activeKey = hoveredDonutKey || lockedDonutKey;
                    const isActiveSlice = activeKey === slice.key;
                    return (
                      <div
                        key={slice.key}
                        onMouseEnter={() => setHoveredDonutKey(slice.key)}
                        onClick={() =>
                          setLockedDonutKey((prev) => (prev === slice.key ? null : slice.key))
                        }
                        className={`p-2 rounded-xl border transition cursor-pointer ${
                          isActiveSlice
                            ? 'bg-teal-50/70 border-teal-200'
                            : 'border-transparent hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <span className="inline-flex items-center gap-2 font-bold text-slate-900 max-w-full">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: slice.color }}
                              />
                              <span className="truncate">{slice.label}</span>
                            </span>
                            <div className="text-[10.5px] text-slate-500 pl-4.5 truncate">
                              {slice.subNote}
                            </div>
                          </div>
                          <div className="text-right shrink-0 font-bn-num leading-tight">
                            {donutValueMode === 'per_person' ? (
                              <>
                                <div className="font-extrabold text-teal-800 whitespace-nowrap">
                                  {formatTaka(Math.round(slice.perPerson))}/জন{' '}
                                  <span className="text-[10.5px] text-slate-500 font-semibold">
                                    ({toBnDigits(slice.pct.toFixed(1))}%)
                                  </span>
                                </div>
                                <div className="text-[10.5px] text-slate-600 font-semibold">
                                  মোট {formatTaka(Math.round(slice.amount))}
                                </div>
                              </>
                            ) : (
                              <>
                                <div className="font-extrabold text-slate-950 whitespace-nowrap">
                                  {formatTaka(Math.round(slice.amount))}{' '}
                                  <span className="text-[10.5px] text-slate-500 font-semibold">
                                    ({toBnDigits(slice.pct.toFixed(1))}%)
                                  </span>
                                </div>
                                <div className="text-[10.5px] text-teal-700 font-bold">
                                  {formatTaka(Math.round(slice.perPerson))}/জন
                                </div>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="mt-1.5 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-150"
                            style={{
                              width: `${Math.max(2, slice.pct)}%`,
                              backgroundColor: slice.color,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}

                  {focusDonutSlices.zeroItems.length > 0 && (
                    <div className="pt-2 mt-1 border-t border-dashed border-slate-200 space-y-1">
                      {focusDonutSlices.zeroItems.map((item) => (
                        <div
                          key={item.key}
                          className="px-2 py-1 rounded-lg flex items-center justify-between gap-2 text-[11px] text-slate-500 bg-slate-50/70"
                        >
                          <span className="inline-flex items-center gap-2 truncate">
                            <span
                              className="w-2 h-2 rounded-xs shrink-0 opacity-50"
                              style={{ backgroundColor: item.color }}
                            />
                            <span className="truncate">{item.label}</span>
                          </span>
                          <span className="font-bn-num whitespace-nowrap shrink-0">
                            ৳০ · এন্ট্রি বাকি
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Bottom Per-Person Cost Summary Strip */}
              <div className="grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 text-center">
                <div className="p-2 rounded-xl bg-teal-50/70 border border-teal-100">
                  <div className="text-[10.5px] font-semibold text-teal-800">মিল খরচ / জন</div>
                  <div className="text-sm font-extrabold font-bn-num text-teal-950 mt-0.5">
                    {formatTaka(Math.round(focusDonutSlices.bazaarPerPerson))}
                  </div>
                  <div className="text-[10px] text-teal-700 font-bn-num">
                    {focusDonutSlices.mealRate > 0
                      ? `রেট ৳${toBnDigits(focusDonutSlices.mealRate.toFixed(1))}`
                      : 'মিল রেট বাকি'}
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-indigo-50/70 border border-indigo-100">
                  <div className="text-[10.5px] font-semibold text-indigo-800">ফিক্সড বিল / জন</div>
                  <div className="text-sm font-extrabold font-bn-num text-indigo-950 mt-0.5">
                    {formatTaka(Math.round(focusDonutSlices.fixedPerPerson))}
                  </div>
                  <div className="text-[10px] text-indigo-700">খালা, গ্যাস, বিল</div>
                </div>
                <div className="p-2 rounded-xl bg-slate-100/90 border border-slate-200">
                  <div className="text-[10.5px] font-semibold text-slate-700">মোট গড় / জন</div>
                  <div className="text-sm font-extrabold font-bn-num text-slate-950 mt-0.5">
                    {formatTaka(Math.round(focusDonutSlices.totalPerPerson))}
                  </div>
                  <div className="text-[10px] text-slate-600">মিল + ফিক্সড</div>
                </div>
              </div>
            </>
          )}
        </section>

        {/* RIGHT: MEMBER RANKING & MEAL SLOT SHARE */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-teal-700 shrink-0" />
                <span>সদস্যভিত্তিক বিশ্লেষণ — {focusSnapshot.label}</span>
              </h4>
              <p className="text-xs text-slate-500 mt-0.5">
                মিল, মোট বিল ও পাওনা-দেনার তুলনামূলক চিত্র
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit shrink-0">
              <button
                type="button"
                onClick={() => {
                  setUserPickedMemberLens(true);
                  setMemberChartLens('total_bill');
                }}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                  memberChartLens === 'total_bill'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                মোট বিল
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserPickedMemberLens(true);
                  setMemberChartLens('meals');
                }}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                  memberChartLens === 'meals'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                মিল
              </button>
              <button
                type="button"
                onClick={() => {
                  setUserPickedMemberLens(true);
                  setMemberChartLens('balance');
                }}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                  memberChartLens === 'balance'
                    ? 'bg-white text-teal-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                পাওনা/দেনা
              </button>
            </div>
          </div>

          {/* Morning / Noon / Night Meal Composition Strip */}
          {focusSnapshot.calc.grandMeals > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-600 font-mono-num">
                <span>
                  সকাল {toBnDigits(formatMealCount(focusSnapshot.calc.grandMorning))} (
                  {toBnDigits(
                    Math.round(
                      (focusSnapshot.calc.grandMorning / focusSnapshot.calc.grandMeals) *
                        100
                    )
                  )}
                  %)
                </span>
                <span>
                  দুপুর {toBnDigits(formatMealCount(focusSnapshot.calc.grandNoon))} (
                  {toBnDigits(
                    Math.round(
                      (focusSnapshot.calc.grandNoon / focusSnapshot.calc.grandMeals) * 100
                    )
                  )}
                  %)
                </span>
                <span>
                  রাত {toBnDigits(formatMealCount(focusSnapshot.calc.grandNight))} (
                  {toBnDigits(
                    Math.round(
                      (focusSnapshot.calc.grandNight / focusSnapshot.calc.grandMeals) * 100
                    )
                  )}
                  %)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100">
                <div
                  style={{
                    width: `${
                      (focusSnapshot.calc.grandMorning / focusSnapshot.calc.grandMeals) *
                      100
                    }%`,
                    backgroundColor: '#0284c7',
                  }}
                />
                <div
                  style={{
                    width: `${
                      (focusSnapshot.calc.grandNoon / focusSnapshot.calc.grandMeals) * 100
                    }%`,
                    backgroundColor: '#0f766e',
                  }}
                />
                <div
                  style={{
                    width: `${
                      (focusSnapshot.calc.grandNight / focusSnapshot.calc.grandMeals) * 100
                    }%`,
                    backgroundColor: '#334155',
                  }}
                />
              </div>
            </div>
          )}

          {/* Member Horizontal Bar Visualization */}
          <div className="space-y-2.5 flex-1">
            {memberChartRows.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                কোনো সক্রিয় সদস্য পাওয়া যায়নি।
              </div>
            ) : memberChartLens === 'balance' ? (
              (() => {
                const rawMaxBal = Math.max(
                  0,
                  ...memberChartRows.map((r) => Math.abs(Math.round(r.balance)))
                );
                if (rawMaxBal <= 0) {
                  return (
                    <div className="py-10 px-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-xs sm:text-sm text-slate-600">
                      এই মাসে এখনো কোনো পাওনা বা দেনা তৈরি হয়নি। বাজার, বিল বা জমা যুক্ত করলেই এখানে সদস্যভিত্তিক ব্যালেন্স গ্রাফ দেখাবে।
                    </div>
                  );
                }
                const maxAbsBal = rawMaxBal;
                return memberChartRows.map((row) => {
                  const rounded = Math.round(row.balance);
                  const pct = (Math.abs(row.balance) / maxAbsBal) * 100;
                  const isPos = rounded > 0;
                  const isNeg = rounded < 0;

                  return (
                    <div
                      key={row.member.id}
                      className="grid grid-cols-[112px_1fr_92px] items-center gap-2.5 text-xs"
                    >
                      <span className="font-semibold text-slate-800 truncate">
                        {compactLabel(row.member.name)}
                      </span>
                      <div className="relative h-5 flex items-center">
                        <div className="w-1/2 h-full flex justify-end items-center pr-0.5 border-r border-slate-300">
                          {isNeg && (
                            <div
                              className="h-3 rounded-l-sm bg-rose-600"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          )}
                        </div>
                        <div className="w-1/2 h-full flex justify-start items-center pl-0.5">
                          {isPos && (
                            <div
                              className="h-3 rounded-r-sm bg-emerald-600"
                              style={{ width: `${Math.max(4, pct)}%` }}
                            />
                          )}
                        </div>
                      </div>
                      <span
                        className={`text-right font-mono-num font-bold whitespace-nowrap ${
                          isPos
                            ? 'text-emerald-700'
                            : isNeg
                            ? 'text-rose-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {isPos
                          ? `পাবে +${formatTaka(rounded)}`
                          : isNeg
                          ? `দিবে -${formatTaka(Math.abs(rounded))}`
                          : '৳০'}
                      </span>
                    </div>
                  );
                });
              })()
            ) : (
              (() => {
                const rawMaxVal = Math.max(
                  0,
                  ...memberChartRows.map((r) =>
                    memberChartLens === 'meals' ? r.totalMeals : r.totalPayable
                  )
                );
                if (rawMaxVal <= 0) {
                  return (
                    <div className="py-10 px-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-2 text-xs sm:text-sm text-slate-600">
                      <div>
                        {memberChartLens === 'meals'
                          ? 'এই মাসে এখনো কোনো সদস্যের মিল এন্ট্রি নেই।'
                          : 'এই মাসে এখনো কোনো বাজার বা বিল খরচ যুক্ত হয়নি।'}
                      </div>
                      {memberChartLens === 'total_bill' && focusSnapshot.calc.grandMeals > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserPickedMemberLens(true);
                            setMemberChartLens('meals');
                          }}
                          className="min-h-[34px] px-3.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold transition"
                        >
                          সদস্যদের মিল গ্রাফ দেখুন
                        </button>
                      )}
                    </div>
                  );
                }
                const maxVal = rawMaxVal;
                return memberChartRows.map((row) => {
                  if (memberChartLens === 'meals') {
                    const pct = (row.totalMeals / maxVal) * 100;
                    const mW =
                      row.totalMeals > 0 ? (row.totalMorning / row.totalMeals) * pct : 0;
                    const nW =
                      row.totalMeals > 0 ? (row.totalNoon / row.totalMeals) * pct : 0;
                    const niW =
                      row.totalMeals > 0 ? (row.totalNight / row.totalMeals) * pct : 0;

                    return (
                      <div
                        key={row.member.id}
                        className="grid grid-cols-[112px_1fr_70px] items-center gap-2.5 text-xs"
                      >
                        <span className="font-semibold text-slate-800 truncate">
                          {compactLabel(row.member.name)}
                        </span>
                        <div className="h-3.5 bg-slate-100 rounded-full overflow-hidden flex">
                          <div style={{ width: `${mW}%`, backgroundColor: '#0284c7' }} />
                          <div style={{ width: `${nW}%`, backgroundColor: '#0f766e' }} />
                          <div style={{ width: `${niW}%`, backgroundColor: '#334155' }} />
                        </div>
                        <span className="text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                          {toBnDigits(formatMealCount(row.totalMeals))} মিল
                        </span>
                      </div>
                    );
                  }

                  // total_bill: stacked Meal Cost (teal) + Fixed Bill (amber)
                  const mealPct = (row.mealCost / maxVal) * 100;
                  const fixedPct = (row.totalFixedCost / maxVal) * 100;
                  return (
                    <div
                      key={row.member.id}
                      className="grid grid-cols-[112px_1fr_80px] items-center gap-2.5 text-xs"
                    >
                      <span className="font-semibold text-slate-800 truncate">
                        {compactLabel(row.member.name)}
                      </span>
                      <div
                        className="h-3.5 bg-slate-100 rounded-full overflow-hidden flex"
                        title={`মিল খরচ: ${formatTaka(
                          Math.round(row.mealCost)
                        )} | ফিক্সড বিল: ${formatTaka(Math.round(row.totalFixedCost))}`}
                      >
                        <div
                          style={{ width: `${mealPct}%`, backgroundColor: '#0f766e' }}
                        />
                        <div
                          style={{ width: `${fixedPct}%`, backgroundColor: '#d97706' }}
                        />
                      </div>
                      <span className="text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                        {formatTaka(Math.round(row.totalPayable))}
                      </span>
                    </div>
                  );
                });
              })()
            )}
          </div>

          {memberChartLens === 'total_bill' && (
            <div className="flex items-center gap-4 pt-2 border-t border-slate-100 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#0f766e]" />
                মিল খরচ
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-[#d97706]" />
                গ্যাস ও ফিক্সড বিল
              </span>
            </div>
          )}
        </section>
      </div>

      {/* ================================================================= */}
      {/* CHART 4: DAILY MEAL & BAZAAR TREND LINE / AREA CHART              */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h4 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-teal-700 shrink-0" />
              <span>দৈনিক মিল ও বাজার খরচ প্রবাহ — {focusSnapshot.label}</span>
            </h4>
            <p className="text-xs text-slate-500 mt-0.5 font-mono-num">
              সক্রিয় দিন: {toBnDigits(dailyTimelineData.points.length)} দিন · দৈনিক গড় মিল:{' '}
              {toBnDigits(dailyTimelineData.avgDailyMeals.toFixed(1))} · সর্বোচ্চ মিল:{' '}
              {toBnDigits(formatMealCount(dailyTimelineData.peakMealDay.totalMeals))} (
              {dailyTimelineData.peakMealDay.dayLabel} তারিখ)
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit shrink-0">
            <button
              type="button"
              onClick={() => setDailyChartMode('both')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                dailyChartMode === 'both'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              মিল + বাজার
            </button>
            <button
              type="button"
              onClick={() => setDailyChartMode('meals')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                dailyChartMode === 'meals'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              শুধু মিল
            </button>
            <button
              type="button"
              onClick={() => setDailyChartMode('bazaar')}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                dailyChartMode === 'bazaar'
                  ? 'bg-white text-teal-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              শুধু বাজার
            </button>
          </div>
        </div>

        {dailyTimelineData.points.length === 0 ? (
          <div className="py-12 text-center space-y-1.5">
            <Utensils className="w-8 h-8 text-slate-300 mx-auto" />
            <div className="text-sm font-semibold text-slate-700">
              {focusSnapshot.label} মাসে এখনো কোনো দৈনিক মিল বা বাজার এন্ট্রি নেই
            </div>
            <p className="text-xs text-slate-500">
              দৈনিক মিল অথবা বাজার এন্ট্রি দিলে এখানে প্রতিদিনের রেখা ও বার গ্রাফ তৈরি হবে।
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {/* Fixed-height zero-shift hover inspection bar */}
            <div className="relative min-h-[38px]">
              <div
                aria-hidden={hoveredDailyIdx !== null}
                className={`min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200/80 text-slate-500 text-xs flex items-center ${
                  hoveredDailyIdx !== null ? 'invisible' : 'visible'
                }`}
              >
                যেকোনো তারিখের ওপর মাউস রাখলে ওই দিনের মিল ও বাজারের হিসাব দেখাবে
              </div>

              {hoveredDailyIdx !== null && dailyTimelineData.points[hoveredDailyIdx] && (
                <div className="absolute inset-x-0 top-0 z-10 pointer-events-none min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs shadow-md flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <span className="font-bold">
                    {dailyTimelineData.points[hoveredDailyIdx].fullDateBn}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num">
                    <span>
                      সকাল:{' '}
                      {toBnDigits(
                        formatMealCount(dailyTimelineData.points[hoveredDailyIdx].morning)
                      )}
                    </span>
                    <span>
                      দুপুর:{' '}
                      {toBnDigits(
                        formatMealCount(dailyTimelineData.points[hoveredDailyIdx].noon)
                      )}
                    </span>
                    <span>
                      রাত:{' '}
                      {toBnDigits(
                        formatMealCount(dailyTimelineData.points[hoveredDailyIdx].night)
                      )}
                    </span>
                    <span className="text-teal-300 font-bold">
                      মোট মিল:{' '}
                      {toBnDigits(
                        formatMealCount(
                          dailyTimelineData.points[hoveredDailyIdx].totalMeals
                        )
                      )}
                    </span>
                    <span className="text-amber-300 font-bold">
                      বাজার:{' '}
                      {formatTaka(
                        Math.round(dailyTimelineData.points[hoveredDailyIdx].bazaarCost)
                      )}
                    </span>
                  </div>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              {(() => {
                const pts = dailyTimelineData.points;
                const hasRealMeals = pts.some((p) => p.totalMeals > 0);
                const hasRealBazaar = pts.some((p) => p.bazaarCost > 0);
                const showMealsSeries = dailyChartMode !== 'bazaar' && hasRealMeals;
                const showBazaarSeries = dailyChartMode !== 'meals' && hasRealBazaar;

                if (!showMealsSeries && !showBazaarSeries) {
                  return (
                    <div className="py-10 px-4 rounded-xl bg-slate-50 border border-dashed border-slate-300 text-center text-sm text-slate-600">
                      {dailyChartMode === 'bazaar'
                        ? 'এই মাসে এখনো কোনো দৈনিক বাজার এন্ট্রি নেই।'
                        : 'এই মাসে এখনো কোনো দৈনিক মিল এন্ট্রি নেই।'}
                    </div>
                  );
                }

                const w = Math.max(760, pts.length * 46);
                const h = 270;
                const padL = showMealsSeries ? 56 : 24;
                const padR = showBazaarSeries ? 66 : 24;
                const padT = 28;
                const padB = 38;
                const plotW = w - padL - padR;
                const plotH = h - padT - padB;
                const maxM = hasRealMeals
                  ? Math.max(1, Math.ceil(dailyTimelineData.maxDailyMeals * 1.18))
                  : 1;
                const maxB = hasRealBazaar
                  ? Math.max(1, Math.ceil(dailyTimelineData.maxDailyBazaar * 1.18))
                  : 1;
                const stepX = pts.length > 1 ? plotW / (pts.length - 1) : plotW / 2;

                const coords = pts.map((p, i) => {
                  const x = pts.length === 1 ? padL + plotW / 2 : padL + i * stepX;
                  const yMeal = padT + plotH - (p.totalMeals / maxM) * plotH;
                  const hBaz = (p.bazaarCost / maxB) * plotH;
                  const yBaz = padT + plotH - hBaz;
                  return { ...p, x, yMeal, hBaz, yBaz };
                });

                const lineD = coords
                  .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.yMeal}`)
                  .join(' ');
                const areaD =
                  coords.length > 1
                    ? `${lineD} L ${coords[coords.length - 1].x} ${padT + plotH} L ${
                        coords[0].x
                      } ${padT + plotH} Z`
                    : '';

                return (
                  <svg
                    viewBox={`0 0 ${w} ${h}`}
                    className="w-full min-w-[600px] h-auto select-none"
                    role="img"
                    aria-label="দৈনিক মিল ও বাজার গ্রাফ"
                    onMouseLeave={() => setHoveredDailyIdx(null)}
                  >
                    <defs>
                      <linearGradient id="dailyMealAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#0f766e" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="#0f766e" stopOpacity="0.01" />
                      </linearGradient>
                    </defs>

                    {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
                      const y = padT + plotH * (1 - frac);
                      return (
                        <g key={`d-grid-${frac}`}>
                          <line
                            x1={padL}
                            x2={w - padR}
                            y1={y}
                            y2={y}
                            stroke={frac === 0 ? '#94a3b8' : '#e2e8f0'}
                            strokeDasharray={frac === 0 ? undefined : '4 4'}
                          />
                          {showMealsSeries && (
                            <text
                              x={padL - 8}
                              y={y + 4}
                              textAnchor="end"
                              fontSize="12.5"
                              fontWeight="600"
                              fill="#0f766e"
                              className="font-mono-num"
                            >
                              {toBnDigits(Math.round(maxM * frac))}
                            </text>
                          )}
                          {showBazaarSeries && (
                            <text
                              x={w - padR + 8}
                              y={y + 4}
                              textAnchor="start"
                              fontSize="12.5"
                              fontWeight="600"
                              fill="#b45309"
                              className="font-mono-num"
                            >
                              {formatCompactMoney(maxB * frac)}
                            </text>
                          )}
                        </g>
                      );
                    })}

                    {/* Daily Bazaar Bars (only when real bazaar data > 0) */}
                    {showBazaarSeries &&
                      coords.map((c, idx) => {
                        const bw = Math.min(22, Math.max(8, stepX * 0.42));
                        return (
                          <g key={`baz-bar-${idx}`}>
                            <rect
                              x={c.x - bw / 2}
                              y={c.yBaz}
                              width={bw}
                              height={Math.max(c.bazaarCost > 0 ? 3 : 0, c.hBaz)}
                              rx={3}
                              fill={
                                hoveredDailyIdx === idx
                                  ? '#d97706'
                                  : 'rgba(217, 119, 6, 0.55)'
                              }
                            />
                            {c.bazaarCost > 0 && pts.length <= 15 && (
                              <text
                                x={c.x}
                                y={Math.max(padT + 12, c.yBaz - 5)}
                                textAnchor="middle"
                                fontSize="11.5"
                                fontWeight="700"
                                fill="#92400e"
                                className="font-mono-num"
                              >
                                {formatCompactMoney(c.bazaarCost)}
                              </text>
                            )}
                          </g>
                        );
                      })}

                    {/* Daily Meal Area + Line */}
                    {showMealsSeries && (
                      <>
                        {areaD && <path d={areaD} fill="url(#dailyMealAreaGrad)" />}
                        {coords.length > 1 && (
                          <path
                            d={lineD}
                            fill="none"
                            stroke="#0f766e"
                            strokeWidth={2.75}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                      </>
                    )}

                    {/* Data Nodes + Contiguous Hover/Click Zones + X Labels */}
                    {coords.map((c, idx) => {
                      const isHover = hoveredDailyIdx === idx;
                      const hitW = pts.length === 1 ? Math.min(120, plotW) : stepX;
                      return (
                        <g
                          key={`d-pt-${idx}`}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredDailyIdx(idx)}
                          onClick={() => setHoveredDailyIdx(idx)}
                        >
                          <rect
                            x={c.x - hitW / 2}
                            y={padT}
                            width={hitW}
                            height={plotH + padB}
                            fill="transparent"
                          />
                          {isHover && (
                            <line
                              x1={c.x}
                              className="pointer-events-none"
                              x2={c.x}
                              y1={padT}
                              y2={padT + plotH}
                              stroke="#94a3b8"
                              strokeDasharray="3 3"
                            />
                          )}
                          {showMealsSeries && (
                            <>
                              <circle
                                cx={c.x}
                                cy={c.yMeal}
                                r={isHover ? 6 : 4.5}
                                fill={isHover ? '#0f766e' : '#ffffff'}
                                stroke="#0f766e"
                                strokeWidth={2.5}
                              />
                              {pts.length <= 15 && c.totalMeals > 0 && (
                                <text
                                  x={c.x}
                                  y={Math.max(padT + 11, c.yMeal - 9)}
                                  textAnchor="middle"
                                  fontSize="12"
                                  fontWeight="700"
                                  fill="#0f766e"
                                  className="font-mono-num"
                                >
                                  {toBnDigits(formatMealCount(c.totalMeals))}
                                </text>
                              )}
                            </>
                          )}
                          <text
                            x={c.x}
                            y={padT + plotH + 22}
                            textAnchor="middle"
                            fontSize="12.5"
                            fontWeight={isHover ? '700' : '600'}
                            fill={isHover ? '#0f172a' : '#475569'}
                            className="font-mono-num"
                          >
                            {c.dayLabel}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                );
              })()}
            </div>
          </div>
        )}
      </section>

      {/* ================================================================= */}
      {/* CHART 5: MULTI-MONTH MEMBER & BILL COMPARISON MATRIX              */}
      {/* ================================================================= */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h4 className="text-base font-bold text-slate-900">
              মাস অনুযায়ী তুলনামূলক ডাটা টেবিল ও বর্ডার এনালাইসিস
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              কোনো নির্দিষ্ট বর্ডার নির্বাচন করে বা সব মাসের সম্মিলিত মিল, বাজার, ফিক্সড বিল ও মিল রেট পাশাপাশি দেখুন
            </p>
          </div>

          <select
            value={selectedMemberId}
            onChange={(e) => setSelectedMemberId(e.target.value)}
            aria-label="বর্ডার ফিল্টার"
            className="min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          >
            <option value="ALL">সকল মেসের সার্বিক হিসাব</option>
            {allMemberChoices.map((m) => (
              <option key={m.id} value={m.id}>
                বর্ডার: {m.name}
              </option>
            ))}
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm text-left">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                <th className="py-3 px-4">মাস</th>
                <th className="py-3 px-3 text-right">মোট মিল</th>
                <th className="py-3 px-3 text-right">মিল রেট</th>
                <th className="py-3 px-3 text-right">
                  {selectedMemberId === 'ALL' ? 'বাজার খরচ' : 'মিল খরচ'}
                </th>
                <th className="py-3 px-3 text-right">গ্যাস ও ফিক্সড বিল</th>
                <th className="py-3 px-3 text-right">সর্বমোট বিল/খরচ</th>
                <th className="py-3 px-3 text-right">মোট জমা</th>
                <th className="py-3 px-4 text-right">ব্যালেন্স</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {comparedSnapshots.map((snap) => {
                const isFocus = snap.monthKey === focusSnapshot.monthKey;
                if (selectedMemberId === 'ALL') {
                  const netRounded = Math.round(snap.calc.messNetBalance);
                  return (
                    <tr
                      key={`tbl-${snap.monthKey}`}
                      onClick={() => handleFocusMonthClick(snap)}
                      className={`cursor-pointer transition-colors ${
                        isFocus ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                        {snap.label}{' '}
                        <span className="text-xs font-normal text-slate-500">
                          · {snap.isActive ? 'চলতি' : 'আর্কাইভ'}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num font-semibold text-slate-900">
                        {toBnDigits(formatMealCount(snap.calc.grandMeals))}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num font-bold text-teal-800">
                        ৳{toBnDigits(snap.calc.mealRate.toFixed(2))}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-700">
                        {formatTaka(Math.round(snap.calc.totalBazaarCost))}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-amber-800">
                        {formatTaka(Math.round(snap.calc.totalFixedExpenses))}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num font-bold text-slate-900">
                        {formatTaka(Math.round(snap.calc.grandTotalCost))}
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num text-slate-700">
                        {formatTaka(Math.round(snap.calc.grandTotalCredit))}
                      </td>
                      <td
                        className={`py-3 px-4 text-right font-mono-num font-bold ${
                          netRounded > 0
                            ? 'text-emerald-700'
                            : netRounded < 0
                            ? 'text-rose-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {netRounded > 0 ? `+${formatTaka(netRounded)}` : formatTaka(netRounded)}
                      </td>
                    </tr>
                  );
                }

                // Individual Member View across months
                const mRow = snap.calc.rows.find((r) => r.member.id === selectedMemberId);
                if (!mRow) {
                  return (
                    <tr key={`tbl-m-${snap.monthKey}`} className="text-slate-400">
                      <td className="py-3 px-4 font-medium">{snap.label}</td>
                      <td colSpan={7} className="py-3 px-4 text-center">
                        এই মাসে সদস্যের কোনো ডাটা নেই
                      </td>
                    </tr>
                  );
                }
                const balRound = Math.round(mRow.balance);
                return (
                  <tr
                    key={`tbl-m-${snap.monthKey}`}
                    onClick={() => handleFocusMonthClick(snap)}
                    className={`cursor-pointer transition-colors ${
                      isFocus ? 'bg-teal-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {snap.label}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num font-semibold text-slate-900">
                      {toBnDigits(formatMealCount(mRow.totalMeals))}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num font-bold text-teal-800">
                      ৳{toBnDigits(snap.calc.mealRate.toFixed(2))}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-700">
                      {formatTaka(Math.round(mRow.mealCost))}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-amber-800">
                      {formatTaka(Math.round(mRow.totalFixedCost))}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num font-bold text-slate-900">
                      {formatTaka(Math.round(mRow.totalPayable))}
                    </td>
                    <td className="py-3 px-3 text-right font-mono-num text-slate-700">
                      {formatTaka(Math.round(mRow.totalCredit))}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono-num font-bold ${
                        balRound > 0
                          ? 'text-emerald-700'
                          : balRound < 0
                          ? 'text-rose-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {balRound > 0
                        ? `পাবে +${formatTaka(balRound)}`
                        : balRound < 0
                        ? `দিবে -${formatTaka(Math.abs(balRound))}`
                        : 'পরিশোধিত'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
