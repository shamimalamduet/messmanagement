import {
  BazaarEntry,
  DailyMealEntry,
  DepositEntry,
  ExpenseHead,
  FundTransaction,
  Member,
  MonthData,
  MonthlyArchive,
} from '../types';

export interface BazaarPaymentSplit {
  advanceAmount: number;
  cashAmount: number;
  isSplit: boolean;
}

export interface MemberAdvanceBalanceInfo {
  deposited: number;
  used: number;
  available: number;
}

/** Returns true if a bazaar/gas or deposit entry is still awaiting manager approval. */
export function isPendingApproval(entry?: {
  approvalStatus?: 'pending' | 'approved';
}): boolean {
  return entry?.approvalStatus === 'pending';
}

/** Identifies whether a deposit record was auto-generated from a gas cylinder purchase (not pure bazaar). */
export function isGasLinkedDeposit(
  dep: Pick<DepositEntry, 'id' | 'source' | 'note'>,
  gasLinkedDepositIds: Set<string>
): boolean {
  if (gasLinkedDepositIds.has(dep.id)) return true;
  if (dep.source === 'bazaar' && (dep.note || '').includes('গ্যাস সিলিন্ডার')) return true;
  return false;
}

/** Resolves exact advance vs own-pocket cash split for a bazaar/gas entry (backward-compatible). */
export function getBazaarPaymentSplit(
  item: Pick<BazaarEntry, 'amount' | 'advanceAmount' | 'cashAmount' | 'linkedDepositId'>,
  depositAmountById?: Map<string, number>
): BazaarPaymentSplit {
  const total = Math.max(0, round2(Number(item.amount) || 0));
  if (total <= 0) return { advanceAmount: 0, cashAmount: 0, isSplit: false };

  if (
    typeof item.advanceAmount === 'number' &&
    !Number.isNaN(item.advanceAmount) &&
    typeof item.cashAmount === 'number' &&
    !Number.isNaN(item.cashAmount) &&
    Math.abs(item.advanceAmount + item.cashAmount - total) <= 0.05
  ) {
    const adv = round2(Math.min(total, Math.max(0, item.advanceAmount)));
    const cash = round2(Math.max(0, total - adv));
    return { advanceAmount: adv, cashAmount: cash, isSplit: adv > 0 && cash > 0 };
  }

  if (item.linkedDepositId) {
    const depAmt = depositAmountById?.get(item.linkedDepositId);
    if (typeof depAmt === 'number' && !Number.isNaN(depAmt) && depAmt >= 0) {
      const cash = round2(Math.min(total, depAmt));
      const adv = round2(Math.max(0, total - cash));
      return { advanceAmount: adv, cashAmount: cash, isSplit: adv > 0 && cash > 0 };
    }
    return { advanceAmount: 0, cashAmount: total, isSplit: false };
  }

  return { advanceAmount: total, cashAmount: 0, isSplit: false };
}

