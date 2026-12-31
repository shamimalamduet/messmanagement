import React, { useMemo, useState } from 'react';
import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Home,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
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
import { calculateMonthlySummary, round2 } from '../utils/calculations';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatTaka,
  getDhakaDateString,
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
  onAddRentPayment,
  onUpdateRentPayment,
  onDeleteRentPayment,
  onCollectBatchRentPayments,
  onSetMemberRentShare,
  onApplyRentHeadFromArchive,
  onOpenMonthlySummary,
  onToast,
}) => {
  const showMemberPhotos = settings.showMemberPhotos !== false;
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(activeMonth.monthKey);

  // Add payment form state
  const [formDate, setFormDate] = useState<string>(() => getDhakaDateString());
  const [formMonthKey, setFormMonthKey] = useState<string>(activeMonth.monthKey);
  const [formMemberId, setFormMemberId] = useState<string>(() => {
    const first = [...members].filter((m) => m.enabled).sort((a, b) => a.order - b.order)[0];
    return first?.id || members[0]?.id || '';
  });
  const [formAmount, setFormAmount] = useState<string>('');
  const [formNote, setFormNote] = useState<string>('');

  // Ledger filter state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [memberFilter, setMemberFilter] = useState<string>('ALL');

  // Inline rent target editor (active month only)
  const [editingTargetMemberId, setEditingTargetMemberId] = useState<string | null>(null);
  const [targetDraft, setTargetDraft] = useState<string>('');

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
    const archiveMatch = Object.values(archives).find(
      (arch) => arch?.monthKey === effectiveMonthKey && arch.backupType !== 'manual_backup'
    );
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

  // Paid totals indexed by monthKey -> memberId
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
      Object.values(archives).find(
        (a) => a?.monthKey === prevKey && a.backupType !== 'manual_backup'
      ) || Object.values(archives).find((a) => a?.monthKey === prevKey);
    const prevPaidMap = paymentsByMonthAndMember.get(prevKey) || new Map<string, number>();

    let prevHead: ExpenseHead | null = null;
    const prevTargetByMember = new Map<string, number>();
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
    prevPaidMap.forEach((v) => {
      paidTotal = round2(paidTotal + v);
    });
    const remainingTotal = round2(Math.max(0, targetTotal - paidTotal));

    if (targetTotal <= 0 && paidTotal <= 0) return null;
    return {
      monthKey: prevKey,
      prevHead,
      targetTotal,
      paidTotal,
      remainingTotal,
      prevPaidMap,
      prevTargetByMember,
    };
  }, [availableMonthKeys, effectiveMonthKey, archives, members, paymentsByMonthAndMember]);

  // Per-member status rows for the selected month
  const memberMonthRows = useMemo(() => {
    const headId = rentHeadCalc?.head.id || '';
    const seenIds = new Set<string>();
    const rows: Array<{
      member: Member;
      targetAmount: number;
      paidAmount: number;
      remainingAmount: number;
      isPaid: boolean;
      isCustomShare: boolean;
      latestPayment: HouseRentPayment | null;
      paymentCount: number;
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
      const paidAmount = round2(selectedMonthPaidMap.get(item.member.id) || 0);
      const remainingAmount = round2(Math.max(0, item.targetAmount - paidAmount));
      const memberPayments = houseRentPayments
        .filter((p) => p.monthKey === effectiveMonthKey && p.memberId === item.member.id)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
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
          remainingAmount,
          isPaid: item.targetAmount > 0 && remainingAmount <= 0.01,
          isCustomShare,
          latestPayment: memberPayments[0] || null,
          paymentCount: memberPayments.length,
        });
      }
    }

    // Include any member who paid in this month even if missing from snapshot
    selectedMonthPaidMap.forEach((paidAmt, memberId) => {
      if (seenIds.has(memberId) || paidAmt <= 0) return;
      const memberPayments = houseRentPayments
        .filter((p) => p.monthKey === effectiveMonthKey && p.memberId === memberId)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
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
        remainingAmount: 0,
        isPaid: true,
        isCustomShare: false,
        latestPayment: memberPayments[0] || null,
        paymentCount: memberPayments.length,
      });
    });

    return rows;
  }, [
    rentHeadCalc,
    monthSummaryCalc,
    sortedMembers,
    selectedMonthPaidMap,
    houseRentPayments,
    effectiveMonthKey,
    memberByIdMap,
  ]);

  const monthTotals = useMemo(() => {
    const targetTotal = round2(memberMonthRows.reduce((s, r) => s + r.targetAmount, 0));
    const paidTotal = round2(memberMonthRows.reduce((s, r) => s + r.paidAmount, 0));
    const remainingTotal = round2(memberMonthRows.reduce((s, r) => s + r.remainingAmount, 0));
    const dueCount = memberMonthRows.filter((r) => r.remainingAmount > 0.01).length;
    const paidCount = memberMonthRows.filter((r) => r.isPaid).length;
    const eligibleCount = memberMonthRows.filter((r) => r.targetAmount > 0).length;
    const pct = targetTotal > 0 ? Math.min(100, Math.round((paidTotal / targetTotal) * 100)) : 0;
    return { targetTotal, paidTotal, remainingTotal, dueCount, paidCount, eligibleCount, pct };
  }, [memberMonthRows]);

  // All-time member-wise rent payment summary
  const allTimeSummary = useMemo(() => {
    interface Acc {
      memberId: string;
      member?: Member;
      name: string;
      order: number;
      totalPaid: number;
      paymentCount: number;
      monthsSet: Set<string>;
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
        paymentCount: 0,
        monthsSet: new Set<string>(),
        selectedMonthPaid: 0,
        selectedMonthTarget: 0,
      });
    });

    for (const p of houseRentPayments) {
      const amt = Math.max(0, Number(p.amount) || 0);
      if (amt <= 0) continue;
      let acc = map.get(p.memberId);
      if (!acc) {
        acc = {
          memberId: p.memberId,
          member: memberByIdMap.get(p.memberId),
          name: p.memberName || p.memberId,
          order: 5000,
          totalPaid: 0,
          paymentCount: 0,
          monthsSet: new Set<string>(),
          selectedMonthPaid: 0,
          selectedMonthTarget: 0,
        };
        map.set(p.memberId, acc);
      }
      acc.totalPaid = round2(acc.totalPaid + amt);
      acc.paymentCount += 1;
      if (p.monthKey) acc.monthsSet.add(p.monthKey);
      if (p.monthKey === effectiveMonthKey) {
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

    const grandTotalPaid = round2(rows.reduce((s, r) => s + r.totalPaid, 0));
    const grandSelectedPaid = round2(rows.reduce((s, r) => s + r.selectedMonthPaid, 0));
    const grandSelectedTarget = round2(rows.reduce((s, r) => s + r.selectedMonthTarget, 0));
    const grandPaymentsCount = rows.reduce((s, r) => s + r.paymentCount, 0);

    return { rows, grandTotalPaid, grandSelectedPaid, grandSelectedTarget, grandPaymentsCount };
  }, [sortedMembers, houseRentPayments, memberByIdMap, effectiveMonthKey, memberMonthRows]);

  const pendingDueRows = useMemo(
    () => memberMonthRows.filter((r) => r.remainingAmount > 0.01),
    [memberMonthRows]
  );

  // Filtered ledger list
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

  const handleSubmitNewPayment = (e: React.FormEvent) => {
    e.preventDefault();
    guardManagerAction(() => {
      if (!formMemberId) {
        onToast('দয়া করে সদস্য নির্বাচন করুন।', 'error');
        return;
      }
      const amt = parseBnOrEnNumber(formAmount);
      if (Number.isNaN(amt) || amt <= 0) {
        onToast('সঠিক টাকার পরিমাণ লিখুন।', 'error');
        return;
      }
      const targetMem = memberByIdMap.get(formMemberId);
      const chosenMonthKey = /^\d{4}-\d{2}$/.test(formMonthKey)
        ? formMonthKey
        : formDate.slice(0, 7) || effectiveMonthKey;
      onAddRentPayment({
        date: formDate || getDhakaDateString(),
        monthKey: chosenMonthKey,
        memberId: formMemberId,
        memberName: targetMem?.name || 'বর্ডার',
        amount: round2(amt),
        note: formNote.trim() ? toBnDigits(formNote.trim()) : '',
      });
      setFormAmount('');
      setFormNote('');
    });
  };

  const handleQuickCollectMember = (member: Member, amount: number) => {
    guardManagerAction(() => {
      if (amount <= 0) return;
      onAddRentPayment({
        date: getDhakaDateString(),
        monthKey: effectiveMonthKey,
        memberId: member.id,
        memberName: member.name,
        amount: round2(amount),
        note: `${formatBengaliMonth(effectiveMonthKey)} বাসা ভাড়া পরিশোধ`,
      });
    });
  };

  const handleCollectAllDue = () => {
    guardManagerAction(() => {
      if (pendingDueRows.length === 0) {
        onToast('এই মাসের সবার বাসা ভাড়া পরিশোধ হয়ে গেছে!', 'info');
        return;
      }
      onCollectBatchRentPayments(
        pendingDueRows.map((r) => ({
          memberId: r.member.id,
          memberName: r.member.name,
          amount: round2(r.remainingAmount),
        })),
        effectiveMonthKey,
        `${formatBengaliMonth(effectiveMonthKey)} বাসা ভাড়া পরিশোধ`
      );
    });
  };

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
      ['মাস', formatBengaliMonth(effectiveMonthKey)],
      ['মোট নির্ধারিত', formatTaka(Math.round(monthTotals.targetTotal))],
      ['মোট আদায়', formatTaka(Math.round(monthTotals.paidTotal))],
      ['মোট বাকি', formatTaka(Math.round(monthTotals.remainingTotal))],
      ['পরিশোধিত', `${toBnDigits(monthTotals.paidCount)}/${toBnDigits(monthTotals.eligibleCount)} জন`],
    ];
    const memberLines = memberMonthRows.map((r, idx) => {
      const statusText = r.isPaid
        ? '✓ পরিশোধিত'
        : r.remainingAmount > 0
        ? `বাকি ${formatTaka(Math.round(r.remainingAmount))}`
        : '-';
      return `${toBnDigits(idx + 1)}. ${r.member.name}: জমা ${formatTaka(
        Math.round(r.paidAmount)
      )}${r.targetAmount > 0 ? ` / ${formatTaka(Math.round(r.targetAmount))}` : ''} (${statusText})`;
    });
    return [
      `🏠 *বাসা ভাড়ার হিসাব — ${settings.messName}*`,
      ...wrapCodeBlock(formatAlignedKeyValueBlock(infoPairs, { style: 'colon', minLabelWidth: 13 })),
      '📋 সদস্যভিত্তিক বিবরণ:',
      ...memberLines,
    ].join('\n');
  };

  return (
    <div className="space-y-5">
      {/* Month Selection & Quick Action Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <Home className="w-5 h-5 text-teal-700 shrink-0" />
            <span>বাসা ভাড়ার হিসাব ({formatBengaliMonth(effectiveMonthKey)})</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            কে কত টাকা বাসা ভাড়া দিয়েছে, কার কত বাকি এবং যেকোনো হিসাব এডিট/আপডেট করুন
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={effectiveMonthKey}
            onChange={(e) => {
              setSelectedMonthKey(e.target.value);
              setFormMonthKey(e.target.value);
            }}
            className="min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-semibold text-slate-800"
          >
            {availableMonthKeys.map((mk) => (
              <option key={mk} value={mk}>
                {formatBengaliMonth(mk)}
                {mk === activeMonth.monthKey ? ' (চলতি)' : ''}
              </option>
            ))}
          </select>
          {onOpenMonthlySummary && (
            <button
              type="button"
              onClick={onOpenMonthlySummary}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition cursor-pointer"
            >
              মোট খরচের হিসাব দেখুন
            </button>
          )}
        </div>
      </div>

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-600">
            নির্ধারিত মোট ভাড়া
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-slate-900 font-mono-num">
            {formatTaka(monthTotals.targetTotal)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {rentHeadCalc
              ? `${toBnDigits(monthTotals.eligibleCount)} জন সদস্যের ভাড়া`
              : 'মোট খরচের হিসাবে ভাড়া সেট করা হয়নি'}
          </div>
        </div>

        <div className="bg-white border border-emerald-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-emerald-800">
            এই মাসে আদায় হয়েছে
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-emerald-700 font-mono-num">
            {formatTaka(monthTotals.paidTotal)}
          </div>
          <div className="text-[11px] text-emerald-700/80 mt-1 font-medium">
            {monthTotals.targetTotal > 0
              ? `${toBnDigits(monthTotals.pct)}% আদায় (${toBnDigits(monthTotals.paidCount)}/${toBnDigits(monthTotals.eligibleCount)} জন)`
              : `${toBnDigits(memberMonthRows.filter((r) => r.paidAmount > 0).length)} জন জমা দিয়েছে`}
          </div>
        </div>

        <div className="bg-white border border-rose-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-rose-800">বাকি আছে</div>
          <div
            className={`mt-1 text-xl sm:text-2xl font-bold font-mono-num ${
              monthTotals.remainingTotal > 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {formatTaka(monthTotals.remainingTotal)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            {monthTotals.dueCount > 0
              ? `${toBnDigits(monthTotals.dueCount)} জন সদস্যের বাকি আছে`
              : 'কোনো বাকি নেই'}
          </div>
        </div>

        <div className="bg-white border border-teal-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-teal-800">
            সর্বমোট আদায় (সব মাস)
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-bold text-teal-800 font-mono-num">
            {formatTaka(allTimeSummary.grandTotalPaid)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            মোট {toBnDigits(allTimeSummary.grandPaymentsCount)} টি পেমেন্ট এন্ট্রি
          </div>
        </div>
      </div>

      {/* Previous Month Reference Banner (e.g., December shown inside January) */}
      {prevMonthReference && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs sm:text-sm font-bold text-amber-950">
              গত মাসের রেফারেন্স — {formatBengaliMonth(prevMonthReference.monthKey)}
            </div>
            <div className="text-xs text-amber-900 font-mono-num">
              নির্ধারিত: <strong>{formatTaka(prevMonthReference.targetTotal)}</strong> · আদায়:{' '}
              <strong className="text-emerald-800">{formatTaka(prevMonthReference.paidTotal)}</strong> ·
              বাকি:{' '}
              <strong
                className={
                  prevMonthReference.remainingTotal > 0 ? 'text-rose-700' : 'text-emerald-800'
                }
              >
                {formatTaka(prevMonthReference.remainingTotal)}
              </strong>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {isViewingActiveMonth &&
              prevMonthReference.prevHead &&
              prevMonthReference.targetTotal > 0 &&
              monthTotals.targetTotal <= 0 &&
              onApplyRentHeadFromArchive && (
                <button
                  type="button"
                  onClick={() =>
                    guardManagerAction(() =>
                      onApplyRentHeadFromArchive(
                        prevMonthReference.prevHead!,
                        prevMonthReference.monthKey
                      )
                    )
                  }
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  গত মাসের নির্ধারিত ভাড়া কপি করুন
                </button>
              )}
            <button
              type="button"
              onClick={() => {
                setSelectedMonthKey(prevMonthReference.monthKey);
                setFormMonthKey(prevMonthReference.monthKey);
              }}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-amber-300 bg-white hover:bg-amber-100/60 text-amber-900 text-xs font-semibold transition cursor-pointer"
            >
              {formatBengaliMonth(prevMonthReference.monthKey)} দেখুন
            </button>
          </div>
        </div>
      )}

      {/* Section 1: Selected Month Member-wise Rent Status (Inline Editable Target + Quick Collect) */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              {formatBengaliMonth(effectiveMonthKey)} — সদস্যভিত্তিক বাসা ভাড়া (আদায় ও বাকি)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {isViewingActiveMonth && rentHeadCalc
                ? 'নির্ধারিত ভাড়া সরাসরি এডিট করলে মাসিক সামারির "মোট খরচের হিসাব" টেবিলেও আপডেট হবে'
                : 'মাসিক সামারি থেকে নির্ধারিত ভাড়া না থাকলেও নিচের ফর্ম থেকে জমা এন্ট্রি ও এডিট করতে পারবেন'}
            </p>
          </div>
          {pendingDueRows.length > 0 && (
            <button
              type="button"
              onClick={handleCollectAllDue}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
            >
              {isManagerLocked && <Lock className="w-3.5 h-3.5" />}
              <ArrowDownToLine className="w-4 h-4" />
              <span>
                বাকি সবার জমা নিন ({toBnDigits(pendingDueRows.length)} জন ·{' '}
                {formatTaka(monthTotals.remainingTotal)})
              </span>
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[640px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                <th className="py-3 px-4 w-12">ক্রম</th>
                <th className="py-3 px-3">সদস্যের নাম</th>
                <th className="py-3 px-3 text-right">নির্ধারিত ভাড়া</th>
                <th className="py-3 px-3 text-right">জমা দিয়েছে</th>
                <th className="py-3 px-3 text-right">বাকি</th>
                <th className="py-3 px-4 text-right">অ্যাকশন</th>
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
                        ? 'bg-emerald-50/30 hover:bg-emerald-50/60'
                        : 'hover:bg-slate-50'
                    }
                  >
                    <td className="py-2.5 px-4 text-xs font-mono-num text-slate-500">
                      {toBnDigits(idx + 1)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <MemberAvatar member={row.member} show={showMemberPhotos} size="xs" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-slate-900 text-xs sm:text-sm">
                              {row.member.name}
                            </span>
                            {!row.member.enabled && (
                              <span className="text-[10px] font-semibold text-slate-400">
                                (নিষ্ক্রিয়)
                              </span>
                            )}
                          </div>
                          {prevMonthReference && (() => {
                            const pTarget = prevMonthReference.prevTargetByMember.get(row.member.id) || 0;
                            const pPaid = prevMonthReference.prevPaidMap.get(row.member.id) || 0;
                            if (pTarget <= 0 && pPaid <= 0) return null;
                            const pDue = round2(Math.max(0, pTarget - pPaid));
                            return (
                              <div className="text-[10.5px] text-slate-500 font-mono-num">
                                গত মাস: নির্ধারিত {formatTaka(pTarget)} · জমা {formatTaka(pPaid)}
                                {pDue > 0.01 ? (
                                  <span className="text-rose-600 font-semibold">
                                    {' '}
                                    (বাকি {formatTaka(pDue)})
                                  </span>
                                ) : null}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs sm:text-sm">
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
                            <span className="text-[10px] font-semibold text-teal-700">কাস্টম</span>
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
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs sm:text-sm font-bold text-emerald-700">
                      {row.paidAmount > 0 ? (
                        <span>
                          {formatTaka(row.paidAmount)}
                          {row.paymentCount > 1 && (
                            <span className="text-[10.5px] font-medium text-slate-500 ml-1">
                              ({toBnDigits(row.paymentCount)} বার)
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-400 font-normal">৳০</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-xs sm:text-sm font-bold">
                      {row.isPaid ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 text-xs font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          পরিশোধিত
                        </span>
                      ) : row.remainingAmount > 0.01 ? (
                        <span className="text-rose-700">{formatTaka(row.remainingAmount)}</span>
                      ) : (
                        <span className="text-slate-400 font-normal">-</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        {row.remainingAmount > 0.01 && (
                          <button
                            type="button"
                            onClick={() => handleQuickCollectMember(row.member, row.remainingAmount)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap"
                          >
                            {formatTaka(row.remainingAmount)} জমা নিন
                          </button>
                        )}
                        {row.latestPayment && (
                          <button
                            type="button"
                            onClick={() => openEditModal(row.latestPayment!)}
                            className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-[11.5px] font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                            title="জমার এন্ট্রি এডিট করুন"
                          >
                            <Pencil className="w-3 h-3" />
                            এডিট
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 border-t-2 border-slate-300 text-xs sm:text-sm font-bold text-slate-900">
                <td colSpan={2} className="py-3 px-4">
                  মোট ({formatBengaliMonth(effectiveMonthKey)})
                </td>
                <td className="py-3 px-3 text-right font-mono-num">
                  {formatTaka(monthTotals.targetTotal)}
                </td>
                <td className="py-3 px-3 text-right font-mono-num text-emerald-800">
                  {formatTaka(monthTotals.paidTotal)}
                </td>
                <td className="py-3 px-3 text-right font-mono-num text-rose-700">
                  {formatTaka(monthTotals.remainingTotal)}
                </td>
                <td className="py-3 px-4" />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {/* Section 2: Add Payment Form + Editable Payment History Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Add House Rent Payment Form */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6">
          <div className="pb-4 border-b border-slate-100">
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              নতুন বাসা ভাড়া জমা এন্ট্রি
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              পুরো বা আংশিক (কিস্তিতে) ভাড়া পরিশোধের হিসাব যুক্ত করুন
            </p>
          </div>

          <form onSubmit={handleSubmitNewPayment} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  জমার তারিখ
                </label>
                <input
                  type="date"
                  required
                  value={formDate}
                  onChange={(e) => setFormDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  কোন মাসের ভাড়া?
                </label>
                <input
                  type="month"
                  required
                  value={formMonthKey}
                  onChange={(e) => setFormMonthKey(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                সদস্য / বর্ডার
              </label>
              <select
                required
                value={formMemberId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setFormMemberId(nextId);
                  const rowMatch = memberMonthRows.find((r) => r.member.id === nextId);
                  if (rowMatch && rowMatch.remainingAmount > 0 && !formAmount) {
                    setFormAmount(toBnDigits(rowMatch.remainingAmount));
                  }
                }}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
              >
                <option value="">সদস্য নির্বাচন করুন</option>
                {sortedMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                    {!m.enabled ? ' (নিষ্ক্রিয়)' : ''}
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
                value={formAmount}
                onChange={(e) => setFormAmount(sanitizeBnNumberInput(e.target.value, true))}
                placeholder="যেমন: ৩৫০০"
                className="w-full min-h-[44px] px-3.5 rounded-xl border-2 border-slate-300 text-base font-extrabold font-bn-num text-slate-950"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                নোট / মাধ্যম (ঐচ্ছিক)
              </label>
              <input
                type="text"
                maxLength={200}
                value={formNote}
                onChange={(e) => setFormNote(e.target.value)}
                placeholder="যেমন: বিকাশ, নগদ, হাতে জমা, আংশিক..."
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <button
              type="submit"
              className="w-full min-h-[46px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {isManagerLocked && <Lock className="w-3.5 h-3.5" />}
              <Plus className="w-4 h-4" />
              বাসা ভাড়া জমা সেভ করুন
            </button>
          </form>
        </section>

        {/* Right: Searchable & Editable Payment Ledger */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  বাসা ভাড়া পেমেন্ট খাতা ({toBnDigits(filteredPayments.length)} টি এন্ট্রি)
                </h3>
                <p className="text-xs text-slate-500">
                  ফিল্টারকৃত মোট:{' '}
                  <strong className="font-mono-num text-emerald-700">
                    {formatTaka(filteredLedgerTotal)}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(buildRentWhatsAppText());
                    onToast(
                      ok ? '📋 বাসা ভাড়ার রিপোর্ট কপি হয়েছে!' : 'কপি করা যায়নি।',
                      ok ? 'success' : 'error'
                    );
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  রিপোর্ট কপি
                </button>
                <a
                  href={buildWhatsAppShareUrl(buildRentWhatsAppText())}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  WhatsApp
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="নাম, নোট বা তারিখ..."
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="sm:col-span-3 min-h-[40px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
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
                className="sm:col-span-4 min-h-[40px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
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

          {filteredPayments.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {houseRentPayments.length === 0
                ? 'এখনো কোনো বাসা ভাড়া জমা রেকর্ড হয়নি। উপরের "জমা নিন" বা বাম পাশের ফর্ম দিয়ে শুরু করুন।'
                : 'ফিল্টারের সাথে কোনো এন্ট্রি পাওয়া যায়নি।'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left min-w-[540px]">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                    <th className="py-2.5 px-3">তারিখ / মাস</th>
                    <th className="py-2.5 px-3">সদস্য</th>
                    <th className="py-2.5 px-3">নোট</th>
                    <th className="py-2.5 px-3 text-right">টাকা</th>
                    <th className="py-2.5 px-3 text-right w-24">এডিট</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPayments.map((payment) => {
                    const memberObj = memberByIdMap.get(payment.memberId);
                    return (
                      <tr key={payment.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 whitespace-nowrap">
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
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600 max-w-[160px] truncate">
                          {payment.note || '-'}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-xs sm:text-sm font-bold text-emerald-700 whitespace-nowrap">
                          {formatTaka(payment.amount)}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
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
          )}
        </section>
      </div>

      {/* Section 3: All-Time Cumulative Member-wise House Rent Summary */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              সদস্যভিত্তিক সর্বমোট বাসা ভাড়া হিসাব (এ পর্যন্ত কে কত টাকা দিয়েছে)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              সব মাসের রেকর্ড করা বাসা ভাড়া জমার সমন্বিত সারাংশ
            </p>
          </div>
          <div className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5 font-mono-num">
            সর্বমোট প্রাপ্তি: {formatTaka(allTimeSummary.grandTotalPaid)}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[540px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                <th className="py-3 px-4 w-12">ক্রম</th>
                <th className="py-3 px-3">সদস্যের নাম</th>
                <th className="py-3 px-3 text-center">কত মাস / কয়টি জমা</th>
                <th className="py-3 px-3 text-right">{formatBengaliMonth(effectiveMonthKey)}</th>
                <th className="py-3 px-4 text-right">এ পর্যন্ত মোট জমা</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {allTimeSummary.rows.map((row, idx) => (
                <tr key={row.memberId} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 text-xs font-mono-num text-slate-500">
                    {toBnDigits(idx + 1)}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 text-xs sm:text-sm">
                      {row.member && (
                        <MemberAvatar member={row.member} show={showMemberPhotos} size="xs" />
                      )}
                      <span>{row.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-center text-xs text-slate-600 font-mono-num">
                    {row.paymentCount > 0
                      ? `${toBnDigits(row.monthsSet.size)} মাস (${toBnDigits(row.paymentCount)} বার)`
                      : '-'}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-xs font-semibold">
                    {row.selectedMonthPaid > 0 ? (
                      <span className="text-emerald-700">{formatTaka(row.selectedMonthPaid)}</span>
                    ) : row.selectedMonthTarget > 0 ? (
                      <span className="text-rose-600">বাকি</span>
                    ) : (
                      <span className="text-slate-400">-</span>
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-num text-sm font-bold text-teal-800">
                    {formatTaka(row.totalPaid)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 border-t-2 border-slate-300 text-xs sm:text-sm font-bold text-slate-900">
                <td colSpan={3} className="py-3 px-4">
                  সর্বমোট (সব সদস্য)
                </td>
                <td className="py-3 px-3 text-right font-mono-num text-emerald-800">
                  {formatTaka(allTimeSummary.grandSelectedPaid)}
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-teal-900">
                  {formatTaka(allTimeSummary.grandTotalPaid)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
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
    </div>
  );
};
