import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Clock,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  RotateCcw,
  Save,
  ShoppingBasket,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import {
  AppSettings,
  BazaarEntry,
  DailyMealEntry,
  MealUpdateLog,
  Member,
} from '../types';
import {
  checkIsLateEntry,
  formatBengaliDate,
  formatMealNum,
  formatTaka,
  formatTime12Bn,
  getDhakaClockDisplay,
  getDhakaDateString,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildMailtoUrl,
  buildWhatsAppShareUrl,
  formatUpdateLogSentence,
} from '../utils/exports';

interface BorderPortalViewProps {
  members: Member[];
  mealsByDate: Record<string, Record<string, DailyMealEntry>>;
  bazaarEntries: BazaarEntry[];
  settings: AppSettings;
  isPreviewFromManager?: boolean;
  onExitPreview?: () => void;
  userEmail?: string | null;
  onSignOut?: () => void;
  onSaveMealAndDeposit: (payload: {
    date: string;
    memberId: string;
    morning: number | null;
    noon: number | null;
    night: number | null;
    depositAmount: number | null;
    depositNote?: string;
  }) => {
    saved: boolean;
    shouldOfferEmail: boolean;
    updateLog?: MealUpdateLog;
  };
  onAddBazaar: (entry: {
    date: string;
    memberId: string;
    description: string;
    amount: number;
    addToDeposit: boolean;
  }) => void;
}

type PortalMode = 'meal' | 'bazaar';
const QUICK_VALUES = [0, 0.5, 1, 2];