/** Computes per-member advance deposit deposited, used on bazaar/gas, and remaining balance. */
export function getMemberAdvanceBalances(
  bazaarEntries: BazaarEntry[] | undefined,
  deposits: DepositEntry[] | undefined,
  excludeBazaarId?: string
): Record<string, MemberAdvanceBalanceInfo> {
  const depositAmountById = new Map<string, number>();
  const depositedByMember: Record<string, number> = {};

  for (const dep of deposits || []) {
    if (isPendingApproval(dep)) continue;
    const amt = Math.max(0, Number(dep.amount) || 0);
    depositAmountById.set(dep.id, amt);
    if (dep.source !== 'bazaar') {
      depositedByMember[dep.memberId] = (depositedByMember[dep.memberId] || 0) + amt;
    }
  }

  const usedByMember: Record<string, number> = {};
  for (const b of bazaarEntries || []) {
    if (isPendingApproval(b)) continue;
    if (excludeBazaarId && b.id === excludeBazaarId) continue;
    const split = getBazaarPaymentSplit(b, depositAmountById);
    if (split.advanceAmount > 0) {
      usedByMember[b.memberId] = (usedByMember[b.memberId] || 0) + split.advanceAmount;
    }
  }

  const result: Record<string, MemberAdvanceBalanceInfo> = {};
  const allIds = new Set([...Object.keys(depositedByMember), ...Object.keys(usedByMember)]);
  for (const id of allIds) {
    const deposited = round2(depositedByMember[id] || 0);
    const used = round2(usedByMember[id] || 0);
    result[id] = {
      deposited,
      used,
      available: round2(deposited - used),
    };
  }
  return result;
}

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
  /** Total bazaar entries recorded under this member (excluding gas cylinder) */
  totalBazaarSpent: number;
  /** Pure bazaar spend credited to this member's account (paid out of pocket, excluding gas) */
  totalBazaarCredit: number;
  /** Gas cylinder spend credited to this member's account (paid out of pocket) */
  totalGasCredit: number;
  /** Cash / advance deposits (manual + home_entry, excluding bazaar/gas deposits) */
  totalAdvanceDeposit: number;
  totalDeposit: number;
  /** Carry-forward balance from previous month (+ = পাবে, - = দিবে) */
  openingBalance: number;
  /** Whether this member's monthly settlement is marked paid/settled */
  isSettled: boolean;
  /** Effective credit for this month = totalBazaarCredit + totalGasCredit + totalAdvanceDeposit */
  totalCredit: number;
  balance: number; // totalCredit + openingBalance - totalPayable (+ means টাকা পাবে, - means টাকা দিবে)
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
  /** Bazaar paid directly from mess fund (not credited as shopper's deposit) */
  messFundBazaarCost: number;
  /** Bazaar paid out of shopper's own pocket (credited to deposit) */
  pocketBazaarCost: number;
  /** Gas cylinder purchases recorded via Bazaar tab (routed to fixed expense head) */
  totalGasEntryCost: number;
  /** Gas cylinder purchases paid out of pocket (credited to shopper's deposit) */
  pocketGasCost: number;
  /** Gas cylinder purchases paid from mess advance cash fund */
  messFundGasCost: number;
  mealRate: number;
  totalFixedExpenses: number;
  grandTotalCost: number;
  grandTotalBazaarCredit: number;
  grandTotalGasCredit: number;
  grandTotalAdvanceDeposit: number;
  grandTotalDeposits: number;
  grandTotalCredit: number;
  grandOpeningBalance: number;
  /** Cash in manager's hand after advance-funded bazaar & gas (before other fixed bills) */
  cashInHandBeforeFixed: number;
  /** Cash in manager's hand after paying all fixed bills (excluding pocket-paid gas) */
  cashInHandAfterFixed: number;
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

  const approvedBazaarEntries = (monthData.bazaarEntries || []).filter(
    (item) => !isPendingApproval(item)
  );
  const approvedDeposits = (monthData.deposits || []).filter(
    (dep) => !isPendingApproval(dep)
  );

  const pureBazaarEntries = approvedBazaarEntries.filter(
    (item) => item.category !== 'gas'
  );
  const gasBazaarEntries = approvedBazaarEntries.filter(
    (item) => item.category === 'gas'
  );
  const gasLinkedDepositIds = new Set(
    gasBazaarEntries.map((g) => g.linkedDepositId).filter((id): id is string => Boolean(id))
  );

  // 2. Aggregate deposits split cleanly into Pure Bazaar Credit, Gas Credit, and Cash Advance
  const depositAgg: Record<string, number> = {};
  const bazaarCreditAgg: Record<string, number> = {};
  const gasCreditAgg: Record<string, number> = {};
  const advanceDepositAgg: Record<string, number> = {};

  for (const dep of approvedDeposits) {
    const amt = Number(dep.amount) || 0;
    depositAgg[dep.memberId] = (depositAgg[dep.memberId] || 0) + amt;
    if (dep.source === 'bazaar') {
      if (isGasLinkedDeposit(dep, gasLinkedDepositIds)) {
        gasCreditAgg[dep.memberId] = (gasCreditAgg[dep.memberId] || 0) + amt;
      } else {
        bazaarCreditAgg[dep.memberId] = (bazaarCreditAgg[dep.memberId] || 0) + amt;
      }
    } else {
      advanceDepositAgg[dep.memberId] = (advanceDepositAgg[dep.memberId] || 0) + amt;
    }
  }

  const bazaarAgg: Record<string, number> = {};
  for (const b of pureBazaarEntries) {
    const amt = Number(b.amount) || 0;
    bazaarAgg[b.memberId] = (bazaarAgg[b.memberId] || 0) + amt;
  }

  const depositAmountById = new Map<string, number>();
  for (const dep of approvedDeposits) {
    depositAmountById.set(dep.id, Math.max(0, Number(dep.amount) || 0));
  }

  // 3. Total Bazaar Cost (excluding gas cylinder fixed-bill entries) -> Meal Rate & Mess-Fund vs Pocket split
  const totalBazaarCost = round2(
    pureBazaarEntries.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
  );
  const messFundBazaarCost = round2(
    pureBazaarEntries.reduce(
      (sum, item) => sum + getBazaarPaymentSplit(item, depositAmountById).advanceAmount,
      0
    )
  );
  const pocketBazaarCost = round2(
    pureBazaarEntries.reduce(
      (sum, item) => sum + getBazaarPaymentSplit(item, depositAmountById).cashAmount,
      0
    )
  );
  const totalGasEntryCost = round2(
    gasBazaarEntries.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
  );
  const pocketGasCost = round2(
    gasBazaarEntries.reduce(
      (sum, item) => sum + getBazaarPaymentSplit(item, depositAmountById).cashAmount,
      0
    )
  );
  const messFundGasCost = round2(
    gasBazaarEntries.reduce(
      (sum, item) => sum + getBazaarPaymentSplit(item, depositAmountById).advanceAmount,
      0
    )
  );
  const openingMap = monthData.openingBalances || {};
  const settledSet = new Set(monthData.settledMemberIds || []);

  // Visible members: all enabled + any disabled who had meals, bazaar, deposits, or opening balance
  const visibleMembers = sortedMembers.filter((m) => {
    if (m.enabled) return true;
    const agg = mealAgg[m.id];
    const hasMeals = agg && agg.morning + agg.noon + agg.night > 0;
    const hasDeposit = (depositAgg[m.id] || 0) > 0;
    const hasBazaar = (bazaarAgg[m.id] || 0) > 0;
    const hasOpening = Math.abs(Number(openingMap[m.id]) || 0) > 0.001;
    return hasMeals || hasDeposit || hasBazaar || hasOpening;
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
    const totalGasCredit = round2(gasCreditAgg[member.id] || 0);
    const totalAdvanceDeposit = round2(advanceDepositAgg[member.id] || 0);
    const totalDeposit = round2(depositAgg[member.id] || 0);
    const openingBalance = round2(Number(openingMap[member.id]) || 0);
    const isSettled = settledSet.has(member.id);
    const totalCredit = round2(totalBazaarCredit + totalGasCredit + totalAdvanceDeposit);
    const balance = round2(totalCredit + openingBalance - totalPayable);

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
      totalGasCredit,
      totalAdvanceDeposit,
      totalDeposit,
      openingBalance,
      isSettled,
      totalCredit,
      balance,
    };
  });

  const grandTotalBazaarCredit = round2(rows.reduce((s, r) => s + r.totalBazaarCredit, 0));
  const grandTotalGasCredit = round2(rows.reduce((s, r) => s + r.totalGasCredit, 0));
  const grandTotalAdvanceDeposit = round2(rows.reduce((s, r) => s + r.totalAdvanceDeposit, 0));
  const grandTotalDeposits = round2(rows.reduce((s, r) => s + r.totalDeposit, 0));
  const grandTotalCredit = round2(rows.reduce((s, r) => s + r.totalCredit, 0));
  const grandOpeningBalance = round2(rows.reduce((s, r) => s + r.openingBalance, 0));
  const grandTotalCost = round2(totalBazaarCost + totalFixedExpenses);
  const cashInHandBeforeFixed = round2(
    grandTotalAdvanceDeposit - messFundBazaarCost - messFundGasCost
  );
  const cashInHandAfterFixed = round2(
    grandTotalAdvanceDeposit -
      messFundBazaarCost -
      Math.max(0, totalFixedExpenses - pocketGasCost)
  );
  const messNetBalance = round2(grandTotalCredit + grandOpeningBalance - grandTotalCost);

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
    messFundBazaarCost,
    pocketBazaarCost,
    totalGasEntryCost,
    pocketGasCost,
    messFundGasCost,
    mealRate,
    totalFixedExpenses,
    grandTotalCost,
    grandTotalBazaarCredit,
    grandTotalGasCredit,
    grandTotalAdvanceDeposit,
    grandTotalDeposits,
    grandTotalCredit,
    grandOpeningBalance,
    cashInHandBeforeFixed,
    cashInHandAfterFixed,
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
  // Page 1: Daily Matrix including EVERY calendar day of the month (Fridays, Saturdays, all-off days)
  const dateSet = new Set<string>();
  const [mkYearStr, mkMonthStr] = (monthData.monthKey || '').split('-');
  const mkYear = Number(mkYearStr);
  const mkMonth = Number(mkMonthStr);
  if (
    !Number.isNaN(mkYear) &&
    !Number.isNaN(mkMonth) &&
    mkYear >= 2000 &&
    mkMonth >= 1 &&
    mkMonth <= 12
  ) {
    const daysInMonth = new Date(Date.UTC(mkYear, mkMonth, 0)).getUTCDate();
    for (let day = 1; day <= daysInMonth; day++) {
      dateSet.add(
        `${String(mkYear).padStart(4, '0')}-${String(mkMonth).padStart(2, '0')}-${String(
          day
        ).padStart(2, '0')}`
      );
    }
  }

  for (const dateStr of Object.keys(monthData.mealsByDate || {})) {
    const dayMap = monthData.mealsByDate[dateStr] || {};
    const hasMeals = Object.values(dayMap).some(
      (e) =>
        (e.morning !== null && e.morning > 0) ||
        (e.noon !== null && e.noon > 0) ||
        (e.night !== null && e.night > 0)
    );
    if (hasMeals) {
      dateSet.add(dateStr);
    }
  }

  const activeDates = Array.from(dateSet).sort((a, b) => a.localeCompare(b));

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

  // Page 2: Bazaar Grid (each member's pure bazaar entries sorted chronologically; gas goes to Fixed Expense table)
  const bazaarByMember: Record<string, BazaarEntry[]> = {};
  const sortedBazaar = [...(monthData.bazaarEntries || [])]
    .filter((item) => item.category !== 'gas' && !isPendingApproval(item))
    .sort((a, b) => a.date.localeCompare(b.date));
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

