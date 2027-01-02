import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Home,
  MessageCircle,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppSettings,
  ExpenseHead,
  HouseRentPayment,
  Member,
  MonthData,
  MonthlyArchive,
} from '../types';
import { calculateMonthlySummary, isClosedMonthArchive, round2 } from '../utils/calculations';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatTaka,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  toBnDigits,
} from '../utils/dateAndFormat';
import { buildWhatsAppShareUrl, copyTextToClipboard } from '../utils/exports';
import { formatAlignedKeyValueBlock, wrapCodeBlock } from '../utils/textTable';
import { MemberAvatar } from './MemberAvatar';

interface HouseRentTabProps {
  members: Member[];
  activeMonth: MonthData;
  archives: Record<string, MonthlyArchive>;
  houseRentPayments: HouseRentPayment[];
  settings: AppSettings;
  isManagerLocked?: boolean;
  onRequireManagerLogin?: () => void;
  onAddRentPayment: (entry: {
    date: string;
    monthKey: string;
    memberId: string;
    memberName: string;
    amount: number;
    note?: string;
  }) => void;
  onUpdateRentPayment: (payment: HouseRentPayment) => void;
  onDeleteRentPayment: (paymentId: string) => void;
  onCollectBatchRentPayments: (
    entries: Array<{ memberId: string; memberName: string; amount: number }>,
    monthKey: string,
    note?: string
  ) => void;
  onSetMemberRentShare?: (headId: string, memberId: string, amount: number | null) => void;
  onApplyRentHeadFromArchive?: (sourceHead: ExpenseHead, sourceMonthKey: string) => void;
  onOpenMonthlySummary?: () => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const isHouseRentHead = (head: { id: string; name: string }) => {
  const name = head.name.trim();
  return head.id === 'exp_rent' || name.includes('বাসা') || name.includes('ভাড়া') || name.includes('ভাড়া');
};

export const HouseRentTab: React.FC<HouseRentTabProps> = ({
  members,
  activeMonth,
  archives,
  houseRentPayments,
  settings,
  isManagerLocked = false,
  onRequireManagerLogin,
  onUpdateRentPayment,
  onDeleteRentPayment,
  onSetMemberRentShare,
  onApplyRentHeadFromArchive,
  onOpenMonthlySummary,
  onToast,
}) => {
  const showMemberPhotos = settings.showMemberPhotos !== false;
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(activeMonth.monthKey);

  // Ledger filter state (only used when legacy manual records exist)
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [memberFilter, setMemberFilter] = useState<string>('ALL');

  // Inline rent target editor (active month only)
  const [editingTargetMemberId, setEditingTargetMemberId] = useState<string | null>(null);
  const [targetDraft, setTargetDraft] = useState<string>('');

  // Unified single-table view mode
  const [viewMode, setViewMode] = useState<'month' | 'report' | 'legacy'>('month');

  // Month-by-month rent history report state (2/3/4/5/ALL closed months)
  const [historyRange, setHistoryRange] = useState<'2' | '3' | '4' | '5' | 'ALL'>('ALL');
  const [reportMemberId, setReportMemberId] = useState<string | null>(null);

  const effectiveViewMode =
    viewMode === 'legacy' && houseRentPayments.length === 0 ? 'month' : viewMode;

  // Edit payment modal state
  const [editingPayment, setEditingPayment] = useState<{
    id: string;
    date: string;
    monthKey: string;
    memberId: string;
    amount: string;
    note: string;
    createdAt: string;
  } | null>(null);

  // Delete confirmation modal state
  const [pendingDelete, setPendingDelete] = useState<HouseRentPayment | null>(null);

  const guardManagerAction = (action: () => void) => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    action();
  };

