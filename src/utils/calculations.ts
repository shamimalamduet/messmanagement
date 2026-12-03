import { BazaarEntry, DailyMealEntry, ExpenseHead, Member, MonthData } from '../types';

export interface DailyReportRow {
  member: Member;
  morning: number | null;
  noon: number | null;
  night: number | null;
  total: number;
  hasAnyEntry: boolean;
  isLate: boolean;
}

export interface DailySummary {
  rows: DailyReportRow[];
  totalMorning: number;
  totalNoon: number;
  totalNight: number;
  grandTotal: number;
  enteredCount: number;
  activeMemberCount: number;
}

export function calculateDailySummary(
  members: Member[],
  dayMeals: Record<string, DailyMealEntry> | undefined
): DailySummary {
  const entries = dayMeals || {};
  const sortedMembers = [...members].sort((a, b) => a.order - b.order);

  // Show all enabled members, plus any disabled member who already has a recorded entry on this date
  const visibleMembers = sortedMembers.filter((m) => {
    if (m.enabled) return true;
    const e = entries[m.id];
    return Boolean(e && (e.morning !== null || e.noon !== null || e.night !== null));
  });

  let totalMorning = 0;
  let totalNoon = 0;
  let totalNight = 0;
  let enteredCount = 0;

  const rows: DailyReportRow[] = visibleMembers.map((member) => {
    const entry = entries[member.id];
    const morning =
      entry?.morning !== null && entry?.morning !== undefined && entry.morning > 0
        ? entry.morning
        : null;
    const noon =
      entry?.noon !== null && entry?.noon !== undefined && entry.noon > 0
        ? entry.noon
        : null;
    const night =
      entry?.night !== null && entry?.night !== undefined && entry.night > 0
        ? entry.night
        : null;
    const hasAnyEntry = morning !== null || noon !== null || night !== null;

    if (hasAnyEntry) enteredCount += 1;

    const mVal = morning ?? 0;
    const nVal = noon ?? 0;
    const niVal = night ?? 0;

    totalMorning += mVal;
    totalNoon += nVal;
    totalNight += niVal;

    return {
      member,
      morning,
      noon,
      night,
      total: round2(mVal + nVal + niVal),
      hasAnyEntry,
      isLate: Boolean(entry?.isLate),
    };
  });

  const activeMemberCount = members.filter((m) => m.enabled).length;

  return {
    rows,
    totalMorning: round2(totalMorning),
    totalNoon: round2(totalNoon),
    totalNight: round2(totalNight),
    grandTotal: round2(totalMorning + totalNoon + totalNight),
    enteredCount,
    activeMemberCount,
  };
}

export interface ExpenseHeadCalculation {
  head: ExpenseHead;
  participatingMemberIds: string[];
  perPersonShare: number;
  /** Final share per memberId (accounting for exclusions, meal_eaters mode, and custom overrides) */
  memberShares: Record<string, number>;
  /** Effective total distributed across participating members */
  effectiveTotal: number;
}

export interface MemberMonthlyFinancialRow {
  member: Member;
  totalMorning: number;
  totalNoon: number;
  totalNight: number;
  totalMeals: number;
  mealCost: number;
  fixedCostBreakdown: Record<string, number>; // expenseHeadId -> amount
  totalFixedCost: number;
  totalPayable: number; // mealCost + totalFixedCost
  /** Total bazaar entries recorded under this member */
  totalBazaarSpent: number;
  /** Bazaar spend credited to this member's account (paid out of pocket) */
  totalBazaarCredit: number;
  /** Cash / advance deposits (manual + home_entry, excluding bazaar deposits) */
  totalAdvanceDeposit: number;
  totalDeposit: number;
  /** Effective credit for settlement = totalBazaarCredit + totalAdvanceDeposit */
  totalCredit: number;
  balance: number; // totalCredit - totalPayable (+ means টাকা পাবে, - means টাকা দিবে)
}

export interface MonthlyCalculationResult {
  monthKey: string;
  rows: MemberMonthlyFinancialRow[];
  expenseHeadCalcs: ExpenseHeadCalculation[];
  grandMorning: number;
  grandNoon: number;
  grandNight: number;
  grandMeals: number;
  mealEatersCount: number;
  totalBazaarCost: number;
  mealRate: number;
  totalFixedExpenses: number;
  grandTotalCost: number;
  grandTotalBazaarCredit: number;
  grandTotalAdvanceDeposit: number;
  grandTotalDeposits: number;
  grandTotalCredit: number;
  messNetBalance: number;
  loggedDaysCount: number;
}