export interface EstablishmentFundSummary {
  totalPooledCollected: number;
  totalPooledSpent: number;
  remainingBalance: number;
  totalMonthlyFeesAllTime: number;
  totalAdmissionFeesAllTime: number;
  totalDepositsAllTime: number;
  monthCollectedAmount: number;
  monthMonthlyFees: number;
  monthAdmissionFees: number;
  monthDeposits: number;
  monthSpentAmount: number;
  paidMemberIdsThisMonth: Set<string>;
  paidAmountByMemberThisMonth: Record<string, number>;
}

export function calculateEstablishmentFundSummary(
  fundTransactions: FundTransaction[] | undefined,
  monthKey: string
): EstablishmentFundSummary {
  let totalPooledCollected = 0;
  let totalPooledSpent = 0;
  let totalMonthlyFeesAllTime = 0;
  let totalAdmissionFeesAllTime = 0;
  let totalDepositsAllTime = 0;

  let monthCollectedAmount = 0;
  let monthMonthlyFees = 0;
  let monthAdmissionFees = 0;
  let monthDeposits = 0;
  let monthSpentAmount = 0;

  const paidMemberIdsThisMonth = new Set<string>();
  const paidAmountByMemberThisMonth: Record<string, number> = {};

  for (const tx of fundTransactions || []) {
    const amt = Math.max(0, Number(tx.amount) || 0);
    if (amt <= 0) continue;
    const isMonth = tx.monthKey === monthKey;

    if (tx.type === 'expense') {
      totalPooledSpent += amt;
      if (isMonth) monthSpentAmount += amt;
    } else {
      totalPooledCollected += amt;
      if (isMonth) monthCollectedAmount += amt;

      if (tx.type === 'monthly_fee') {
        totalMonthlyFeesAllTime += amt;
        if (isMonth) {
          monthMonthlyFees += amt;
          if (tx.memberId) {
            paidMemberIdsThisMonth.add(tx.memberId);
            paidAmountByMemberThisMonth[tx.memberId] = round2(
              (paidAmountByMemberThisMonth[tx.memberId] || 0) + amt
            );
          }
        }
      } else if (tx.type === 'admission_fee') {
        totalAdmissionFeesAllTime += amt;
        if (isMonth) monthAdmissionFees += amt;
      } else if (tx.type === 'deposit') {
        totalDepositsAllTime += amt;
        if (isMonth) monthDeposits += amt;
      }
    }
  }

  return {
    totalPooledCollected: round2(totalPooledCollected),
    totalPooledSpent: round2(totalPooledSpent),
    remainingBalance: round2(totalPooledCollected - totalPooledSpent),
    totalMonthlyFeesAllTime: round2(totalMonthlyFeesAllTime),
    totalAdmissionFeesAllTime: round2(totalAdmissionFeesAllTime),
    totalDepositsAllTime: round2(totalDepositsAllTime),
    monthCollectedAmount: round2(monthCollectedAmount),
    monthMonthlyFees: round2(monthMonthlyFees),
    monthAdmissionFees: round2(monthAdmissionFees),
    monthDeposits: round2(monthDeposits),
    monthSpentAmount: round2(monthSpentAmount),
    paidMemberIdsThisMonth,
    paidAmountByMemberThisMonth,
  };
}

