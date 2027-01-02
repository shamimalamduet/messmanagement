import React, { useMemo } from 'react';
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  CalendarDays,
  ClipboardEdit,
  Coins,
  Home,
  Scale,
  Settings,
  ShoppingBasket,
  UserCheck,
} from 'lucide-react';
import {
  ActiveTab,
  AppSettings,
  FundTransaction,
  HouseRentPayment,
  MealLeave,
  Member,
  MonthData,
  MonthlyArchive,
} from '../types';
import {
  calculateClosedMonthsFundSummary,
  calculateMonthlySummary,
  isClosedMonthArchive,
  isPendingApproval,
  round2,
} from '../utils/calculations';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatMealCount,
  formatTaka,
  getDhakaDateString,
  shiftDateString,
  toBnDigits,
} from '../utils/dateAndFormat';
import { getBazaarDutyMember } from '../utils/rosterAndMedia';
import { MemberAvatar } from './MemberAvatar';

interface DashboardTabProps {
  members: Member[];
  activeMonth: MonthData;
  archives: Record<string, MonthlyArchive>;
  fundTransactions: FundTransaction[];
  houseRentPayments: HouseRentPayment[];
  mealLeaves: MealLeave[];
  settings: AppSettings;
  onNavigateTab: (tab: ActiveTab) => void;
}

const isHouseRentHead = (head: { id: string; name: string }) => {
  const name = head.name.trim();
  return head.id === 'exp_rent' || name.includes('বাসা') || name.includes('ভাড়া') || name.includes('ভাড়া');
};