export function calculateMonthlySummary(
  monthData: MonthData,
  members: Member[]
): MonthlyCalculationResult {
  const sortedMembers = [...members].sort((a, b) => a.order - b.order);
  const activeMembers = sortedMembers.filter((m) => m.enabled);
  const activeIdSet = new Set(activeMembers.map((m) => m.id));

  // 1. Aggregate meals per member across all dates in month
  const mealAgg: Record<string, { morning: number; noon: number; night: number }> = {};
  const loggedDates = new Set<string>();

  for (const [dateStr, dayMap] of Object.entries(monthData.mealsByDate || {})) {
    let dayHasData = false;
    for (const [memberId, entry] of Object.entries(dayMap || {})) {
      if (entry.morning !== null || entry.noon !== null || entry.night !== null) {
        dayHasData = true;
      }
      if (!mealAgg[memberId]) {
        mealAgg[memberId] = { morning: 0, noon: 0, night: 0 };
      }
      mealAgg[memberId].morning += entry.morning ?? 0;
      mealAgg[memberId].noon += entry.noon ?? 0;
      mealAgg[memberId].night += entry.night ?? 0;
    }
    if (dayHasData) loggedDates.add(dateStr);
  }

  // 2. Aggregate deposits split cleanly into Bazaar Credit vs Cash Advance
  const depositAgg: Record<string, number> = {};
  const bazaarCreditAgg: Record<string, number> = {};
  const advanceDepositAgg: Record<string, number> = {};

  for (const dep of monthData.deposits || []) {
    const amt = Number(dep.amount) || 0;
    depositAgg[dep.memberId] = (depositAgg[dep.memberId] || 0) + amt;
    if (dep.source === 'bazaar') {
      bazaarCreditAgg[dep.memberId] = (bazaarCreditAgg[dep.memberId] || 0) + amt;
    } else {
      advanceDepositAgg[dep.memberId] = (advanceDepositAgg[dep.memberId] || 0) + amt;
    }
  }

  const bazaarAgg: Record<string, number> = {};
  for (const b of monthData.bazaarEntries || []) {
    const amt = Number(b.amount) || 0;
    bazaarAgg[b.memberId] = (bazaarAgg[b.memberId] || 0) + amt;
  }

  // 3. Total Bazaar Cost -> Meal Rate
  const totalBazaarCost = round2(
    (monthData.bazaarEntries || []).reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
  );

  // Visible members: all enabled + any disabled who had meals, bazaar, or deposits this month
  const visibleMembers = sortedMembers.filter((m) => {
    if (m.enabled) return true;
    const agg = mealAgg[m.id];
    const hasMeals = agg && agg.morning + agg.noon + agg.night > 0;
    const hasDeposit = (depositAgg[m.id] || 0) > 0;
    const hasBazaar = (bazaarAgg[m.id] || 0) > 0;
    return hasMeals || hasDeposit || hasBazaar;
  });

  // Total meals per member map
  const memberTotalMeals: Record<string, number> = {};
  let grandMorning = 0;
  let grandNoon = 0;
  let grandNight = 0;
  let mealEatersCount = 0;

  for (const m of visibleMembers) {
    const agg = mealAgg[m.id] || { morning: 0, noon: 0, night: 0 };
    const mTotal = round2(agg.morning + agg.noon + agg.night);
    memberTotalMeals[m.id] = mTotal;
    if (mTotal > 0) mealEatersCount += 1;
    grandMorning += agg.morning;
    grandNoon += agg.noon;
    grandNight += agg.night;
  }

  grandMorning = round2(grandMorning);
  grandNoon = round2(grandNoon);
  grandNight = round2(grandNight);
  const grandMeals = round2(grandMorning + grandNoon + grandNight);
  const mealRate = grandMeals > 0 ? totalBazaarCost / grandMeals : 0;

  // 4. Calculate per-head fixed & extra expenses across 3 modes:
  //    - 'meal_eaters': divides head.amount equally among borders who ate meals (or toggled ON) and are not excluded.
  //    - 'equal': divides head.amount equally among all active non-excluded borders.
  //    - 'custom': uses manually entered customMemberAmounts[id] for each toggled-ON border.
  //    In all 3 modes, effectiveTotal is the live sum of all participating member cells.
  const expenseHeadCalcs: ExpenseHeadCalculation[] = (monthData.expenseHeads || []).map((head) => {
    const excludedSet = new Set(head.excludedMemberIds || []);
    const includedSet = new Set(head.includedMemberIds || []);
    const mode = head.splitMode || 'equal';
    const isMealEatersMode = mode === 'meal_eaters';
    const isCustomMode = mode === 'custom';

    const eligiblePool = isMealEatersMode
      ? visibleMembers.filter(
          (m) =>
            ((memberTotalMeals[m.id] || 0) > 0 || includedSet.has(m.id)) &&
            !excludedSet.has(m.id)
        )
      : visibleMembers.filter(
          (m) => (activeIdSet.has(m.id) || includedSet.has(m.id)) && !excludedSet.has(m.id)
        );

    const participatingMemberIds = eligiblePool.map((m) => m.id);
    const totalAmount = Number(head.amount) || 0;
    const customMap = head.customMemberAmounts || {};

    const memberShares: Record<string, number> = {};
    let effectiveTotal = 0;
    let perPersonShare = 0;

    if (isCustomMode) {
      for (const id of participatingMemberIds) {
        const rawVal = customMap[id];
        const val =
          rawVal !== undefined && rawVal !== null && !Number.isNaN(Number(rawVal))
            ? round2(Math.max(0, Number(rawVal)))
            : 0;
        memberShares[id] = val;
        effectiveTotal += val;
      }
      perPersonShare =
        participatingMemberIds.length > 0 ? effectiveTotal / participatingMemberIds.length : 0;
    } else {
      perPersonShare =
        participatingMemberIds.length > 0 && totalAmount > 0
          ? totalAmount / participatingMemberIds.length
          : 0;
      for (const id of participatingMemberIds) {
        const val = round2(perPersonShare);
        memberShares[id] = val;
        effectiveTotal += val;
      }
    }

    return {
      head,
      participatingMemberIds,
      perPersonShare,
      memberShares,
      effectiveTotal: round2(effectiveTotal),
    };
  });

  const totalFixedExpenses = round2(
    expenseHeadCalcs.reduce((sum, calc) => sum + calc.effectiveTotal, 0)
  );

  // 5. Build per-member financial rows
  const rows: MemberMonthlyFinancialRow[] = visibleMembers.map((member) => {
    const agg = mealAgg[member.id] || { morning: 0, noon: 0, night: 0 };
    const totalMorning = round2(agg.morning);
    const totalNoon = round2(agg.noon);
    const totalNight = round2(agg.night);
    const totalMeals = round2(totalMorning + totalNoon + totalNight);
    const mealCost = round2(totalMeals * mealRate);

    const fixedCostBreakdown: Record<string, number> = {};
    let totalFixedCost = 0;
    for (const calc of expenseHeadCalcs) {
      const share = calc.memberShares[member.id] ?? 0;
      fixedCostBreakdown[calc.head.id] = share;
      totalFixedCost += share;
    }
    totalFixedCost = round2(totalFixedCost);

    const totalPayable = round2(mealCost + totalFixedCost);
    const totalBazaarSpent = round2(bazaarAgg[member.id] || 0);
    const totalBazaarCredit = round2(bazaarCreditAgg[member.id] || 0);
    const totalAdvanceDeposit = round2(advanceDepositAgg[member.id] || 0);
    const totalDeposit = round2(depositAgg[member.id] || 0);
    const totalCredit = round2(totalBazaarCredit + totalAdvanceDeposit);
    const balance = round2(totalCredit - totalPayable);

    return {
      member,
      totalMorning,
      totalNoon,
      totalNight,
      totalMeals,
      mealCost,
      fixedCostBreakdown,
      totalFixedCost,
      totalPayable,
      totalBazaarSpent,
      totalBazaarCredit,
      totalAdvanceDeposit,
      totalDeposit,
      totalCredit,
      balance,
    };
  });

  const grandTotalBazaarCredit = round2(rows.reduce((s, r) => s + r.totalBazaarCredit, 0));
  const grandTotalAdvanceDeposit = round2(rows.reduce((s, r) => s + r.totalAdvanceDeposit, 0));
  const grandTotalDeposits = round2(rows.reduce((s, r) => s + r.totalDeposit, 0));
  const grandTotalCredit = round2(rows.reduce((s, r) => s + r.totalCredit, 0));
  const grandTotalCost = round2(totalBazaarCost + totalFixedExpenses);
  const messNetBalance = round2(grandTotalCredit - grandTotalCost);

  return {
    monthKey: monthData.monthKey,
    rows,
    expenseHeadCalcs,
    grandMorning,
    grandNoon,
    grandNight,
    grandMeals,
    mealEatersCount,
    totalBazaarCost,
    mealRate,
    totalFixedExpenses,
    grandTotalCost,
    grandTotalBazaarCredit,
    grandTotalAdvanceDeposit,
    grandTotalDeposits,
    grandTotalCredit,
    messNetBalance,
    loggedDaysCount: loggedDates.size,
  };
}