/** True only for real closed/archived months (excludes manual backups & same-month resets). */
export function isClosedMonthArchive(
  arch: MonthlyArchive | null | undefined,
  archiveKey?: string
): boolean {
  if (!arch || !arch.monthKey || !/^\d{4}-\d{2}$/.test(arch.monthKey)) return false;
  if (arch.backupType === 'manual_backup' || arch.backupType === 'current_reset') return false;
  if (archiveKey && (archiveKey.includes('__backup_') || archiveKey.includes('__reset_'))) {
    return false;
  }
  return true;
}

export interface ClosedMonthEstablishmentInfo {
  total: number;
  headName: string;
  isArchived: boolean;
  byMember: Map<string, { member: Member; amount: number }>;
}

export interface ClosedMonthsFundSummary extends EstablishmentFundSummary {
  autoMonthlyAllTime: number;
  legacyMonthlyAllTime: number;
  autoMonthCount: number;
  totalAdmission: number;
  totalDeposits: number;
  closedEstByMonth: Map<string, ClosedMonthEstablishmentInfo>;
}

/**
 * Shared establishment fund summary that auto-credits monthly establishment fees
 * from CLOSED/ARCHIVED months ONLY (excluding running activeMonthKey, manual backups,
 * and same-month resets), skipping legacy monthly_fee rows for months already covered
 * by a closed archive so there is zero double-counting.
 */