export const BorderPortalView: React.FC<BorderPortalViewProps> = ({
  members,
  mealsByDate,
  bazaarEntries,
  settings,
  isPreviewFromManager = false,
  onExitPreview,
  userEmail,
  onSignOut,
  onSaveMealAndDeposit,
  onAddBazaar,
}) => {
  const activeMembers = useMemo(
    () => [...members].filter((m) => m.enabled).sort((a, b) => a.order - b.order),
    [members]
  );

  const [portalMode, setPortalMode] = useState<PortalMode>('meal');
  const [date, setDate] = useState<string>(() => getDhakaDateString());
  const [memberId, setMemberId] = useState<string>(() => activeMembers[0]?.id || '');
  const [nowClock, setNowClock] = useState<string>(() => getDhakaClockDisplay());

  // Meal Entry state
  const [morningInput, setMorningInput] = useState<string>('');
  const [noonInput, setNoonInput] = useState<string>('');
  const [nightInput, setNightInput] = useState<string>('');
  const [depositInput, setDepositInput] = useState<string>('');
  const [lastSavedNotice, setLastSavedNotice] = useState<string | null>(null);
  const [lastMealWaText, setLastMealWaText] = useState<string | null>(null);
  const [lateEmailInfo, setLateEmailInfo] = useState<{
    subject: string;
    body: string;
    summaryText: string;
  } | null>(null);

  // Bazaar Entry state
  const [bazaarDate, setBazaarDate] = useState<string>(() => getDhakaDateString());
  const [bazaarDesc, setBazaarDesc] = useState<string>('');
  const [bazaarAmount, setBazaarAmount] = useState<string>('');
  const [addToDeposit, setAddToDeposit] = useState<boolean>(true);
  const [bazaarSavedNotice, setBazaarSavedNotice] = useState<string | null>(null);
  const [lastBazaarWaText, setLastBazaarWaText] = useState<string | null>(null);

  useEffect(() => {
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === memberId)) {
      setMemberId(activeMembers[0].id);
    }
  }, [activeMembers, memberId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(getDhakaClockDisplay());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const todayDhaka = getDhakaDateString();
  const selectedMember = activeMembers.find((m) => m.id === memberId);
  const existingEntry = memberId ? mealsByDate[date]?.[memberId] : undefined;

  const lateStatus = useMemo(
    () =>
      checkIsLateEntry(date, settings.cutoffTimes, settings.morningDeadline, {
        morning: true,
        noon: true,
        night: true,
      }),
    [date, settings.cutoffTimes, settings.morningDeadline, nowClock]
  );

  // Selected member's recent bazaar entries (latest 5)
  const memberRecentBazaar = useMemo(
    () =>
      [...bazaarEntries]
        .filter((b) => b.memberId === memberId)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 5),
    [bazaarEntries, memberId]
  );

  const parseOptionalNum = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const num = parseBnOrEnNumber(trimmed);
    if (Number.isNaN(num) || num < 0) return null;
    return Math.round(num * 100) / 100;
  };

  const clearMealInputs = () => {
    setMorningInput('');
    setNoonInput('');
    setNightInput('');
    setDepositInput('');
  };

  const handleMealSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberId) return;

    const mVal = parseOptionalNum(morningInput);
    const nVal = parseOptionalNum(noonInput);
    const niVal = parseOptionalNum(nightInput);
    const depVal = parseOptionalNum(depositInput);

    if (mVal === null && nVal === null && niVal === null && (depVal === null || depVal <= 0)) {
      return;
    }

    const res = onSaveMealAndDeposit({
      date,
      memberId,
      morning: mVal,
      noon: nVal,
      night: niVal,
      depositAmount: depVal && depVal > 0 ? depVal : null,
      depositNote: 'বর্ডার পোর্টাল থেকে জমা',
    });

    if (res.saved) {
      clearMealInputs();
      const memberLabel = selectedMember?.name || 'সদস্য';
      const mealParts = [
        mVal !== null ? `সকাল: ${formatMealNum(mVal)}` : null,
        nVal !== null ? `দুপুর: ${formatMealNum(nVal)}` : null,
        niVal !== null ? `রাত: ${formatMealNum(niVal)}` : null,
        depVal && depVal > 0 ? `জমা: ${formatTaka(depVal)}` : null,
      ].filter(Boolean);
      setLastSavedNotice(
        `${memberLabel} — ${formatBengaliDate(date)} তারিখের এন্ট্রি সংরক্ষিত হয়েছে।`
      );
      setLastMealWaText(
        `🍽️ *মিল এন্ট্রি (${settings.messName})*\nসদস্য: ${memberLabel}\nতারিখ: ${formatBengaliDate(
          date
        )}\n${mealParts.join(' | ')}`
      );
      if (res.shouldOfferEmail && res.updateLog) {
        const sentence = formatUpdateLogSentence(res.updateLog);
        setLateEmailInfo({
          subject: `🔄 মিল আপডেট অ্যালার্ট (${formatBengaliDate(date)}) — ${settings.messName}`,
          body: `সম্মানিত ম্যানেজার,\n\nসময়সীমা পার হওয়ার পর নিচের মিল এন্ট্রি/আপডেট দেওয়া হয়েছে:\n\n• ${sentence}\n• তারিখ: ${formatBengaliDate(date)}\n\n— ${settings.messName}`,
          summaryText: sentence,
        });
      } else {
        setLateEmailInfo(null);
      }
    }
  };

  const handleBazaarSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const amt = parseBnOrEnNumber(bazaarAmount);
    if (!memberId || Number.isNaN(amt) || amt <= 0) return;

    const cleanDesc = toBnDigits(bazaarDesc.trim() || 'দৈনিক বাজার');
    const cleanAmt = Math.round(amt * 100) / 100;
    const memberLabel = selectedMember?.name || 'সদস্য';

    onAddBazaar({
      date: bazaarDate,
      memberId,
      description: cleanDesc,
      amount: cleanAmt,
      addToDeposit,
    });

    setBazaarSavedNotice(
      `${memberLabel} — ${cleanDesc} (${formatTaka(cleanAmt)}) বাজার এন্ট্রি যুক্ত হয়েছে।`
    );
    setLastBazaarWaText(
      `🛒 *বাজার এন্ট্রি (${settings.messName})*\nবাজারকারী: ${memberLabel}\nতারিখ: ${formatBengaliDate(
        bazaarDate
      )}\nবিবরণ: ${cleanDesc}\nমোট খরচ: ${formatTaka(cleanAmt)}`
    );
    setBazaarDesc('');
    setBazaarAmount('');
  };

  const hasMealInput =
    morningInput.trim() !== '' ||
    noonInput.trim() !== '' ||
    nightInput.trim() !== '' ||
    (depositInput.trim() !== '' && parseBnOrEnNumber(depositInput) > 0);

  return (
    <div className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col">
      {/* Minimal Distraction-Free Header (NO navigation menus) */}
      <header className="bg-white border-b border-slate-200 px-4 py-4">
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">
              {settings.messName}
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 mt-0.5">
              <span>বর্ডার এন্ট্রি পোর্টাল</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-teal-700 font-semibold">
                <Clock className="w-3.5 h-3.5" />
                {nowClock}
              </span>
            </div>
          </div>

          {isPreviewFromManager && onExitPreview ? (
            <button
              type="button"
              onClick={onExitPreview}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 transition"
            >
              ম্যানেজার প্যানেলে ফিরুন
            </button>
          ) : onSignOut ? (
            <button
              type="button"
              onClick={onSignOut}
              title={userEmail || 'সাইন আউট'}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              <LogOut className="w-3.5 h-3.5" />
              সাইন আউট
            </button>
          ) : null}
        </div>
      </header>

      {/* Main Centered Fresh Interface */}
      <main className="flex-1 w-full max-w-xl mx-auto px-4 py-6 space-y-5">
        {/* Clean 2-Option Segmented Mode Switch: ONLY Meal Entry & Bazaar Entry */}
        <div className="bg-white border border-slate-200 rounded-2xl p-1.5 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setPortalMode('meal')}
            className={`min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition ${
              portalMode === 'meal'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <UtensilsCrossed className="w-4 h-4 shrink-0" />
            <span>মিল এন্ট্রি</span>
          </button>

          <button
            type="button"
            onClick={() => setPortalMode('bazaar')}
            className={`min-h-[46px] px-4 py-2.5 rounded-xl text-sm font-bold flex items-center justify-center gap-2 transition ${
              portalMode === 'bazaar'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <ShoppingBasket className="w-4 h-4 shrink-0" />
            <span>বাজার এন্ট্রি</span>
          </button>
        </div>

        {/* Shared Member Selection Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <label
            htmlFor="border-member-select"
            className="block text-sm font-bold text-slate-900"
          >
            আপনার নাম নির্বাচন করুন
          </label>
          {activeMembers.length === 0 ? (
            <p className="text-sm text-slate-500">কোনো সক্রিয় বর্ডার পাওয়া যায়নি।</p>
          ) : (
            <select
              id="border-member-select"
              value={memberId}
              onChange={(e) => {
                setMemberId(e.target.value);
                clearMealInputs();
                setLastSavedNotice(null);
                setBazaarSavedNotice(null);
              }}
              className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
            >
              {activeMembers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          )}
        </section>

        {/* MODE 1: MEAL ENTRY */}
        {portalMode === 'meal' && activeMembers.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-100">
              <div>
                <h2 className="text-lg font-bold text-slate-900">দৈনিক মিল এন্ট্রি</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  সময়সীমা: {formatTime12Bn(settings.morningDeadline || '10:00')} · খালি ঘর আগের মান ধরে রাখবে
                </p>
              </div>
              {hasMealInput && (
                <button
                  type="button"
                  onClick={clearMealInputs}
                  className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1.5 rounded-lg hover:bg-slate-100 shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  মুছুন
                </button>
              )}
            </div>

            {date === todayDhaka && lateStatus.isLate && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium leading-relaxed">
                ⏰ নির্ধারিত সময় ({formatTime12Bn(lateStatus.passedCutoff || settings.morningDeadline)}) অতিক্রম করেছে। এখন এন্ট্রি বা পরিবর্তন করলে লেট এন্ট্রি হিসেবে ম্যানেজারকে জানানো হবে।
              </div>
            )}

            <form onSubmit={handleMealSubmit} className="space-y-4">
              {/* Date Picker */}
              <div>
                <label
                  htmlFor="border-meal-date"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  তারিখ ({formatBengaliDate(date)})
                </label>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="border-meal-date"
                    type="date"
                    value={date}
                    onChange={(e) => e.target.value && setDate(e.target.value)}
                    className="w-full min-h-[46px] pl-10 pr-3.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                  />
                </div>
              </div>

              {/* Current Saved Meals Summary for Selected Border */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-600">আপনার সংরক্ষিত মিল:</span>
                <div className="flex items-center gap-2.5 text-slate-700 font-mono-num">
                  <span>
                    সকাল: <strong className="text-slate-900">{formatMealNum(existingEntry?.morning)}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    দুপুর: <strong className="text-slate-900">{formatMealNum(existingEntry?.noon)}</strong>
                  </span>
                  <span>·</span>
                  <span>
                    রাত: <strong className="text-slate-900">{formatMealNum(existingEntry?.night)}</strong>
                  </span>
                </div>
              </div>

              {/* 3 Meal Slots with Quick-Tap Buttons */}
              <div className="space-y-3.5">
                {(
                  [
                    {
                      key: 'morning',
                      label: 'সকাল (Breakfast)',
                      value: morningInput,
                      setter: setMorningInput,
                      saved: existingEntry?.morning,
                    },
                    {
                      key: 'noon',
                      label: 'দুপুর (Lunch)',
                      value: noonInput,
                      setter: setNoonInput,
                      saved: existingEntry?.noon,
                    },
                    {
                      key: 'night',
                      label: 'রাত (Dinner)',
                      value: nightInput,
                      setter: setNightInput,
                      saved: existingEntry?.night,
                    },
                  ] as const
                ).map((field) => (
                  <div
                    key={field.key}
                    className="p-3.5 rounded-xl bg-slate-50/70 border border-slate-200/80 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor={`portal-${field.key}`}
                        className="text-sm font-semibold text-slate-800"
                      >
                        {field.label}
                      </label>
                      <span className="text-xs text-slate-500 tabular-nums">
                        আগের মান: {formatMealNum(field.saved)}
                      </span>
                    </div>

                    <input
                      id={`portal-${field.key}`}
                      type="text"
                      inputMode="decimal"
                      placeholder="ঐচ্ছিক (০, ০.৫, ১, ২ বা 0, 0.5, 1, 2)"
                      value={field.value}
                      onChange={(e) =>
                        field.setter(sanitizeBnNumberInput(e.target.value, true))
                      }
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-semibold font-mono-num text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />

                    <div className="grid grid-cols-4 gap-2">
                      {QUICK_VALUES.map((qv) => {
                        const selected =
                          field.value !== '' && parseBnOrEnNumber(field.value) === qv;
                        return (
                          <button
                            key={qv}
                            type="button"
                            onClick={() =>
                              field.setter(selected ? '' : toBnDigits(String(qv)))
                            }
                            className={`min-h-[42px] rounded-lg text-sm font-semibold font-mono-num transition active:scale-95 ${
                              selected
                                ? 'bg-teal-700 text-white border border-teal-700'
                                : 'bg-white text-slate-700 border border-slate-200 hover:border-teal-400'
                            }`}
                          >
                            {toBnDigits(String(qv))}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Optional Daily Deposit */}
              <div className="p-3.5 rounded-xl bg-teal-50/50 border border-teal-200/70 space-y-2">
                <label
                  htmlFor="portal-deposit"
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-teal-900"
                >
                  <Wallet className="w-4 h-4 text-teal-700" />
                  আজকের টাকা জমা (ঐচ্ছিক, ৳)
                </label>
                <input
                  id="portal-deposit"
                  type="text"
                  inputMode="decimal"
                  placeholder="যদি আজ টাকা জমা দেন (যেমন: ৫০০ বা 500)"
                  value={depositInput}
                  onChange={(e) => setDepositInput(sanitizeBnNumberInput(e.target.value, true))}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-teal-200 bg-white text-base font-semibold font-mono-num text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <button
                type="submit"
                disabled={!hasMealInput}
                className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-bold text-base flex items-center justify-center gap-2 transition active:scale-[0.99]"
              >
                <Save className="w-5 h-5" />
                মিল সেভ করুন
              </button>
            </form>

            {lastSavedNotice && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm font-medium space-y-2.5">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{lastSavedNotice}</span>
                </div>
                {lastMealWaText && (
                  <a
                    href={buildWhatsAppShareUrl(lastMealWaText, settings.managerWhatsApp)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    ম্যানেজারকে WhatsApp-এ নিশ্চিতকরণ পাঠান
                  </a>
                )}
              </div>
            )}

            {lateEmailInfo && (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5">
                <div className="text-xs font-bold text-rose-800">
                  সময়সীমার পরে আপডেট — ম্যানেজারকে Gmail-এ জানান
                </div>
                <p className="text-xs text-rose-700">{lateEmailInfo.summaryText}</p>
                <a
                  href={buildMailtoUrl(
                    settings.managerEmails,
                    lateEmailInfo.subject,
                    lateEmailInfo.body
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[40px] px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 transition"
                >
                  <Mail className="w-4 h-4" />
                  ম্যানেজারকে Gmail-এ পাঠান
                </a>
              </div>
            )}
          </section>
        )}

        {/* MODE 2: BAZAAR ENTRY */}
        {portalMode === 'bazaar' && activeMembers.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="pb-4 border-b border-slate-100">
              <h2 className="text-lg font-bold text-slate-900">দৈনিক বাজার এন্ট্রি</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                আজকের বাজারের বিবরণ ও মোট খরচ এন্ট্রি দিন
              </p>
            </div>

            <form onSubmit={handleBazaarSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="portal-bazaar-date"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  বাজারের তারিখ
                </label>
                <input
                  id="portal-bazaar-date"
                  type="date"
                  value={bazaarDate}
                  onChange={(e) => e.target.value && setBazaarDate(e.target.value)}
                  required
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <div>
                <label
                  htmlFor="portal-bazaar-desc"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  বাজারের বিবরণ
                </label>
                <input
                  id="portal-bazaar-desc"
                  type="text"
                  placeholder="যেমন: চাল, ডাল, মাছ, মুরগি, সবজি..."
                  value={bazaarDesc}
                  onChange={(e) => setBazaarDesc(e.target.value)}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <div>
                <label
                  htmlFor="portal-bazaar-amount"
                  className="block text-sm font-semibold text-slate-800 mb-1.5"
                >
                  মোট বাজার খরচ (৳)
                </label>
                <input
                  id="portal-bazaar-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder="যেমন: ১২০০ বা 1200"
                  value={bazaarAmount}
                  onChange={(e) => setBazaarAmount(sanitizeBnNumberInput(e.target.value, true))}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-base font-bold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={addToDeposit}
                  onChange={(e) => setAddToDeposit(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <strong>আমার জমা হিসেবেও যুক্ত করুন</strong> (নিজের টাকায় বাজার করলে টিক রাখুন)
                </span>
              </label>

              <button
                type="submit"
                className="w-full min-h-[50px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-base flex items-center justify-center gap-2 transition active:scale-[0.99]"
              >
                <Plus className="w-5 h-5" />
                বাজার এন্ট্রি সেভ করুন
              </button>
            </form>

            {bazaarSavedNotice && (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm font-medium space-y-2.5">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{bazaarSavedNotice}</span>
                </div>
                {lastBazaarWaText && (
                  <a
                    href={buildWhatsAppShareUrl(lastBazaarWaText, settings.managerWhatsApp)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[38px] px-3 py-2 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    ম্যানেজারকে WhatsApp-এ বাজারের তথ্য পাঠান
                  </a>
                )}
              </div>
            )}

            {/* Selected Border's Recent Bazaar Entries */}
            {memberRecentBazaar.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <h3 className="text-xs font-bold text-slate-600">
                  আপনার সাম্প্রতিক বাজার এন্ট্রি
                </h3>
                <div className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {memberRecentBazaar.map((item) => (
                    <div
                      key={item.id}
                      className="py-2.5 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 truncate">
                          {item.description}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatBengaliDate(item.date).split(',')[0]}
                        </div>
                      </div>
                      <div className="font-mono-num font-bold text-teal-800 whitespace-nowrap">
                        {formatTaka(item.amount)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