export interface PdfDailyMatrixRow {
  serial: number;
  dateStr: string | null; // YYYY-MM-DD or null for blank padding row
  dayShort: string; // Sun, Mon, Tue...
  displayDate: string; // M/D/YYYY matching PDF
  mealsByMember: Record<string, number | null>;
  dayTotal: number;
}

export interface PdfBazaarMemberRow {
  serial: number;
  member: Member;
  entries: BazaarEntry[];
  totalBazaar: number;
}

export interface MonthlyPdfSheetData {
  dailyMatrixRows: PdfDailyMatrixRow[];
  bazaarMemberRows: PdfBazaarMemberRow[];
  bazaarSlotCount: number;
}

const EN_SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function buildMonthlyPdfSheetData(
  monthData: MonthData,
  calc: MonthlyCalculationResult,
  minDailyRows: number = 0
): MonthlyPdfSheetData {
  // Page 1: Daily Matrix sorted chronologically
  const activeDates = Object.keys(monthData.mealsByDate || {})
    .filter((dateStr) => {
      const dayMap = monthData.mealsByDate[dateStr] || {};
      return Object.values(dayMap).some(
        (e) =>
          (e.morning !== null && e.morning > 0) ||
          (e.noon !== null && e.noon > 0) ||
          (e.night !== null && e.night > 0)
      );
    })
    .sort((a, b) => a.localeCompare(b));

  const dailyMatrixRows: PdfDailyMatrixRow[] = activeDates.map((dateStr, idx) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    const dayShort = EN_SHORT_DAYS[utcDate.getUTCDay()] ?? '';
    const displayDate = `${m}/${d}/${y}`;

    const dayMap = monthData.mealsByDate[dateStr] || {};
    const mealsByMember: Record<string, number | null> = {};
    let dayTotal = 0;

    for (const r of calc.rows) {
      const entry = dayMap[r.member.id];
      const mVal = entry?.morning && entry.morning > 0 ? entry.morning : 0;
      const nVal = entry?.noon && entry.noon > 0 ? entry.noon : 0;
      const niVal = entry?.night && entry.night > 0 ? entry.night : 0;
      const sum = round2(mVal + nVal + niVal);
      if (sum > 0) {
        mealsByMember[r.member.id] = sum;
        dayTotal += sum;
      } else {
        mealsByMember[r.member.id] = null;
      }
    }

    return {
      serial: idx + 1,
      dateStr,
      dayShort,
      displayDate,
      mealsByMember,
      dayTotal: round2(dayTotal),
    };
  });

  while (dailyMatrixRows.length < minDailyRows) {
    dailyMatrixRows.push({
      serial: dailyMatrixRows.length + 1,
      dateStr: null,
      dayShort: '',
      displayDate: '',
      mealsByMember: {},
      dayTotal: 0,
    });
  }

  // Page 2: Bazaar Grid (each member's bazaar entries sorted chronologically)
  const bazaarByMember: Record<string, BazaarEntry[]> = {};
  const sortedBazaar = [...(monthData.bazaarEntries || [])].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  for (const item of sortedBazaar) {
    if (!bazaarByMember[item.memberId]) {
      bazaarByMember[item.memberId] = [];
    }
    bazaarByMember[item.memberId].push(item);
  }

  let maxEntries = 8;
  const bazaarMemberRows: PdfBazaarMemberRow[] = calc.rows.map((r, idx) => {
    const entries = bazaarByMember[r.member.id] || [];
    if (entries.length > maxEntries) maxEntries = entries.length;
    const totalBazaar = round2(entries.reduce((s, e) => s + (Number(e.amount) || 0), 0));
    return {
      serial: idx + 1,
      member: r.member,
      entries,
      totalBazaar,
    };
  });

  return {
    dailyMatrixRows,
    bazaarMemberRows,
    bazaarSlotCount: maxEntries,
  };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
