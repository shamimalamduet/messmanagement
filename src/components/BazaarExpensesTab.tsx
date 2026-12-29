import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Calendar,
  CheckCircle2,
  Coins,
  Download,
  Flame,
  Image as ImageIcon,
  List,
  Loader2,
  Lock,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  ShoppingBasket,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BazaarEntry,
  BazaarRosterConfig,
  DepositEntry,
  FundTransaction,
  FundTransactionType,
  MealLeave,
  Member,
  MonthData,
} from '../types';
import {
  calculateEstablishmentFundSummary,
  calculateMonthlySummary,
  getBazaarPaymentSplit,
  getMemberAdvanceBalances,
  isGasLinkedDeposit,
  isPendingApproval,
  round2,
} from '../utils/calculations';
import { BazaarItemPickerModal } from './BazaarItemPickerModal';
import { BazaarRosterCalendar } from './BazaarRosterCalendar';
import { MemberAvatar } from './MemberAvatar';
import { ReceiptPhotoPicker } from './ReceiptPhotoPicker';
import {
  getEffectiveBazaarCatalog,
  getEffectiveBazaarPickerMode,
} from '../utils/bazaarCatalog';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatMealCount,
  formatTaka,
  getDhakaDateString,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  shiftDateString,
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildBazaarListWhatsAppText,
  buildDepositListWhatsAppText,
  buildWhatsAppShareUrl,
  captureBazaarListPng,
  captureDepositListPng,
  copyTextToClipboard,
  sharePngDirectlyToWhatsApp,
  triggerPngDownload,
} from '../utils/exports';
import { getBazaarDutyMember } from '../utils/rosterAndMedia';
import { formatAlignedKeyValueBlock, wrapCodeBlock } from '../utils/textTable';

interface BazaarExpensesTabProps {
  members: Member[];
  activeMonth: MonthData;
  mealLeaves?: MealLeave[];
  fundTransactions?: FundTransaction[];
  settings: AppSettings;
  isManagerLocked?: boolean;
  onRequireManagerLogin?: () => void;
  onAddBazaar: (entry: {
    date: string;
    memberId: string;
    category: 'bazaar' | 'gas';
    description: string;
    amount: number;
    addToDeposit: boolean;
    advanceAmount?: number;
    cashAmount?: number;
    receiptImage?: string;
  }) => void;
  onUpdateBazaar: (entry: {
    id: string;
    date: string;
    memberId: string;
    category: 'bazaar' | 'gas';
    description: string;
    amount: number;
    addToDeposit: boolean;
    advanceAmount?: number;
    cashAmount?: number;
    receiptImage?: string;
  }) => void;
  onDeleteBazaar: (id: string) => void;
  onApproveBazaar?: (id: string) => void;
  onAddDeposit: (entry: {
    date: string;
    memberId: string;
    amount: number;
    note?: string;
  }) => void;
  onUpdateDeposit: (entry: {
    id: string;
    date: string;
    memberId: string;
    amount: number;
    note?: string;
  }) => void;
  onDeleteDeposit: (id: string) => void;
  onApproveDeposit?: (id: string) => void;
  onSaveBazaarRoster?: (nextRoster: BazaarRosterConfig) => void;
  onAddMealLeave?: (leave: {
    memberId: string;
    startDate: string;
    endDate: string;
    reason?: string;
  }) => void;
  onDeleteMealLeave?: (leaveId: string) => void;
  onAddFundTransaction?: (entry: {
    type: FundTransactionType;
    date: string;
    monthKey?: string;
    amount: number;
    memberId?: string;
    memberName?: string;
    description: string;
    receiptImage?: string;
  }) => void;
  onUpdateFundTransaction?: (tx: FundTransaction) => void;
  onDeleteFundTransaction?: (txId: string) => void;
  onCollectAllMonthlyEstablishmentFees?: (
    memberIds: string[],
    amountPerMember: number,
    monthKey: string
  ) => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

type SubView = 'bazaar' | 'deposits' | 'fund' | 'roster';
type PaymentSource = 'pocket' | 'advance';
type EntryCategory = 'bazaar' | 'gas';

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

export const BazaarExpensesTab: React.FC<BazaarExpensesTabProps> = ({
  members,
  activeMonth,
  mealLeaves = [],
  fundTransactions = [],
  settings,
  isManagerLocked = false,
  onRequireManagerLogin,
  onAddBazaar,
  onUpdateBazaar,
  onDeleteBazaar,
  onApproveBazaar,
  onAddDeposit,
  onUpdateDeposit,
  onDeleteDeposit,
  onApproveDeposit,
  onSaveBazaarRoster,
  onAddMealLeave,
  onDeleteMealLeave,
  onAddFundTransaction,
  onUpdateFundTransaction,
  onDeleteFundTransaction,
  onCollectAllMonthlyEstablishmentFees,
  onToast,
}) => {
  const [subView, setSubView] = useState<SubView>('bazaar');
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
  const showMemberPhotos = settings.showMemberPhotos !== false;
  const bazaarCatalog = useMemo(() => getEffectiveBazaarCatalog(settings), [settings]);
  const bazaarPickerMode = getEffectiveBazaarPickerMode(settings);
  const [itemPickerTarget, setItemPickerTarget] = useState<'add' | 'edit' | null>(null);

  const monthlyCalc = useMemo(
    () => calculateMonthlySummary(activeMonth, members),
    [activeMonth, members]
  );

  const depositAmountById = useMemo(() => {
    const map = new Map<string, number>();
    for (const dep of activeMonth.deposits || []) {
      map.set(dep.id, Math.max(0, Number(dep.amount) || 0));
    }
    return map;
  }, [activeMonth.deposits]);

  const gasLinkedDepositIds = useMemo(
    () =>
      new Set(
        (activeMonth.bazaarEntries || [])
          .filter((b) => b.category === 'gas' && b.linkedDepositId)
          .map((b) => b.linkedDepositId as string)
      ),
    [activeMonth.bazaarEntries]
  );

  const memberAdvanceMap = useMemo(
    () => getMemberAdvanceBalances(activeMonth.bazaarEntries, activeMonth.deposits),
    [activeMonth.bazaarEntries, activeMonth.deposits]
  );

  const todayDhaka = getDhakaDateString();
  const todayDuty = useMemo(
    () => getBazaarDutyMember(todayDhaka, members, settings.bazaarRoster, mealLeaves),
    [todayDhaka, members, settings.bazaarRoster, mealLeaves]
  );
  const tomorrowDuty = useMemo(
    () =>
      getBazaarDutyMember(
        shiftDateString(todayDhaka, 1),
        members,
        settings.bazaarRoster,
        mealLeaves
      ),
    [todayDhaka, members, settings.bazaarRoster, mealLeaves]
  );

  // Bazaar / Gas Form State
  const [paymentSource, setPaymentSource] = useState<PaymentSource>('pocket');
  const [entryCategory, setEntryCategory] = useState<EntryCategory>('bazaar');
  const [bazaarDate, setBazaarDate] = useState<string>(() => getDhakaDateString());
  const [bazaarMemberId, setBazaarMemberId] = useState<string>(() => activeMembers[0]?.id || '');
  const [bazaarDesc, setBazaarDesc] = useState<string>('');
  const [bazaarAmount, setBazaarAmount] = useState<string>('');
  const [receiptImage, setReceiptImage] = useState<string | undefined>(undefined);

  // Deposit Form State
  const [depDate, setDepDate] = useState<string>(() => getDhakaDateString());
  const [depMemberId, setDepMemberId] = useState<string>(() => activeMembers[0]?.id || '');
  const [depAmount, setDepAmount] = useState<string>('');
  const [depNote, setDepNote] = useState<string>('');

  // Search & Filter states
  const [bazaarSearch, setBazaarSearch] = useState('');
  const [bazaarMemberFilter, setBazaarMemberFilter] = useState('ALL');
  const [bazaarTypeFilter, setBazaarTypeFilter] = useState<
    'ALL' | 'bazaar' | 'gas' | 'pocket' | 'advance' | 'pending'
  >('ALL');

  const [depSearch, setDepSearch] = useState('');
  const [depMemberFilter, setDepMemberFilter] = useState('ALL');

  // Edit modals state
  const [editingBazaar, setEditingBazaar] = useState<{
    id: string;
    date: string;
    memberId: string;
    category: EntryCategory;
    paymentSource: PaymentSource;
    description: string;
    amount: string;
    receiptImage?: string;
  } | null>(null);

  const [editingDeposit, setEditingDeposit] = useState<{
    id: string;
    date: string;
    memberId: string;
    amount: string;
    note: string;
    source?: 'manual' | 'home_entry' | 'bazaar';
  } | null>(null);

  // Receipt lightbox viewer state
  const [viewingReceipt, setViewingReceipt] = useState<{
    image: string;
    title: string;
    subtitle: string;
  } | null>(null);

  // Establishment & Admission Reserve Fund Form & Ledger State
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

  // Delete warning confirmation state
  const [pendingDeleteItem, setPendingDeleteItem] = useState<
    | { kind: 'bazaar'; entry: BazaarEntry }
    | { kind: 'deposit'; entry: DepositEntry }
    | { kind: 'fund'; entry: FundTransaction }
    | null
  >(null);

  // PNG Download & WhatsApp Share states
  const [downloadingBazaarPng, setDownloadingBazaarPng] = useState(false);
  const [sharingBazaarWa, setSharingBazaarWa] = useState(false);
  const [bazaarWaFallback, setBazaarWaFallback] = useState<{
    whatsappUrl: string;
    directManagerWaUrl: string | null;
  } | null>(null);

  const [downloadingDepositPng, setDownloadingDepositPng] = useState(false);
  const [sharingDepositWa, setSharingDepositWa] = useState(false);
  const [depositWaFallback, setDepositWaFallback] = useState<{
    whatsappUrl: string;
    directManagerWaUrl: string | null;
  } | null>(null);

  const chosenBazaarMemberId = bazaarMemberId || activeMembers[0]?.id || '';
  const chosenBazaarMemberName = memberNameMap.get(chosenBazaarMemberId) || 'সদস্য';
  const selectedMemberAdvInfo = memberAdvanceMap[chosenBazaarMemberId] || {
    deposited: 0,
    used: 0,
    available: 0,
  };
  const selectedMemberAdv = Math.max(0, round2(selectedMemberAdvInfo.available));

  const parsedBazaarAmt = parseBnOrEnNumber(bazaarAmount);
  const hasValidBazaarAmt = !Number.isNaN(parsedBazaarAmt) && parsedBazaarAmt > 0;
  const cleanParsedBazaarAmt = hasValidBazaarAmt ? round2(parsedBazaarAmt) : 0;
  const bazaarNoAdvance = paymentSource === 'advance' && selectedMemberAdv <= 0;
  const bazaarIsPartialSplit =
    paymentSource === 'advance' &&
    selectedMemberAdv > 0 &&
    hasValidBazaarAmt &&
    cleanParsedBazaarAmt > selectedMemberAdv;
  const bazaarAdvUsed =
    paymentSource === 'advance' ? round2(Math.min(cleanParsedBazaarAmt, selectedMemberAdv)) : 0;
  const bazaarCashSplit =
    paymentSource === 'advance'
      ? round2(Math.max(0, cleanParsedBazaarAmt - bazaarAdvUsed))
      : cleanParsedBazaarAmt;
  const bazaarRemainingAdv = round2(Math.max(0, selectedMemberAdv - bazaarAdvUsed));

  const editMemberAdvanceMap = useMemo(
    () =>
      editingBazaar
        ? getMemberAdvanceBalances(activeMonth.bazaarEntries, activeMonth.deposits, editingBazaar.id)
        : {},
    [activeMonth.bazaarEntries, activeMonth.deposits, editingBazaar]
  );

  const editSelectedAdv = editingBazaar
    ? Math.max(0, round2(editMemberAdvanceMap[editingBazaar.memberId]?.available ?? 0))
    : 0;
  const editParsedAmt = editingBazaar ? parseBnOrEnNumber(editingBazaar.amount) : NaN;
  const editHasValidAmt = !Number.isNaN(editParsedAmt) && editParsedAmt > 0;
  const editCleanAmt = editHasValidAmt ? round2(editParsedAmt) : 0;
  const editNoAdvance =
    Boolean(editingBazaar) && editingBazaar!.paymentSource === 'advance' && editSelectedAdv <= 0;
  const editIsPartialSplit =
    Boolean(editingBazaar) &&
    editingBazaar!.paymentSource === 'advance' &&
    editSelectedAdv > 0 &&
    editHasValidAmt &&
    editCleanAmt > editSelectedAdv;
  const editAdvUsed =
    editingBazaar?.paymentSource === 'advance'
      ? round2(Math.min(editCleanAmt, editSelectedAdv))
      : 0;
  const editCashSplit =
    editingBazaar?.paymentSource === 'advance'
      ? round2(Math.max(0, editCleanAmt - editAdvUsed))
      : editCleanAmt;

  const guardManagerAction = (fn: () => void) => {
    if (isManagerLocked) {
      if (onRequireManagerLogin) onRequireManagerLogin();
      else onToast('🔒 এই কাজটি করতে ম্যানেজার Google লগইন প্রয়োজন।', 'error');
      return;
    }
    fn();
  };

  const handleBazaarSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseBnOrEnNumber(bazaarAmount);
    const chosenMember = bazaarMemberId || activeMembers[0]?.id;
    if (!chosenMember || Number.isNaN(amt) || amt <= 0) return;

    const cleanAmt = round2(amt);
    const availAdv = Math.max(0, round2(memberAdvanceMap[chosenMember]?.available ?? 0));

    if (paymentSource === 'advance' && availAdv <= 0) {
      onToast(
        `⚠️ ${memberNameMap.get(chosenMember) || 'সদস্য'}-এর নামে কোনো এ্যাডভান্স জমা নেই। "নগদ টাকা" সিলেক্ট করুন অথবা আগে এ্যাডভান্স জমা দিন।`,
        'error'
      );
      return;
    }

    const advAmt = paymentSource === 'advance' ? round2(Math.min(cleanAmt, availAdv)) : 0;
    const cashAmt =
      paymentSource === 'advance' ? round2(Math.max(0, cleanAmt - advAmt)) : cleanAmt;

    onAddBazaar({
      date: bazaarDate,
      memberId: chosenMember,
      category: entryCategory,
      description:
        entryCategory === 'gas'
          ? 'গ্যাস সিলিন্ডার'
          : toBnDigits(bazaarDesc.trim() || 'দৈনিক বাজার'),
      amount: cleanAmt,
      addToDeposit: paymentSource === 'pocket',
      advanceAmount: advAmt,
      cashAmount: cashAmt,
      receiptImage,
    });
    setBazaarDesc('');
    setBazaarAmount('');
    setReceiptImage(undefined);
  };