  const memberByIdMap = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members]
  );

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => a.order - b.order),
    [members]
  );

  // Available months for selector (active + archives + recorded payments)
  const availableMonthKeys = useMemo(() => {
    const set = new Set<string>([activeMonth.monthKey]);
    Object.values(archives).forEach((arch) => {
      if (arch?.monthKey && /^\d{4}-\d{2}$/.test(arch.monthKey)) {
        set.add(arch.monthKey);
      }
    });
    houseRentPayments.forEach((p) => {
      if (p.monthKey && /^\d{4}-\d{2}$/.test(p.monthKey)) {
        set.add(p.monthKey);
      }
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [activeMonth.monthKey, archives, houseRentPayments]);

  const effectiveMonthKey = availableMonthKeys.includes(selectedMonthKey)
    ? selectedMonthKey
    : activeMonth.monthKey;
  const isViewingActiveMonth = effectiveMonthKey === activeMonth.monthKey;

  // Source MonthData & Members for the selected month
  const targetMonthContext = useMemo(() => {
    if (effectiveMonthKey === activeMonth.monthKey) {
      return { monthData: activeMonth, membersList: members };
    }
    const archiveMatch = Object.entries(archives).find(
      ([key, arch]) => arch?.monthKey === effectiveMonthKey && isClosedMonthArchive(arch, key)
    )?.[1];
    if (archiveMatch) {
      return {
        monthData: archiveMatch,
        membersList:
          Array.isArray(archiveMatch.membersSnapshot) && archiveMatch.membersSnapshot.length > 0
            ? archiveMatch.membersSnapshot
            : members,
      };
    }
    return { monthData: null, membersList: members };
  }, [effectiveMonthKey, activeMonth, archives, members]);

  const monthSummaryCalc = useMemo(() => {
    if (!targetMonthContext.monthData) return null;
    return calculateMonthlySummary(targetMonthContext.monthData, targetMonthContext.membersList);
  }, [targetMonthContext]);

  const rentHeadCalc = useMemo(() => {
    if (!monthSummaryCalc) return null;
    return monthSummaryCalc.expenseHeadCalcs.find((e) => isHouseRentHead(e.head)) || null;
  }, [monthSummaryCalc]);

  // Auto-credited house rent shares from CLOSED/ARCHIVED months ONLY ("মাস ক্লোজ ও নতুন মাস শুরু হলে জমা হবে")
  // Running activeMonth is NOT credited yet — only shown as pending/scheduled until month close
  const summaryRentByMonth = useMemo(() => {
    const result = new Map<
      string,
      {
        total: number;
        headId: string;
        byMember: Map<string, { member: Member; amount: number }>;
      }
    >();

    const extractForMonth = (monthData: MonthData, membersList: Member[]) => {
      const calc = calculateMonthlySummary(monthData, membersList);
      const rCalc = calc.expenseHeadCalcs.find((e) => isHouseRentHead(e.head));
      if (!rCalc || rCalc.effectiveTotal <= 0) return null;
      const byMember = new Map<string, { member: Member; amount: number }>();
      let sum = 0;
      calc.rows.forEach((r) => {
        const share = round2(Math.max(0, Number(r.fixedCostBreakdown[rCalc.head.id] ?? 0)));
        if (share > 0) {
          byMember.set(r.member.id, { member: r.member, amount: share });
          sum = round2(sum + share);
        }
      });
      if (sum <= 0) return null;
      return { total: round2(rCalc.effectiveTotal || sum), headId: rCalc.head.id, byMember };
    };

    // Only real closed months count as deposited (excludes manual backups & same-month resets)
    const sortedArchives = Object.entries(archives)
      .filter(([key, a]) => isClosedMonthArchive(a, key))
      .sort(([, a], [, b]) => (a.archivedAt || '').localeCompare(b.archivedAt || ''));

    for (const [, arch] of sortedArchives) {
      if (arch.monthKey === activeMonth.monthKey) continue;
      const mList =
        Array.isArray(arch.membersSnapshot) && arch.membersSnapshot.length > 0
          ? arch.membersSnapshot
          : members;
      const extracted = extractForMonth(arch, mList);
      if (extracted) {
        result.set(arch.monthKey, extracted);
      }
    }

    return result;
  }, [activeMonth.monthKey, archives, members]);

  // Legacy manual payments indexed by monthKey -> memberId (used ONLY when no summary rent exists, preventing double-counting)
  const paymentsByMonthAndMember = useMemo(() => {
    const map = new Map<string, Map<string, number>>();
    for (const p of houseRentPayments) {
      const amt = Math.max(0, Number(p.amount) || 0);
      if (amt <= 0) continue;
      const mk = p.monthKey || p.date.slice(0, 7);
      if (!map.has(mk)) map.set(mk, new Map());
      const mMap = map.get(mk)!;
      mMap.set(p.memberId, round2((mMap.get(p.memberId) || 0) + amt));
    }
    return map;
  }, [houseRentPayments]);

  const selectedMonthSummaryRent = summaryRentByMonth.get(effectiveMonthKey) || null;
  const selectedMonthPaidMap = useMemo(
    () => paymentsByMonthAndMember.get(effectiveMonthKey) || new Map<string, number>(),
    [paymentsByMonthAndMember, effectiveMonthKey]
  );

  // Previous month reference (e.g., December shown as reference when viewing January)
  const prevMonthReference = useMemo(() => {
    const priorKeys = availableMonthKeys
      .filter((mk) => mk < effectiveMonthKey)
      .sort((a, b) => b.localeCompare(a));
    if (priorKeys.length === 0) return null;

    const prevKey = priorKeys[0];
    const prevArchive =
      Object.entries(archives).find(
        ([key, a]) => a?.monthKey === prevKey && isClosedMonthArchive(a, key)
      )?.[1] || Object.values(archives).find((a) => a?.monthKey === prevKey);
    const prevSummaryRent = summaryRentByMonth.get(prevKey) || null;
    const prevLegacyPaidMap = paymentsByMonthAndMember.get(prevKey) || new Map<string, number>();

    let prevHead: ExpenseHead | null = null;
    const prevTargetByMember = new Map<string, number>();
    const prevPaidMap = new Map<string, number>();
    let targetTotal = 0;

    if (prevArchive) {
      const pMembers =
        Array.isArray(prevArchive.membersSnapshot) && prevArchive.membersSnapshot.length > 0
          ? prevArchive.membersSnapshot
          : members;
      const pCalc = calculateMonthlySummary(prevArchive, pMembers);
      const pRentCalc = pCalc.expenseHeadCalcs.find((e) => isHouseRentHead(e.head));
      if (pRentCalc) {
        prevHead = pRentCalc.head;
        targetTotal = round2(pRentCalc.effectiveTotal);
        pCalc.rows.forEach((r) => {
          const share = round2(Math.max(0, Number(r.fixedCostBreakdown[pRentCalc.head.id] ?? 0)));
          prevTargetByMember.set(r.member.id, share);
        });
      }
    }

    let paidTotal = 0;
    if (prevSummaryRent && prevSummaryRent.total > 0) {
      // Auto-credited from Monthly Summary — no double counting
      prevSummaryRent.byMember.forEach((entry, memberId) => {
        prevPaidMap.set(memberId, entry.amount);
        paidTotal = round2(paidTotal + entry.amount);
      });
    } else {
      prevLegacyPaidMap.forEach((v, memberId) => {
        prevPaidMap.set(memberId, v);
        paidTotal = round2(paidTotal + v);
      });
    }

    if (targetTotal <= 0 && paidTotal <= 0) return null;
    return {
      monthKey: prevKey,
      prevHead,
      targetTotal,
      paidTotal,
      isAutoSynced: Boolean(prevSummaryRent && prevSummaryRent.total > 0),
      prevPaidMap,
      prevTargetByMember,
    };
  }, [availableMonthKeys, effectiveMonthKey, archives, members, summaryRentByMonth, paymentsByMonthAndMember]);

  // Per-member status rows for the selected month (auto-credited from Monthly Summary)
  const memberMonthRows = useMemo(() => {
    const headId = rentHeadCalc?.head.id || '';
    const seenIds = new Set<string>();
    const rows: Array<{
      member: Member;
      targetAmount: number;
      paidAmount: number;
      isPaid: boolean;
      source: 'auto_closed' | 'pending_close' | 'legacy_manual' | 'none';
      isCustomShare: boolean;
      legacyPaymentCount: number;
    }> = [];

    const sourceList = monthSummaryCalc
      ? monthSummaryCalc.rows.map((r) => ({
          member: r.member,
          targetAmount: headId ? round2(Math.max(0, Number(r.fixedCostBreakdown[headId] ?? 0))) : 0,
        }))
      : sortedMembers
          .filter((m) => m.enabled || (selectedMonthPaidMap.get(m.id) || 0) > 0)
          .map((m) => ({ member: m, targetAmount: 0 }));

    for (const item of sourceList) {
      seenIds.add(item.member.id);
      const legacyPaid = round2(selectedMonthPaidMap.get(item.member.id) || 0);
      const memberPayments = houseRentPayments.filter(
        (p) => p.monthKey === effectiveMonthKey && p.memberId === item.member.id
      );

      // Closed/archived month -> auto-credited (never double-counted with legacy manual payments)
      // Running activeMonth -> NOT credited yet until month close (unless legacy manual exists)
      const isClosedCredited = Boolean(selectedMonthSummaryRent && item.targetAmount > 0);
      const source: 'auto_closed' | 'pending_close' | 'legacy_manual' | 'none' = isClosedCredited
        ? 'auto_closed'
        : legacyPaid > 0
        ? 'legacy_manual'
        : item.targetAmount > 0
        ? 'pending_close'
        : 'none';
      const paidAmount = isClosedCredited ? item.targetAmount : legacyPaid;

      const isCustomShare = Boolean(
        rentHeadCalc &&
          rentHeadCalc.head.customMemberAmounts &&
          rentHeadCalc.head.customMemberAmounts[item.member.id] !== undefined
      );
      if (item.targetAmount > 0 || paidAmount > 0 || item.member.enabled) {
        rows.push({
          member: item.member,
          targetAmount: item.targetAmount,
          paidAmount,
          isPaid: isClosedCredited || legacyPaid > 0,
          source,
          isCustomShare,
          legacyPaymentCount: memberPayments.length,
        });
      }
    }

    // Include any member who has legacy payment in this month even if missing from snapshot
    selectedMonthPaidMap.forEach((paidAmt, memberId) => {
      if (seenIds.has(memberId) || paidAmt <= 0) return;
      const memberPayments = houseRentPayments.filter(
        (p) => p.monthKey === effectiveMonthKey && p.memberId === memberId
      );
      const fallbackMember: Member = memberByIdMap.get(memberId) || {
        id: memberId,
        name: memberPayments[0]?.memberName || memberId,
        enabled: false,
        order: 999,
      };
      rows.push({
        member: fallbackMember,
        targetAmount: 0,
        paidAmount: round2(paidAmt),
        isPaid: true,
        source: 'legacy_manual',
        isCustomShare: false,
        legacyPaymentCount: memberPayments.length,
      });
    });

    return rows;
  }, [
    rentHeadCalc,
    monthSummaryCalc,
    selectedMonthSummaryRent,
    sortedMembers,
    selectedMonthPaidMap,
    houseRentPayments,
    effectiveMonthKey,
    memberByIdMap,
  ]);

  const monthTotals = useMemo(() => {
    const targetTotal = round2(memberMonthRows.reduce((s, r) => s + r.targetAmount, 0));
    const paidTotal = round2(memberMonthRows.reduce((s, r) => s + r.paidAmount, 0));
    const paidCount = memberMonthRows.filter((r) => r.isPaid).length;
    const eligibleCount = memberMonthRows.filter((r) => r.targetAmount > 0).length;
    return { targetTotal, paidTotal, paidCount, eligibleCount };
  }, [memberMonthRows]);

  // All-time member-wise rent summary (auto-synced summary months + non-overlapping legacy months)
  const allTimeSummary = useMemo(() => {
    interface Acc {
      memberId: string;
      member?: Member;
      name: string;
      order: number;
      totalPaid: number;
      autoMonths: number;
      monthsSet: Set<string>;
      byMonth: Record<string, number>;
      selectedMonthPaid: number;
      selectedMonthTarget: number;
    }

    const map = new Map<string, Acc>();
    sortedMembers.forEach((m) => {
      map.set(m.id, {
        memberId: m.id,
        member: m,
        name: m.name,
        order: m.order ?? 999,
        totalPaid: 0,
        autoMonths: 0,
        monthsSet: new Set<string>(),
        byMonth: {},
        selectedMonthPaid: 0,
        selectedMonthTarget: 0,
      });
    });

    const getOrCreateAcc = (memberId: string, fallbackName: string, fallbackMember?: Member) => {
      let acc = map.get(memberId);
      if (!acc) {
        acc = {
          memberId,
          member: fallbackMember || memberByIdMap.get(memberId),
          name: fallbackName || memberByIdMap.get(memberId)?.name || memberId,
          order: 5000,
          totalPaid: 0,
          autoMonths: 0,
          monthsSet: new Set<string>(),
          byMonth: {},
          selectedMonthPaid: 0,
          selectedMonthTarget: 0,
        };
        map.set(memberId, acc);
      }
      return acc;
    };

    // Track (monthKey::memberId) covered by auto-summary so legacy manual rows never double-count
    const coveredKeys = new Set<string>();
    const allCreditedMonths = new Set<string>();
    const monthTotals: Record<string, number> = {};

    summaryRentByMonth.forEach((info, mk) => {
      allCreditedMonths.add(mk);
      info.byMember.forEach((entry, memberId) => {
        coveredKeys.add(`${mk}::${memberId}`);
        const acc = getOrCreateAcc(memberId, entry.member.name, entry.member);
        acc.totalPaid = round2(acc.totalPaid + entry.amount);
        acc.byMonth[mk] = round2((acc.byMonth[mk] || 0) + entry.amount);
        monthTotals[mk] = round2((monthTotals[mk] || 0) + entry.amount);
        acc.autoMonths += 1;
        acc.monthsSet.add(mk);
        if (mk === effectiveMonthKey) {
          acc.selectedMonthPaid = round2(acc.selectedMonthPaid + entry.amount);
        }
      });
    });

    // Legacy manual payments only for (monthKey, memberId) NOT already covered by Monthly Summary
    for (const p of houseRentPayments) {
      const amt = Math.max(0, Number(p.amount) || 0);
      if (amt <= 0) continue;
      const mk = p.monthKey || p.date.slice(0, 7);
      if (coveredKeys.has(`${mk}::${p.memberId}`)) continue;
      allCreditedMonths.add(mk);
      const acc = getOrCreateAcc(p.memberId, p.memberName);
      acc.totalPaid = round2(acc.totalPaid + amt);
      acc.byMonth[mk] = round2((acc.byMonth[mk] || 0) + amt);
      monthTotals[mk] = round2((monthTotals[mk] || 0) + amt);
      acc.monthsSet.add(mk);
      if (mk === effectiveMonthKey) {
        acc.selectedMonthPaid = round2(acc.selectedMonthPaid + amt);
      }
    }

    memberMonthRows.forEach((r) => {
      const acc = map.get(r.member.id);
      if (acc) {
        acc.selectedMonthTarget = r.targetAmount;
      }
    });

    const rows = Array.from(map.values())
      .filter((r) => r.member?.enabled || r.totalPaid > 0 || r.selectedMonthTarget > 0)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

    const creditedMonths = Array.from(allCreditedMonths).sort((a, b) => a.localeCompare(b));
    const grandTotalPaid = round2(rows.reduce((s, r) => s + r.totalPaid, 0));
    const grandSelectedPaid = round2(rows.reduce((s, r) => s + r.selectedMonthPaid, 0));
    const grandSelectedTarget = round2(rows.reduce((s, r) => s + r.selectedMonthTarget, 0));

    return {
      rows,
      creditedMonths,
      monthTotals,
      grandTotalPaid,
      grandSelectedPaid,
      grandSelectedTarget,
      autoMonthCount: summaryRentByMonth.size,
      totalCreditedMonthCount: allCreditedMonths.size,
    };
  }, [sortedMembers, summaryRentByMonth, houseRentPayments, memberByIdMap, effectiveMonthKey, memberMonthRows]);

  // Filtered month columns for the past 2/3/4/5/all months report
  const reportMonths = useMemo(() => {
    const all = allTimeSummary.creditedMonths;
    if (historyRange === 'ALL') return all;
    const count = Number(historyRange);
    return all.slice(-count);
  }, [allTimeSummary.creditedMonths, historyRange]);

  const reportTotals = useMemo(() => {
    const perMember: Record<string, { total: number; monthCount: number }> = {};
    let grand = 0;
    for (const row of allTimeSummary.rows) {
      let sum = 0;
      let count = 0;
      for (const mk of reportMonths) {
        const val = row.byMonth[mk] || 0;
        if (val > 0) {
          sum = round2(sum + val);
          count += 1;
        }
      }
      perMember[row.memberId] = { total: sum, monthCount: count };
      grand = round2(grand + sum);
    }
    return { perMember, grand };
  }, [allTimeSummary.rows, reportMonths]);

  const selectedReportMemberRow = useMemo(
    () =>
      reportMemberId
        ? allTimeSummary.rows.find((r) => r.memberId === reportMemberId) || null
        : null,
    [allTimeSummary.rows, reportMemberId]
  );

  const buildMemberHistoryShareText = (row: (typeof allTimeSummary.rows)[number]) => {
    const monthsToShow = [...reportMonths].reverse();
    const mStats = reportTotals.perMember[row.memberId] || { total: 0, monthCount: 0 };
    const lines = monthsToShow.map((mk) => {
      const amt = row.byMonth[mk] || 0;
      return `• ${formatBengaliMonth(mk)}: ${amt > 0 ? formatTaka(amt) : '—'}`;
    });
    const activeTargetRow = memberMonthRows.find((m) => m.member.id === row.memberId);
    if (isViewingActiveMonth && activeTargetRow && activeTargetRow.targetAmount > 0 && !(row.byMonth[activeMonth.monthKey] > 0)) {
      lines.unshift(
        `• ${formatBengaliMonth(activeMonth.monthKey)}: ${formatTaka(activeTargetRow.targetAmount)} (চলমান · মাস শেষে জমা)`
      );
    }
    return [
      `🏠 *বাসা ভাড়ার রিপোর্ট — ${row.name}*`,
      `_${settings.messName}_`,
      ...wrapCodeBlock(
        formatAlignedKeyValueBlock(
          [
            ['মাস সংখ্যা', `${toBnDigits(mStats.monthCount)} মাস`],
            ['মোট জমা', formatTaka(mStats.total)],
          ],
          { style: 'colon', minLabelWidth: 12 }
        )
      ),
      ...(lines.length > 0 ? ['মাসভিত্তিক বিবরণ:', ...lines] : ['কোনো ক্লোজড মাসের ভাড়া রেকর্ড নেই।']),
    ].join('\n');
  };

  const buildMatrixReportShareText = () => {
    const rangeLabel =
      historyRange === 'ALL'
        ? 'সকল ক্লোজড মাস'
        : `বিগত ${toBnDigits(Number(historyRange))} মাস`;
    const memberLines = allTimeSummary.rows.map((row) => {
      const mTotal = reportTotals.perMember[row.memberId]?.total || 0;
      const monthBreakdown = reportMonths
        .map((mk) => {
          const v = row.byMonth[mk] || 0;
          return `${formatBengaliMonth(mk).split(' ')[0]}: ${v > 0 ? formatTaka(v) : '-'}`;
        })
        .join(', ');
      return `• ${row.name}: ${formatTaka(mTotal)}${monthBreakdown ? ` (${monthBreakdown})` : ''}`;
    });
    return [
      `🏠 *মাসভিত্তিক বাসা ভাড়া রিপোর্ট (${rangeLabel})*`,
      `_${settings.messName}_`,
      ...wrapCodeBlock(
        formatAlignedKeyValueBlock(
          [
            ['সর্বমোট জমা', formatTaka(reportTotals.grand)],
            ['মাস সংখ্যা', `${toBnDigits(reportMonths.length)} মাস`],
          ],
          { style: 'colon', minLabelWidth: 12 }
        )
      ),
      ...memberLines,
    ].join('\n');
  };

  // Filtered legacy manual ledger list (kept for cleanup/audit only)
  const sortedPayments = useMemo(
    () =>
      [...houseRentPayments].sort(
        (a, b) =>
          b.monthKey.localeCompare(a.monthKey) ||
          b.date.localeCompare(a.date) ||
          b.createdAt.localeCompare(a.createdAt)
      ),
    [houseRentPayments]
  );

  const filteredPayments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedPayments.filter((p) => {
      if (monthFilter !== 'ALL' && p.monthKey !== monthFilter) return false;
      if (memberFilter !== 'ALL' && p.memberId !== memberFilter) return false;
      if (!q) return true;
      const mName = (memberByIdMap.get(p.memberId)?.name || p.memberName || '').toLowerCase();
      const note = (p.note || '').toLowerCase();
      const dt = formatBengaliDate(p.date).toLowerCase();
      const mk = formatBengaliMonth(p.monthKey).toLowerCase();
      const amtStr = `${p.amount} ${toBnDigits(p.amount)}`;
      return (
        mName.includes(q) ||
        note.includes(q) ||
        dt.includes(q) ||
        mk.includes(q) ||
        amtStr.includes(q)
      );
    });
  }, [sortedPayments, monthFilter, memberFilter, searchQuery, memberByIdMap]);

  const filteredLedgerTotal = useMemo(
    () => round2(filteredPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0)),
    [filteredPayments]
  );

  const openTargetEditor = (memberId: string, currentVal: number) => {
    guardManagerAction(() => {
      if (!isViewingActiveMonth || !rentHeadCalc || !onSetMemberRentShare) return;
      setEditingTargetMemberId(memberId);
      setTargetDraft(currentVal > 0 ? toBnDigits(currentVal) : '');
    });
  };

  const commitTargetEdit = (memberId: string) => {
    if (!rentHeadCalc || !onSetMemberRentShare) {
      setEditingTargetMemberId(null);
      return;
    }
    const raw = targetDraft.trim();
    if (raw === '') {
      onSetMemberRentShare(rentHeadCalc.head.id, memberId, null);
      setEditingTargetMemberId(null);
      onToast('স্বয়ংক্রিয় সমান/নির্ধারিত ভাড়া ফিরিয়ে আনা হয়েছে।', 'info');
      return;
    }
    const parsed = parseBnOrEnNumber(raw);
    if (Number.isNaN(parsed) || parsed < 0) {
      onToast('সঠিক টাকার পরিমাণ লিখুন।', 'error');
      return;
    }
    onSetMemberRentShare(rentHeadCalc.head.id, memberId, round2(parsed));
    setEditingTargetMemberId(null);
    onToast('✅ নির্ধারিত বাসা ভাড়া আপডেট হয়েছে (মাসিক সামারিতেও সিঙ্ক হয়েছে)।', 'success');
  };

  const openEditModal = (payment: HouseRentPayment) => {
    guardManagerAction(() => {
      setEditingPayment({
        id: payment.id,
        date: payment.date,
        monthKey: payment.monthKey,
        memberId: payment.memberId,
        amount: toBnDigits(payment.amount),
        note: payment.note || '',
        createdAt: payment.createdAt,
      });
    });
  };

  const handleSaveEditPayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPayment) return;
    const amt = parseBnOrEnNumber(editingPayment.amount);
    if (Number.isNaN(amt) || amt <= 0) {
      onToast('সঠিক টাকার পরিমাণ লিখুন।', 'error');
      return;
    }
    const mem = memberByIdMap.get(editingPayment.memberId);
    onUpdateRentPayment({
      id: editingPayment.id,
      date: editingPayment.date,
      monthKey: editingPayment.monthKey,
      memberId: editingPayment.memberId,
      memberName: mem?.name || 'বর্ডার',
      amount: round2(amt),
      note: editingPayment.note.trim() ? toBnDigits(editingPayment.note.trim()) : '',
      createdAt: editingPayment.createdAt,
    });
    setEditingPayment(null);
  };

  const buildRentWhatsAppText = () => {
    const infoPairs: Array<[string, string]> = [
      ['মাস', `${formatBengaliMonth(effectiveMonthKey)}${isViewingActiveMonth ? ' (চলমান)' : ' (ক্লোজড)'}`],
      ['নির্ধারিত ভাড়া', formatTaka(Math.round(monthTotals.targetTotal))],
      ['জমা হয়েছে', formatTaka(Math.round(monthTotals.paidTotal))],
      ['সর্বমোট জমা (ক্লোজড মাস)', formatTaka(Math.round(allTimeSummary.grandTotalPaid))],
    ];
    const memberLines = memberMonthRows.map((r, idx) => {
      const statusText =
        r.source === 'auto_closed'
          ? '✓ জমা হয়েছে'
          : r.source === 'legacy_manual'
          ? '✓ পূর্বের রেকর্ড'
          : r.source === 'pending_close'
          ? 'চলমান (মাস শেষে জমা)'
          : '-';
      return `${toBnDigits(idx + 1)}. ${r.member.name}: ${formatTaka(
        Math.round(r.source === 'pending_close' ? r.targetAmount : r.paidAmount)
      )} (${statusText})`;
    });
    return [
      `🏠 *বাসা ভাড়ার হিসাব — ${settings.messName}*`,
      ...wrapCodeBlock(formatAlignedKeyValueBlock(infoPairs, { style: 'colon', minLabelWidth: 16 })),
      `📋 সদস্যভিত্তিক বিবরণ (${isViewingActiveMonth ? 'মাস ক্লোজ হলে অটো জমা হবে' : 'ক্লোজড মাসের জমা'}):`,
      ...memberLines,
    ].join('\n');
  };

  const activeShareText =
    effectiveViewMode === 'report' ? buildMatrixReportShareText() : buildRentWhatsAppText();

  const canCopyPrevRentTarget = Boolean(
    isViewingActiveMonth &&
      prevMonthReference?.prevHead &&
      prevMonthReference.targetTotal > 0 &&
      monthTotals.targetTotal <= 0 &&
      onApplyRentHeadFromArchive
  );

  return (
    <div className="space-y-4">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-0.5">
        <div>
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 flex items-center gap-2">
            <Home className="w-5 h-5 text-teal-700 shrink-0" />
            <span>বাসা ভাড়া</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            মাস ক্লোজ হলেই কেবল সেই মাসের ভাড়া অটো জমা হয় · চলতি মাস শেষে যোগ হবে
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canCopyPrevRentTarget && prevMonthReference?.prevHead && (
            <button
              type="button"
              onClick={() =>
                guardManagerAction(() =>
                  onApplyRentHeadFromArchive!(
                    prevMonthReference.prevHead!,
                    prevMonthReference.monthKey
                  )
                )
              }
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
              গত মাসের ভাড়া কপি
            </button>
          )}
          {onOpenMonthlySummary && (
            <button
              type="button"
              onClick={onOpenMonthlySummary}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer"
            >
              মাসিক সামারি
            </button>
          )}
        </div>
      </div>

      {/* Top 4 KPI Cards (aligned to active viewMode) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {effectiveViewMode === 'report' ? (
          <>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-500">দেখানো ক্লোজড মাস</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 font-mono-num tabular-nums">
                {toBnDigits(reportMonths.length)} মাস
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {historyRange === 'ALL'
                  ? 'সব ক্লোজড মাস'
                  : `বিগত ${toBnDigits(Number(historyRange))} মাস`}
              </div>
            </div>

            <div className="bg-white border border-emerald-200 rounded-2xl p-4">
              <div className="text-xs font-medium text-emerald-700">নির্বাচিত সময়ে জমা</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-emerald-700 font-mono-num tabular-nums">
                {formatTaka(reportTotals.grand)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                সব সদস্য মিলিয়ে
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-500">সদস্য সংখ্যা</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 font-mono-num tabular-nums">
                {toBnDigits(allTimeSummary.rows.length)} জন
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                নামে ক্লিক করে বিবরণ দেখুন
              </div>
            </div>

            <div className="bg-white border border-teal-200 rounded-2xl p-4">
              <div className="text-xs font-medium text-teal-700">সর্বমোট জমা (সব মাস)</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-teal-800 font-mono-num tabular-nums">
                {formatTaka(allTimeSummary.grandTotalPaid)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                ক্লোজড মাস: {toBnDigits(allTimeSummary.autoMonthCount)} টি
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-500">
                নির্ধারিত ভাড়া · {isViewingActiveMonth ? 'চলমান' : 'ক্লোজড'}
              </div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 font-mono-num tabular-nums">
                {formatTaka(monthTotals.targetTotal)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {rentHeadCalc
                  ? `${toBnDigits(monthTotals.eligibleCount)} জন সদস্য`
                  : 'সামারিতে ভাড়া সেট করা হয়নি'}
              </div>
            </div>

            <div className="bg-white border border-emerald-200 rounded-2xl p-4">
              <div className="text-xs font-medium text-emerald-700">এই মাসে জমা</div>
              <div
                className={`mt-1 text-xl sm:text-2xl font-bold font-mono-num tabular-nums ${
                  monthTotals.paidTotal > 0 ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {formatTaka(monthTotals.paidTotal)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                {selectedMonthSummaryRent
                  ? `জমা সম্পন্ন · ${toBnDigits(monthTotals.paidCount)} জন`
                  : isViewingActiveMonth
                  ? 'মাস শেষে অটো জমা হবে'
                  : monthTotals.paidTotal > 0
                  ? `${toBnDigits(monthTotals.paidCount)} জনের পূর্বের রেকর্ড`
                  : 'কোনো জমা নেই'}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-medium text-slate-500">জমাকৃত মাস</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-teal-700 font-mono-num tabular-nums">
                {toBnDigits(allTimeSummary.totalCreditedMonthCount)} মাস
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                ক্লোজড মাস: {toBnDigits(allTimeSummary.autoMonthCount)} টি
              </div>
            </div>

            <div className="bg-white border border-teal-200 rounded-2xl p-4">
              <div className="text-xs font-medium text-teal-700">সর্বমোট জমা</div>
              <div className="mt-1 text-xl sm:text-2xl font-bold text-teal-800 font-mono-num tabular-nums">
                {formatTaka(allTimeSummary.grandTotalPaid)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                চলতি মাস শেষে যোগ হবে
              </div>
            </div>
          </>
        )}
      </div>

      {/* Unified Single Table Card */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {/* Card Header: Segmented Switch + Share Actions */}
        <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl self-start max-w-full overflow-x-auto">
              <button
                type="button"
                onClick={() => setViewMode('month')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                  effectiveViewMode === 'month'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                মাসিক হিসাব
              </button>
              <button
                type="button"
                onClick={() => setViewMode('report')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                  effectiveViewMode === 'report'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                মাস অনুযায়ী রিপোর্ট
              </button>
              {houseRentPayments.length > 0 && (
                <button
                  type="button"
                  onClick={() => setViewMode('legacy')}
                  className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                    effectiveViewMode === 'legacy'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  পুরোনো রেকর্ড ({toBnDigits(houseRentPayments.length)})
                </button>
              )}
            </div>

            {effectiveViewMode !== 'legacy' && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(activeShareText);
                    onToast(
                      ok
                        ? effectiveViewMode === 'report'
                          ? 'মাসভিত্তিক বাসা ভাড়া রিপোর্ট কপি হয়েছে।'
                          : 'বাসা ভাড়ার রিপোর্ট কপি হয়েছে।'
                        : 'কপি করা যায়নি।',
                      ok ? 'success' : 'error'
                    );
                  }}
                  className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  কপি
                </button>
                <a
                  href={buildWhatsAppShareUrl(activeShareText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
              </div>
            )}
          </div>

          {/* Contextual Toolbar for Active Mode */}
          {effectiveViewMode === 'month' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                <select
                  value={effectiveMonthKey}
                  onChange={(e) => setSelectedMonthKey(e.target.value)}
                  className="min-h-[36px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  {availableMonthKeys.map((mk) => (
                    <option key={mk} value={mk}>
                      {formatBengaliMonth(mk)}
                      {mk === activeMonth.monthKey ? ' (চলমান)' : ' (জমা)'}
                    </option>
                  ))}
                </select>
                <span>
                  {isViewingActiveMonth ? 'চলমান · মাস শেষে জমা' : 'ক্লোজড · অটো জমা হয়েছে'}
                </span>
              </div>

              {prevMonthReference && (
                <button
                  type="button"
                  onClick={() => setSelectedMonthKey(prevMonthReference.monthKey)}
                  className="text-xs text-slate-600 hover:text-teal-700 font-medium inline-flex items-center gap-1 self-start sm:self-auto whitespace-nowrap cursor-pointer font-mono-num tabular-nums"
                >
                  <span>
                    গত মাস ({formatBengaliMonth(prevMonthReference.monthKey)}):{' '}
                    <strong className="text-emerald-700">
                      {formatTaka(prevMonthReference.paidTotal)}
                    </strong>{' '}
                    জমা
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
            </div>
          )}

          {effectiveViewMode === 'report' && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="inline-flex items-center p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
                {(
                  [
                    { id: '2', label: '২ মাস' },
                    { id: '3', label: '৩ মাস' },
                    { id: '4', label: '৪ মাস' },
                    { id: '5', label: '৫ মাস' },
                    { id: 'ALL', label: 'সব মাস' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setHistoryRange(opt.id)}
                    className={`min-h-[30px] px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                      historyRange === opt.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="text-xs text-slate-500">
                নামে ক্লিক করে ব্যক্তিগত রিপোর্ট · মোট{' '}
                <strong className="text-teal-800 font-mono-num tabular-nums">
                  {formatTaka(reportTotals.grand)}
                </strong>
              </div>
            </div>
          )}

          {effectiveViewMode === 'legacy' && (
            <div className="space-y-2.5 pt-1">
              <div className="text-xs text-slate-500">
                সামারিতে থাকা মাসগুলো ডাবল-কাউন্ট হয় না · ফিল্টারকৃত যোগফল:{' '}
                <strong className="font-mono-num tabular-nums text-slate-800">
                  {formatTaka(filteredLedgerTotal)}
                </strong>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-5 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="নাম, নোট বা তারিখ..."
                    className="w-full min-h-[38px] pl-9 pr-3 rounded-lg border border-slate-200 text-xs"
                  />
                </div>
                <select
                  value={monthFilter}
                  onChange={(e) => setMonthFilter(e.target.value)}
                  className="sm:col-span-3 min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="ALL">সব মাস</option>
                  {availableMonthKeys.map((mk) => (
                    <option key={mk} value={mk}>
                      {formatBengaliMonth(mk)}
                    </option>
                  ))}
                </select>
                <select
                  value={memberFilter}
                  onChange={(e) => setMemberFilter(e.target.value)}
                  className="sm:col-span-4 min-h-[38px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-800"
                >
                  <option value="ALL">সব সদস্য</option>
                  {sortedMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}
        </div>

        {/* Table Body Area (only one table rendered at a time) */}
        {effectiveViewMode === 'month' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[540px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                  <th className="py-3 px-4 w-12">ক্রম</th>
                  <th className="py-3 px-3">সদস্যের নাম</th>
                  <th className="py-3 px-3 text-right">নির্ধারিত ভাড়া</th>
                  <th className="py-3 px-3 text-right">জমা</th>
                  <th className="py-3 px-4 text-right">অবস্থা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {memberMonthRows.map((row, idx) => {
                  const isEditingTarget = editingTargetMemberId === row.member.id;
                  return (
                    <tr
                      key={row.member.id}
                      className={
                        row.isPaid
                          ? 'bg-emerald-50/25 hover:bg-emerald-50/50 transition-colors'
                          : 'hover:bg-slate-50 transition-colors'
                      }
                    >
                      <td className="py-2.5 px-4 text-xs font-mono-num tabular-nums text-slate-500">
                        {toBnDigits(idx + 1)}
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => setReportMemberId(row.member.id)}
                          className="flex items-center gap-2 text-left group cursor-pointer"
                          title="মাসভিত্তিক ভাড়া রিপোর্ট দেখুন"
                        >
                          <MemberAvatar member={row.member} show={showMemberPhotos} size="xs" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-semibold text-slate-900 group-hover:text-teal-700 text-xs sm:text-sm transition-colors">
                                {row.member.name}
                              </span>
                              {!row.member.enabled && (
                                <span className="text-[11px] text-slate-400">(নিষ্ক্রিয়)</span>
                              )}
                            </div>
                            {prevMonthReference && (() => {
                              const pPaid = prevMonthReference.prevPaidMap.get(row.member.id) || 0;
                              if (pPaid <= 0) return null;
                              return (
                                <div className="text-[11px] text-slate-500 font-mono-num tabular-nums">
                                  গত মাস: {formatTaka(pPaid)} জমা
                                </div>
                              );
                            })()}
                          </div>
                        </button>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-xs sm:text-sm">
                        {isEditingTarget ? (
                          <div className="inline-flex items-center gap-1 justify-end">
                            <input
                              type="text"
                              inputMode="decimal"
                              autoFocus
                              value={targetDraft}
                              onChange={(e) =>
                                setTargetDraft(sanitizeBnNumberInput(e.target.value, true))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitTargetEdit(row.member.id);
                                if (e.key === 'Escape') setEditingTargetMemberId(null);
                              }}
                              placeholder="স্বয়ংক্রিয়"
                              className="w-24 px-2 py-1 rounded-lg border-2 border-teal-600 text-right text-xs font-bold text-slate-900"
                            />
                            <button
                              type="button"
                              onClick={() => commitTargetEdit(row.member.id)}
                              className="w-7 h-7 rounded-lg bg-teal-700 text-white inline-flex items-center justify-center hover:bg-teal-800 cursor-pointer"
                              title="সেভ করুন"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingTargetMemberId(null)}
                              className="w-7 h-7 rounded-lg border border-slate-200 bg-white text-slate-600 inline-flex items-center justify-center hover:bg-slate-100 cursor-pointer"
                              title="বাতিল"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 justify-end">
                            <span className="font-semibold text-slate-800">
                              {row.targetAmount > 0 ? formatTaka(row.targetAmount) : '৳০'}
                            </span>
                            {row.isCustomShare && (
                              <span className="text-[11px] font-medium text-teal-700">কাস্টম</span>
                            )}
                            {isViewingActiveMonth && rentHeadCalc && onSetMemberRentShare && (
                              <button
                                type="button"
                                onClick={() => openTargetEditor(row.member.id, row.targetAmount)}
                                className="w-6 h-6 rounded-md text-slate-400 hover:text-teal-700 hover:bg-teal-50 inline-flex items-center justify-center transition cursor-pointer"
                                title="নির্ধারিত ভাড়া এডিট করুন"
                                aria-label={`${row.member.name}-এর নির্ধারিত ভাড়া এডিট করুন`}
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-xs sm:text-sm font-bold text-emerald-700">
                        {row.paidAmount > 0 ? (
                          <span>{formatTaka(row.paidAmount)}</span>
                        ) : (
                          <span className="text-slate-400 font-normal">৳০</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {row.source === 'auto_closed' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 text-xs font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            জমা হয়েছে
                          </span>
                        ) : row.source === 'pending_close' ? (
                          <span className="text-amber-700 text-xs font-medium">
                            মাস শেষে জমা
                          </span>
                        ) : row.source === 'legacy_manual' ? (
                          <span className="text-slate-600 text-xs font-medium">
                            পূর্বের রেকর্ড
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs sm:text-sm font-bold text-slate-900">
                  <td colSpan={2} className="py-3 px-4">
                    মোট ({formatBengaliMonth(effectiveMonthKey)})
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num tabular-nums">
                    {formatTaka(monthTotals.targetTotal)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-num tabular-nums text-emerald-800">
                    {formatTaka(monthTotals.paidTotal)}
                  </td>
                  <td className="py-3 px-4 text-right text-xs font-semibold text-emerald-800">
                    {monthTotals.paidCount > 0 ? `${toBnDigits(monthTotals.paidCount)} জন জমা` : '—'}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {effectiveViewMode === 'report' && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left min-w-[520px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                  <th className="py-3 px-4 w-11">ক্রম</th>
                  <th className="py-3 px-3 min-w-[160px]">সদস্যের নাম</th>
                  {reportMonths.length === 0 ? (
                    <th className="py-3 px-3 text-center text-slate-400">ক্লোজড মাস নেই</th>
                  ) : (
                    reportMonths.map((mk) => (
                      <th key={mk} className="py-3 px-3 text-right whitespace-nowrap">
                        {formatBengaliMonth(mk)}
                      </th>
                    ))
                  )}
                  <th className="py-3 px-4 text-right whitespace-nowrap">
                    মোট ({toBnDigits(reportMonths.length)} মাস)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {allTimeSummary.rows.map((row, idx) => {
                  const stats = reportTotals.perMember[row.memberId] || { total: 0, monthCount: 0 };
                  return (
                    <tr
                      key={row.memberId}
                      onClick={() => setReportMemberId(row.memberId)}
                      className="hover:bg-teal-50/40 transition-colors cursor-pointer"
                    >
                      <td className="py-2.5 px-4 text-xs font-mono-num tabular-nums text-slate-500">
                        {toBnDigits(idx + 1)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-semibold text-slate-900 text-xs sm:text-sm min-w-0">
                            {row.member && (
                              <MemberAvatar member={row.member} show={showMemberPhotos} size="xs" />
                            )}
                            <span className="truncate">{row.name}</span>
                          </div>
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        </div>
                      </td>
                      {reportMonths.length === 0 ? (
                        <td className="py-2.5 px-3 text-center text-xs text-slate-400">—</td>
                      ) : (
                        reportMonths.map((mk) => {
                          const amt = row.byMonth[mk] || 0;
                          return (
                            <td
                              key={mk}
                              className="py-2.5 px-3 text-right font-mono-num tabular-nums text-xs whitespace-nowrap"
                            >
                              {amt > 0 ? (
                                <span className="font-semibold text-emerald-700">
                                  {formatTaka(amt)}
                                </span>
                              ) : (
                                <span className="text-slate-300">—</span>
                              )}
                            </td>
                          );
                        })
                      )}
                      <td className="py-2.5 px-4 text-right font-mono-num tabular-nums text-sm font-bold text-teal-800 whitespace-nowrap">
                        {formatTaka(stats.total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="bg-slate-50 border-t border-slate-200 text-xs sm:text-sm font-bold text-slate-900">
                  <td colSpan={2} className="py-3 px-4">
                    সর্বমোট (সব সদস্য)
                  </td>
                  {reportMonths.length === 0 ? (
                    <td className="py-3 px-3 text-center text-slate-400">—</td>
                  ) : (
                    reportMonths.map((mk) => (
                      <td
                        key={mk}
                        className="py-3 px-3 text-right font-mono-num tabular-nums text-emerald-800 whitespace-nowrap"
                      >
                        {formatTaka(allTimeSummary.monthTotals[mk] || 0)}
                      </td>
                    ))
                  )}
                  <td className="py-3 px-4 text-right font-mono-num tabular-nums text-teal-900 whitespace-nowrap">
                    {formatTaka(reportTotals.grand)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {effectiveViewMode === 'legacy' && (
          filteredPayments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              ফিল্টারের সাথে কোনো পুরোনো এন্ট্রি পাওয়া যায়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left min-w-[540px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                    <th className="py-2.5 px-4">তারিখ / মাস</th>
                    <th className="py-2.5 px-3">সদস্য</th>
                    <th className="py-2.5 px-3">নোট</th>
                    <th className="py-2.5 px-3 text-right">টাকা</th>
                    <th className="py-2.5 px-4 text-right w-24">এডিট</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((payment) => {
                    const memberObj = memberByIdMap.get(payment.memberId);
                    const isCoveredBySummary = Boolean(
                      summaryRentByMonth.get(payment.monthKey)?.byMember.has(payment.memberId)
                    );
                    return (
                      <tr key={payment.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="text-xs font-semibold text-slate-900">
                            {formatBengaliDate(payment.date).split(',')[0]}
                          </div>
                          <div className="text-[11px] text-teal-700 font-medium">
                            {formatBengaliMonth(payment.monthKey)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2">
                            {memberObj && (
                              <MemberAvatar
                                member={memberObj}
                                show={showMemberPhotos}
                                size="xs"
                              />
                            )}
                            <span className="text-xs sm:text-sm font-semibold text-slate-900">
                              {memberObj?.name || payment.memberName}
                            </span>
                            {isCoveredBySummary && (
                              <span className="text-[11px] text-slate-400">
                                (সামারিতে অটো যুক্ত)
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 max-w-[180px] truncate">
                          {payment.note || '—'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num tabular-nums text-xs sm:text-sm font-bold text-slate-700 whitespace-nowrap">
                          {formatTaka(payment.amount)}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openEditModal(payment)}
                              className="w-8 h-8 rounded-lg text-slate-600 hover:text-teal-700 hover:bg-teal-50 inline-flex items-center justify-center transition cursor-pointer"
                              title="এডিট করুন"
                              aria-label="ভাড়া এন্ট্রি এডিট করুন"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                guardManagerAction(() => setPendingDelete(payment))
                              }
                              className="w-8 h-8 rounded-lg text-rose-600 hover:bg-rose-50 inline-flex items-center justify-center transition cursor-pointer"
                              title="মুছে ফেলুন"
                              aria-label="ভাড়া এন্ট্রি মুছে ফেলুন"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        )}
      </section>

      {/* Edit Rent Payment Modal */}
      {editingPayment && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          onClick={() => setEditingPayment(null)}
        >
          <div
            className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">বাসা ভাড়া পেমেন্ট এডিট</h3>
              <button
                type="button"
                onClick={() => setEditingPayment(null)}
                className="w-8 h-8 rounded-lg hover:bg-slate-100 inline-flex items-center justify-center text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEditPayment} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">তারিখ</label>
                  <input
                    type="date"
                    required
                    value={editingPayment.date}
                    onChange={(e) =>
                      setEditingPayment((prev) =>
                        prev ? { ...prev, date: e.target.value } : null
                      )
                    }
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    ভাড়ার মাস
                  </label>
                  <input
                    type="month"
                    required
                    value={editingPayment.monthKey}
                    onChange={(e) =>
                      setEditingPayment((prev) =>
                        prev ? { ...prev, monthKey: e.target.value } : null
                      )
                    }
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">সদস্য</label>
                <select
                  required
                  value={editingPayment.memberId}
                  onChange={(e) =>
                    setEditingPayment((prev) =>
                      prev ? { ...prev, memberId: e.target.value } : null
                    )
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  {sortedMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  টাকার পরিমাণ (৳)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={editingPayment.amount}
                  onChange={(e) =>
                    setEditingPayment((prev) =>
                      prev
                        ? { ...prev, amount: sanitizeBnNumberInput(e.target.value, true) }
                        : null
                    )
                  }
                  className="w-full min-h-[44px] px-3.5 rounded-xl border-2 border-slate-300 text-base font-extrabold font-bn-num text-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  নোট / মাধ্যম
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={editingPayment.note}
                  onChange={(e) =>
                    setEditingPayment((prev) =>
                      prev ? { ...prev, note: e.target.value } : null
                    )
                  }
                  placeholder="যেমন: বিকাশ, নগদ..."
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingPayment(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer"
                >
                  আপডেট সেভ করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {pendingDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-[2px] p-4"
          onClick={() => setPendingDelete(null)}
        >
          <div
            className="w-full max-w-sm bg-white rounded-2xl border border-slate-200 shadow-2xl p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 className="text-base font-bold text-slate-900">ভাড়ার এন্ট্রি মুছে ফেলবেন?</h3>
              <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                <strong>{memberByIdMap.get(pendingDelete.memberId)?.name || pendingDelete.memberName}</strong>-এর{' '}
                <strong>{formatBengaliMonth(pendingDelete.monthKey)}</strong> মাসের{' '}
                <strong className="text-rose-700 font-mono-num">
                  {formatTaka(pendingDelete.amount)}
                </strong>{' '}
                পেমেন্ট রেকর্ড স্থায়ীভাবে মুছে ফেলা হবে।
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingDelete(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteRentPayment(pendingDelete.id);
                  setPendingDelete(null);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                হ্যাঁ, মুছে ফেলুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Per-Member Month-by-Month House Rent Breakdown Modal */}
      {selectedReportMemberRow && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setReportMemberId(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                {selectedReportMemberRow.member && (
                  <MemberAvatar
                    member={selectedReportMemberRow.member}
                    show={showMemberPhotos}
                    size="sm"
                  />
                )}
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-slate-900 truncate">
                    {selectedReportMemberRow.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    মাসভিত্তিক বাসা ভাড়া রিপোর্ট ({historyRange === 'ALL' ? 'সব ক্লোজড মাস' : `বিগত ${toBnDigits(Number(historyRange))} মাস`})
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReportMemberId(null)}
                aria-label="বন্ধ করুন"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {(() => {
                const activeTargetRow = memberMonthRows.find(
                  (m) => m.member.id === selectedReportMemberRow.memberId
                );
                const showActivePending =
                  isViewingActiveMonth &&
                  activeTargetRow &&
                  activeTargetRow.targetAmount > 0 &&
                  !(selectedReportMemberRow.byMonth[activeMonth.monthKey] > 0);
                const descMonths = [...reportMonths].reverse();
                if (descMonths.length === 0 && !showActivePending) {
                  return (
                    <div className="p-5 text-center text-xs text-slate-500">
                      এখনো কোনো ক্লোজড মাসের ভাড়া জমা রেকর্ড নেই।
                    </div>
                  );
                }
                return (
                  <>
                    {showActivePending && (
                      <div className="px-4 py-2.5 bg-amber-50/70 flex items-center justify-between gap-2 text-xs sm:text-sm">
                        <div>
                          <div className="font-semibold text-slate-900">
                            {formatBengaliMonth(activeMonth.monthKey)}
                          </div>
                          <div className="text-[11px] text-amber-700">
                            চলমান · মাস শেষে জমা হবে
                          </div>
                        </div>
                        <span className="font-mono-num font-bold text-amber-800">
                          {formatTaka(activeTargetRow!.targetAmount)}
                        </span>
                      </div>
                    )}
                    {descMonths.map((mk) => {
                      const amt = selectedReportMemberRow.byMonth[mk] || 0;
                      return (
                        <div
                          key={mk}
                          className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm"
                        >
                          <div>
                            <div className="font-semibold text-slate-900">
                              {formatBengaliMonth(mk)}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {amt > 0 ? 'জমা হয়েছে' : 'কোনো রেকর্ড নেই'}
                            </div>
                          </div>
                          <span
                            className={`font-mono-num font-bold ${
                              amt > 0 ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {amt > 0 ? formatTaka(amt) : '—'}
                          </span>
                        </div>
                      );
                    })}
                  </>
                );
              })()}
            </div>

            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold">
              <span className="text-slate-700">
                মোট জমা ({toBnDigits(reportTotals.perMember[selectedReportMemberRow.memberId]?.monthCount || 0)} মাস)
              </span>
              <span className="font-mono-num text-teal-800">
                {formatTaka(reportTotals.perMember[selectedReportMemberRow.memberId]?.total || 0)}
              </span>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyTextToClipboard(
                    buildMemberHistoryShareText(selectedReportMemberRow)
                  );
                  if (ok) onToast(`${selectedReportMemberRow.name}-এর ভাড়া রিপোর্ট কপি হয়েছে।`, 'success');
                  else onToast('কপি করা যায়নি।', 'error');
                }}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
                কপি
              </button>
              <a
                href={buildWhatsAppShareUrl(buildMemberHistoryShareText(selectedReportMemberRow))}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <MessageCircle className="w-3.5 h-3.5" />
                WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
