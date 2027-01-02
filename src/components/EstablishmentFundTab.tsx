import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Coins,
  Download,
  Image as ImageIcon,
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
  FundTransaction,
  FundTransactionType,
  Member,
  MonthData,
  MonthlyArchive,
} from '../types';
import {
  calculateEstablishmentFundSummary,
  calculateMonthlySummary,
  round2,
} from '../utils/calculations';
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
import { ReceiptPhotoPicker } from './ReceiptPhotoPicker';

interface EstablishmentFundTabProps {
  members: Member[];
  activeMonth: MonthData;
  archives?: Record<string, MonthlyArchive>;
  fundTransactions: FundTransaction[];
  settings: AppSettings;
  isManagerLocked?: boolean;
  onRequireManagerLogin?: () => void;
  onAddFundTransaction: (entry: {
    type: FundTransactionType;
    date: string;
    monthKey?: string;
    amount: number;
    memberId?: string;
    memberName?: string;
    description: string;
    receiptImage?: string;
  }) => void;
  onUpdateFundTransaction: (tx: FundTransaction) => void;
  onDeleteFundTransaction: (txId: string) => void;
  onCollectMonthlyEstablishmentShares: (
    entries: Array<{ memberId: string; amount: number }>,
    monthKey: string,
    descriptionSuffix?: string
  ) => void;
  onOpenMonthlySummary?: () => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

const FUND_TYPE_META: Record<
  FundTransactionType,
  { label: string; badgeClass: string; isInflow: boolean }
> = {
  monthly_fee: {
    label: 'মাসিক সংস্থাপন ফি',
    badgeClass: 'bg-teal-100 text-teal-900 border-teal-200',
    isInflow: true,
  },
  admission_fee: {
    label: 'নতুন বর্ডার ভর্তি ফি',
    badgeClass: 'bg-amber-100 text-amber-900 border-amber-200',
    isInflow: true,
  },
  deposit: {
    label: 'তহবিলে অতিরিক্ত জমা',
    badgeClass: 'bg-emerald-100 text-emerald-900 border-emerald-200',
    isInflow: true,
  },
  expense: {
    label: 'সংস্থাপন তহবিল খরচ',
    badgeClass: 'bg-rose-100 text-rose-900 border-rose-200',
    isInflow: false,
  },
};

export const EstablishmentFundTab: React.FC<EstablishmentFundTabProps> = ({
  members,
  activeMonth,
  archives = {},
  fundTransactions,
  settings,
  isManagerLocked = false,
  onRequireManagerLogin,
  onAddFundTransaction,
  onUpdateFundTransaction,
  onDeleteFundTransaction,
  onOpenMonthlySummary,
  onToast,
}) => {
  const showMemberPhotos = settings.showMemberPhotos !== false;
  const activeMembers = useMemo(
    () => [...members].filter((m) => m.enabled).sort((a, b) => a.order - b.order),
    [members]
  );
  const memberNameMap = useMemo(
    () => new Map(members.map((m) => [m.id, m.name])),
    [members]
  );
  const memberByIdMap = useMemo(
    () => new Map(members.map((m) => [m.id, m])),
    [members]
  );

  // Pull directly from "মোট খরচের হিসাব" table in Monthly Summary
  const monthlyCalc = useMemo(
    () => calculateMonthlySummary(activeMonth, members),
    [activeMonth, members]
  );

  const establishmentHeadCalc = useMemo(() => {
    return (
      monthlyCalc.expenseHeadCalcs.find(
        (eCalc) =>
          eCalc.head.id === 'exp_establishment' ||
          eCalc.head.name.trim().includes('সংস্থাপন')
      ) || null
    );
  }, [monthlyCalc.expenseHeadCalcs]);

  const newMemberAdmissionFee = Math.max(0, Number(settings.newMemberAdmissionFee ?? 500) || 500);

  const isLinkedToSummaryTable = Boolean(
    establishmentHeadCalc && establishmentHeadCalc.effectiveTotal > 0
  );

  // Auto-credited monthly establishment fees from CLOSED/ARCHIVED months ONLY ("মাস ক্লোজ ও নতুন মাস শুরু হলে জমা হবে")
  // Running activeMonth is NOT credited to the fund balance yet until month close
  const summaryEstByMonth = useMemo(() => {
    const map = new Map<
      string,
      {
        total: number;
        headName: string;
        isArchived: boolean;
        byMember: Map<string, { member: Member; amount: number }>;
      }
    >();

    const extract = (monthData: MonthData, membersList: Member[], isArchived: boolean) => {
      const calc = calculateMonthlySummary(monthData, membersList);
      const eCalc = calc.expenseHeadCalcs.find(
        (e) => e.head.id === 'exp_establishment' || e.head.name.trim().includes('সংস্থাপন')
      );
      if (!eCalc || eCalc.effectiveTotal <= 0) return null;
      const byMember = new Map<string, { member: Member; amount: number }>();
      let sum = 0;
      calc.rows.forEach((r) => {
        const share = round2(Math.max(0, Number(r.fixedCostBreakdown[eCalc.head.id] ?? 0)));
        if (share > 0) {
          byMember.set(r.member.id, { member: r.member, amount: share });
          sum = round2(sum + share);
        }
      });
      if (sum <= 0) return null;
      return {
        total: round2(eCalc.effectiveTotal || sum),
        headName: eCalc.head.name,
        isArchived,
        byMember,
      };
    };

    const sortedArchives = Object.values(archives)
      .filter((a) => a && a.monthKey && /^\d{4}-\d{2}$/.test(a.monthKey) && a.backupType !== 'manual_backup')
      .sort((a, b) => (a.archivedAt || '').localeCompare(b.archivedAt || ''));

    for (const arch of sortedArchives) {
      if (arch.monthKey === activeMonth.monthKey) continue;
      const mList =
        Array.isArray(arch.membersSnapshot) && arch.membersSnapshot.length > 0
          ? arch.membersSnapshot
          : members;
      const extracted = extract(arch, mList, true);
      if (extracted) map.set(arch.monthKey, extracted);
    }

    return map;
  }, [activeMonth.monthKey, archives, members]);

  const rawFundSummary = useMemo(
    () => calculateEstablishmentFundSummary(fundTransactions, activeMonth.monthKey),
    [fundTransactions, activeMonth.monthKey]
  );

  // Effective fund summary combining auto-synced summary monthly fees (zero double-counting) + admission/deposit inflows - expenses
  const fundSummary = useMemo(() => {
    let autoMonthlyAllTime = 0;
    summaryEstByMonth.forEach((info) => {
      autoMonthlyAllTime = round2(autoMonthlyAllTime + info.total);
    });

    let legacyMonthlyAllTime = 0;
    let totalAdmission = 0;
    let totalDeposits = 0;
    let totalSpent = 0;
    let monthSpent = 0;
    let monthLegacyMonthly = 0;

    for (const tx of fundTransactions) {
      const amt = Math.max(0, Number(tx.amount) || 0);
      if (amt <= 0) continue;
      const mk = tx.monthKey || tx.date.slice(0, 7);
      if (tx.type === 'expense') {
        totalSpent = round2(totalSpent + amt);
        if (mk === activeMonth.monthKey) monthSpent = round2(monthSpent + amt);
      } else if (tx.type === 'admission_fee') {
        totalAdmission = round2(totalAdmission + amt);
      } else if (tx.type === 'deposit') {
        totalDeposits = round2(totalDeposits + amt);
      } else if (tx.type === 'monthly_fee') {
        // Skip monthly_fee rows for months already auto-synced from Monthly Summary to prevent double-counting
        if (!summaryEstByMonth.has(mk)) {
          legacyMonthlyAllTime = round2(legacyMonthlyAllTime + amt);
          if (mk === activeMonth.monthKey) {
            monthLegacyMonthly = round2(monthLegacyMonthly + amt);
          }
        }
      }
    }

    const effectiveMonthlyFeesAllTime = round2(autoMonthlyAllTime + legacyMonthlyAllTime);
    const totalPooledCollected = round2(
      effectiveMonthlyFeesAllTime + totalAdmission + totalDeposits
    );
    const remainingBalance = round2(totalPooledCollected - totalSpent);
    const currentMonthAuto = summaryEstByMonth.get(activeMonth.monthKey);
    const monthMonthlyFees = currentMonthAuto ? currentMonthAuto.total : monthLegacyMonthly;

    return {
      ...rawFundSummary,
      totalPooledCollected,
      totalPooledSpent: totalSpent,
      remainingBalance,
      monthSpentAmount: monthSpent,
      monthMonthlyFees,
      autoMonthCount: summaryEstByMonth.size,
      totalAdmission,
      totalDeposits,
    };
  }, [summaryEstByMonth, fundTransactions, activeMonth.monthKey, rawFundSummary]);

  // Previous month reference (archived months are automatically credited regardless of overall dues/settlement)
  const prevMonthReference = useMemo(() => {
    const keySet = new Set<string>();
    summaryEstByMonth.forEach((_, mk) => {
      if (mk < activeMonth.monthKey) keySet.add(mk);
    });
    Object.values(archives).forEach((arch) => {
      if (arch?.monthKey && /^\d{4}-\d{2}$/.test(arch.monthKey) && arch.monthKey < activeMonth.monthKey) {
        keySet.add(arch.monthKey);
      }
    });
    fundTransactions.forEach((tx) => {
      if (tx.monthKey && /^\d{4}-\d{2}$/.test(tx.monthKey) && tx.monthKey < activeMonth.monthKey) {
        keySet.add(tx.monthKey);
      }
    });
    const priorKeys = Array.from(keySet).sort((a, b) => b.localeCompare(a));
    if (priorKeys.length === 0) return null;

    const prevKey = priorKeys[0];
    const prevAutoEst = summaryEstByMonth.get(prevKey);
    const prevRawSummary = calculateEstablishmentFundSummary(fundTransactions, prevKey);
    const collectedTotal = prevAutoEst ? prevAutoEst.total : round2(prevRawSummary.monthMonthlyFees);

    if (collectedTotal <= 0 && prevRawSummary.monthCollectedAmount <= 0) {
      return null;
    }

    return {
      monthKey: prevKey,
      collectedTotal,
      isAutoSynced: Boolean(prevAutoEst),
      totalMonthCollected: prevAutoEst
        ? round2(
            prevAutoEst.total +
              (prevRawSummary.monthCollectedAmount - prevRawSummary.monthMonthlyFees)
          )
        : round2(prevRawSummary.monthCollectedAmount),
    };
  }, [summaryEstByMonth, archives, fundTransactions, activeMonth.monthKey]);

  // Per-member auto-credited status rows for the running month
  const memberAutoRows = useMemo(() => {
    if (establishmentHeadCalc && establishmentHeadCalc.effectiveTotal > 0) {
      const headId = establishmentHeadCalc.head.id;
      return monthlyCalc.rows
        .map((row) => {
          const targetAmount = round2(Math.max(0, Number(row.fixedCostBreakdown[headId] ?? 0)));
          return {
            member: row.member,
            amount: targetAmount,
            isAutoSynced: targetAmount > 0,
            isLegacy: false,
          };
        })
        .filter((item) => item.amount > 0);
    }

    // No summary establishment head yet — show any legacy monthly_fee rows for activeMonth if present
    return activeMembers
      .map((member) => {
        const legacyPaid = round2(rawFundSummary.paidAmountByMemberThisMonth[member.id] || 0);
        return {
          member,
          amount: legacyPaid,
          isAutoSynced: false,
          isLegacy: legacyPaid > 0,
        };
      })
      .filter((item) => item.amount > 0);
  }, [establishmentHeadCalc, monthlyCalc.rows, activeMembers, rawFundSummary.paidAmountByMemberThisMonth]);

  const totalAutoThisMonth = useMemo(
    () => round2(memberAutoRows.reduce((s, r) => s + r.amount, 0)),
    [memberAutoRows]
  );

  const creditedMemberCount = useMemo(
    () => memberAutoRows.filter((r) => r.amount > 0).length,
    [memberAutoRows]
  );

  // All-time cumulative member-wise contribution summary (auto-synced summary months + non-overlapping legacy + admission/deposits)
  const memberContributionSummary = useMemo(() => {
    interface ContribAcc {
      key: string;
      member?: Member;
      name: string;
      order: number;
      monthlyFeeTotal: number;
      monthlyFeeCount: number;
      admissionFeeTotal: number;
      depositTotal: number;
      totalPaid: number;
      thisMonthPaid: number;
    }

    const byKey = new Map<string, ContribAcc>();

    // Seed all known members so even members with ৳0 show clearly
    members.forEach((m) => {
      byKey.set(m.id, {
        key: m.id,
        member: m,
        name: m.name,
        order: m.order ?? 999,
        monthlyFeeTotal: 0,
        monthlyFeeCount: 0,
        admissionFeeTotal: 0,
        depositTotal: 0,
        totalPaid: 0,
        thisMonthPaid: 0,
      });
    });

    const getOrCreate = (key: string, fallbackName: string, fallbackMember?: Member) => {
      let acc = byKey.get(key);
      if (!acc) {
        acc = {
          key,
          member: fallbackMember || memberByIdMap.get(key),
          name:
            key === '__MESS_GENERAL__'
              ? 'মেস সাধারণ (অনির্ধারিত)'
              : fallbackName || memberNameMap.get(key) || key,
          order: key === '__MESS_GENERAL__' ? 10000 : 5000,
          monthlyFeeTotal: 0,
          monthlyFeeCount: 0,
          admissionFeeTotal: 0,
          depositTotal: 0,
          totalPaid: 0,
          thisMonthPaid: 0,
        };
        byKey.set(key, acc);
      }
      return acc;
    };

    // 1. Add auto-synced monthly fees from Monthly Summary (active + archived months)
    summaryEstByMonth.forEach((info, mk) => {
      info.byMember.forEach((entry, memberId) => {
        const acc = getOrCreate(memberId, entry.member.name, entry.member);
        acc.monthlyFeeTotal = round2(acc.monthlyFeeTotal + entry.amount);
        acc.monthlyFeeCount += 1;
        acc.totalPaid = round2(acc.monthlyFeeTotal + acc.admissionFeeTotal + acc.depositTotal);
        if (mk === activeMonth.monthKey) {
          acc.thisMonthPaid = round2(acc.thisMonthPaid + entry.amount);
        }
      });
    });

    // 2. Add admission_fee, deposit, and non-overlapping legacy monthly_fee transactions
    for (const tx of fundTransactions) {
      if (tx.type === 'expense') continue;
      const amt = Math.max(0, Number(tx.amount) || 0);
      if (amt <= 0) continue;
      const mk = tx.monthKey || tx.date.slice(0, 7);

      if (tx.type === 'monthly_fee' && summaryEstByMonth.has(mk)) {
        // Already auto-credited from Monthly Summary for this month — avoid double-counting
        continue;
      }

      const key = tx.memberId && tx.memberId.trim() ? tx.memberId.trim() : '__MESS_GENERAL__';
      const acc = getOrCreate(key, tx.memberName || memberNameMap.get(key) || key);

      if (tx.type === 'monthly_fee') {
        acc.monthlyFeeTotal = round2(acc.monthlyFeeTotal + amt);
        acc.monthlyFeeCount += 1;
      } else if (tx.type === 'admission_fee') {
        acc.admissionFeeTotal = round2(acc.admissionFeeTotal + amt);
      } else if (tx.type === 'deposit') {
        acc.depositTotal = round2(acc.depositTotal + amt);
      }
      acc.totalPaid = round2(acc.monthlyFeeTotal + acc.admissionFeeTotal + acc.depositTotal);
      if (mk === activeMonth.monthKey) {
        acc.thisMonthPaid = round2(acc.thisMonthPaid + amt);
      }
    }

    const rows = Array.from(byKey.values())
      .filter((r) => r.key !== '__MESS_GENERAL__' || r.totalPaid > 0)
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

    const totals = rows.reduce(
      (sum, r) => ({
        monthlyFeeTotal: round2(sum.monthlyFeeTotal + r.monthlyFeeTotal),
        admissionFeeTotal: round2(sum.admissionFeeTotal + r.admissionFeeTotal),
        depositTotal: round2(sum.depositTotal + r.depositTotal),
        totalPaid: round2(sum.totalPaid + r.totalPaid),
        thisMonthPaid: round2(sum.thisMonthPaid + r.thisMonthPaid),
      }),
      {
        monthlyFeeTotal: 0,
        admissionFeeTotal: 0,
        depositTotal: 0,
        totalPaid: 0,
        thisMonthPaid: 0,
      }
    );

    return { rows, totals };
  }, [members, memberByIdMap, memberNameMap, summaryEstByMonth, fundTransactions, activeMonth.monthKey]);

  // Form & Ledger state (monthly_fee is auto-synced from Monthly Summary, no longer manual)
  const [fundType, setFundType] = useState<FundTransactionType>('expense');
  const [fundDate, setFundDate] = useState<string>(() => getDhakaDateString());
  const [fundMemberId, setFundMemberId] = useState<string>('');
  const [fundDesc, setFundDesc] = useState<string>('');
  const [fundAmount, setFundAmount] = useState<string>('');
  const [fundReceiptImage, setFundReceiptImage] = useState<string | undefined>(undefined);
  const [fundSearch, setFundSearch] = useState<string>('');
  const [fundTypeFilter, setFundTypeFilter] = useState<'ALL' | FundTransactionType>('ALL');
  const [editingFund, setEditingFund] = useState<{
    id: string;
    type: FundTransactionType;
    date: string;
    monthKey: string;
    memberId: string;
    memberName: string;
    amount: string;
    description: string;
    receiptImage?: string;
  } | null>(null);
  const [viewingReceipt, setViewingReceipt] = useState<{
    image: string;
    title: string;
    subtitle: string;
  } | null>(null);
  const [pendingDeleteTx, setPendingDeleteTx] = useState<FundTransaction | null>(null);

  const guardManagerAction = (action: () => void) => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    action();
  };