export function calculateClosedMonthsFundSummary(
  archives: Record<string, MonthlyArchive> | undefined,
  activeMonthKey: string,
  fundTransactions: FundTransaction[] | undefined,
  fallbackMembers: Member[],
  focusMonthKey?: string
): ClosedMonthsFundSummary {
  const targetMonth = focusMonthKey || activeMonthKey;
  const raw = calculateEstablishmentFundSummary(fundTransactions, targetMonth);

  const closedEstByMonth = new Map<string, ClosedMonthEstablishmentInfo>();
  const sortedArchives = Object.entries(archives || {})
    .filter(([key, arch]) => isClosedMonthArchive(arch, key))
    .sort(([, a], [, b]) => (a.archivedAt || '').localeCompare(b.archivedAt || ''));

  for (const [, arch] of sortedArchives) {
    if (arch.monthKey === activeMonthKey) continue;
    const mList =
      Array.isArray(arch.membersSnapshot) && arch.membersSnapshot.length > 0
        ? arch.membersSnapshot
        : fallbackMembers;
    const calc = calculateMonthlySummary(arch, mList);
    const eCalc = calc.expenseHeadCalcs.find(
      (e) => e.head.id === 'exp_establishment' || e.head.name.trim().includes('সংস্থাপন')
    );
    if (!eCalc || eCalc.effectiveTotal <= 0) continue;
    const byMember = new Map<string, { member: Member; amount: number }>();
    let sum = 0;
    calc.rows.forEach((r) => {
      const share = round2(Math.max(0, Number(r.fixedCostBreakdown[eCalc.head.id] ?? 0)));
      if (share > 0) {
        byMember.set(r.member.id, { member: r.member, amount: share });
        sum = round2(sum + share);
      }
    });
    if (sum <= 0) continue;
    closedEstByMonth.set(arch.monthKey, {
      total: round2(eCalc.effectiveTotal || sum),
      headName: eCalc.head.name,
      isArchived: true,
      byMember,
    });
  }

  let autoMonthlyAllTime = 0;
  closedEstByMonth.forEach((info) => {
    autoMonthlyAllTime = round2(autoMonthlyAllTime + info.total);
  });

  let legacyMonthlyAllTime = 0;
  let totalAdmission = 0;
  let totalDeposits = 0;
  let totalSpent = 0;
  let monthSpent = 0;
  let monthLegacyMonthly = 0;
  let monthAdmission = 0;
  let monthDeposits = 0;

  for (const tx of fundTransactions || []) {
    const amt = Math.max(0, Number(tx.amount) || 0);
    if (amt <= 0) continue;
    const mk = tx.monthKey || tx.date.slice(0, 7);
    if (tx.type === 'expense') {
      totalSpent = round2(totalSpent + amt);
      if (mk === targetMonth) monthSpent = round2(monthSpent + amt);
    } else if (tx.type === 'admission_fee') {
      totalAdmission = round2(totalAdmission + amt);
      if (mk === targetMonth) monthAdmission = round2(monthAdmission + amt);
    } else if (tx.type === 'deposit') {
      totalDeposits = round2(totalDeposits + amt);
      if (mk === targetMonth) monthDeposits = round2(monthDeposits + amt);
    } else if (tx.type === 'monthly_fee') {
      if (!closedEstByMonth.has(mk)) {
        legacyMonthlyAllTime = round2(legacyMonthlyAllTime + amt);
        if (mk === targetMonth) {
          monthLegacyMonthly = round2(monthLegacyMonthly + amt);
        }
      }
    }
  }

  const totalMonthlyFeesAllTime = round2(autoMonthlyAllTime + legacyMonthlyAllTime);
  const totalPooledCollected = round2(
    totalMonthlyFeesAllTime + totalAdmission + totalDeposits
  );
  const remainingBalance = round2(totalPooledCollected - totalSpent);
  const focusMonthAuto = closedEstByMonth.get(targetMonth);
  const monthMonthlyFees = focusMonthAuto ? focusMonthAuto.total : monthLegacyMonthly;
  const monthCollectedAmount = round2(monthMonthlyFees + monthAdmission + monthDeposits);

  return {
    ...raw,
    totalPooledCollected,
    totalPooledSpent: totalSpent,
    remainingBalance,
    totalMonthlyFeesAllTime,
    totalAdmissionFeesAllTime: totalAdmission,
    totalDepositsAllTime: totalDeposits,
    monthCollectedAmount,
    monthMonthlyFees,
    monthAdmissionFees: monthAdmission,
    monthDeposits,
    monthSpentAmount: monthSpent,
    autoMonthlyAllTime,
    legacyMonthlyAllTime,
    autoMonthCount: closedEstByMonth.size,
    totalAdmission,
    totalDeposits,
    closedEstByMonth,
  };
}

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
