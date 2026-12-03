import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Loader2,
  MessageCircle,
  Plus,
  ShoppingBasket,
  Trash2,
  Wallet,
} from 'lucide-react';
import { AppSettings, BazaarEntry, DepositEntry, Member, MonthData } from '../types';
import { calculateMonthlySummary } from '../utils/calculations';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatMealCount,
  formatTaka,
  getDhakaDateString,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildBazaarListWhatsAppText,
  buildDepositListWhatsAppText,
  captureBazaarListPng,
  captureDepositListPng,
  sharePngDirectlyToWhatsApp,
  triggerPngDownload,
} from '../utils/exports';

interface BazaarExpensesTabProps {
  members: Member[];
  activeMonth: MonthData;
  settings: AppSettings;
  onAddBazaar: (entry: {
    date: string;
    memberId: string;
    description: string;
    amount: number;
    addToDeposit: boolean;
  }) => void;
  onDeleteBazaar: (id: string) => void;
  onAddDeposit: (entry: {
    date: string;
    memberId: string;
    amount: number;
    note?: string;
  }) => void;
  onDeleteDeposit: (id: string) => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

type SubView = 'bazaar' | 'deposits';

export const BazaarExpensesTab: React.FC<BazaarExpensesTabProps> = ({
  members,
  activeMonth,
  settings,
  onAddBazaar,
  onDeleteBazaar,
  onAddDeposit,
  onDeleteDeposit,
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

  const monthlyCalc = useMemo(
    () => calculateMonthlySummary(activeMonth, members),
    [activeMonth, members]
  );

  // Bazaar Form State
  const [bazaarDate, setBazaarDate] = useState<string>(() => getDhakaDateString());
  const [bazaarMemberId, setBazaarMemberId] = useState<string>(() => activeMembers[0]?.id || '');
  const [bazaarDesc, setBazaarDesc] = useState<string>('');
  const [bazaarAmount, setBazaarAmount] = useState<string>('');
  const [addToDeposit, setAddToDeposit] = useState<boolean>(true);

  // Deposit Form State
  const [depDate, setDepDate] = useState<string>(() => getDhakaDateString());
  const [depMemberId, setDepMemberId] = useState<string>(() => activeMembers[0]?.id || '');
  const [depAmount, setDepAmount] = useState<string>('');
  const [depNote, setDepNote] = useState<string>('');

  // Delete warning confirmation state (prevents accidental 1-click deletion)
  const [pendingDeleteItem, setPendingDeleteItem] = useState<
    | { kind: 'bazaar'; entry: BazaarEntry }
    | { kind: 'deposit'; entry: DepositEntry }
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

  const handleBazaarSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseBnOrEnNumber(bazaarAmount);
    const chosenMember = bazaarMemberId || activeMembers[0]?.id;
    if (!chosenMember || Number.isNaN(amt) || amt <= 0) return;

    onAddBazaar({
      date: bazaarDate,
      memberId: chosenMember,
      description: toBnDigits(bazaarDesc.trim() || 'দৈনিক বাজার'),
      amount: Math.round(amt * 100) / 100,
      addToDeposit,
    });
    setBazaarDesc('');
    setBazaarAmount('');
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

  const sortedBazaar: BazaarEntry[] = useMemo(
    () => [...activeMonth.bazaarEntries].sort((a, b) => b.date.localeCompare(a.date)),
    [activeMonth.bazaarEntries]
  );

  const sortedDeposits: DepositEntry[] = useMemo(
    () => [...activeMonth.deposits].sort((a, b) => b.date.localeCompare(a.date)),
    [activeMonth.deposits]
  );

  const buildBazaarPayload = () => ({
    monthKey: activeMonth.monthKey,
    entries: sortedBazaar,
    memberNameMap,
    totalBazaarCost: monthlyCalc.totalBazaarCost,
    mealRate: monthlyCalc.mealRate,
    grandMeals: monthlyCalc.grandMeals,
    messName: settings.messName,
  });

  const buildDepositPayload = () => ({
    monthKey: activeMonth.monthKey,
    entries: sortedDeposits,
    memberNameMap,
    totalDeposits: monthlyCalc.grandTotalDeposits,
    totalAdvanceDeposit: monthlyCalc.grandTotalAdvanceDeposit,
    totalBazaarCredit: monthlyCalc.grandTotalBazaarCredit,
    messName: settings.messName,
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
        title: `চলতি মাসের জমা তালিকা — ${formatBengaliMonth(activeMonth.monthKey)}`,
        shareCaption: `💰 চলতি মাসের জমা তালিকা (${formatBengaliMonth(activeMonth.monthKey)}) — মোট ${formatTaka(
          Math.round(monthlyCalc.grandTotalDeposits)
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

  return (
    <div className="space-y-6">
      {/* Top Overview Strip (Strict Bazaar-only Meal Rate clarity) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-sm font-semibold text-slate-600">
            মোট বাজার ({formatBengaliMonth(activeMonth.monthKey)})
          </div>
          <div className="mt-1 text-2xl sm:text-3xl font-bold text-slate-900 font-mono-num">
            {formatTaka(monthlyCalc.totalBazaarCost)}
          </div>
          <div className="text-xs text-slate-600 mt-1 tabular-nums">
            মোট {toBnDigits(sortedBazaar.length)} টি বাজার এন্ট্রি
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-sm font-semibold text-slate-600">চলতি মিল রেট (শুধু বাজার ÷ মিল)</div>
          <div className="mt-1 text-2xl sm:text-3xl font-bold text-teal-700 font-mono-num">
            {monthlyCalc.grandMeals > 0
              ? `৳${toBnDigits(monthlyCalc.mealRate.toFixed(2))}`
              : '৳০'}
          </div>
          <div className="text-xs text-slate-600 mt-1 tabular-nums">
            মোট মিল: {formatMealCount(monthlyCalc.grandMeals)} (অন্যান্য বিল যুক্ত নয়)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
          <div className="text-sm font-semibold text-slate-600">মোট জমা (বাজার + এডভান্স)</div>
          <div className="mt-1 text-2xl sm:text-3xl font-bold text-emerald-700 font-mono-num">
            {formatTaka(monthlyCalc.grandTotalCredit)}
          </div>
          <div className="text-xs text-slate-600 mt-1 tabular-nums">
            এডভান্স জমা: {formatTaka(monthlyCalc.grandTotalAdvanceDeposit)}
          </div>
        </div>
      </div>

      {/* Clean 2-Option Sub-Navigation: Daily Bazaar & Cash Deposits */}
      <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5 max-w-md">
        <button
          type="button"
          onClick={() => setSubView('bazaar')}
          className={`min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
            subView === 'bazaar'
              ? 'bg-teal-700 text-white'
              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <ShoppingBasket className="w-4 h-4 shrink-0" />
          <span>দৈনিক বাজার</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('deposits')}
          className={`min-h-[44px] px-3 py-2 rounded-xl text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
            subView === 'deposits'
              ? 'bg-teal-700 text-white'
              : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Wallet className="w-4 h-4 shrink-0" />
          <span>এডভান্স ও টাকা জমা</span>
        </button>
      </div>

      {/* SUBVIEW 1: Daily Bazaar Entry */}
      {subView === 'bazaar' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
            <h3 className="text-lg font-bold text-slate-900">আজকের বাজার এন্ট্রি</h3>
            <p className="text-xs text-slate-600 mt-1">
              মিল রেট শুধুমাত্র এই বাজার খরচের উপর নির্ভর করে (খালা, ইলেকট্রিক বা ইন্টারনেট বিল মিল রেটে যোগ হয় না)
            </p>

            <form onSubmit={handleBazaarSubmit} className="mt-5 space-y-4">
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
                  কে বাজার করেছেন?
                </label>
                <select
                  value={bazaarMemberId || activeMembers[0]?.id || ''}
                  onChange={(e) => setBazaarMemberId(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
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
                  বাজারের বিবরণ
                </label>
                <input
                  type="text"
                  placeholder="যেমন: চাল, ডাল, মাছ, মুরগি, সবজি..."
                  value={bazaarDesc}
                  onChange={(e) => setBazaarDesc(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  মোট বাজার খরচ (৳)
                </label>
                <input
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="যেমন: ১২৫০ বা 1250"
                  value={bazaarAmount}
                  onChange={(e) => setBazaarAmount(sanitizeBnNumberInput(e.target.value, true))}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-semibold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addToDeposit}
                  onChange={(e) => setAddToDeposit(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <strong>বাজারকারীর জমা হিসেবেও যুক্ত করুন</strong> (নিজের পকেট থেকে বাজার করলে টিক দিন; মেস ফান্ড থেকে করলে আনচেক রাখুন)
                </span>
              </label>

              <button
                type="submit"
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition"
              >
                <Plus className="w-4 h-4" />
                বাজার এন্ট্রি যুক্ত করুন
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">চলতি মাসের বাজার তালিকা</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    মোট {toBnDigits(sortedBazaar.length)} টি বাজার এন্ট্রি
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-600">মোট বাজার</div>
                  <div className="text-lg font-bold text-teal-800 font-mono-num">
                    {formatTaka(monthlyCalc.totalBazaarCost)}
                  </div>
                </div>
              </div>

              {/* PNG Download & Direct WhatsApp Share Buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDownloadBazaarPng}
                  disabled={downloadingBazaarPng}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                >
                  {downloadingBazaarPng ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  PNG ডাউনলোড
                </button>
                <button
                  type="button"
                  onClick={handleShareBazaarWhatsApp}
                  disabled={sharingBazaarWa}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                >
                  {sharingBazaarWa ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <MessageCircle className="w-4 h-4" />
                  )}
                  WhatsApp-এ পাঠান (PNG)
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

            {sortedBazaar.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-600">
                এখনো কোনো বাজার এন্ট্রি যোগ করা হয়নি। বাম পাশের ফর্ম থেকে আজকের বাজার যুক্ত করুন।
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                      <th className="py-3 px-4">তারিখ</th>
                      <th className="py-3 px-3">বাজারকারী</th>
                      <th className="py-3 px-3">বিবরণ</th>
                      <th className="py-3 px-3 text-right">টাকা</th>
                      <th className="py-3 px-3 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedBazaar.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {formatBengaliDate(item.date).split(',')[0]}
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-900">
                          {memberNameMap.get(item.memberId) || item.memberId}
                        </td>
                        <td className="py-3 px-3 text-slate-700">
                          {item.description}
                          {item.linkedDepositId && (
                            <span className="ml-1.5 text-xs text-teal-700 font-semibold">
                              · জমায় যুক্ত
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                          {formatTaka(item.amount)}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setPendingDeleteItem({ kind: 'bazaar', entry: item })}
                            aria-label="বাজার মুছুন"
                            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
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
          <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
            <h3 className="text-lg font-bold text-slate-900">সদস্যের টাকা জমা এন্ট্রি</h3>
            <p className="text-xs text-slate-600 mt-1">
              কোনো বর্ডার মেসে এডভান্স বা নগদ টাকা জমা দিলে এখানে এন্ট্রি দিন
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
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm flex items-center justify-center gap-2 transition"
              >
                <Plus className="w-4 h-4" />
                জমা সেভ করুন
              </button>
            </form>
          </section>

          <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold text-slate-900">চলতি মাসের জমা তালিকা</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    মোট {toBnDigits(sortedDeposits.length)} টি জমা রেকর্ড
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-600">সর্বমোট জমা</div>
                  <div className="text-lg font-bold text-emerald-700 font-mono-num">
                    {formatTaka(monthlyCalc.grandTotalDeposits)}
                  </div>
                </div>
              </div>

              {/* PNG Download & Direct WhatsApp Share Buttons */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={handleDownloadDepositPng}
                  disabled={downloadingDepositPng}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                >
                  {downloadingDepositPng ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  PNG ডাউনলোড
                </button>
                <button
                  type="button"
                  onClick={handleShareDepositWhatsApp}
                  disabled={sharingDepositWa}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                >
                  {sharingDepositWa ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <MessageCircle className="w-4 h-4" />
                  )}
                  WhatsApp-এ পাঠান (PNG)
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

            {sortedDeposits.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-600">
                এখনো কোনো টাকা জমা এন্ট্রি হয়নি।
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                      <th className="py-3 px-4">তারিখ</th>
                      <th className="py-3 px-3">সদস্য</th>
                      <th className="py-3 px-3">মন্তব্য</th>
                      <th className="py-3 px-3 text-right">টাকা</th>
                      <th className="py-3 px-3 text-right">অ্যাকশন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sortedDeposits.map((dep) => (
                      <tr key={dep.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 text-xs font-medium text-slate-700 whitespace-nowrap">
                          {formatBengaliDate(dep.date).split(',')[0]}
                        </td>
                        <td className="py-3 px-3 font-semibold text-slate-900">
                          {memberNameMap.get(dep.memberId) || dep.memberId}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-700">
                          {dep.note || 'জমা'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num font-bold text-emerald-700 whitespace-nowrap">
                          {formatTaka(dep.amount)}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => setPendingDeleteItem({ kind: 'deposit', entry: dep })}
                            aria-label="জমা মুছুন"
                            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Warning Confirmation Modal for Deleting Bazaar or Deposit Entries */}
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
                    ? 'সতর্কবার্তা: বাজার এন্ট্রি ডিলিট করবেন?'
                    : 'সতর্কবার্তা: জমা এন্ট্রি ডিলিট করবেন?'}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  ডিলিট করলে এই রেকর্ডটি ডাটাবেস ও মাসিক হিসাব থেকে মুছে যাবে।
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
                <span className="text-slate-500">
                  {pendingDeleteItem.kind === 'bazaar' ? 'বাজারকারী:' : 'সদস্য:'}
                </span>
                <span className="font-semibold text-slate-900">
                  {memberNameMap.get(pendingDeleteItem.entry.memberId) ||
                    pendingDeleteItem.entry.memberId}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">
                  {pendingDeleteItem.kind === 'bazaar' ? 'বিবরণ:' : 'মন্তব্য:'}
                </span>
                <span className="font-semibold text-slate-900 text-right">
                  {pendingDeleteItem.kind === 'bazaar'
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

            {pendingDeleteItem.kind === 'bazaar' && pendingDeleteItem.entry.linkedDepositId && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 leading-relaxed">
                ⚠️ এই বাজার এন্ট্রির সাথে যুক্ত <strong>জমা রেকর্ডটিও</strong> একসাথে ডিলিট হয়ে যাবে।
              </div>
            )}

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteItem(null)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pendingDeleteItem.kind === 'bazaar') {
                    onDeleteBazaar(pendingDeleteItem.entry.id);
                  } else {
                    onDeleteDeposit(pendingDeleteItem.entry.id);
                  }
                  setPendingDeleteItem(null);
                }}
                className="flex-[1.5] min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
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