function formatSignedTaka(amount: number): string {
  const rounded = Math.round(amount);
  if (rounded > 0) return `+${formatTaka(rounded)}`;
  if (rounded < 0) return `-${formatTaka(Math.abs(rounded))}`;
  return '৳০';
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  members,
  activeMonth,
  archives,
  fundTransactions,
  houseRentPayments,
  mealLeaves,
  settings,
  onNavigateTab,
}) => {
  const showMemberPhotos = settings.showMemberPhotos !== false;
  const todayDate = getDhakaDateString();
  const isPortalEnabled = settings.borderPortalEnabled !== false;

  const activeMembers = useMemo(
    () => [...members].filter((m) => m.enabled).sort((a, b) => a.order - b.order),
    [members]
  );

  const memberNameMap = useMemo(
    () => new Map(members.map((m) => [m.id, m.name])),
    [members]
  );

  // Live active month calculation
  const calc = useMemo(
    () => calculateMonthlySummary(activeMonth, members),
    [activeMonth, members]
  );

  // Today's meal stats
  const todayStats = useMemo(() => {
    const dayMap = activeMonth.mealsByDate?.[todayDate] || {};
    let totalMeals = 0;
    let enteredCount = 0;
    let morningTotal = 0;
    let noonTotal = 0;
    let nightTotal = 0;

    for (const m of activeMembers) {
      const e = dayMap[m.id];
      const hasAny =
        e &&
        ((e.morning !== null && e.morning !== undefined) ||
          (e.noon !== null && e.noon !== undefined) ||
          (e.night !== null && e.night !== undefined));
      if (hasAny) enteredCount += 1;
      const mo = Number(e?.morning) || 0;
      const no = Number(e?.noon) || 0;
      const ni = Number(e?.night) || 0;
      morningTotal = round2(morningTotal + mo);
      noonTotal = round2(noonTotal + no);
      nightTotal = round2(nightTotal + ni);
      totalMeals = round2(totalMeals + mo + no + ni);
    }

    return {
      totalMeals,
      enteredCount,
      morningTotal,
      noonTotal,
      nightTotal,
      missingCount: Math.max(0, activeMembers.length - enteredCount),
    };
  }, [activeMonth.mealsByDate, todayDate, activeMembers]);

  // Pending approvals from border portal
  const pendingApprovals = useMemo(() => {
    const bazaar = (activeMonth.bazaarEntries || []).filter((e) => isPendingApproval(e)).length;
    const deposits = (activeMonth.deposits || []).filter((d) => isPendingApproval(d)).length;
    return { bazaar, deposits, total: bazaar + deposits };
  }, [activeMonth.bazaarEntries, activeMonth.deposits]);

  // Remaining dues/credits excluding settled (পরিশোধিত) members
  const balanceKpis = useMemo(() => {
    let totalReceive = 0;
    let totalPay = 0;
    let settledCount = 0;
    let unsettledCount = 0;

    for (const r of calc.rows) {
      const bal = Math.round(r.balance);
      if (r.isSettled) {
        settledCount += 1;
        continue;
      }
      if (Math.abs(bal) >= 1) unsettledCount += 1;
      if (bal > 0) totalReceive = round2(totalReceive + bal);
      if (bal < 0) totalPay = round2(totalPay + Math.abs(bal));
    }

    return {
      totalReceive,
      totalPay,
      net: round2(totalReceive - totalPay),
      settledCount,
      unsettledCount,
    };
  }, [calc.rows]);

  // Shared closed-month-only Establishment Fund summary (matches EstablishmentFundTab & MonthlySummaryTab)
  const fundSummary = useMemo(
    () =>
      calculateClosedMonthsFundSummary(
        archives,
        activeMonth.monthKey,
        fundTransactions,
        members,
        activeMonth.monthKey
      ),
    [archives, activeMonth.monthKey, fundTransactions, members]
  );

  // Real closed-month archives & latest closed house rent summary
  const closedArchivesSummary = useMemo(() => {
    const closedList = Object.entries(archives)
      .filter(([key, arch]) => isClosedMonthArchive(arch, key))
      .sort(([, a], [, b]) => {
        if (b.monthKey !== a.monthKey) return b.monthKey.localeCompare(a.monthKey);
        return (b.archivedAt || '').localeCompare(a.archivedAt || '');
      });

    // Latest unique closed month
    const latestClosed = closedList.find(([, arch]) => arch.monthKey !== activeMonth.monthKey);
    const uniqueClosedMonths = new Set(
      closedList
        .map(([, arch]) => arch.monthKey)
        .filter((mk) => mk !== activeMonth.monthKey)
    );

    let lastClosedRentTotal = 0;
    let lastClosedRentMonth = '';
    if (latestClosed) {
      const [, arch] = latestClosed;
      lastClosedRentMonth = arch.monthKey;
      const mList =
        Array.isArray(arch.membersSnapshot) && arch.membersSnapshot.length > 0
          ? arch.membersSnapshot
          : members;
      const archCalc = calculateMonthlySummary(arch, mList);
      const rentHead = archCalc.expenseHeadCalcs.find((e) => isHouseRentHead(e.head));
      if (rentHead && rentHead.effectiveTotal > 0) {
        lastClosedRentTotal = round2(rentHead.effectiveTotal);
      } else {
        lastClosedRentTotal = round2(
          houseRentPayments
            .filter((p) => (p.monthKey || p.date.slice(0, 7)) === arch.monthKey)
            .reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0)
        );
      }
    }

    const activeRentHead = calc.expenseHeadCalcs.find((e) => isHouseRentHead(e.head));
    const activeRentTarget = round2(activeRentHead?.effectiveTotal ?? 0);

    return {
      closedCount: uniqueClosedMonths.size,
      lastClosedRentTotal,
      lastClosedRentMonth,
      activeRentTarget,
    };
  }, [archives, activeMonth.monthKey, members, houseRentPayments, calc.expenseHeadCalcs]);

  // Bazaar duty resolution for today & tomorrow
  const todayDuty = useMemo(
    () => getBazaarDutyMember(todayDate, members, settings.bazaarRoster, mealLeaves),
    [todayDate, members, settings.bazaarRoster, mealLeaves]
  );
  const tomorrowDuty = useMemo(
    () =>
      getBazaarDutyMember(
        shiftDateString(todayDate, 1),
        members,
        settings.bazaarRoster,
        mealLeaves
      ),
    [todayDate, members, settings.bazaarRoster, mealLeaves]
  );

  // Recent 5 approved bazaar/gas/deposit entries
  const recentActivities = useMemo(() => {
    const items: Array<{
      id: string;
      date: string;
      sortKey: string;
      kind: 'bazaar' | 'gas' | 'deposit';
      memberName: string;
      label: string;
      amount: number;
    }> = [];

    for (const b of activeMonth.bazaarEntries || []) {
      if (isPendingApproval(b)) continue;
      items.push({
        id: `b_${b.id}`,
        date: b.date,
        sortKey: `${b.date}_${b.createdAt || ''}`,
        kind: b.category === 'gas' ? 'gas' : 'bazaar',
        memberName: memberNameMap.get(b.memberId) || 'অজানা সদস্য',
        label: b.description?.trim() || (b.category === 'gas' ? 'গ্যাস বিল' : 'বাজার'),
        amount: Math.max(0, Number(b.amount) || 0),
      });
    }

    for (const d of activeMonth.deposits || []) {
      if (isPendingApproval(d)) continue;
      items.push({
        id: `d_${d.id}`,
        date: d.date,
        sortKey: `${d.date}_${d.createdAt || ''}`,
        kind: 'deposit',
        memberName: memberNameMap.get(d.memberId) || 'অজানা সদস্য',
        label: d.note?.trim() || 'জমা',
        amount: Math.max(0, Number(d.amount) || 0),
      });
    }

    return items
      .sort((a, b) => b.sortKey.localeCompare(a.sortKey))
      .slice(0, 5);
  }, [activeMonth.bazaarEntries, activeMonth.deposits, memberNameMap]);

  const showAttentionStrip =
    pendingApprovals.total > 0 || (activeMembers.length > 0 && todayStats.missingCount > 0);

  return (
    <div className="space-y-5">
      {/* Top Greeting & Primary Quick Actions */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight truncate">
            {settings.messName}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>চলতি মাস: {formatBengaliMonth(activeMonth.monthKey)}</span>
            <span aria-hidden="true">·</span>
            <span>{formatBengaliDate(todayDate)}</span>
            <span aria-hidden="true">·</span>
            <span className={isPortalEnabled ? 'text-emerald-700 font-medium' : 'text-rose-700 font-medium'}>
              বর্ডার পোর্টাল {isPortalEnabled ? 'চালু' : 'বন্ধ'}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigateTab('entry')}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition cursor-pointer"
          >
            <ClipboardEdit className="w-4 h-4 shrink-0" />
            <span>আজকের মিল</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('bazaar')}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 whitespace-nowrap transition cursor-pointer"
          >
            <ShoppingBasket className="w-4 h-4 shrink-0" />
            <span>বাজার ও জমা</span>
          </button>
        </div>
      </div>

      {/* Real Attention Strip (shown only when real items need manager action) */}
      {showAttentionStrip && (
        <div className="bg-amber-50/80 border border-amber-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm text-amber-950 min-w-0">
            <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {pendingApprovals.total > 0 && (
                <span>
                  পোর্টাল থেকে <strong>{toBnDigits(pendingApprovals.total)}টি</strong> এন্ট্রি অনুমোদনের অপেক্ষায়
                  {pendingApprovals.bazaar > 0 || pendingApprovals.deposits > 0
                    ? ` (বাজার ${toBnDigits(pendingApprovals.bazaar)}, জমা ${toBnDigits(pendingApprovals.deposits)})`
                    : ''}
                </span>
              )}
              {pendingApprovals.total > 0 && todayStats.missingCount > 0 && (
                <span aria-hidden="true" className="text-amber-400">·</span>
              )}
              {todayStats.missingCount > 0 && (
                <span>
                  আজ <strong>{toBnDigits(todayStats.missingCount)} জন</strong> সদস্যের মিল এন্ট্রি বাকি
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {pendingApprovals.total > 0 && (
              <button
                type="button"
                onClick={() => onNavigateTab('bazaar')}
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap transition cursor-pointer"
              >
                অনুমোদন দেখুন
              </button>
            )}
            {todayStats.missingCount > 0 && (
              <button
                type="button"
                onClick={() => onNavigateTab('entry')}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/70 text-amber-950 text-xs font-semibold whitespace-nowrap transition cursor-pointer"
              >
                মিল এন্ট্রি দিন
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4 Primary KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onNavigateTab('entry')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-4 transition cursor-pointer"
        >
          <div className="text-xs font-semibold text-slate-500">চলতি মাসের মোট মিল</div>
          <div className="mt-1.5 text-2xl sm:text-[28px] font-bold text-slate-900 font-mono-num leading-tight">
            {formatMealCount(calc.grandMeals)}
          </div>
          <div className="mt-1.5 text-[11px] sm:text-xs text-slate-500 font-mono-num">
            আজ: {formatMealCount(todayStats.totalMeals)} · {toBnDigits(todayStats.enteredCount)}/
            {toBnDigits(activeMembers.length)} জন
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('summary')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-4 transition cursor-pointer"
        >
          <div className="text-xs font-semibold text-slate-500">চলতি মিল রেট</div>
          <div className="mt-1.5 text-2xl sm:text-[28px] font-bold text-teal-800 font-mono-num leading-tight">
            ৳{toBnDigits(calc.mealRate.toFixed(2))}
          </div>
          <div className="mt-1.5 text-[11px] sm:text-xs text-slate-500 font-mono-num">
            মোট বাজার: {formatTaka(Math.round(calc.totalBazaarCost))}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('summary')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-4 transition cursor-pointer"
        >
          <div className="text-xs font-semibold text-slate-500">সর্বমোট জমা</div>
          <div className="mt-1.5 text-2xl sm:text-[28px] font-bold text-emerald-700 font-mono-num leading-tight">
            {formatTaka(Math.round(calc.grandTotalCredit))}
          </div>
          <div className="mt-1.5 text-[11px] sm:text-xs text-slate-500 font-mono-num">
            মোট খরচ: {formatTaka(Math.round(calc.grandTotalCost))}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('balances')}
          className="text-left bg-white border border-slate-200 hover:border-teal-300 rounded-2xl p-4 transition cursor-pointer"
        >
          <div className="text-xs font-semibold text-slate-500">বাকি নিট জের</div>
          <div
            className={`mt-1.5 text-2xl sm:text-[28px] font-bold font-mono-num leading-tight ${
              balanceKpis.net > 0
                ? 'text-emerald-700'
                : balanceKpis.net < 0
                ? 'text-rose-700'
                : 'text-slate-800'
            }`}
          >
            {formatSignedTaka(balanceKpis.net)}
          </div>
          <div className="mt-1.5 text-[11px] sm:text-xs text-slate-500 font-mono-num">
            পাবে {formatTaka(Math.round(balanceKpis.totalReceive))} · দিবে{' '}
            {formatTaka(Math.round(balanceKpis.totalPay))}
          </div>
        </button>
      </div>

      {/* Main 2-Column Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Member Snapshot Table */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-bold text-slate-900">
                সদস্যভিত্তিক সংক্ষিপ্ত হিসাব
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
                {toBnDigits(activeMembers.length)} জন সক্রিয় সদস্য · পরিশোধিত {toBnDigits(balanceKpis.settledCount)} জন
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('balances')}
              className="text-xs font-semibold text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <span>সব দেখুন</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {calc.rows.length === 0 ? (
            <div className="p-8 text-center flex-1 flex flex-col items-center justify-center gap-3">
              <p className="text-sm text-slate-500">এখনো কোনো সদস্য যুক্ত করা হয়নি।</p>
              <button
                type="button"
                onClick={() => onNavigateTab('settings')}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>সেটিংসে সদস্য যোগ করুন</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto flex-1">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 pl-4 pr-2 text-left">সদস্য</th>
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">মিল</th>
                    <th className="py-2.5 px-2 text-right whitespace-nowrap">মোট জমা</th>
                    <th className="py-2.5 pl-2 pr-4 text-right whitespace-nowrap">বাকি / জের</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calc.rows.map((r) => {
                    const bal = Math.round(r.balance);
                    return (
                      <tr key={r.member.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 pl-4 pr-2 whitespace-nowrap">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {showMemberPhotos && (
                              <MemberAvatar member={r.member} size="xs" />
                            )}
                            <span className="font-semibold text-slate-900 truncate max-w-[140px] sm:max-w-[180px]">
                              {r.member.name}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono-num text-slate-700 whitespace-nowrap">
                          {formatMealCount(r.totalMeals)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono-num text-slate-700 whitespace-nowrap">
                          {formatTaka(Math.round(r.totalCredit))}
                        </td>
                        <td className="py-2.5 pl-2 pr-4 text-right font-mono-num font-bold whitespace-nowrap">
                          {r.isSettled ? (
                            <span className="inline-flex flex-col items-end leading-tight text-emerald-700">
                              <span>৳০ · পরিশোধিত</span>
                              {Math.abs(bal) >= 1 && (
                                <span className="text-[10px] font-normal text-slate-400 line-through">
                                  {formatSignedTaka(bal)}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span
                              className={
                                bal > 0
                                  ? 'text-emerald-700'
                                  : bal < 0
                                  ? 'text-rose-700'
                                  : 'text-slate-400'
                              }
                            >
                              {formatSignedTaka(bal)}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right: Separate Funds, Duty & Recent Entries */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl flex flex-col divide-y divide-slate-100">
          {/* Funds & Closing Overview */}
          <div className="p-4 sm:p-5 space-y-3">
            <h2 className="text-sm sm:text-base font-bold text-slate-900">তহবিল ও ক্লোজিং অবস্থা</h2>

            <div className="divide-y divide-slate-100">
              <button
                type="button"
                onClick={() => onNavigateTab('rent')}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 -mx-2 px-2 rounded-lg transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Home className="w-4 h-4 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-slate-900">বাসা ভাড়া</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {closedArchivesSummary.lastClosedRentMonth
                        ? `সর্বশেষ জমা: ${formatBengaliMonth(closedArchivesSummary.lastClosedRentMonth)}`
                        : 'এখনো কোনো মাস ক্লোজ হয়নি'}
                      {closedArchivesSummary.activeRentTarget > 0
                        ? ` · চলতি মাস চলমান`
                        : ''}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-bold font-mono-num text-slate-900">
                    {formatTaka(Math.round(closedArchivesSummary.lastClosedRentTotal))}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('fund')}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 -mx-2 px-2 rounded-lg transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Coins className="w-4 h-4 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-slate-900">সংস্থাপন ফান্ড</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      সংগৃহীত {formatTaka(Math.round(fundSummary.totalPooledCollected))} · খরচ{' '}
                      {formatTaka(Math.round(fundSummary.totalPooledSpent))}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`text-sm font-bold font-mono-num ${
                      fundSummary.remainingBalance < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatTaka(Math.round(fundSummary.remainingBalance))}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigateTab('summary')}
                className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 -mx-2 px-2 rounded-lg transition cursor-pointer"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <BarChart3 className="w-4 h-4 text-slate-500 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-semibold text-slate-900">মাসিক সামারি ও আর্কাইভ</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      চলতি মাস ও পূর্বের রিপোর্ট ডাউনলোড
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 text-xs font-semibold text-slate-600 font-mono-num">
                  {toBnDigits(closedArchivesSummary.closedCount)} মাস
                </div>
              </button>
            </div>
          </div>

          {/* Today's Bazaar Duty (if scheduled) */}
          {settings.bazaarRoster?.enabled && (todayDuty.isScheduled || tomorrowDuty.isScheduled) && (
            <div className="px-4 sm:px-5 py-3.5 space-y-1.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5 text-teal-700" />
                  <span>বাজারের দায়িত্ব</span>
                </h3>
                <button
                  type="button"
                  onClick={() => onNavigateTab('bazaar')}
                  className="text-[11px] font-semibold text-teal-700 hover:underline cursor-pointer"
                >
                  রোস্টার
                </button>
              </div>
              <div className="text-xs text-slate-700 flex flex-wrap gap-x-3 gap-y-1">
                {todayDuty.member && (
                  <span>
                    আজ: <strong className="text-slate-900">{todayDuty.member.name}</strong>
                  </span>
                )}
                {tomorrowDuty.member && (
                  <span className="text-slate-500">
                    আগামীকাল: <strong className="text-slate-700">{tomorrowDuty.member.name}</strong>
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Recent Approved Activity */}
          <div className="p-4 sm:p-5 flex-1 flex flex-col">
            <div className="flex items-center justify-between gap-2 mb-2">
              <h3 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <CalendarDays className="w-4 h-4 text-slate-500" />
                <span>সাম্প্রতিক বাজার ও জমা</span>
              </h3>
              <button
                type="button"
                onClick={() => onNavigateTab('bazaar')}
                className="text-[11px] font-semibold text-teal-700 hover:underline whitespace-nowrap cursor-pointer"
              >
                সব এন্ট্রি
              </button>
            </div>

            {recentActivities.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                চলতি মাসে এখনো কোনো বাজার বা জমা এন্ট্রি নেই।
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {recentActivities.map((item) => (
                  <div
                    key={item.id}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {item.memberName}
                        <span className="font-normal text-slate-500"> · {item.label}</span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatBengaliDate(item.date)} ·{' '}
                        {item.kind === 'deposit'
                          ? 'জমা'
                          : item.kind === 'gas'
                          ? 'গ্যাস'
                          : 'বাজার'}
                      </div>
                    </div>
                    <div
                      className={`font-mono-num font-bold shrink-0 ${
                        item.kind === 'deposit' ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {item.kind === 'deposit' ? '+' : ''}
                      {formatTaka(Math.round(item.amount))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Quick Shortcuts Row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigateTab('entry')}
          className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-teal-300 text-xs font-semibold text-slate-800 inline-flex items-center justify-between gap-2 transition cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <ClipboardEdit className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="truncate">মিল এন্ট্রি ও রিপোর্ট</span>
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('summary')}
          className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-teal-300 text-xs font-semibold text-slate-800 inline-flex items-center justify-between gap-2 transition cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <BarChart3 className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="truncate">মাসিক সামারি</span>
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('balances')}
          className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-teal-300 text-xs font-semibold text-slate-800 inline-flex items-center justify-between gap-2 transition cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Scale className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="truncate">দেনা-পাওনা</span>
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('settings')}
          className="min-h-[44px] px-3.5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-teal-300 text-xs font-semibold text-slate-800 inline-flex items-center justify-between gap-2 transition cursor-pointer"
        >
          <span className="inline-flex items-center gap-2 truncate">
            <Settings className="w-4 h-4 text-teal-700 shrink-0" />
            <span className="truncate">সেটিংস ও পোর্টাল</span>
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </button>
      </div>
    </div>
  );
};