  const sortedFundTransactions = useMemo(
    () =>
      [...fundTransactions].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      ),
    [fundTransactions]
  );

  const filteredFundTransactions = useMemo(() => {
    const q = fundSearch.trim().toLowerCase();
    return sortedFundTransactions.filter((tx) => {
      if (fundTypeFilter !== 'ALL' && tx.type !== fundTypeFilter) return false;
      if (!q) return true;
      const mName = (tx.memberName || memberNameMap.get(tx.memberId || '') || '').toLowerCase();
      const desc = (tx.description || '').toLowerCase();
      const dt = formatBengaliDate(tx.date).toLowerCase();
      const amtStr = `${tx.amount} ${toBnDigits(tx.amount)}`;
      return mName.includes(q) || desc.includes(q) || dt.includes(q) || amtStr.includes(q);
    });
  }, [sortedFundTransactions, fundTypeFilter, fundSearch, memberNameMap]);

  const handleFundSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    guardManagerAction(() => {
      const amt = parseBnOrEnNumber(fundAmount);
      if (Number.isNaN(amt) || amt <= 0) {
        onToast('সঠিক টাকার পরিমাণ লিখুন।', 'error');
        return;
      }
      if (fundType !== 'expense' && !fundMemberId && fundType !== 'deposit') {
        onToast('দয়া করে বর্ডার/সদস্য নির্বাচন করুন।', 'error');
        return;
      }
      const chosenMem = members.find((m) => m.id === fundMemberId);
      const defaultDesc =
        fundType === 'expense'
          ? 'মেস প্রয়োজনীয় কেনাকাটা'
          : fundType === 'admission_fee'
          ? 'নতুন বর্ডার ভর্তি ফি'
          : fundType === 'monthly_fee'
          ? `${formatBengaliMonth(fundDate.slice(0, 7) || activeMonth.monthKey)} মাসিক সংস্থাপন ফি`
          : 'সংস্থাপন তহবিলে জমা';

      onAddFundTransaction({
        type: fundType,
        date: fundDate,
        monthKey: fundDate.slice(0, 7) || activeMonth.monthKey,
        amount: round2(amt),
        memberId: chosenMem?.id || '',
        memberName: chosenMem?.name || 'মেস সাধারণ',
        description: toBnDigits(fundDesc.trim() || defaultDesc),
        receiptImage: fundReceiptImage,
      });
      setFundDesc('');
      setFundAmount('');
      setFundReceiptImage(undefined);
    });
  };

  const openFundEditor = (tx: FundTransaction) => {
    guardManagerAction(() => {
      setEditingFund({
        id: tx.id,
        type: tx.type,
        date: tx.date,
        monthKey: tx.monthKey || tx.date.slice(0, 7) || activeMonth.monthKey,
        memberId: tx.memberId || '',
        memberName: tx.memberName || 'মেস সাধারণ',
        amount: toBnDigits(tx.amount),
        description: tx.description || '',
        receiptImage: tx.receiptImage,
      });
    });
  };

  const handleSaveFundEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFund) return;
    const amt = parseBnOrEnNumber(editingFund.amount);
    if (Number.isNaN(amt) || amt <= 0) {
      onToast('সঠিক টাকার পরিমাণ দিন।', 'error');
      return;
    }
    const chosenMem = members.find((m) => m.id === editingFund.memberId);
    onUpdateFundTransaction({
      id: editingFund.id,
      type: editingFund.type,
      date: editingFund.date,
      monthKey: editingFund.date.slice(0, 7) || editingFund.monthKey,
      amount: round2(amt),
      memberId: chosenMem?.id || '',
      memberName: chosenMem?.name || 'মেস সাধারণ',
      description: toBnDigits(editingFund.description.trim() || 'সংস্থাপন লেনদেন'),
      receiptImage: editingFund.receiptImage,
      createdAt:
        fundTransactions.find((t) => t.id === editingFund.id)?.createdAt ||
        new Date().toISOString(),
    });
    setEditingFund(null);
  };

  const buildFundWhatsAppText = () => {
    const infoPairs: Array<[string, string]> = [
      ['অবশিষ্ট তহবিল', formatTaka(Math.round(fundSummary.remainingBalance))],
      ['মোট সংগৃহীত (ক্লোজড মাস)', formatTaka(Math.round(fundSummary.totalPooledCollected))],
      ['মোট তহবিল খরচ', formatTaka(Math.round(fundSummary.totalPooledSpent))],
      [
        `${formatBengaliMonth(activeMonth.monthKey)} (চলমান)`,
        `নির্ধারিত ${formatTaka(Math.round(totalAutoThisMonth))} (মাস শেষে জমা)`,
      ],
    ];
    const recentItems = sortedFundTransactions.slice(0, 8).map((tx, idx) => {
      const sign = tx.type === 'expense' ? '-' : '+';
      return `${toBnDigits(idx + 1)}. ${formatBengaliDate(tx.date).split(',')[0]} | ${
        tx.memberName || 'মেস'
      } — ${tx.description} (${sign}${formatTaka(Math.round(tx.amount))})`;
    });
    return [
      `🏦 *সংস্থাপন ও ভর্তি তহবিল রিপোর্ট — ${settings.messName}*`,
      ...wrapCodeBlock(formatAlignedKeyValueBlock(infoPairs, { style: 'colon', minLabelWidth: 14 })),
      ...(recentItems.length > 0 ? ['📋 সাম্প্রতিক লেনদেন:', ...recentItems] : []),
    ].join('\n');
  };

  return (
    <div className="space-y-5">
      {/* Top 4 Pooled Reserve KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-amber-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-amber-800">
            অবশিষ্ট সংস্থাপন তহবিল (মিল রেটের বাইরে)
          </div>
          <div
            className={`mt-1 text-2xl font-bold font-mono-num ${
              fundSummary.remainingBalance < 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {formatTaka(fundSummary.remainingBalance)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            মাস রিসেট হলেও এই ব্যালেন্স ধারাবাহিকভাবে জমা থাকে
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-600">সর্বমোট সংগৃহীত (ক্লোজড মাস)</div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono-num">
            {formatTaka(fundSummary.totalPooledCollected)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            ক্লোজড {toBnDigits(fundSummary.autoMonthCount)} মাসের ফি + ভর্তি ফি + জমা
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-600">মোট তহবিল খরচ</div>
          <div className="mt-1 text-2xl font-bold text-rose-700 font-mono-num">
            {formatTaka(fundSummary.totalPooledSpent)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            চলতি মাসে খরচ: {formatTaka(fundSummary.monthSpentAmount)}
          </div>
        </div>

        <div className="bg-white border border-amber-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-amber-800">
            {formatBengaliMonth(activeMonth.monthKey)} (চলমান)
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-700 font-mono-num">
            {formatTaka(totalAutoThisMonth)}
          </div>
          <div className="text-[11px] text-slate-600 mt-1">
            {creditedMemberCount > 0
              ? 'মাস ক্লোজ হলে তহবিলে জমা হবে'
              : 'মাসিক সামারিতে এখনো বসানো হয়নি'}
          </div>
        </div>
      </div>

      {/* Previous Month Reference Banner (archived month establishment fee is automatically credited) */}
      {prevMonthReference && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs sm:text-sm font-bold text-amber-950">
              গত মাসের জমা সংরক্ষিত — {formatBengaliMonth(prevMonthReference.monthKey)}
            </div>
            <div className="text-xs text-amber-900 font-mono-num">
              সংস্থাপন ফি:{' '}
              <strong className="text-emerald-800">
                {formatTaka(prevMonthReference.collectedTotal)}
              </strong>{' '}
              · মোট সংগৃহীত:{' '}
              <strong className="text-slate-900">
                {formatTaka(prevMonthReference.totalMonthCollected)}
              </strong>
              {prevMonthReference.isAutoSynced && (
                <span className="ml-1.5 text-emerald-800 font-semibold">
                  (✓ নতুন মাস শুরু হওয়ায় অটো জমা হিসেবে সংরক্ষিত)
                </span>
              )}
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-bold shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
            জমা হয়ে গেছে
          </span>
        </div>
      )}

      {/* Running Month Pending Establishment Fund (credits automatically on month close) */}
      <section className="bg-white border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              <Coins className="w-5 h-5 text-amber-600 shrink-0" />
              <span>
                {formatBengaliMonth(activeMonth.monthKey)}-এর সংস্থাপন ফান্ড (চলমান · মাস শেষে জমা হবে)
              </span>
            </h2>
            {isLinkedToSummaryTable && establishmentHeadCalc ? (
              <p className="text-xs text-slate-600 leading-relaxed">
                মাসিক সামারির <strong>মোট খরচের হিসাব</strong> টেবিলের{' '}
                <strong className="text-teal-800">{establishmentHeadCalc.head.name}</strong> খাতে নির্ধারিত{' '}
                <strong className="text-slate-900 font-mono-num">
                  {formatTaka(totalAutoThisMonth || establishmentHeadCalc.effectiveTotal)}
                </strong>{' '}
                এখনো তহবিলে যোগ হয়নি — <strong>মাস শেষে নতুন মাস শুরু করে এই মাস ক্লোজ করলেই</strong> অটো জমা হয়ে যাবে। দেনা-পাওনা আলাদাভাবে "জের" ট্যাবে থাকে।
              </p>
            ) : (
              <p className="text-xs text-amber-800 leading-relaxed">
                মাসিক সামারির <strong>মোট খরচের হিসাব</strong> টেবিলে এখনো এই মাসের সংস্থাপন খাতের টাকা বসানো হয়নি। বসালে এখানে নির্ধারিত দেখাবে এবং মাস ক্লোজ হলে তহবিলে অটো জমা হবে।
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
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

        {memberAutoRows.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {memberAutoRows.map(({ member, amount, isLegacy }) => (
              <div
                key={member.id}
                className={`flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl border ${
                  isLegacy
                    ? 'bg-emerald-50/70 border-emerald-200'
                    : 'bg-amber-50/50 border-amber-200'
                }`}
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  <MemberAvatar member={member} show={showMemberPhotos} size="sm" />
                  <div className="min-w-0">
                    <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                      {member.name}
                    </div>
                    <div
                      className={`text-[11px] font-semibold mt-0.5 tabular-nums ${
                        isLegacy ? 'text-emerald-700' : 'text-amber-800'
                      }`}
                    >
                      {isLegacy
                        ? `✓ ${formatTaka(amount)} পূর্বের রেকর্ড`
                        : `নির্ধারিত ${formatTaka(amount)}`}
                    </div>
                  </div>
                </div>

                {isLegacy ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-bold shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    জমা
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 text-amber-800 text-[11px] font-semibold shrink-0">
                    মাস শেষে জমা
                  </span>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-6 text-center text-xs text-slate-500">
            চলতি মাসের <strong>মাসিক সামারি → মোট খরচের হিসাব</strong>-এ সংস্থাপন ফান্ডের পরিমাণ লিখলে নির্ধারিত অংশ এখানে দেখাবে এবং মাস ক্লোজ হলে অটো জমা হবে।
          </div>
        )}
      </section>

      {/* Member-wise All-Time Contribution Ledger ("কে এ পর্যন্ত কত টাকা দিয়েছে") */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              সদস্যভিত্তিক সংস্থাপন ফান্ড প্রদান (এ পর্যন্ত মোট জমা)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              কেবল ক্লোজড মাসের মাসিক ফি + ভর্তি ফি + অতিরিক্ত জমা (চলতি মাসের ফি মাস ক্লোজ হলে যোগ হবে)
            </p>
          </div>
          <div className="text-xs font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5 font-mono-num">
            সর্বমোট প্রাপ্তি: {formatTaka(memberContributionSummary.totals.totalPaid)}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left min-w-[620px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                <th className="py-3 px-4">ক্রম</th>
                <th className="py-3 px-3">সদস্যের নাম</th>
                <th className="py-3 px-3 text-right">মাসিক ফি (সব মাস)</th>
                <th className="py-3 px-3 text-right">ভর্তি ফি</th>
                <th className="py-3 px-3 text-right">অতিরিক্ত জমা</th>
                <th className="py-3 px-3 text-right">এ পর্যন্ত মোট</th>
                <th className="py-3 px-4 text-right">{formatBengaliMonth(activeMonth.monthKey)}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {memberContributionSummary.rows.map((row, idx) => (
                <tr key={row.key} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 text-xs font-mono-num text-slate-500">
                    {toBnDigits(idx + 1)}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex items-center gap-2 font-semibold text-slate-900 text-xs sm:text-sm">
                      {row.member && (
                        <MemberAvatar member={row.member} show={showMemberPhotos} size="xs" />
                      )}
                      <span className="truncate">{row.name}</span>
                      {row.member && !row.member.enabled && (
                        <span className="text-[10px] font-semibold text-slate-400">(নিষ্ক্রিয়)</span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-xs sm:text-sm text-slate-800 whitespace-nowrap">
                    {row.monthlyFeeTotal > 0 ? (
                      <>
                        {formatTaka(row.monthlyFeeTotal)}{' '}
                        <span className="text-[10.5px] text-slate-500">
                          ({toBnDigits(row.monthlyFeeCount)} বার)
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-400">৳০</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-xs sm:text-sm text-slate-800 whitespace-nowrap">
                    {row.admissionFeeTotal > 0 ? (
                      formatTaka(row.admissionFeeTotal)
                    ) : (
                      <span className="text-slate-400">৳০</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-xs sm:text-sm text-slate-800 whitespace-nowrap">
                    {row.depositTotal > 0 ? (
                      formatTaka(row.depositTotal)
                    ) : (
                      <span className="text-slate-400">৳০</span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono-num text-sm font-bold text-teal-800 whitespace-nowrap">
                    {formatTaka(row.totalPaid)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono-num text-xs font-semibold whitespace-nowrap">
                    {row.thisMonthPaid > 0 ? (
                      <span className="text-emerald-700">{formatTaka(row.thisMonthPaid)}</span>
                    ) : (
                      <span className="text-amber-700">চলমান</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 border-t-2 border-slate-300 text-xs sm:text-sm font-bold text-slate-900">
                <td colSpan={2} className="py-3 px-4">
                  সর্বমোট (সব সদস্য)
                </td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatTaka(memberContributionSummary.totals.monthlyFeeTotal)}
                </td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatTaka(memberContributionSummary.totals.admissionFeeTotal)}
                </td>
                <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                  {formatTaka(memberContributionSummary.totals.depositTotal)}
                </td>
                <td className="py-3 px-3 text-right font-mono-num text-emerald-800 whitespace-nowrap">
                  {formatTaka(memberContributionSummary.totals.totalPaid)}
                </td>
                <td className="py-3 px-4 text-right font-mono-num text-teal-800 whitespace-nowrap">
                  {formatTaka(memberContributionSummary.totals.thisMonthPaid)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Record Fund Expense / Admission Fee / Extra Deposit */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6">
          <div className="pb-4 border-b border-slate-100">
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              তহবিল খরচ / ভর্তি ফি / জমা এন্ট্রি
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              মেসের বাল্ব, ফ্যান, তালা, ঝাড়ু, বাসন বা নতুন বর্ডার ভর্তি ফি এখানে লিখুন
            </p>
          </div>

          <form onSubmit={handleFundSubmit} className="mt-4 space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                লেনদেনের ধরন
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setFundType('expense')}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                    fundType === 'expense'
                      ? 'border-rose-500 bg-rose-50 text-rose-900'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  🧾 তহবিল খরচ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFundType('admission_fee');
                    if (!fundAmount) setFundAmount(toBnDigits(newMemberAdmissionFee));
                  }}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                    fundType === 'admission_fee'
                      ? 'border-amber-500 bg-amber-50 text-amber-900'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  🎓 ভর্তি ফি
                </button>
                <button
                  type="button"
                  onClick={() => setFundType('deposit')}
                  className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                    fundType === 'deposit'
                      ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  💰 অন্যান্য জমা
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                মাসিক সংস্থাপন ফি মাসিক সামারি থেকে স্বয়ংক্রিয়ভাবে যুক্ত হয় — আলাদাভাবে এন্ট্রি করতে হবে না।
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">তারিখ</label>
                <input
                  type="date"
                  required
                  value={fundDate}
                  onChange={(e) => setFundDate(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  বর্ডার / সদস্য
                </label>
                <select
                  value={fundMemberId}
                  onChange={(e) => setFundMemberId(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="">মেস সাধারণ / ম্যানেজার</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {fundType === 'expense' ? 'কী কেনা / খরচ হয়েছে?' : 'বিবরণ / নোট'}
              </label>
              <input
                type="text"
                required
                value={fundDesc}
                onChange={(e) => setFundDesc(e.target.value)}
                placeholder={
                  fundType === 'expense'
                    ? 'যেমন: রুমের এলইডি বাল্ব, ফিল্টার কার্তুজ, তালা...'
                    : fundType === 'admission_fee'
                    ? 'যেমন: নতুন বর্ডার ভর্তি ফি'
                    : 'যেমন: সংস্থাপন তহবিল জমা'
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-800 mb-1">
                টাকার পরিমাণ (৳)
              </label>
              <input
                type="text"
                inputMode="decimal"
                required
                value={fundAmount}
                onChange={(e) => setFundAmount(sanitizeBnNumberInput(e.target.value, true))}
                placeholder="যেমন: ৩৫০"
                className="w-full min-h-[44px] px-3.5 rounded-xl border-2 border-slate-300 text-base font-extrabold font-bn-num text-slate-950"
              />
            </div>

            {fundType === 'expense' && (
              <ReceiptPhotoPicker
                compact
                label="ভাউচার / রশিদের ছবি (ঐচ্ছিক)"
                value={fundReceiptImage}
                onChange={setFundReceiptImage}
                onNotify={onToast}
                onPreview={(image) =>
                  setViewingReceipt({
                    image,
                    title: fundDesc || 'সংস্থাপন খরচের রশিদ',
                    subtitle: formatBengaliDate(fundDate).split(',')[0],
                  })
                }
              />
            )}

            <button
              type="submit"
              className={`w-full min-h-[46px] px-4 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                fundType === 'expense'
                  ? 'bg-rose-600 hover:bg-rose-700'
                  : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              <Plus className="w-4 h-4" />
              {fundType === 'expense' ? 'তহবিল থেকে খরচ সেভ করুন' : 'তহবিলে জমা সেভ করুন'}
            </button>
          </form>
        </section>

        {/* Right: Continuous Reserve Fund Ledger */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  সংস্থাপন ও ভর্তি তহবিল খাতা ({toBnDigits(fundTransactions.length)} টি এন্ট্রি)
                </h3>
                <p className="text-xs text-slate-500">
                  অবশিষ্ট ব্যালেন্স:{' '}
                  <strong
                    className={`font-mono-num ${
                      fundSummary.remainingBalance < 0 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatTaka(fundSummary.remainingBalance)}
                  </strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await copyTextToClipboard(buildFundWhatsAppText());
                    onToast(
                      ok ? '📋 তহবিল রিপোর্ট কপি হয়েছে!' : 'কপি করা যায়নি।',
                      ok ? 'success' : 'error'
                    );
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  রিপোর্ট কপি
                </button>
                <a
                  href={buildWhatsAppShareUrl(buildFundWhatsAppText())}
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
              <div className="sm:col-span-7 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={fundSearch}
                  onChange={(e) => setFundSearch(e.target.value)}
                  placeholder="নাম, বিবরণ বা তারিখ খুঁজুন..."
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <select
                value={fundTypeFilter}
                onChange={(e) =>
                  setFundTypeFilter(e.target.value as 'ALL' | FundTransactionType)
                }
                className="sm:col-span-5 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
              >
                <option value="ALL">সব ধরন</option>
                <option value="monthly_fee">মাসিক সংস্থাপন ফি</option>
                <option value="admission_fee">নতুন বর্ডার ভর্তি ফি</option>
                <option value="deposit">অতিরিক্ত জমা</option>
                <option value="expense">তহবিল খরচ</option>
              </select>
            </div>
          </div>

          {filteredFundTransactions.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              {fundTransactions.length === 0
                ? 'এখনো কোনো অতিরিক্ত জমা, ভর্তি ফি বা তহবিল খরচ যুক্ত হয়নি। মাসিক সংস্থাপন ফি মাসিক সামারি থেকে অটো যুক্ত হয়।'
                : 'ফিল্টারের সাথে কোনো এন্ট্রি পাওয়া যায়নি।'}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                    <th className="py-3 px-4">তারিখ</th>
                    <th className="py-3 px-3">সদস্য ও বিবরণ</th>
                    <th className="py-3 px-3 text-right">টাকা</th>
                    <th className="py-3 px-3 text-right">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredFundTransactions.map((tx) => {
                    const meta = FUND_TYPE_META[tx.type] || FUND_TYPE_META.deposit;
                    return (
                      <tr key={tx.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {formatBengaliDate(tx.date).split(',')[0]}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-900 text-xs sm:text-sm flex items-center gap-2">
                            {tx.memberId && (
                              <MemberAvatar
                                member={memberByIdMap.get(tx.memberId)}
                                name={tx.memberName || memberNameMap.get(tx.memberId) || 'মেস'}
                                show={showMemberPhotos}
                                size="xs"
                              />
                            )}
                            <span>
                              {tx.memberName || memberNameMap.get(tx.memberId || '') || 'মেস সাধারণ'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 mt-0.5">{tx.description}</div>
                          <div className="flex flex-wrap items-center gap-1.5 mt-1">
                            <span
                              className={`px-2 py-0.5 rounded-md border text-[10.5px] font-bold ${meta.badgeClass}`}
                            >
                              {meta.label}
                            </span>
                            {tx.type === 'monthly_fee' &&
                              summaryEstByMonth.has(tx.monthKey || tx.date.slice(0, 7)) && (
                                <span className="text-[10px] font-semibold text-slate-400">
                                  (পুরোনো ম্যানুয়াল · ডাবল-কাউন্ট হয় না)
                                </span>
                              )}
                            {tx.receiptImage && (
                              <button
                                type="button"
                                onClick={() =>
                                  setViewingReceipt({
                                    image: tx.receiptImage!,
                                    title: tx.description || meta.label,
                                    subtitle: `${tx.memberName || 'মেস'} · ${
                                      formatBengaliDate(tx.date).split(',')[0]
                                    }`,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-[10.5px] font-semibold text-slate-700 cursor-pointer"
                              >
                                <ImageIcon className="w-3 h-3" />
                                রশিদ
                              </button>
                            )}
                          </div>
                        </td>
                        <td
                          className={`py-3 px-3 text-right font-mono-num font-bold whitespace-nowrap ${
                            meta.isInflow ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {meta.isInflow ? '+' : '-'}
                          {formatTaka(tx.amount)}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openFundEditor(tx)}
                              title={isManagerLocked ? 'এডিট করতে ম্যানেজার লগইন করুন' : 'এডিট করুন'}
                              aria-label="তহবিল এন্ট্রি এডিট"
                              className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition cursor-pointer"
                            >
                              {isManagerLocked ? (
                                <Lock className="w-3.5 h-3.5" />
                              ) : (
                                <Pencil className="w-4 h-4" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => guardManagerAction(() => setPendingDeleteTx(tx))}
                              title={isManagerLocked ? 'ডিলিট করতে ম্যানেজার লগইন করুন' : 'মুছুন'}
                              aria-label="তহবিল এন্ট্রি মুছুন"
                              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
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

      {/* Edit Establishment Fund Transaction Modal */}
      {editingFund && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingFund(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">সংস্থাপন তহবিল এন্ট্রি এডিট</h3>
              <button
                type="button"
                onClick={() => setEditingFund(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveFundEdit} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">ধরন</label>
                <select
                  value={editingFund.type}
                  onChange={(e) =>
                    setEditingFund({ ...editingFund, type: e.target.value as FundTransactionType })
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="expense">সংস্থাপন তহবিল খরচ</option>
                  <option value="monthly_fee">মাসিক সংস্থাপন ফি</option>
                  <option value="admission_fee">নতুন বর্ডার ভর্তি ফি</option>
                  <option value="deposit">তহবিলে অতিরিক্ত জমা</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">তারিখ</label>
                  <input
                    type="date"
                    required
                    value={editingFund.date}
                    onChange={(e) => setEditingFund({ ...editingFund, date: e.target.value })}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">সদস্য</label>
                  <select
                    value={editingFund.memberId}
                    onChange={(e) => setEditingFund({ ...editingFund, memberId: e.target.value })}
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs"
                  >
                    <option value="">মেস সাধারণ</option>
                    {members.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">বিবরণ</label>
                <input
                  type="text"
                  required
                  value={editingFund.description}
                  onChange={(e) =>
                    setEditingFund({ ...editingFund, description: e.target.value })
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  টাকার পরিমাণ (৳)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={editingFund.amount}
                  onChange={(e) =>
                    setEditingFund({
                      ...editingFund,
                      amount: sanitizeBnNumberInput(e.target.value, true),
                    })
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-base font-bold font-mono-num"
                />
              </div>
              {editingFund.type === 'expense' && (
                <ReceiptPhotoPicker
                  compact
                  label="রশিদ / ভাউচার ছবি (ঐচ্ছিক)"
                  value={editingFund.receiptImage}
                  onChange={(img) =>
                    setEditingFund((prev) => (prev ? { ...prev, receiptImage: img } : null))
                  }
                  onNotify={onToast}
                  onPreview={(image) =>
                    setViewingReceipt({
                      image,
                      title: editingFund.description || 'সংস্থাপন খরচের রশিদ',
                      subtitle: formatBengaliDate(editingFund.date).split(',')[0],
                    })
                  }
                />
              )}
              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingFund(null)}
                  className="flex-1 min-h-[42px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="flex-[1.5] min-h-[42px] rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold cursor-pointer"
                >
                  আপডেট করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Receipt Image Lightbox Modal */}
      {viewingReceipt && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewingReceipt(null);
          }}
        >
          <div className="bg-white rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-slate-900">{viewingReceipt.title}</div>
                <div className="text-xs text-slate-500">{viewingReceipt.subtitle}</div>
              </div>
              <button
                type="button"
                onClick={() => setViewingReceipt(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-slate-100 p-3 flex items-center justify-center max-h-[70vh] overflow-auto">
              <img
                src={viewingReceipt.image}
                alt={viewingReceipt.title}
                className="max-w-full max-h-[65vh] rounded-lg object-contain"
              />
            </div>
            <div className="px-4 py-3 border-t border-slate-100 flex justify-end gap-2">
              <a
                href={viewingReceipt.image}
                download={`fund-receipt-${Date.now()}.jpg`}
                className="px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                ডাউনলোড
              </a>
              <button
                type="button"
                onClick={() => setViewingReceipt(null)}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {pendingDeleteTx && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteTx(null);
          }}
        >
          <div className="bg-white border border-rose-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-rose-900">
                  সতর্কবার্তা: সংস্থাপন তহবিল এন্ট্রি ডিলিট করবেন?
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  ডিলিট করলে এই রেকর্ডটি ডাটাবেস ও হিসাব থেকে স্থায়ীভাবে মুছে যাবে।
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5 text-slate-700">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">তারিখ:</span>
                <span className="font-semibold text-slate-900">
                  {formatBengaliDate(pendingDeleteTx.date).split(',')[0]}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">সদস্য:</span>
                <span className="font-semibold text-slate-900">
                  {pendingDeleteTx.memberName ||
                    (pendingDeleteTx.memberId ? memberNameMap.get(pendingDeleteTx.memberId) : '') ||
                    'মেস সাধারণ'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">বিবরণ:</span>
                <span className="font-semibold text-slate-900 text-right">
                  {pendingDeleteTx.description}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
                <span className="text-slate-500">টাকার পরিমাণ:</span>
                <span className="font-bold font-mono-num text-sm text-rose-700">
                  {formatTaka(pendingDeleteTx.amount)}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteTx(null)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteFundTransaction(pendingDeleteTx.id);
                  setPendingDeleteTx(null);
                }}
                className="flex-[1.5] min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                হ্যাঁ, ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