  const handleDepositSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseBnOrEnNumber(depAmount);
    const chosenMember = depMemberId || activeMembers[0]?.id;
    if (!chosenMember || Number.isNaN(amt) || amt <= 0) return;

    onAddDeposit({
      date: depDate,
      memberId: chosenMember,
      amount: Math.round(amt * 100) / 100,
      note: toBnDigits(depNote.trim() || 'নগদ জমা'),
    });
    setDepAmount('');
    setDepNote('');
  };

  // Establishment Fund Computed Metrics & Handlers
  const monthlyEstablishmentFee = Math.max(0, Number(settings.establishmentMonthlyFee ?? 100) || 100);
  const newMemberAdmissionFee = Math.max(0, Number(settings.newMemberAdmissionFee ?? 500) || 500);

  const fundSummary = useMemo(
    () => calculateEstablishmentFundSummary(fundTransactions, activeMonth.monthKey),
    [fundTransactions, activeMonth.monthKey]
  );

  const paidFundMemberIds = useMemo(
    () =>
      new Set(
        fundTransactions
          .filter(
            (tx) =>
              tx.type === 'monthly_fee' &&
              tx.monthKey === activeMonth.monthKey &&
              Boolean(tx.memberId)
          )
          .map((tx) => tx.memberId as string)
      ),
    [fundTransactions, activeMonth.monthKey]
  );

  const unpaidFundMembers = useMemo(
    () => activeMembers.filter((m) => !paidFundMemberIds.has(m.id)),
    [activeMembers, paidFundMemberIds]
  );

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
    if (!onAddFundTransaction) return;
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

  const handleCollectSingleMemberFee = (member: Member) => {
    if (!onAddFundTransaction) return;
    guardManagerAction(() => {
      if (monthlyEstablishmentFee <= 0) {
        onToast('সেটিংস থেকে মাসিক সংস্থাপন ফি ০ এর বেশি সেট করুন।', 'error');
        return;
      }
      onAddFundTransaction({
        type: 'monthly_fee',
        date: getDhakaDateString(),
        monthKey: activeMonth.monthKey,
        amount: round2(monthlyEstablishmentFee),
        memberId: member.id,
        memberName: member.name,
        description: `${formatBengaliMonth(activeMonth.monthKey)} মাসিক সংস্থাপন ফি`,
      });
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
    if (!editingFund || !onUpdateFundTransaction) return;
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
      ['মোট সংগৃহীত', formatTaka(Math.round(fundSummary.totalPooledCollected))],
      ['মোট তহবিল খরচ', formatTaka(Math.round(fundSummary.totalPooledSpent))],
      [
        `${formatBengaliMonth(activeMonth.monthKey)} আদায়`,
        `${toBnDigits(paidFundMemberIds.size)}/${toBnDigits(activeMembers.length)} জন`,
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

  const openBazaarEditor = (item: BazaarEntry) => {
    guardManagerAction(() => {
      const split = getBazaarPaymentSplit(item, depositAmountById);
      setEditingBazaar({
        id: item.id,
        date: item.date,
        memberId: item.memberId,
        category: item.category === 'gas' ? 'gas' : 'bazaar',
        paymentSource: split.advanceAmount > 0 ? 'advance' : 'pocket',
        description: item.category === 'gas' ? '' : item.description,
        amount: toBnDigits(item.amount),
        receiptImage: item.receiptImage,
      });
    });
  };

  const handleSaveBazaarEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBazaar) return;
    const amt = parseBnOrEnNumber(editingBazaar.amount);
    if (!editingBazaar.memberId || Number.isNaN(amt) || amt <= 0) {
      onToast('সঠিক টাকার পরিমাণ দিন।', 'error');
      return;
    }

    const cleanAmt = round2(amt);
    const availAdv = Math.max(
      0,
      round2(editMemberAdvanceMap[editingBazaar.memberId]?.available ?? 0)
    );

    if (editingBazaar.paymentSource === 'advance' && availAdv <= 0) {
      onToast(
        `⚠️ ${memberNameMap.get(editingBazaar.memberId) || 'সদস্য'}-এর নামে কোনো এ্যাডভান্স জমা নেই। "নগদ টাকা" সিলেক্ট করুন।`,
        'error'
      );
      return;
    }

    const advAmt =
      editingBazaar.paymentSource === 'advance' ? round2(Math.min(cleanAmt, availAdv)) : 0;
    const cashAmt =
      editingBazaar.paymentSource === 'advance'
        ? round2(Math.max(0, cleanAmt - advAmt))
        : cleanAmt;

    onUpdateBazaar({
      id: editingBazaar.id,
      date: editingBazaar.date,
      memberId: editingBazaar.memberId,
      category: editingBazaar.category,
      description:
        editingBazaar.category === 'gas'
          ? 'গ্যাস সিলিন্ডার'
          : toBnDigits(editingBazaar.description.trim() || 'দৈনিক বাজার'),
      amount: cleanAmt,
      addToDeposit: editingBazaar.paymentSource === 'pocket',
      advanceAmount: advAmt,
      cashAmount: cashAmt,
      receiptImage: editingBazaar.receiptImage,
    });
    setEditingBazaar(null);
  };

  const openDepositEditor = (dep: DepositEntry) => {
    guardManagerAction(() => {
      setEditingDeposit({
        id: dep.id,
        date: dep.date,
        memberId: dep.memberId,
        amount: toBnDigits(dep.amount),
        note: dep.note || '',
        source: dep.source,
      });
    });
  };

  const handleSaveDepositEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDeposit) return;
    const amt = parseBnOrEnNumber(editingDeposit.amount);
    if (!editingDeposit.memberId || Number.isNaN(amt) || amt <= 0) {
      onToast('সঠিক জমা টাকার পরিমাণ দিন।', 'error');
      return;
    }
    onUpdateDeposit({
      id: editingDeposit.id,
      date: editingDeposit.date,
      memberId: editingDeposit.memberId,
      amount: Math.round(amt * 100) / 100,
      note: toBnDigits(editingDeposit.note.trim() || 'নগদ জমা'),
    });
    setEditingDeposit(null);
  };

  const sortedBazaar: BazaarEntry[] = useMemo(
    () =>
      [...activeMonth.bazaarEntries].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      ),
    [activeMonth.bazaarEntries]
  );

  const pendingBazaarCount = useMemo(
    () => sortedBazaar.filter((item) => isPendingApproval(item)).length,
    [sortedBazaar]
  );

  const approvedPureBazaarEntries = useMemo(
    () => sortedBazaar.filter((item) => item.category !== 'gas' && !isPendingApproval(item)),
    [sortedBazaar]
  );
  const pureBazaarEntries = useMemo(
    () => sortedBazaar.filter((item) => item.category !== 'gas'),
    [sortedBazaar]
  );
  const gasEntries = useMemo(
    () => sortedBazaar.filter((item) => item.category === 'gas'),
    [sortedBazaar]
  );

  const filteredBazaar = useMemo(() => {
    const q = bazaarSearch.trim().toLowerCase();
    return sortedBazaar.filter((item) => {
      const split = getBazaarPaymentSplit(item, depositAmountById);
      if (bazaarMemberFilter !== 'ALL' && item.memberId !== bazaarMemberFilter) return false;
      if (bazaarTypeFilter === 'bazaar' && item.category === 'gas') return false;
      if (bazaarTypeFilter === 'gas' && item.category !== 'gas') return false;
      if (bazaarTypeFilter === 'pocket' && split.cashAmount <= 0) return false;
      if (bazaarTypeFilter === 'advance' && split.advanceAmount <= 0) return false;
      if (bazaarTypeFilter === 'pending' && !isPendingApproval(item)) return false;
      if (!q) return true;
      const mName = (memberNameMap.get(item.memberId) || '').toLowerCase();
      const desc = (item.description || '').toLowerCase();
      const dt = formatBengaliDate(item.date).toLowerCase();
      const amtStr = `${item.amount} ${toBnDigits(item.amount)}`;
      return mName.includes(q) || desc.includes(q) || dt.includes(q) || amtStr.includes(q);
    });
  }, [
    sortedBazaar,
    bazaarSearch,
    bazaarMemberFilter,
    bazaarTypeFilter,
    memberNameMap,
    depositAmountById,
  ]);

  const isBazaarFiltered =
    bazaarSearch.trim() !== '' || bazaarMemberFilter !== 'ALL' || bazaarTypeFilter !== 'ALL';
  const filteredBazaarTotal = useMemo(
    () => filteredBazaar.reduce((sum, i) => sum + (Number(i.amount) || 0), 0),
    [filteredBazaar]
  );

  const sortedDeposits: DepositEntry[] = useMemo(
    () =>
      [...activeMonth.deposits].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      ),
    [activeMonth.deposits]
  );

  // Pure deposits only (separate from bazaar/gas pocket credits)
  const pureDeposits: DepositEntry[] = useMemo(
    () => sortedDeposits.filter((dep) => dep.source !== 'bazaar'),
    [sortedDeposits]
  );

  const pendingDepositCount = useMemo(
    () => pureDeposits.filter((dep) => isPendingApproval(dep)).length,
    [pureDeposits]
  );

  const approvedPureDeposits: DepositEntry[] = useMemo(
    () => pureDeposits.filter((dep) => !isPendingApproval(dep)),
    [pureDeposits]
  );

  const filteredDeposits = useMemo(() => {
    const q = depSearch.trim().toLowerCase();
    return pureDeposits.filter((dep) => {
      if (depMemberFilter !== 'ALL' && dep.memberId !== depMemberFilter) return false;
      if (!q) return true;
      const mName = (memberNameMap.get(dep.memberId) || '').toLowerCase();
      const note = (dep.note || '').toLowerCase();
      const dt = formatBengaliDate(dep.date).toLowerCase();
      const amtStr = `${dep.amount} ${toBnDigits(dep.amount)}`;
      return mName.includes(q) || note.includes(q) || dt.includes(q) || amtStr.includes(q);
    });
  }, [pureDeposits, depSearch, depMemberFilter, memberNameMap]);

  const isDepFiltered = depSearch.trim() !== '' || depMemberFilter !== 'ALL';
  const filteredDepTotal = useMemo(
    () => filteredDeposits.reduce((sum, d) => sum + (Number(d.amount) || 0), 0),
    [filteredDeposits]
  );

  const buildBazaarPayload = () => ({
    monthKey: activeMonth.monthKey,
    entries: approvedPureBazaarEntries,
    memberNameMap,
    totalBazaarCost: monthlyCalc.totalBazaarCost,
    mealRate: monthlyCalc.mealRate,
    grandMeals: monthlyCalc.grandMeals,
    messName: settings.messName,
  });

  const buildDepositPayload = () => ({
    monthKey: activeMonth.monthKey,
    entries: approvedPureDeposits,
    memberNameMap,
    totalDeposits: monthlyCalc.grandTotalAdvanceDeposit,
    totalAdvanceDeposit: monthlyCalc.grandTotalAdvanceDeposit,
    totalBazaarCredit: 0,
    totalGasCredit: 0,
    messName: settings.messName,
    onlyPureDeposits: true,
  });

  const handleDownloadBazaarPng = async () => {
    setDownloadingBazaarPng(true);
    try {
      const captured = await captureBazaarListPng(buildBazaarPayload());
      triggerPngDownload(captured.dataUrl, captured.fileName);
      onToast('🖼️ চলতি মাসের বাজার তালিকা PNG ডাউনলোড হয়েছে!', 'success');
    } catch (err) {
      console.error('Bazaar PNG capture failed:', err);
      onToast('বাজার তালিকা PNG তৈরি করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setDownloadingBazaarPng(false);
    }
  };

  const handleShareBazaarWhatsApp = async () => {
    setSharingBazaarWa(true);
    setBazaarWaFallback(null);
    try {
      const payload = buildBazaarPayload();
      const captured = await captureBazaarListPng(payload);
      const waText = buildBazaarListWhatsAppText(payload);
      const outcome = await sharePngDirectlyToWhatsApp({
        captured,
        title: `চলতি মাসের বাজার তালিকা — ${formatBengaliMonth(activeMonth.monthKey)}`,
        shareCaption: `🛒 চলতি মাসের বাজার তালিকা (${formatBengaliMonth(activeMonth.monthKey)}) — মোট ${formatTaka(
          Math.round(monthlyCalc.totalBazaarCost)
        )}`,
        whatsappText: waText,
        managerWhatsApp: settings.managerWhatsApp,
      });

      if (outcome.status === 'shared_native') {
        onToast('📲 বাজার তালিকা PNG WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!', 'success');
      } else if (outcome.status === 'fallback_downloaded') {
        setBazaarWaFallback({
          whatsappUrl: outcome.whatsappUrl,
          directManagerWaUrl: outcome.directManagerWaUrl,
        });
        onToast(
          outcome.copiedToClipboard
            ? '🖼️ বাজার তালিকা PNG কপি ও ডাউনলোড হয়েছে! নিচ থেকে WhatsApp খুলে Paste (Ctrl+V) করুন।'
            : '🖼️ বাজার তালিকা PNG ডাউনলোড হয়েছে! নিচ থেকে WhatsApp খুলে ছবিটি অ্যাটাচ করুন।',
          'success'
        );
      }
    } catch (err) {
      console.error('Bazaar WhatsApp share failed:', err);
      onToast('WhatsApp-এ শেয়ার করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setSharingBazaarWa(false);
    }
  };

  const handleDownloadDepositPng = async () => {
    setDownloadingDepositPng(true);
    try {
      const captured = await captureDepositListPng(buildDepositPayload());
      triggerPngDownload(captured.dataUrl, captured.fileName);
      onToast('🖼️ চলতি মাসের জমা তালিকা PNG ডাউনলোড হয়েছে!', 'success');
    } catch (err) {
      console.error('Deposit PNG capture failed:', err);
      onToast('জমা তালিকা PNG তৈরি করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setDownloadingDepositPng(false);
    }
  };

  const handleShareDepositWhatsApp = async () => {
    setSharingDepositWa(true);
    setDepositWaFallback(null);
    try {
      const payload = buildDepositPayload();
      const captured = await captureDepositListPng(payload);
      const waText = buildDepositListWhatsAppText(payload);
      const outcome = await sharePngDirectlyToWhatsApp({
        captured,
        title: `চলতি মাসের শুধু জমা তালিকা — ${formatBengaliMonth(activeMonth.monthKey)}`,
        shareCaption: `💰 চলতি মাসের শুধু জমা তালিকা (${formatBengaliMonth(activeMonth.monthKey)}) — মোট ${formatTaka(
          Math.round(monthlyCalc.grandTotalAdvanceDeposit)
        )}`,
        whatsappText: waText,
        managerWhatsApp: settings.managerWhatsApp,
      });

      if (outcome.status === 'shared_native') {
        onToast('📲 জমা তালিকা PNG WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!', 'success');
      } else if (outcome.status === 'fallback_downloaded') {
        setDepositWaFallback({
          whatsappUrl: outcome.whatsappUrl,
          directManagerWaUrl: outcome.directManagerWaUrl,
        });
        onToast(
          outcome.copiedToClipboard
            ? '🖼️ জমা তালিকা PNG কপি ও ডাউনলোড হয়েছে! নিচ থেকে WhatsApp খুলে Paste (Ctrl+V) করুন।'
            : '🖼️ জমা তালিকা PNG ডাউনলোড হয়েছে! নিচ থেকে WhatsApp খুলে ছবিটি অ্যাটাচ করুন।',
          'success'
        );
      }
    } catch (err) {
      console.error('Deposit WhatsApp share failed:', err);
      onToast('WhatsApp-এ শেয়ার করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setSharingDepositWa(false);
    }
  };

  const advanceSpentTotal = monthlyCalc.messFundBazaarCost + monthlyCalc.messFundGasCost;

  return (
    <div className="space-y-5">
      {/* Top Overview Strip: Bazaar Cost (separate), Cash Deposit (separate), Total Deposit & Cost, Meal Rate */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-600">
            বাজার খরচ ({formatBengaliMonth(activeMonth.monthKey)})
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono-num">
            {formatTaka(monthlyCalc.totalBazaarCost)}
          </div>
          <div className="text-xs text-slate-600 mt-1 tabular-nums">
            {toBnDigits(pureBazaarEntries.length)} টি বাজার
            {gasEntries.length > 0 && (
              <span className="text-amber-700 font-semibold">
                {' '}· 🔥 গ্যাস {formatTaka(monthlyCalc.totalGasEntryCost)}
              </span>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold text-slate-600">শুধু জমা (নগদ/এডভান্স)</span>
            <Banknote className="w-4 h-4 text-emerald-700 shrink-0" />
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-700 font-mono-num">
            {formatTaka(monthlyCalc.grandTotalAdvanceDeposit)}
          </div>
          <div className="text-[11px] text-slate-600 mt-1 tabular-nums leading-snug">
            হাতে ক্যাশ:{' '}
            <strong
              className={
                monthlyCalc.cashInHandBeforeFixed >= 0 ? 'text-sky-800' : 'text-rose-700'
              }
            >
              {monthlyCalc.cashInHandBeforeFixed < 0 ? '-' : ''}
              {formatTaka(Math.abs(monthlyCalc.cashInHandBeforeFixed))}
            </strong>
            {advanceSpentTotal > 0 && (
              <> · এডভান্স খরচ: {formatTaka(advanceSpentTotal)}</>
            )}
          </div>
        </div>

        <div className="bg-slate-50/90 border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-bold text-slate-800">মোট জমা ও খরচ</span>
            <span
              className={`text-[11px] font-bold font-mono-num ${
                monthlyCalc.messNetBalance >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {monthlyCalc.messNetBalance >= 0 ? '+' : '-'}
              {formatTaka(Math.abs(Math.round(monthlyCalc.messNetBalance)))}
            </span>
          </div>
          <div className="mt-1.5 grid grid-cols-2 divide-x divide-slate-200 gap-2">
            <div className="min-w-0">
              <div className="text-[10.5px] font-medium text-slate-500">মোট জমা</div>
              <div className="text-lg font-bold text-emerald-800 font-mono-num truncate">
                {formatTaka(monthlyCalc.grandTotalCredit)}
              </div>
            </div>
            <div className="pl-2.5 min-w-0">
              <div className="text-[10.5px] font-medium text-slate-500">মোট খরচ</div>
              <div className="text-lg font-bold text-slate-900 font-mono-num truncate">
                {formatTaka(monthlyCalc.grandTotalCost)}
              </div>
            </div>
          </div>
          <div className="text-[11px] text-slate-600 mt-1 tabular-nums truncate">
            জমা (নগদ+বাজার) · খরচ (বাজার+বিল)
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-600">চলতি মিল রেট (শুধু বাজার ÷ মিল)</div>
          <div className="mt-1 text-2xl font-bold text-teal-700 font-mono-num">
            {monthlyCalc.grandMeals > 0
              ? `৳${toBnDigits(monthlyCalc.mealRate.toFixed(2))}`
              : '৳০'}
          </div>
          <div className="text-xs text-slate-600 mt-1 tabular-nums leading-snug">
            মোট মিল: {formatMealCount(monthlyCalc.grandMeals)}
            {monthlyCalc.totalFixedExpenses > 0 && (
              <>
                {' '}· বিল বাদে ক্যাশ:{' '}
                <strong
                  className={
                    monthlyCalc.cashInHandAfterFixed >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }
                >
                  {monthlyCalc.cashInHandAfterFixed < 0 ? '-' : ''}
                  {formatTaka(Math.abs(monthlyCalc.cashInHandAfterFixed))}
                </strong>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Compact Today's Bazaar Duty Roster Banner with Alternate & Handover Alert */}
      {settings.bazaarRoster?.enabled && (
        <div
          className={`rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 border ${
            todayDuty.isAlternateActing
              ? 'bg-amber-50/90 border-amber-300'
              : 'bg-white border-teal-200'
          }`}
        >
          <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                todayDuty.isAlternateActing
                  ? 'bg-amber-100 text-amber-800'
                  : 'bg-teal-50 text-teal-700'
              }`}
            >
              <UserCheck className="w-4 h-4" />
            </div>
            <div className="space-y-0.5 min-w-0">
              {todayDuty.isScheduled && todayDuty.member ? (
                <>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-slate-600">আজকের বাজার ডিউটি:</span>
                    <MemberAvatar member={todayDuty.member} show={showMemberPhotos} size="xs" />
                    <strong className="text-slate-900">{todayDuty.member.name}</strong>
                    {todayDuty.isAlternateActing && todayDuty.primaryMember && (
                      <span className="text-[11px] font-bold text-amber-900 bg-amber-200/80 px-2 py-0.5 rounded-md">
                        বিকল্প দায়িত্ব ({todayDuty.primaryMember.name} মেসে নেই)
                      </span>
                    )}
                    {!todayDuty.isAlternateActing && todayDuty.alternateMember && (
                      <span className="text-slate-500">
                        · অলটারনেট:{' '}
                        <strong className="text-slate-700">{todayDuty.alternateMember.name}</strong>
                      </span>
                    )}
                  </div>
                  {tomorrowDuty.isScheduled && tomorrowDuty.member && (
                    <div className="text-[11px] text-slate-500">
                      আগামীকাল: <strong className="text-slate-700">{tomorrowDuty.member.name}</strong>
                      {tomorrowDuty.isAlternateActing && ' (অলটারনেট)'}
                      {!tomorrowDuty.isAlternateActing && tomorrowDuty.alternateMember && (
                        <> · বিকল্প: {tomorrowDuty.alternateMember.name}</>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="text-slate-600">
                  আজকের তারিখে কোনো বাজার শিডিউল নেই।
                  {tomorrowDuty.isScheduled && tomorrowDuty.member && (
                    <span className="ml-2 text-slate-700">
                      আগামীকাল: <strong>{tomorrowDuty.member.name}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {subView === 'bazaar' &&
              todayDuty.isScheduled &&
              todayDuty.member &&
              bazaarMemberId !== todayDuty.member.id && (
                <button
                  type="button"
                  onClick={() => {
                    setBazaarMemberId(todayDuty.member!.id);
                    setBazaarDate(todayDhaka);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 border border-teal-200 text-teal-800 text-xs font-semibold transition cursor-pointer"
                >
                  ফর্মে সিলেক্ট করুন
                </button>
              )}
            {subView !== 'roster' && (
              <button
                type="button"
                onClick={() => setSubView('roster')}
                className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5 text-teal-700" />
                ক্যালেন্ডার দেখুন
              </button>
            )}
          </div>
        </div>
      )}

      {/* Clean 4-Option Sub-Navigation: Daily Bazaar, Cash Deposits, Establishment Fund, Roster Calendar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-1 sm:p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1 sm:gap-1.5 max-w-3xl">
        <button
          type="button"
          onClick={() => setSubView('bazaar')}
          className={`min-h-[46px] px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-center leading-tight transition cursor-pointer ${
            subView === 'bazaar'
              ? 'bg-teal-700 text-white'
              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <ShoppingBasket className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full inline-flex items-center gap-1">
            দৈনিক বাজার
            {pendingBazaarCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-num">
                {toBnDigits(pendingBazaarCount)}
              </span>
            )}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('deposits')}
          className={`min-h-[46px] px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-center leading-tight transition cursor-pointer ${
            subView === 'deposits'
              ? 'bg-teal-700 text-white'
              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Wallet className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full inline-flex items-center gap-1">
            শুধু জমা
            {pendingDepositCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-num">
                {toBnDigits(pendingDepositCount)}
              </span>
            )}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('fund')}
          className={`min-h-[46px] px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-center leading-tight transition cursor-pointer ${
            subView === 'fund'
              ? 'bg-amber-600 text-white'
              : 'text-slate-700 hover:bg-amber-50 hover:text-amber-900'
          }`}
        >
          <Coins className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full">সংস্থাপন ফান্ড</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('roster')}
          className={`min-h-[46px] px-2 sm:px-3 py-1.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 text-center leading-tight transition cursor-pointer ${
            subView === 'roster'
              ? 'bg-teal-700 text-white'
              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Calendar className="w-4 h-4 shrink-0" />
          <span className="truncate max-w-full">রোস্টার ক্যালেন্ডার</span>
        </button>
      </div>

      {/* SUBVIEW 1: Daily Bazaar & Gas Cylinder Entry */}
      {subView === 'bazaar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6 items-start">
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6">
            <h3 className="text-lg font-bold text-slate-900">আজকের বাজার এন্ট্রি</h3>
            <p className="text-xs text-slate-600 mt-1">
              মিল রেট শুধুমাত্র বাজার খরচের উপর নির্ভর করে; গ্যাস সিলিন্ডার সিলেক্ট করলে দাম সরাসরি মাসিক সামারির মোট খরচের হিসাবে যুক্ত হবে।
            </p>

            <form onSubmit={handleBazaarSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">তারিখ</label>
                <input
                  type="date"
                  value={bazaarDate}
                  onChange={(e) => setBazaarDate(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  {entryCategory === 'gas' ? 'কে গ্যাস কিনেছেন?' : 'কে বাজার করেছেন?'}
                </label>
                <select
                  value={chosenBazaarMemberId}
                  onChange={(e) => setBazaarMemberId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                >
                  {activeMembers.map((m) => {
                    const adv = Math.max(0, round2(memberAdvanceMap[m.id]?.available ?? 0));
                    return (
                      <option key={m.id} value={m.id}>
                        {m.name} {adv > 0 ? `(এ্যাডভান্স: ${formatTaka(adv)})` : '(এ্যাডভান্স: ৳০)'}
                      </option>
                    );
                  })}
                </select>
                <div className="mt-1.5 flex items-center justify-between text-[11px] px-1">
                  <span className="text-slate-600">
                    {chosenBazaarMemberName}-এর হাতে থাকা এ্যাডভান্স:
                  </span>
                  <strong
                    className={`font-mono-num ${
                      selectedMemberAdv > 0 ? 'text-sky-700' : 'text-slate-500'
                    }`}
                  >
                    {formatTaka(selectedMemberAdv)}
                  </strong>
                </div>
              </div>

              {/* Category Radio Buttons RIGHT BEFORE বাজারের বিবরণ */}
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  খরচের ধরন
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`flex items-center gap-2 p-2.5 rounded-xl border text-sm font-semibold cursor-pointer transition ${
                      entryCategory === 'bazaar'
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="bazaarEntryCategory"
                      value="bazaar"
                      checked={entryCategory === 'bazaar'}
                      onChange={() => setEntryCategory('bazaar')}
                      className="h-4 w-4 text-teal-700 focus:ring-teal-600"
                    />
                    <ShoppingBasket className="w-4 h-4 shrink-0" />
                    <span>বাজার</span>
                  </label>
                  <label
                    className={`flex items-center gap-2 p-2.5 rounded-xl border text-sm font-semibold cursor-pointer transition ${
                      entryCategory === 'gas'
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="bazaarEntryCategory"
                      value="gas"
                      checked={entryCategory === 'gas'}
                      onChange={() => setEntryCategory('gas')}
                      className="h-4 w-4 text-amber-600 focus:ring-amber-500"
                    />
                    <Flame className="w-4 h-4 shrink-0 text-amber-600" />
                    <span>গ্যাস সিলিন্ডার</span>
                  </label>
                </div>
              </div>

              {/* Description field ONLY shown when বাজার is selected */}
              {entryCategory === 'bazaar' ? (
                <div>
                  <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                    বাজারের বিবরণ
                  </label>
                  <div className="flex items-stretch gap-2">
                    <input
                      type="text"
                      placeholder="যেমন: চাল, ডাল, মাছ, মুরগি, সবজি..."
                      value={bazaarDesc}
                      onChange={(e) => setBazaarDesc(e.target.value)}
                      className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => setItemPickerTarget('add')}
                      className="min-h-[44px] px-3.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition"
                    >
                      <List className="w-4 h-4" />
                      তালিকা
                    </button>
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                  🔥 এই গ্যাস সিলিন্ডারের দাম স্বয়ংক্রিয়ভাবে{' '}
                  <strong>মাসিক সামারি &gt; মোট খরচের হিসাব (গ্যাস সিলিন্ডার)</strong>-এ যুক্ত হবে এবং মিল রেটে যোগ হবে না।
                </div>
              )}

              {/* Highlighted Total Cost + Payment Source Block with Per-Member Advance Auto-Split */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div>
                  <label className="block text-sm font-bold text-slate-900 mb-1.5">
                    {entryCategory === 'gas'
                      ? 'গ্যাস সিলিন্ডারের দাম / খরচ (৳)'
                      : 'মোট বাজার খরচ (৳)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    placeholder={entryCategory === 'gas' ? 'যেমন: ১৪৫০ বা 1450' : 'যেমন: ৩০০ বা 300'}
                    value={bazaarAmount}
                    onChange={(e) => setBazaarAmount(sanitizeBnNumberInput(e.target.value, true))}
                    className="w-full min-h-[48px] px-3.5 rounded-xl border-2 border-slate-300 bg-white text-lg font-extrabold font-bn-num text-slate-950 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                  />
                </div>

                <div>
                  <span className="block text-xs font-bold text-slate-700 mb-1.5">
                    কোন টাকা থেকে খরচ করা হয়েছে?
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <label
                      className={`flex items-start gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition ${
                        paymentSource === 'pocket'
                          ? 'border-teal-600 bg-teal-50 text-teal-900 ring-1 ring-teal-500/30'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="bazaarPaymentSource"
                        value="pocket"
                        checked={paymentSource === 'pocket'}
                        onChange={() => setPaymentSource('pocket')}
                        className="mt-0.5 h-4 w-4 text-teal-700 focus:ring-teal-600"
                      />
                      <div className="leading-tight">
                        <div className="font-bold">নগদ টাকা</div>
                        <div className="text-[11px] font-normal text-slate-600 mt-0.5">
                          নিজের পকেট (জমায় যুক্ত)
                        </div>
                      </div>
                    </label>

                    <label
                      className={`flex items-start gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition ${
                        paymentSource === 'advance'
                          ? bazaarNoAdvance
                            ? 'border-rose-500 bg-rose-50 text-rose-900 ring-1 ring-rose-400/40'
                            : 'border-sky-600 bg-sky-50 text-sky-900 ring-1 ring-sky-500/30'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="bazaarPaymentSource"
                        value="advance"
                        checked={paymentSource === 'advance'}
                        onChange={() => setPaymentSource('advance')}
                        className="mt-0.5 h-4 w-4 text-sky-700 focus:ring-sky-600"
                      />
                      <div className="leading-tight">
                        <div className="font-bold">এ্যাডভান্স</div>
                        <div className="text-[11px] font-normal text-slate-600 mt-0.5 font-mono-num">
                          জমা: {formatTaka(selectedMemberAdv)}
                        </div>
                      </div>
                    </label>
                  </div>
                </div>

                {/* Per-member live advance warning or auto-split breakdown */}
                {paymentSource === 'advance' && (
                  bazaarNoAdvance ? (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-xs text-rose-900 space-y-2">
                      <div className="flex items-start gap-2 font-semibold leading-snug">
                        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <span>
                          <strong>{chosenBazaarMemberName}</strong>-এর নামে কোনো এ্যাডভান্স জমা নেই
                          (বর্তমান এ্যাডভান্স: <span className="font-mono-num">৳০</span>)। এন্ট্রি সেভ
                          করতে নগদ টাকা সিলেক্ট করুন অথবা আগে এডভান্স জমা দিন।
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPaymentSource('pocket')}
                        className="w-full min-h-[34px] px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold transition cursor-pointer"
                      >
                        নগদ টাকায় পরিবর্তন করুন
                      </button>
                    </div>
                  ) : bazaarIsPartialSplit ? (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1.5">
                      <div className="font-bold text-amber-900">
                        ⚡ অটো-স্প্লিট হিসাব (এ্যাডভান্স কম থাকায়):
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 pt-1 text-center">
                        <div className="bg-white border border-sky-200 rounded-lg px-2 py-1.5">
                          <div className="text-[10px] text-slate-600">এ্যাডভান্স থেকে</div>
                          <div className="text-sm font-extrabold font-bn-num text-sky-800">
                            {formatTaka(bazaarAdvUsed)}
                          </div>
                        </div>
                        <div className="bg-white border border-teal-200 rounded-lg px-2 py-1.5">
                          <div className="text-[10px] text-slate-600">নগদ (জমায় যুক্ত)</div>
                          <div className="text-sm font-extrabold font-bn-num text-teal-800">
                            {formatTaka(bazaarCashSplit)}
                          </div>
                        </div>
                        <div className="bg-white border border-slate-300 rounded-lg px-2 py-1.5">
                          <div className="text-[10px] text-slate-600">মোট খরচ</div>
                          <div className="text-sm font-extrabold font-bn-num text-slate-950">
                            {formatTaka(cleanParsedBazaarAmt)}
                          </div>
                        </div>
                      </div>
                      <div className="text-[11px] text-amber-900/90">
                        সেভ করলে এ্যাডভান্স থেকে <strong>{formatTaka(bazaarAdvUsed)}</strong> কাটা হবে
                        এবং বাকি <strong>{formatTaka(bazaarCashSplit)}</strong> নগদ জমায় যুক্ত হবে
                        (বাকি এ্যাডভান্স: ৳০)।
                      </div>
                    </div>
                  ) : hasValidBazaarAmt ? (
                    <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-2">
                      <span>
                        ✓ পুরো <strong className="font-mono-num">{formatTaka(cleanParsedBazaarAmt)}</strong>{' '}
                        এ্যাডভান্স থেকে কাটা হবে
                      </span>
                      <span className="font-mono-num font-bold whitespace-nowrap">
                        বাকি: {formatTaka(bazaarRemainingAdv)}
                      </span>
                    </div>
                  ) : (
                    <div className="px-3 py-2 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-center justify-between gap-2">
                      <span>💼 {chosenBazaarMemberName}-এর বর্তমান এ্যাডভান্স:</span>
                      <strong className="font-mono-num">{formatTaka(selectedMemberAdv)}</strong>
                    </div>
                  )
                )}
              </div>

              {/* Optional Receipt Memo Photo Upload / Camera Capture */}
              <ReceiptPhotoPicker
                label="রশিদ / মেমোর ছবি (ঐচ্ছিক)"
                value={receiptImage}
                onChange={setReceiptImage}
                onNotify={onToast}
                onPreview={(image) =>
                  setViewingReceipt({
                    image,
                    title: 'রশিদ প্রিভিউ',
                    subtitle: formatBengaliDate(bazaarDate).split(',')[0],
                  })
                }
              />

              <button
                type="submit"
                className={`w-full min-h-[46px] px-4 py-2.5 rounded-xl text-white font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer ${
                  entryCategory === 'gas'
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {entryCategory === 'gas' ? <Flame className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
                {entryCategory === 'gas' ? 'গ্যাস সিলিন্ডার যুক্ত করুন' : 'বাজার এন্ট্রি যুক্ত করুন'}
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">চলতি মাসের বাজার ও গ্যাস তালিকা</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {toBnDigits(pureBazaarEntries.length)} টি বাজার
                    {gasEntries.length > 0 && ` + ${toBnDigits(gasEntries.length)} টি গ্যাস সিলিন্ডার`}
                    {pendingBazaarCount > 0 && (
                      <span className="ml-1.5 font-bold text-rose-700">
                        · {toBnDigits(pendingBazaarCount)} টি এপ্রুভালের অপেক্ষায়
                      </span>
                    )}
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-600">মোট বাজার</div>
                  <div className="text-lg font-bold text-teal-800 font-mono-num">
                    {formatTaka(monthlyCalc.totalBazaarCost)}
                  </div>
                  {monthlyCalc.totalGasEntryCost > 0 && (
                    <div className="text-[11px] font-semibold text-amber-700 font-mono-num">
                      + গ্যাস {formatTaka(monthlyCalc.totalGasEntryCost)}
                    </div>
                  )}
                </div>
              </div>

              {/* Search & Filter Row */}
              {sortedBazaar.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100">
                  <div className="col-span-2 sm:col-span-5 relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={bazaarSearch}
                      onChange={(e) => setBazaarSearch(e.target.value)}
                      placeholder="খুঁজুন (বিবরণ, নাম, টাকা)..."
                      className="w-full min-h-[42px] sm:min-h-[38px] pl-8 pr-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <select
                      value={bazaarMemberFilter}
                      onChange={(e) => setBazaarMemberFilter(e.target.value)}
                      className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800 focus:outline-none"
                    >
                      <option value="ALL">সব সদস্য</option>
                      {activeMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={bazaarTypeFilter}
                      onChange={(e) =>
                        setBazaarTypeFilter(
                          e.target.value as 'ALL' | 'bazaar' | 'gas' | 'pocket' | 'advance' | 'pending'
                        )
                      }
                      className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800 focus:outline-none"
                    >
                      <option value="ALL">সব ধরন</option>
                      <option value="pending">এপ্রুভাল বাকি</option>
                      <option value="bazaar">শুধু বাজার</option>
                      <option value="gas">গ্যাস সিলিন্ডার</option>
                      <option value="pocket">নগদ (নিজস্ব)</option>
                      <option value="advance">এ্যাডভান্স ফান্ড</option>
                    </select>
                  </div>
                </div>
              )}

              {isBazaarFiltered && (
                <div className="flex items-center justify-between text-xs px-3 py-1.5 rounded-lg bg-teal-50 border border-teal-200 text-teal-900">
                  <span>
                    ফিল্টার ফল: <strong>{toBnDigits(filteredBazaar.length)} টি</strong> · মোট{' '}
                    <strong className="font-mono-num">{formatTaka(filteredBazaarTotal)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setBazaarSearch('');
                      setBazaarMemberFilter('ALL');
                      setBazaarTypeFilter('ALL');
                    }}
                    className="font-semibold underline cursor-pointer"
                  >
                    ফিল্টার মুছুন
                  </button>
                </div>
              )}

              {/* PNG Download & Direct WhatsApp Share Buttons */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDownloadBazaarPng}
                  disabled={downloadingBazaarPng}
                  className="min-h-[42px] px-3 sm:px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  {downloadingBazaarPng ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">PNG ডাউনলোড</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareBazaarWhatsApp}
                  disabled={sharingBazaarWa}
                  className="min-h-[42px] px-3 sm:px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  {sharingBazaarWa ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <MessageCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">WhatsApp (PNG)</span>
                </button>
              </div>

              {bazaarWaFallback && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-emerald-900 font-medium">
                    🖼️ PNG তৈরি ও ডাউনলোড হয়েছে। WhatsApp খুলে ছবিটি Paste (Ctrl+V) বা অ্যাটাচ করুন:
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={bazaarWaFallback.directManagerWaUrl || bazaarWaFallback.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {settings.managerWhatsApp.trim()
                        ? `ম্যানেজার WhatsApp (${settings.managerWhatsApp})`
                        : 'WhatsApp খুলুন'}
                    </a>
                    {bazaarWaFallback.directManagerWaUrl && (
                      <a
                        href={bazaarWaFallback.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        গ্রুপে/অন্যান্যতে পাঠান
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            {filteredBazaar.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-600">
                {sortedBazaar.length === 0
                  ? 'এখনো কোনো বাজার এন্ট্রি যোগ করা হয়নি। বাম পাশের ফর্ম থেকে আজকের বাজার বা গ্যাস সিলিন্ডার যুক্ত করুন।'
                  : 'আপনার সার্চ বা ফিল্টারের সাথে মিল পাওয়া যায়নি।'}
              </div>
            ) : (
              <div className="overflow-x-auto scroll-touch">
                <table className="w-full min-w-[540px] text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-4">তারিখ</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-3">সদস্য</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-3">বিবরণ ও উৎস</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-3 text-right">টাকা</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-3 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredBazaar.map((item) => {
                      const isGas = item.category === 'gas';
                      const isPending = isPendingApproval(item);
                      const split = getBazaarPaymentSplit(item, depositAmountById);
                      return (
                        <tr
                          key={item.id}
                          className={
                            isPending
                              ? 'bg-rose-50 hover:bg-rose-100/80 border-l-4 border-l-rose-500'
                              : isGas
                              ? 'bg-amber-50/35 hover:bg-amber-50/70'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td
                            className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${
                              isPending ? 'text-rose-800' : 'text-slate-700'
                            }`}
                          >
                            {formatBengaliDate(item.date).split(',')[0]}
                          </td>
                          <td
                            className={`py-3 px-3 font-semibold ${
                              isPending ? 'text-rose-950' : 'text-slate-900'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <MemberAvatar
                                member={memberByIdMap.get(item.memberId)}
                                name={memberNameMap.get(item.memberId) || item.memberId}
                                show={showMemberPhotos}
                                size="xs"
                              />
                              <span>{memberNameMap.get(item.memberId) || item.memberId}</span>
                            </div>
                            {isPending && (
                              <span className="inline-block mt-0.5 text-[10px] font-bold text-rose-700 bg-rose-100 border border-rose-300 px-1.5 py-0.5 rounded-md">
                                এপ্রুভাল বাকি
                              </span>
                            )}
                          </td>
                          <td
                            className={`py-3 px-3 ${
                              isPending ? 'text-rose-900' : 'text-slate-700'
                            }`}
                          >
                            <div className="flex flex-wrap items-center gap-1.5">
                              {isGas ? (
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 bg-amber-100 border border-amber-200 px-2 py-0.5 rounded-md">
                                  <Flame className="w-3 h-3" />
                                  গ্যাস সিলিন্ডার
                                </span>
                              ) : (
                                <span>{item.description}</span>
                              )}
                              {item.receiptImage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setViewingReceipt({
                                      image: item.receiptImage!,
                                      title: isGas ? 'গ্যাস সিলিন্ডারের রশিদ' : item.description,
                                      subtitle: `${memberNameMap.get(item.memberId) || ''} • ${
                                        formatBengaliDate(item.date).split(',')[0]
                                      } • ${formatTaka(item.amount)}`,
                                    })
                                  }
                                  title="রশিদের ছবি দেখুন"
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-1.5 py-0.5 rounded-md transition cursor-pointer"
                                >
                                  <ImageIcon className="w-3 h-3" />
                                  রশিদ
                                </button>
                              )}
                            </div>
                            <div className="mt-0.5 text-[11px] font-semibold flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              {split.isSplit ? (
                                <span className="inline-flex items-center gap-1 text-amber-900 bg-amber-100/80 border border-amber-200 px-1.5 py-0.5 rounded-md font-mono-num">
                                  এ্যাডভান্স {formatTaka(split.advanceAmount)} + নগদ{' '}
                                  {formatTaka(split.cashAmount)} (জমায় যুক্ত)
                                </span>
                              ) : split.cashAmount > 0 ? (
                                <span className={isPending ? 'text-rose-700' : 'text-teal-700'}>
                                  নগদ (জমায় যুক্ত)
                                </span>
                              ) : (
                                <span className={isPending ? 'text-rose-700' : 'text-sky-700'}>
                                  এ্যাডভান্স থেকে
                                </span>
                              )}
                              {isGas && (
                                <span className="text-amber-700">· ফিক্সড বিলে যুক্ত</span>
                              )}
                            </div>
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono-num font-bold whitespace-nowrap ${
                              isPending ? 'text-rose-700' : 'text-slate-900'
                            }`}
                          >
                            {formatTaka(item.amount)}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              {isPending && onApproveBazaar && (
                                <button
                                  type="button"
                                  onClick={() => onApproveBazaar(item.id)}
                                  title={
                                    isManagerLocked
                                      ? 'এপ্রুভ করতে ম্যানেজার লগইন করুন'
                                      : 'চূড়ান্ত হিসেবে এপ্রুভ করুন'
                                  }
                                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 shadow-xs transition cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  এপ্রুভ
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openBazaarEditor(item)}
                                title={isManagerLocked ? 'এডিট করতে ম্যানেজার লগইন করুন' : 'এডিট করুন'}
                                aria-label="বাজার এডিট করুন"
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
                                onClick={() =>
                                  guardManagerAction(() =>
                                    setPendingDeleteItem({ kind: 'bazaar', entry: item })
                                  )
                                }
                                title={isManagerLocked ? 'ডিলিট করতে ম্যানেজার লগইন করুন' : 'মুছুন'}
                                aria-label="বাজার মুছুন"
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
      )}

      {/* SUBVIEW 2: Member Deposits Ledger */}
      {subView === 'deposits' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 sm:p-6">
            <h3 className="text-lg font-bold text-slate-900">সদস্যের এডভান্স ও টাকা জমা</h3>
            <p className="text-xs text-slate-600 mt-1">
              কোনো বর্ডার মেসে এডভান্স বা নগদ টাকা জমা দিলে এখানে এন্ট্রি দিন — পরবর্তীতে এই টাকা দিয়ে বাজার করতে পারবেন।
            </p>

            <form onSubmit={handleDepositSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">তারিখ</label>
                <input
                  type="date"
                  value={depDate}
                  onChange={(e) => setDepDate(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-medium tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  মেম্বার নির্বাচন করুন
                </label>
                <select
                  value={depMemberId || activeMembers[0]?.id || ''}
                  onChange={(e) => setDepMemberId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                >
                  {activeMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  জমা টাকার পরিমাণ (৳)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="যেমন: ২০০০ বা 2000"
                  value={depAmount}
                  onChange={(e) => setDepAmount(sanitizeBnNumberInput(e.target.value, true))}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-bold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  মন্তব্য (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  placeholder="যেমন: বিকাশ / নগদ জমা / অগ্রিম"
                  value={depNote}
                  onChange={(e) => setDepNote(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <button
                type="submit"
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                জমা সেভ করুন
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">চলতি মাসের শুধু জমা তালিকা</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    মোট {toBnDigits(pureDeposits.length)} টি নগদ / এডভান্স জমা
                    {pendingDepositCount > 0 && (
                      <span className="ml-1.5 font-bold text-rose-700">
                        · {toBnDigits(pendingDepositCount)} টি এপ্রুভালের অপেক্ষায়
                      </span>
                    )}
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-600">শুধু জমা (নগদ/এডভান্স)</div>
                  <div className="text-lg font-bold text-emerald-700 font-mono-num">
                    {formatTaka(monthlyCalc.grandTotalAdvanceDeposit)}
                  </div>
                </div>
              </div>

              {/* Search & Filter Row */}
              {pureDeposits.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-slate-100">
                  <div className="sm:col-span-7 relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={depSearch}
                      onChange={(e) => setDepSearch(e.target.value)}
                      placeholder="খুঁজুন (নাম, মন্তব্য, টাকা)..."
                      className="w-full min-h-[42px] sm:min-h-[38px] pl-8 pr-3 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                    />
                  </div>
                  <div className="sm:col-span-5">
                    <select
                      value={depMemberFilter}
                      onChange={(e) => setDepMemberFilter(e.target.value)}
                      className="w-full min-h-[42px] sm:min-h-[38px] px-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800 focus:outline-none"
                    >
                      <option value="ALL">সব সদস্য</option>
                      {activeMembers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {isDepFiltered && (
                <div className="flex items-center justify-between text-xs px-3 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900">
                  <span>
                    ফিল্টার ফল: <strong>{toBnDigits(filteredDeposits.length)} টি</strong> · মোট{' '}
                    <strong className="font-mono-num">{formatTaka(filteredDepTotal)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDepSearch('');
                      setDepMemberFilter('ALL');
                    }}
                    className="font-semibold underline cursor-pointer"
                  >
                    ফিল্টার মুছুন
                  </button>
                </div>
              )}

              {/* PNG Download & Direct WhatsApp Share Buttons */}
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDownloadDepositPng}
                  disabled={downloadingDepositPng}
                  className="min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  {downloadingDepositPng ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">PNG ডাউনলোড</span>
                </button>
                <button
                  type="button"
                  onClick={handleShareDepositWhatsApp}
                  disabled={sharingDepositWa}
                  className="min-h-[38px] px-3 sm:px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  {sharingDepositWa ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <MessageCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">WhatsApp (PNG)</span>
                </button>
              </div>

              {depositWaFallback && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-emerald-900 font-medium">
                    🖼️ PNG তৈরি ও ডাউনলোড হয়েছে। WhatsApp খুলে ছবিটি Paste (Ctrl+V) বা অ্যাটাচ করুন:
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={depositWaFallback.directManagerWaUrl || depositWaFallback.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {settings.managerWhatsApp.trim()
                        ? `ম্যানেজার WhatsApp (${settings.managerWhatsApp})`
                        : 'WhatsApp খুলুন'}
                    </a>
                    {depositWaFallback.directManagerWaUrl && (
                      <a
                        href={depositWaFallback.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        গ্রুপে/অন্যান্যতে পাঠান
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            {filteredDeposits.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-600">
                {pureDeposits.length === 0
                  ? 'এখনো কোনো নগদ বা এডভান্স জমা এন্ট্রি হয়নি।'
                  : 'আপনার সার্চ বা ফিল্টারের সাথে মিল পাওয়া যায়নি।'}
              </div>
            ) : (
              <div className="overflow-x-auto scroll-touch">
                <table className="w-full min-w-[500px] text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-4">তারিখ</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-3">সদস্য</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-3">মন্তব্য</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-3 text-right">টাকা</th>
                      <th className="py-2.5 sm:py-3 px-2.5 sm:px-3 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDeposits.map((dep) => {
                      const isPending = isPendingApproval(dep);
                      return (
                        <tr
                          key={dep.id}
                          className={
                            isPending
                              ? 'bg-rose-50 hover:bg-rose-100/80 border-l-4 border-l-rose-500'
                              : 'hover:bg-slate-50'
                          }
                        >
                          <td
                            className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${
                              isPending ? 'text-rose-800' : 'text-slate-700'
                            }`}
                          >
                            {formatBengaliDate(dep.date).split(',')[0]}
                          </td>
                          <td
                            className={`py-3 px-3 font-semibold ${
                              isPending ? 'text-rose-950' : 'text-slate-900'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <MemberAvatar
                                member={memberByIdMap.get(dep.memberId)}
                                name={memberNameMap.get(dep.memberId) || dep.memberId}
                                show={showMemberPhotos}
                                size="xs"
                              />
                              <span>{memberNameMap.get(dep.memberId) || dep.memberId}</span>
                            </div>
                            {isPending && (
                              <span className="inline-block mt-0.5 text-[10px] font-bold text-rose-700 bg-rose-100 border border-rose-300 px-1.5 py-0.5 rounded-md">
                                এপ্রুভাল বাকি
                              </span>
                            )}
                          </td>
                          <td
                            className={`py-3 px-3 text-xs ${
                              isPending ? 'text-rose-900' : 'text-slate-700'
                            }`}
                          >
                            <div>{dep.note || 'নগদ জমা'}</div>
                            <span
                              className={`text-[11px] font-semibold ${
                                isPending ? 'text-rose-700' : 'text-sky-700'
                              }`}
                            >
                              এডভান্স / নগদ জমা
                            </span>
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono-num font-bold whitespace-nowrap ${
                              isPending ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {formatTaka(dep.amount)}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              {isPending && onApproveDeposit && (
                                <button
                                  type="button"
                                  onClick={() => onApproveDeposit(dep.id)}
                                  title={
                                    isManagerLocked
                                      ? 'এপ্রুভ করতে ম্যানেজার লগইন করুন'
                                      : 'চূড়ান্ত হিসেবে এপ্রুভ করুন'
                                  }
                                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1 shadow-xs transition cursor-pointer"
                                >
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  এপ্রুভ
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openDepositEditor(dep)}
                                title={isManagerLocked ? 'এডিট করতে ম্যানেজার লগইন করুন' : 'এডিট করুন'}
                                aria-label="জমা এডিট করুন"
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
                                onClick={() =>
                                  guardManagerAction(() =>
                                    setPendingDeleteItem({ kind: 'deposit', entry: dep })
                                  )
                                }
                                title={isManagerLocked ? 'ডিলিট করতে ম্যানেজার লগইন করুন' : 'মুছুন'}
                                aria-label="জমা মুছুন"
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
      )}

      {/* SUBVIEW 4: Establishment Reserve Fund & New Border Admission Fee */}
      {subView === 'fund' && (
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
              <div className="text-xs font-semibold text-slate-600">
                সর্বমোট সংগৃহীত (সব মাস)
              </div>
              <div className="mt-1 text-2xl font-bold text-slate-900 font-mono-num">
                {formatTaka(fundSummary.totalPooledCollected)}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                ভর্তি ফি + মাসিক ফি + অতিরিক্ত জমা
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

            <div className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="text-xs font-semibold text-slate-600">
                {formatBengaliMonth(activeMonth.monthKey)} মাসিক ফি আদায়
              </div>
              <div className="mt-1 text-2xl font-bold text-teal-700 font-mono-num">
                {toBnDigits(paidFundMemberIds.size)} / {toBnDigits(activeMembers.length)} জন
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                নির্ধারিত চাঁদা: {formatTaka(monthlyEstablishmentFee)}/জন · ভর্তি ফি: {formatTaka(newMemberAdmissionFee)}
              </div>
            </div>
          </div>

          {/* Monthly Collection Matrix */}
          <section className="bg-white border border-teal-200 rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Coins className="w-5 h-5 text-amber-600" />
                  {formatBengaliMonth(activeMonth.monthKey)}-এর মাসিক সংস্থাপন ফি আদায় ({formatTaka(monthlyEstablishmentFee)}/বর্ডার)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  মেসের যে কোনো প্রয়োজনীয় জিনিস কেনার জন্য প্রতি মাসে নির্ধারিত টাকা এখান থেকে আদায় করুন
                </p>
              </div>
              {unpaidFundMembers.length > 0 && onCollectAllMonthlyEstablishmentFees && (
                <button
                  type="button"
                  onClick={() =>
                    onCollectAllMonthlyEstablishmentFees(
                      unpaidFundMembers.map((m) => m.id),
                      monthlyEstablishmentFee,
                      activeMonth.monthKey
                    )
                  }
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  {isManagerLocked && <Lock className="w-3.5 h-3.5" />}
                  <CheckCircle2 className="w-4 h-4" />
                  বাকি {toBnDigits(unpaidFundMembers.length)} জনের ফি একসাথে আদায় ({formatTaka(unpaidFundMembers.length * monthlyEstablishmentFee)})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {activeMembers.map((member) => {
                const isPaid = paidFundMemberIds.has(member.id);
                const paidAmount = fundTransactions
                  .filter(
                    (tx) =>
                      tx.type === 'monthly_fee' &&
                      tx.monthKey === activeMonth.monthKey &&
                      tx.memberId === member.id
                  )
                  .reduce((s, t) => s + (Number(t.amount) || 0), 0);
                return (
                  <div
                    key={member.id}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border ${
                      isPaid
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2.5">
                      <MemberAvatar member={member} show={showMemberPhotos} size="sm" />
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                          {member.name}
                        </div>
                      <div className="text-[11px] font-medium">
                        {isPaid ? (
                          <span className="text-emerald-700 font-semibold">
                            ✓ {formatTaka(paidAmount)} আদায় হয়েছে
                          </span>
                        ) : (
                          <span className="text-amber-700">এখনো বাকি</span>
                        )}
                      </div>
                      </div>
                    </div>
                    {isPaid ? (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-100 text-emerald-800 text-[11px] font-bold shrink-0">
                        আদায় ✓
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCollectSingleMemberFee(member)}
                        className="px-2.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold shrink-0 transition cursor-pointer"
                      >
                        {formatTaka(monthlyEstablishmentFee)} আদায়
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Record Fund Expense / Admission Fee / Extra Deposit */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
              <div className="pb-4 border-b border-slate-100">
                <h3 className="text-lg font-bold text-slate-900">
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
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setFundType('expense')}
                      className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        fundType === 'expense'
                          ? 'border-rose-500 bg-rose-50 text-rose-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      🧾 তহবিল থেকে খরচ
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFundType('admission_fee');
                        if (!fundAmount) setFundAmount(toBnDigits(newMemberAdmissionFee));
                      }}
                      className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        fundType === 'admission_fee'
                          ? 'border-amber-500 bg-amber-50 text-amber-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      🎓 নতুন বর্ডার ভর্তি ফি
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFundType('monthly_fee');
                        if (!fundAmount) setFundAmount(toBnDigits(monthlyEstablishmentFee));
                      }}
                      className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        fundType === 'monthly_fee'
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      📅 মাসিক সংস্থাপন ফি
                    </button>
                    <button
                      type="button"
                      onClick={() => setFundType('deposit')}
                      className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        fundType === 'deposit'
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      💰 তহবিলে অন্যান্য জমা
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">তারিখ</label>
                    <input
                      type="date"
                      required
                      value={fundDate}
                      onChange={(e) => setFundDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      বর্ডার / সদস্য
                    </label>
                    <select
                      value={fundMemberId}
                      onChange={(e) => setFundMemberId(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm"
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
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm"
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
                  className={`w-full min-h-[44px] px-4 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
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
                      <strong className="text-emerald-700 font-mono-num">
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
                      className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer"
                    >
                      রিপোর্ট কপি
                    </button>
                    <a
                      href={buildWhatsAppShareUrl(buildFundWhatsAppText())}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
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
                      className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  <select
                    value={fundTypeFilter}
                    onChange={(e) =>
                      setFundTypeFilter(e.target.value as 'ALL' | FundTransactionType)
                    }
                    className="sm:col-span-5 min-h-[38px] px-3 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800"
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
                    ? 'এখনো সংস্থাপন তহবিলে কোনো লেনদেন যুক্ত হয়নি। উপরের মাসিক আদায় বা ফর্ম থেকে শুরু করুন।'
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
                                {tx.receiptImage && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setViewingReceipt({
                                        image: tx.receiptImage!,
                                        title: tx.description || meta.label,
                                        subtitle: `${tx.memberName || 'মেস'} · ${formatBengaliDate(tx.date).split(',')[0]}`,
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
                                {onUpdateFundTransaction && (
                                  <button
                                    type="button"
                                    onClick={() => openFundEditor(tx)}
                                    title={
                                      isManagerLocked ? 'এডিট করতে ম্যানেজার লগইন করুন' : 'এডিট করুন'
                                    }
                                    aria-label="তহবিল এন্ট্রি এডিট"
                                    className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition cursor-pointer"
                                  >
                                    {isManagerLocked ? (
                                      <Lock className="w-3.5 h-3.5" />
                                    ) : (
                                      <Pencil className="w-4 h-4" />
                                    )}
                                  </button>
                                )}
                                {onDeleteFundTransaction && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      guardManagerAction(() =>
                                        setPendingDeleteItem({ kind: 'fund', entry: tx })
                                      )
                                    }
                                    title={
                                      isManagerLocked ? 'ডিলিট করতে ম্যানেজার লগইন করুন' : 'মুছুন'
                                    }
                                    aria-label="তহবিল এন্ট্রি মুছুন"
                                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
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
        </div>
      )}

      {/* SUBVIEW 3: Interactive Bazaar Duty Roster Calendar */}
      {subView === 'roster' && (
        <BazaarRosterCalendar
          members={members}
          bazaarEntries={activeMonth.bazaarEntries}
          mealLeaves={mealLeaves}
          activeMonthKey={activeMonth.monthKey}
          settings={settings}
          isManagerLocked={isManagerLocked}
          onRequireManagerLogin={onRequireManagerLogin}
          onSaveRoster={(nextRoster) => {
            if (onSaveBazaarRoster) onSaveBazaarRoster(nextRoster);
          }}
          onAddMealLeave={onAddMealLeave}
          onDeleteMealLeave={onDeleteMealLeave}
          onQuickEntryForDate={(dateStr, mId) => {
            setBazaarDate(dateStr);
            if (mId) setBazaarMemberId(mId);
            setSubView('bazaar');
            onToast(
              `📅 ${formatBengaliDate(dateStr).split(',')[0]}-এর বাজার এন্ট্রি ফর্ম প্রস্তুত হয়েছে।`,
              'info'
            );
          }}
          onToast={onToast}
        />
      )}

      {/* Edit Bazaar / Gas Modal */}
      {editingBazaar && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingBazaar(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">বাজার / গ্যাস এন্ট্রি এডিট করুন</h3>
              <button
                type="button"
                onClick={() => setEditingBazaar(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveBazaarEdit} className="mt-4 space-y-3.5">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">তারিখ</label>
                  <input
                    type="date"
                    required
                    value={editingBazaar.date}
                    onChange={(e) => setEditingBazaar({ ...editingBazaar, date: e.target.value })}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-xs font-medium"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">সদস্য</label>
                  <select
                    value={editingBazaar.memberId}
                    onChange={(e) =>
                      setEditingBazaar({ ...editingBazaar, memberId: e.target.value })
                    }
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-slate-300 text-xs font-medium bg-white"
                  >
                    {members.map((m) => {
                      const adv = Math.max(0, round2(editMemberAdvanceMap[m.id]?.available ?? 0));
                      return (
                        <option key={m.id} value={m.id}>
                          {m.name} ({formatTaka(adv)})
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  খরচের ধরন
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                      editingBazaar.category === 'bazaar'
                        ? 'border-teal-600 bg-teal-50 text-teal-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="editBazaarCategory"
                      checked={editingBazaar.category === 'bazaar'}
                      onChange={() => setEditingBazaar({ ...editingBazaar, category: 'bazaar' })}
                      className="h-4 w-4 text-teal-700"
                    />
                    বাজার
                  </label>
                  <label
                    className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                      editingBazaar.category === 'gas'
                        ? 'border-amber-500 bg-amber-50 text-amber-900'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    <input
                      type="radio"
                      name="editBazaarCategory"
                      checked={editingBazaar.category === 'gas'}
                      onChange={() => setEditingBazaar({ ...editingBazaar, category: 'gas' })}
                      className="h-4 w-4 text-amber-600"
                    />
                    গ্যাস সিলিন্ডার
                  </label>
                </div>
              </div>

              {editingBazaar.category === 'bazaar' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    বাজারের বিবরণ
                  </label>
                  <div className="flex items-stretch gap-2">
                    <input
                      type="text"
                      value={editingBazaar.description}
                      onChange={(e) =>
                        setEditingBazaar({ ...editingBazaar, description: e.target.value })
                      }
                      placeholder="যেমন: চাল, ডাল, সবজি..."
                      className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => setItemPickerTarget('edit')}
                      className="min-h-[42px] px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <List className="w-3.5 h-3.5" />
                      তালিকা
                    </button>
                  </div>
                </div>
              )}

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {editingBazaar.category === 'gas' ? 'গ্যাসের দাম (৳)' : 'মোট বাজার খরচ (৳)'}
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    required
                    value={editingBazaar.amount}
                    onChange={(e) =>
                      setEditingBazaar({
                        ...editingBazaar,
                        amount: sanitizeBnNumberInput(e.target.value, true),
                      })
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl border-2 border-slate-300 bg-white text-base font-extrabold font-bn-num text-slate-950"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    কোন টাকা থেকে খরচ হয়েছে?
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label
                      className={`flex items-center gap-2 p-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        editingBazaar.paymentSource === 'pocket'
                          ? 'border-teal-600 bg-teal-50 text-teal-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="editBazaarPaySrc"
                        checked={editingBazaar.paymentSource === 'pocket'}
                        onChange={() =>
                          setEditingBazaar({ ...editingBazaar, paymentSource: 'pocket' })
                        }
                        className="h-4 w-4 text-teal-700"
                      />
                      নগদ টাকা (জমায় যুক্ত)
                    </label>
                    <label
                      className={`flex items-center gap-2 p-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        editingBazaar.paymentSource === 'advance'
                          ? editNoAdvance
                            ? 'border-rose-500 bg-rose-50 text-rose-900'
                            : 'border-sky-600 bg-sky-50 text-sky-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="editBazaarPaySrc"
                        checked={editingBazaar.paymentSource === 'advance'}
                        onChange={() =>
                          setEditingBazaar({ ...editingBazaar, paymentSource: 'advance' })
                        }
                        className="h-4 w-4 text-sky-700"
                      />
                      <span>
                        এ্যাডভান্স ({formatTaka(editSelectedAdv)})
                      </span>
                    </label>
                  </div>
                </div>

                {editingBazaar.paymentSource === 'advance' &&
                  (editNoAdvance ? (
                    <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-300 text-[11px] text-rose-900 space-y-1.5">
                      <div className="font-semibold">
                        ⚠️ এই সদস্যের নামে কোনো এ্যাডভান্স জমা নেই (৳০)। নগদ টাকা সিলেক্ট করুন।
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setEditingBazaar({ ...editingBazaar, paymentSource: 'pocket' })
                        }
                        className="px-2.5 py-1 rounded-md bg-teal-700 text-white font-bold cursor-pointer"
                      >
                        নগদ টাকায় পরিবর্তন করুন
                      </button>
                    </div>
                  ) : editIsPartialSplit ? (
                    <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-[11px] text-amber-950 font-medium">
                      ⚡ অটো-স্প্লিট: এ্যাডভান্স{' '}
                      <strong className="font-mono-num">{formatTaka(editAdvUsed)}</strong> + নগদ{' '}
                      <strong className="font-mono-num">{formatTaka(editCashSplit)}</strong> (জমায়
                      যুক্ত) = মোট{' '}
                      <strong className="font-mono-num">{formatTaka(editCleanAmt)}</strong>
                    </div>
                  ) : editHasValidAmt ? (
                    <div className="p-2 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] text-emerald-900 font-medium">
                      ✓ পুরো <strong className="font-mono-num">{formatTaka(editCleanAmt)}</strong>{' '}
                      এ্যাডভান্স থেকে কাটা হবে (বাকি:{' '}
                      <strong className="font-mono-num">
                        {formatTaka(round2(Math.max(0, editSelectedAdv - editAdvUsed)))}
                      </strong>
                      )
                    </div>
                  ) : null)}
              </div>

              <ReceiptPhotoPicker
                compact
                label="রশিদ / মেমোর ছবি (ঐচ্ছিক)"
                value={editingBazaar.receiptImage}
                onChange={(img) =>
                  setEditingBazaar((prev) => (prev ? { ...prev, receiptImage: img } : null))
                }
                onNotify={onToast}
                onPreview={(image) =>
                  setViewingReceipt({
                    image,
                    title:
                      editingBazaar.category === 'gas'
                        ? 'গ্যাস সিলিন্ডারের রশিদ'
                        : editingBazaar.description || 'রশিদ প্রিভিউ',
                    subtitle: formatBengaliDate(editingBazaar.date).split(',')[0],
                  })
                }
              />

              <p className="text-[11px] text-slate-500">
                * সেভ করলে সংশ্লিষ্ট জমা রেকর্ড এবং গ্যাস সিলিন্ডার বিল (প্রযোজ্য হলে) স্বয়ংক্রিয়ভাবে আপডেট হবে।
              </p>

              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingBazaar(null)}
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

      {/* Edit Deposit Modal */}
      {editingDeposit && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingDeposit(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">জমা এন্ট্রি এডিট করুন</h3>
              <button
                type="button"
                onClick={() => setEditingDeposit(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {editingDeposit.source === 'bazaar' && (
              <div className="mt-3 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                💡 এটি{' '}
                {isGasLinkedDeposit(editingDeposit, gasLinkedDepositIds)
                  ? 'গ্যাস সিলিন্ডার বাবদ'
                  : 'বাজার বাবদ'}{' '}
                স্বয়ংক্রিয় জমা — হিসাবের সাথে মিল রাখতে চাইলে সরাসরি{' '}
                <strong>দৈনিক বাজার</strong> তালিকা থেকে এডিট করাই ভালো।
              </div>
            )}
            <form onSubmit={handleSaveDepositEdit} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">তারিখ</label>
                <input
                  type="date"
                  required
                  value={editingDeposit.date}
                  onChange={(e) => setEditingDeposit({ ...editingDeposit, date: e.target.value })}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">সদস্য</label>
                <select
                  value={editingDeposit.memberId}
                  onChange={(e) =>
                    setEditingDeposit({ ...editingDeposit, memberId: e.target.value })
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  জমা টাকার পরিমাণ (৳)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  value={editingDeposit.amount}
                  onChange={(e) =>
                    setEditingDeposit({
                      ...editingDeposit,
                      amount: sanitizeBnNumberInput(e.target.value, true),
                    })
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-base font-bold font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">মন্তব্য</label>
                <input
                  type="text"
                  value={editingDeposit.note}
                  onChange={(e) => setEditingDeposit({ ...editingDeposit, note: e.target.value })}
                  placeholder="যেমন: নগদ জমা / বিকাশ"
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingDeposit(null)}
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
                download={`receipt-${Date.now()}.jpg`}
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

      {/* Warning Confirmation Modal for Deleting Bazaar/Gas, Deposit, or Fund Entries */}
      {pendingDeleteItem && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bazaar-deposit-delete-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteItem(null);
          }}
        >
          <div className="bg-white border border-rose-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3
                  id="bazaar-deposit-delete-title"
                  className="text-base font-bold text-rose-900"
                >
                  {pendingDeleteItem.kind === 'bazaar'
                    ? pendingDeleteItem.entry.category === 'gas'
                      ? 'সতর্কবার্তা: গ্যাস সিলিন্ডার এন্ট্রি ডিলিট করবেন?'
                      : 'সতর্কবার্তা: বাজার এন্ট্রি ডিলিট করবেন?'
                    : pendingDeleteItem.kind === 'fund'
                    ? 'সতর্কবার্তা: সংস্থাপন তহবিল এন্ট্রি ডিলিট করবেন?'
                    : 'সতর্কবার্তা: জমা এন্ট্রি ডিলিট করবেন?'}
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
                  {formatBengaliDate(pendingDeleteItem.entry.date).split(',')[0]}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">সদস্য:</span>
                <span className="font-semibold text-slate-900">
                  {pendingDeleteItem.kind === 'fund'
                    ? pendingDeleteItem.entry.memberName ||
                      (pendingDeleteItem.entry.memberId
                        ? memberNameMap.get(pendingDeleteItem.entry.memberId)
                        : 'মেস সাধারণ') ||
                      'মেস সাধারণ'
                    : memberNameMap.get(pendingDeleteItem.entry.memberId) ||
                      pendingDeleteItem.entry.memberId}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">
                  {pendingDeleteItem.kind === 'bazaar'
                    ? 'বিবরণ:'
                    : pendingDeleteItem.kind === 'fund'
                    ? 'বিবরণ:'
                    : 'মন্তব্য:'}
                </span>
                <span className="font-semibold text-slate-900 text-right">
                  {pendingDeleteItem.kind === 'bazaar'
                    ? pendingDeleteItem.entry.category === 'gas'
                      ? '🔥 গ্যাস সিলিন্ডার'
                      : pendingDeleteItem.entry.description
                    : pendingDeleteItem.kind === 'fund'
                    ? pendingDeleteItem.entry.description
                    : pendingDeleteItem.entry.note || 'জমা'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
                <span className="text-slate-500">টাকার পরিমাণ:</span>
                <span className="font-bold font-mono-num text-sm text-rose-700">
                  {formatTaka(pendingDeleteItem.entry.amount)}
                </span>
              </div>
            </div>

            {pendingDeleteItem.kind === 'bazaar' && pendingDeleteItem.entry.category === 'gas' && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                🔥 মাসিক সামারির <strong>গ্যাস সিলিন্ডার</strong> বিল থেকেও{' '}
                <strong>{formatTaka(pendingDeleteItem.entry.amount)}</strong> বাদ যাবে।
              </div>
            )}

            {pendingDeleteItem.kind === 'bazaar' && pendingDeleteItem.entry.linkedDepositId && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 leading-relaxed">
                ⚠️ এই এন্ট্রির সাথে যুক্ত <strong>জমা রেকর্ডটিও</strong> একসাথে ডিলিট হয়ে যাবে।
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteItem(null)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingDeleteItem.kind === 'bazaar') {
                    onDeleteBazaar(pendingDeleteItem.entry.id);
                  } else if (pendingDeleteItem.kind === 'fund') {
                    onDeleteFundTransaction?.(pendingDeleteItem.entry.id);
                  } else {
                    onDeleteDeposit(pendingDeleteItem.entry.id);
                  }
                  setPendingDeleteItem(null);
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

      <BazaarItemPickerModal
        isOpen={itemPickerTarget !== null}
        onClose={() => setItemPickerTarget(null)}
        currentDescription={
          itemPickerTarget === 'edit' ? editingBazaar?.description || '' : bazaarDesc
        }
        items={bazaarCatalog}
        displayMode={bazaarPickerMode}
        onApply={(nextDesc) => {
          if (itemPickerTarget === 'edit') {
            setEditingBazaar((prev) => (prev ? { ...prev, description: nextDesc } : prev));
          } else {
            setBazaarDesc(nextDesc);
          }
        }}
      />
    </div>
  );
};
