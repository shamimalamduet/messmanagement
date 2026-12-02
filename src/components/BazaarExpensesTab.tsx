import React, { useMemo, useState } from 'react';
import {
  Plus,
  ShoppingBasket,
  Trash2,
  Wallet,
} from 'lucide-react';
import { BazaarEntry, DepositEntry, Member, MonthData } from '../types';
import { calculateMonthlySummary } from '../utils/calculations';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatMealNum,
  formatTaka,
  getDhakaDateString,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  toBnDigits,
} from '../utils/dateAndFormat';

interface BazaarExpensesTabProps {
  members: Member[];
  activeMonth: MonthData;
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
}

type SubView = 'bazaar' | 'deposits';

export const BazaarExpensesTab: React.FC<BazaarExpensesTabProps> = ({
  members,
  activeMonth,
  onAddBazaar,
  onDeleteBazaar,
  onAddDeposit,
  onDeleteDeposit,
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

  return (
    <div className="space-y-6">
      {/* Top Overview Strip (Strict Bazaar-only Meal Rate clarity) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-slate-500">
            মোট বাজার ({formatBengaliMonth(activeMonth.monthKey)})
          </div>
          <div className="mt-1 text-2xl font-bold text-slate-900 font-mono-num">
            {formatTaka(monthlyCalc.totalBazaarCost)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            মোট {toBnDigits(sortedBazaar.length)} টি বাজার এন্ট্রি
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-slate-500">চলতি মিল রেট (শুধু বাজার ÷ মিল)</div>
          <div className="mt-1 text-2xl font-bold text-teal-700 font-mono-num">
            {monthlyCalc.grandMeals > 0
              ? `৳${toBnDigits(monthlyCalc.mealRate.toFixed(2))}`
              : '৳০'}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            মোট মিল: {formatMealNum(monthlyCalc.grandMeals)} (অন্যান্য বিল যুক্ত নয়)
          </div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="text-xs font-medium text-slate-500">মোট জমা (বাজার + এডভান্স)</div>
          <div className="mt-1 text-2xl font-bold text-emerald-700 font-mono-num">
            {formatTaka(monthlyCalc.grandTotalCredit)}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
            এডভান্স জমা: {formatTaka(monthlyCalc.grandTotalAdvanceDeposit)}
          </div>
        </div>
      </div>

      {/* Clean 2-Option Sub-Navigation: Daily Bazaar & Cash Deposits */}
      <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5 max-w-md">
        <button
          type="button"
          onClick={() => setSubView('bazaar')}
          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
            subView === 'bazaar'
              ? 'bg-teal-700 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <ShoppingBasket className="w-4 h-4 shrink-0" />
          <span>দৈনিক বাজার</span>
        </button>
        <button
          type="button"
          onClick={() => setSubView('deposits')}
          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap transition ${
            subView === 'deposits'
              ? 'bg-teal-700 text-white'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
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
            <p className="text-xs text-slate-500 mt-0.5">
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
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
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
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">চলতি মাসের বাজার তালিকা</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  মোট {toBnDigits(sortedBazaar.length)} টি বাজার এন্ট্রি
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">মোট বাজার</div>
                <div className="text-base font-bold text-teal-800 font-mono-num">
                  {formatTaka(monthlyCalc.totalBazaarCost)}
                </div>
              </div>
            </div>

            {sortedBazaar.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                এখনো কোনো বাজার এন্ট্রি যোগ করা হয়নি। বাম পাশের ফর্ম থেকে আজকের বাজার যুক্ত করুন।
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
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
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {formatBengaliDate(item.date).split(',')[0]}
                        </td>
                        <td className="py-3 px-3 font-medium text-slate-900">
                          {memberNameMap.get(item.memberId) || item.memberId}
                        </td>
                        <td className="py-3 px-3 text-slate-600">
                          {item.description}
                          {item.linkedDepositId && (
                            <span className="ml-1.5 text-[11px] text-teal-700 font-medium">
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
                            onClick={() => onDeleteBazaar(item.id)}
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
            <p className="text-xs text-slate-500 mt-0.5">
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
            <div className="p-5 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold text-slate-900">চলতি মাসের জমা তালিকা</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  মোট {toBnDigits(sortedDeposits.length)} টি জমা রেকর্ড
                </p>
              </div>
              <div className="text-right">
                <div className="text-xs text-slate-500">সর্বমোট জমা</div>
                <div className="text-base font-bold text-emerald-700 font-mono-num">
                  {formatTaka(monthlyCalc.grandTotalDeposits)}
                </div>
              </div>
            </div>

            {sortedDeposits.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                এখনো কোনো টাকা জমা এন্ট্রি হয়নি।
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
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
                        <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {formatBengaliDate(dep.date).split(',')[0]}
                        </td>
                        <td className="py-3 px-3 font-medium text-slate-900">
                          {memberNameMap.get(dep.memberId) || dep.memberId}
                        </td>
                        <td className="py-3 px-3 text-xs text-slate-600">
                          {dep.note || 'জমা'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono-num font-bold text-emerald-700 whitespace-nowrap">
                          {formatTaka(dep.amount)}
                        </td>
                        <td className="py-3 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onDeleteDeposit(dep.id)}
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
    </div>
  );
};
