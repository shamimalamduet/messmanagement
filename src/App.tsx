import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BellRing,
  ClipboardEdit,
  Settings,
  ShoppingBasket,
  X,
} from 'lucide-react';
import { BazaarExpensesTab } from './components/BazaarExpensesTab';
import { BorderPortalView } from './components/BorderPortalView';
import { MealEntryTab } from './components/MealEntryTab';
import { MonthlySummaryTab } from './components/MonthlySummaryTab';
import { NotificationDrawer } from './components/NotificationDrawer';
import { SettingsTab } from './components/SettingsTab';
import {
  createDefaultExpenseHeads,
  createEmptyMonthData,
  loadAppState,
  saveAppState,
} from './data/initialState';
import {
  ActiveTab,
  AppSettings,
  AppState,
  DailyMealEntry,
  ManagerNotification,
  MealChangeItem,
  MealUpdateLog,
  MonthlyArchive,
} from './types';
import {
  checkIsLateEntry,
  formatBengaliMonth,
  formatTime12Bn,
  getDhakaDateString,
  getDhakaMonthKey,
  getDhakaTimeString,
  toBnDigits,
} from './utils/dateAndFormat';
import { formatUpdateLogSentence, playReminderChime } from './utils/exports';

interface ToastState {
  id: number;
  message: string;
  type: 'success' | 'info' | 'error';
}

interface AlarmBannerState {
  title: string;
  message: string;
  time: string;
}

const NAV_ITEMS: {
  id: ActiveTab;
  desktopLabel: string;
  mobileLabel: string;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'entry', desktopLabel: 'মিল ও রিপোর্ট', mobileLabel: 'মিল ও রিপোর্ট', icon: ClipboardEdit },
  { id: 'bazaar', desktopLabel: 'বাজার ও জমা', mobileLabel: 'বাজার ও জমা', icon: ShoppingBasket },
  { id: 'summary', desktopLabel: 'মাসিক সামারি', mobileLabel: 'মাসিক সামারি', icon: BarChart3 },
  { id: 'settings', desktopLabel: 'সেটিংস', mobileLabel: 'সেটিংস', icon: Settings },
];

function checkIsBorderUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  const hash = window.location.hash.toLowerCase();
  const path = window.location.pathname.toLowerCase();
  return (
    params.get('mode')?.toLowerCase() === 'border' ||
    params.get('portal')?.toLowerCase() === 'border' ||
    params.get('border') === '1' ||
    hash === '#border' ||
    hash === '#/border' ||
    path === '/border' ||
    path.endsWith('/border') ||
    path.endsWith('/border/')
  );
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadAppState());
  const [activeTab, setActiveTab] = useState<ActiveTab>('entry');
  const [scrollToReportToken, setScrollToReportToken] = useState<number>(0);
  const [selectedDate, setSelectedDate] = useState<string>(() => getDhakaDateString());
  const [notifOpen, setNotifOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [alarmBanner, setAlarmBanner] = useState<AlarmBannerState | null>(null);
  const [isBorderUrlMode, setIsBorderUrlMode] = useState<boolean>(() => checkIsBorderUrl());
  const [isBorderPreview, setIsBorderPreview] = useState<boolean>(false);

  const firedRemindersRef = useRef<Set<string>>(new Set());
  const toastTimeoutRef = useRef<number | null>(null);

  useEffect(() => {
    const onRouteChange = () => setIsBorderUrlMode(checkIsBorderUrl());
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, []);

  // Persist to localStorage whenever state changes
  useEffect(() => {
    saveAppState(state);
  }, [state]);

  const showToast = useCallback(
    (message: string, type: 'success' | 'info' | 'error' = 'success') => {
      if (toastTimeoutRef.current) {
        window.clearTimeout(toastTimeoutRef.current);
      }
      setToast({ id: Date.now(), message, type });
      toastTimeoutRef.current = window.setTimeout(() => {
        setToast(null);
      }, 3400);
    },
    []
  );

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications]
  );

  const pushNotification = useCallback((notif: Omit<ManagerNotification, 'id' | 'read'>) => {
    const newNotif: ManagerNotification = {
      ...notif,
      id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      read: false,
    };
    setState((prev) => ({
      ...prev,
      notifications: [newNotif, ...prev.notifications].slice(0, 60),
    }));
  }, []);

  const fireReminderAlarm = useCallback(
    (title: string, message: string, timeStr: string) => {
      setAlarmBanner({ title, message, time: timeStr });
      if (state.settings.reminderSound) {
        playReminderChime();
      }
      pushNotification({
        title,
        message,
        date: getDhakaDateString(),
        time: timeStr,
        type: 'reminder',
        relatedDate: getDhakaDateString(),
      });
      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        try {
          new Notification(title, { body: message });
        } catch {
          // Ignore browser notification errors in restricted contexts
        }
      }
    },
    [pushNotification, state.settings.reminderSound]
  );

  // Automatic Reminder & Scheduled Report Scheduler (Asia/Dhaka time)
  useEffect(() => {
    if (!state.settings.reminderEnabled) return;

    const checkSchedule = () => {
      const today = getDhakaDateString();
      const nowHHMM = getDhakaTimeString();

      for (const rTime of state.settings.reminderTimes) {
        const key = `rem_${today}_${rTime}`;
        if (nowHHMM === rTime && !firedRemindersRef.current.has(key)) {
          firedRemindersRef.current.add(key);
          fireReminderAlarm(
            '⏰ মিল এন্ট্রি রিমাইন্ডার',
            `সকাল ${formatTime12Bn(state.settings.morningDeadline)} এর মধ্যে আজকের মিল এন্ট্রি নিশ্চিত করুন।`,
            nowHHMM
          );
        }
      }

      for (const sTime of state.settings.scheduledReportTimes) {
        const key = `rep_${today}_${sTime}`;
        if (nowHHMM === sTime && !firedRemindersRef.current.has(key)) {
          firedRemindersRef.current.add(key);
          fireReminderAlarm(
            '📊 দৈনিক রিপোর্ট শেয়ারের সময়',
            `এখন ${formatTime12Bn(sTime)} — দৈনিক মিল রিপোর্ট PNG আকারে WhatsApp ও ইমেইলে শেয়ার করুন।`,
            nowHHMM
          );
        }
      }
    };

    const interval = window.setInterval(checkSchedule, 20000);
    return () => window.clearInterval(interval);
  }, [
    state.settings.reminderEnabled,
    state.settings.reminderTimes,
    state.settings.scheduledReportTimes,
    state.settings.morningDeadline,
    fireReminderAlarm,
  ]);

  // Tab 1: Smart Overwrite Meal & Optional Deposit Handler
  const handleSaveMealAndDeposit = useCallback(
    (payload: {
      date: string;
      memberId: string;
      morning: number | null;
      noon: number | null;
      night: number | null;
      depositAmount: number | null;
      depositNote?: string;
    }) => {
      const member = state.members.find((m) => m.id === payload.memberId);
      if (!member) return { saved: false, shouldOfferEmail: false };

      const hasMealSubmission =
        payload.morning !== null || payload.noon !== null || payload.night !== null;
      const hasDeposit = payload.depositAmount !== null && payload.depositAmount > 0;

      if (!hasMealSubmission && !hasDeposit) {
        return { saved: false, shouldOfferEmail: false };
      }

      const nowIso = new Date().toISOString();
      const nowDhakaTime = getDhakaTimeString();

      const existingDay = state.activeMonth.mealsByDate[payload.date] || {};
      const existingEntry: DailyMealEntry | undefined = existingDay[payload.memberId];

      // Smart Overwrite: keep existing values if submitted field is null
      const nextMorning =
        payload.morning !== null ? payload.morning : existingEntry?.morning ?? null;
      const nextNoon = payload.noon !== null ? payload.noon : existingEntry?.noon ?? null;
      const nextNight = payload.night !== null ? payload.night : existingEntry?.night ?? null;

      // Detect exact changes against existing saved values
      const modifiedChanges: MealChangeItem[] = [];
      const allSubmittedChanges: MealChangeItem[] = [];

      if (payload.morning !== null) {
        const prevVal = existingEntry?.morning ?? null;
        const item: MealChangeItem = {
          slot: 'morning',
          slotLabel: 'সকাল',
          from: prevVal,
          to: payload.morning,
        };
        allSubmittedChanges.push(item);
        if (prevVal !== null && prevVal !== payload.morning) {
          modifiedChanges.push(item);
        }
      }
      if (payload.noon !== null) {
        const prevVal = existingEntry?.noon ?? null;
        const item: MealChangeItem = {
          slot: 'noon',
          slotLabel: 'দুপুর',
          from: prevVal,
          to: payload.noon,
        };
        allSubmittedChanges.push(item);
        if (prevVal !== null && prevVal !== payload.noon) {
          modifiedChanges.push(item);
        }
      }
      if (payload.night !== null) {
        const prevVal = existingEntry?.night ?? null;
        const item: MealChangeItem = {
          slot: 'night',
          slotLabel: 'রাত',
          from: prevVal,
          to: payload.night,
        };
        allSubmittedChanges.push(item);
        if (prevVal !== null && prevVal !== payload.night) {
          modifiedChanges.push(item);
        }
      }

      const lateCheck = hasMealSubmission
        ? checkIsLateEntry(
            payload.date,
            state.settings.cutoffTimes,
            state.settings.morningDeadline,
            {
              morning: payload.morning !== null,
              noon: payload.noon !== null,
              night: payload.night !== null,
            }
          )
        : { isLate: false };

      let createdUpdateLog: MealUpdateLog | undefined;
      if (hasMealSubmission && (modifiedChanges.length > 0 || lateCheck.isLate)) {
        const logType: MealUpdateLog['type'] =
          modifiedChanges.length > 0 && lateCheck.isLate
            ? 'late_update'
            : lateCheck.isLate
            ? 'late'
            : 'update';

        createdUpdateLog = {
          id: `log_${Date.now()}`,
          date: payload.date,
          memberId: member.id,
          memberName: member.name,
          type: logType,
          changes: modifiedChanges.length > 0 ? modifiedChanges : allSubmittedChanges,
          timestamp: nowIso,
          dhakaTime: nowDhakaTime,
          emailPrompted: Boolean(state.settings.emailOnLateUpdate && lateCheck.isLate),
        };
      }

      const shouldOfferEmail = Boolean(
        createdUpdateLog &&
          state.settings.emailOnLateUpdate &&
          (lateCheck.isLate || modifiedChanges.length > 0)
      );

      setState((prev) => {
        const nextMealsByDate = { ...prev.activeMonth.mealsByDate };
        if (hasMealSubmission) {
          const prevDay = nextMealsByDate[payload.date] || {};
          nextMealsByDate[payload.date] = {
            ...prevDay,
            [payload.memberId]: {
              memberId: payload.memberId,
              morning: nextMorning,
              noon: nextNoon,
              night: nextNight,
              updatedAt: nowIso,
              isLate: lateCheck.isLate || existingEntry?.isLate || false,
            },
          };
        }

        const nextLogsByDate = { ...prev.activeMonth.updateLogsByDate };
        if (createdUpdateLog) {
          const prevLogs = nextLogsByDate[payload.date] || [];
          nextLogsByDate[payload.date] = [...prevLogs, createdUpdateLog];
        }

        const nextDeposits = hasDeposit
          ? [
              ...prev.activeMonth.deposits,
              {
                id: `dep_${Date.now()}`,
                date: payload.date,
                memberId: payload.memberId,
                amount: payload.depositAmount!,
                note: payload.depositNote || 'দৈনিক জমা',
                source: 'home_entry' as const,
                createdAt: nowIso,
              },
            ]
          : prev.activeMonth.deposits;

        const nextNotifications = [...prev.notifications];
        if (createdUpdateLog) {
          nextNotifications.unshift({
            id: `notif_${Date.now()}`,
            title: lateCheck.isLate ? '⏰ লেট মিল এন্ট্রি / আপডেট' : '🔄 মিল আপডেট হয়েছে',
            message: formatUpdateLogSentence(createdUpdateLog),
            date: payload.date,
            time: nowDhakaTime,
            type: lateCheck.isLate ? 'late_entry' : 'meal_update',
            read: false,
            shouldOfferEmail,
            relatedDate: payload.date,
          });
        }

        // Keep activeMonth.monthKey aligned if no entries exist in the old monthKey
        const submittedMonthKey = /^\d{4}-\d{2}-\d{2}$/.test(payload.date)
          ? payload.date.slice(0, 7)
          : prev.activeMonth.monthKey;
        const hasEntriesInCurrentMonth =
          Object.entries(prev.activeMonth.mealsByDate).some(
            ([d, dayMap]) =>
              d.startsWith(prev.activeMonth.monthKey) &&
              dayMap &&
              Object.values(dayMap).some(
                (e) => e.morning !== null || e.noon !== null || e.night !== null
              )
          ) ||
          prev.activeMonth.bazaarEntries.some((b) =>
            b.date.startsWith(prev.activeMonth.monthKey)
          );
        const nextMonthKey =
          submittedMonthKey !== prev.activeMonth.monthKey && !hasEntriesInCurrentMonth
            ? submittedMonthKey
            : prev.activeMonth.monthKey;

        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            monthKey: nextMonthKey,
            mealsByDate: nextMealsByDate,
            updateLogsByDate: nextLogsByDate,
            deposits: nextDeposits,
          },
          notifications: nextNotifications.slice(0, 60),
        };
      });

      if (hasMealSubmission && hasDeposit) {
        showToast('✅ মিল এবং টাকা জমা সফলভাবে সেভ হয়েছে!', 'success');
      } else if (hasDeposit) {
        showToast('✅ আজকের টাকা জমা সফলভাবে সেভ হয়েছে!', 'success');
      } else if (lateCheck.isLate) {
        showToast('⏰ লেট এন্ট্রি হিসেবে মিল সেভ ও আপডেট রিপোর্টে যুক্ত হয়েছে!', 'info');
      } else {
        showToast('✅ মিল সফলভাবে সেভ হয়েছে!', 'success');
      }

      return {
        saved: true,
        shouldOfferEmail,
        updateLog: createdUpdateLog,
      };
    },
    [state.members, state.activeMonth.mealsByDate, state.settings, showToast]
  );

  // Tab 3: Bazaar, Expense Heads & Deposits Handlers
  const handleAddBazaar = useCallback(
    (entry: {
      date: string;
      memberId: string;
      description: string;
      amount: number;
      addToDeposit: boolean;
    }) => {
      const nowIso = new Date().toISOString();
      const bazaarId = `baz_${Date.now()}`;
      const linkedDepositId = entry.addToDeposit ? `dep_baz_${Date.now()}` : undefined;
      const memberName =
        state.members.find((m) => m.id === entry.memberId)?.name || 'সদস্য';

      setState((prev) => {
        const entryMonthKey = /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
          ? entry.date.slice(0, 7)
          : prev.activeMonth.monthKey;
        const hasEntriesInCurrentMonth =
          Object.entries(prev.activeMonth.mealsByDate).some(
            ([d, dayMap]) =>
              d.startsWith(prev.activeMonth.monthKey) &&
              dayMap &&
              Object.values(dayMap).some(
                (e) => e.morning !== null || e.noon !== null || e.night !== null
              )
          ) ||
          prev.activeMonth.bazaarEntries.some((b) =>
            b.date.startsWith(prev.activeMonth.monthKey)
          );
        const nextMonthKey =
          entryMonthKey !== prev.activeMonth.monthKey && !hasEntriesInCurrentMonth
            ? entryMonthKey
            : prev.activeMonth.monthKey;

        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            monthKey: nextMonthKey,
            bazaarEntries: [
              ...prev.activeMonth.bazaarEntries,
              {
                id: bazaarId,
                date: entry.date,
                memberId: entry.memberId,
                description: entry.description,
                amount: entry.amount,
                linkedDepositId,
                createdAt: nowIso,
              },
            ],
            deposits: linkedDepositId
              ? [
                  ...prev.activeMonth.deposits,
                  {
                    id: linkedDepositId,
                    date: entry.date,
                    memberId: entry.memberId,
                    amount: entry.amount,
                    note: `বাজার বাবদ (${entry.description})`,
                    source: 'bazaar',
                    createdAt: nowIso,
                  },
                ]
              : prev.activeMonth.deposits,
          },
          notifications: [
            {
              id: `notif_${Date.now()}`,
              title: '🛒 নতুন বাজার এন্ট্রি',
              message: `${memberName} — ${entry.description} (৳${entry.amount})`,
              date: entry.date,
              time: getDhakaTimeString(),
              type: 'bazaar' as const,
              read: false,
            },
            ...prev.notifications,
          ].slice(0, 60),
        };
      });
      showToast('✅ বাজার এন্ট্রি সফলভাবে যুক্ত হয়েছে!', 'success');
    },
    [state.members, showToast]
  );

  const handleDeleteBazaar = useCallback(
    (id: string) => {
      setState((prev) => {
        const target = prev.activeMonth.bazaarEntries.find((b) => b.id === id);
        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            bazaarEntries: prev.activeMonth.bazaarEntries.filter((b) => b.id !== id),
            deposits: target?.linkedDepositId
              ? prev.activeMonth.deposits.filter((d) => d.id !== target.linkedDepositId)
              : prev.activeMonth.deposits,
          },
        };
      });
      showToast('বাজার এন্ট্রি মুছে ফেলা হয়েছে।', 'info');
    },
    [showToast]
  );

  const handleUpdateExpenseHeadAmount = useCallback((headId: string, amount: number) => {
    setState((prev) => ({
      ...prev,
      activeMonth: {
        ...prev.activeMonth,
        expenseHeads: prev.activeMonth.expenseHeads.map((h) =>
          h.id === headId ? { ...h, amount } : h
        ),
      },
    }));
  }, []);

  const handleAddExpenseHead = useCallback(
    (name: string, amount: number, splitMode: 'equal' | 'meal_eaters' | 'custom' = 'equal') => {
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: [
            ...prev.activeMonth.expenseHeads,
            {
              id: `exp_${Date.now()}`,
              name,
              amount,
              isDefault: false,
              splitMode,
              excludedMemberIds: [],
              includedMemberIds: [],
            },
          ],
        },
      }));
      showToast(`✅ নতুন খরচের খাত "${name}" যুক্ত হয়েছে!`, 'success');
    },
    [showToast]
  );

  const handleDeleteExpenseHead = useCallback(
    (headId: string) => {
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.filter((h) => h.id !== headId),
        },
      }));
      showToast('খরচের খাত মুছে ফেলা হয়েছে।', 'info');
    },
    [showToast]
  );

  const handleToggleExpenseMember = useCallback(
    (headId: string, memberId: string, currentlyParticipating?: boolean) => {
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.map((h) => {
            if (h.id !== headId) return h;
            const prevExcluded = h.excludedMemberIds || [];
            const prevIncluded = h.includedMemberIds || [];

            if (currentlyParticipating === true) {
              return {
                ...h,
                excludedMemberIds: prevExcluded.includes(memberId)
                  ? prevExcluded
                  : [...prevExcluded, memberId],
                includedMemberIds: prevIncluded.filter((id) => id !== memberId),
              };
            }

            if (currentlyParticipating === false) {
              return {
                ...h,
                excludedMemberIds: prevExcluded.filter((id) => id !== memberId),
                includedMemberIds: prevIncluded.includes(memberId)
                  ? prevIncluded
                  : [...prevIncluded, memberId],
              };
            }

            const exists = prevExcluded.includes(memberId);
            return {
              ...h,
              excludedMemberIds: exists
                ? prevExcluded.filter((id) => id !== memberId)
                : [...prevExcluded, memberId],
            };
          }),
        },
      }));
    },
    []
  );

  const handleToggleExpenseSplitMode = useCallback(
    (headId: string, nextMode?: 'equal' | 'meal_eaters' | 'custom') => {
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.map((h) => {
            if (h.id !== headId) return h;
            const resolved =
              nextMode ??
              (h.splitMode === 'meal_eaters'
                ? 'equal'
                : h.splitMode === 'equal'
                ? 'custom'
                : 'meal_eaters');
            return {
              ...h,
              splitMode: resolved,
            };
          }),
        },
      }));
    },
    []
  );

  const handleSetExpenseCustomAmount = useCallback(
    (headId: string, memberId: string, amount: number | null) => {
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.map((h) => {
            if (h.id !== headId) return h;
            const nextCustom = { ...(h.customMemberAmounts || {}) };
            if (amount === null) {
              delete nextCustom[memberId];
            } else {
              nextCustom[memberId] = amount;
            }
            return {
              ...h,
              customMemberAmounts: nextCustom,
            };
          }),
        },
      }));
    },
    []
  );

  const handleAddDeposit = useCallback(
    (entry: { date: string; memberId: string; amount: number; note?: string }) => {
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          deposits: [
            ...prev.activeMonth.deposits,
            {
              id: `dep_${Date.now()}`,
              date: entry.date,
              memberId: entry.memberId,
              amount: entry.amount,
              note: entry.note,
              source: 'manual',
              createdAt: new Date().toISOString(),
            },
          ],
        },
      }));
      showToast('✅ টাকা জমা সফলভাবে যুক্ত হয়েছে!', 'success');
    },
    [showToast]
  );

  const handleDeleteDeposit = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          deposits: prev.activeMonth.deposits.filter((d) => d.id !== id),
        },
      }));
      showToast('জমা এন্ট্রি মুছে ফেলা হয়েছে।', 'info');
    },
    [showToast]
  );

  // Tab 5: Settings & Member Management Handlers
  const handleUpdateSettings = useCallback(
    (next: AppSettings) => {
      setState((prev) => ({ ...prev, settings: next }));
      showToast('✅ সেটিংস সফলভাবে সংরক্ষিত হয়েছে!', 'success');
    },
    [showToast]
  );

  const handleAddMember = useCallback(
    (name: string, phone?: string) => {
      setState((prev) => {
        const maxOrder = prev.members.reduce((max, m) => Math.max(max, m.order), 0);
        return {
          ...prev,
          members: [
            ...prev.members,
            {
              id: `m_${Date.now()}`,
              name,
              phone: phone || '',
              enabled: true,
              order: maxOrder + 1,
            },
          ],
        };
      });
      showToast(`✅ নতুন বর্ডার "${name}" যুক্ত হয়েছে!`, 'success');
    },
    [showToast]
  );

  const handleUpdateMember = useCallback(
    (id: string, name: string, phone?: string) => {
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === id ? { ...m, name, phone: phone || '' } : m
        ),
      }));
      showToast('✅ মেম্বারের তথ্য আপডেট হয়েছে!', 'success');
    },
    [showToast]
  );

  const handleToggleMemberEnabled = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) =>
          m.id === id ? { ...m, enabled: !m.enabled } : m
        ),
      }));
      showToast('বর্ডারের স্ট্যাটাস পরিবর্তন করা হয়েছে।', 'info');
    },
    [showToast]
  );

  const handleSetManager = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) => ({
          ...m,
          isManager: m.id === id,
        })),
      }));
      showToast('👑 নতুন মেস ম্যানেজার নির্ধারণ করা হয়েছে!', 'success');
    },
    [showToast]
  );

  const handleDeleteMember = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        members: prev.members.filter((m) => m.id !== id),
      }));
      showToast('মেম্বার তালিকা থেকে মুছে ফেলা হয়েছে।', 'info');
    },
    [showToast]
  );

  const handleResetAndArchiveMonth = useCallback(
    (nextMonthKey: string) => {
      setState((prev) => {
        const currentKey = prev.activeMonth.monthKey;
        const archiveEntry: MonthlyArchive = {
          ...prev.activeMonth,
          archivedAt: new Date().toISOString(),
          membersSnapshot: prev.members.map((m) => ({ ...m })),
        };
        // Carry forward custom expense heads with amount & custom member amounts reset to 0
        const nextExpenseHeads =
          prev.activeMonth.expenseHeads.length > 0
            ? prev.activeMonth.expenseHeads.map((h) => ({
                ...h,
                amount: 0,
                customMemberAmounts: {},
              }))
            : createDefaultExpenseHeads();

        const freshMonth = {
          ...createEmptyMonthData(nextMonthKey),
          expenseHeads: nextExpenseHeads,
        };

        return {
          ...prev,
          archives: {
            ...prev.archives,
            [currentKey]: archiveEntry,
          },
          activeMonth: freshMonth,
        };
      });

      // Keep Meal Entry selectedDate aligned with the newly chosen month
      const todayDhaka = getDhakaDateString();
      if (nextMonthKey === getDhakaMonthKey()) {
        setSelectedDate(todayDhaka);
      } else if (/^\d{4}-\d{2}$/.test(nextMonthKey)) {
        setSelectedDate(`${nextMonthKey}-01`);
      }

      showToast(
        `🔄 চলতি মাস আর্কাইভ হয়েছে এবং ${formatBengaliMonth(nextMonthKey)} শুরু হয়েছে!`,
        'success'
      );
    },
    [showToast]
  );

  const handleDeleteArchive = useCallback(
    (monthKey: string) => {
      setState((prev) => {
        const nextArchives = { ...prev.archives };
        delete nextArchives[monthKey];
        return {
          ...prev,
          archives: nextArchives,
        };
      });
      showToast(
        `🗑️ ${formatBengaliMonth(monthKey)} এর ব্যাকআপ স্থায়ীভাবে ডিলিট করা হয়েছে।`,
        'info'
      );
    },
    [showToast]
  );

  const handleImportFullState = useCallback(
    (imported: AppState) => {
      setState(imported);
      showToast('✅ ব্যাকআপ ডাটা সফলভাবে রিস্টোর হয়েছে!', 'success');
    },
    [showToast]
  );

  const handleTriggerTestReminder = useCallback(() => {
    fireReminderAlarm(
      '⏰ টেস্ট মিল রিমাইন্ডার অ্যালার্ম',
      `সকাল ${formatTime12Bn(state.settings.morningDeadline)} এর মধ্যে সকল বর্ডার তাদের আজকের মিল এন্ট্রি দিন।`,
      getDhakaTimeString()
    );
  }, [fireReminderAlarm, state.settings.morningDeadline]);

  // Dedicated zero-menu Border Entry Portal when opened via ?mode=border link (or previewed)
  if (isBorderUrlMode || isBorderPreview) {
    return (
      <>
        <BorderPortalView
          members={state.members}
          mealsByDate={state.activeMonth.mealsByDate}
          bazaarEntries={state.activeMonth.bazaarEntries}
          settings={state.settings}
          isPreviewFromManager={!isBorderUrlMode && isBorderPreview}
          onExitPreview={() => setIsBorderPreview(false)}
          onSaveMealAndDeposit={handleSaveMealAndDeposit}
          onAddBazaar={handleAddBazaar}
        />

        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-4 left-4 sm:left-auto sm:max-w-sm z-50 flex justify-center sm:justify-end pointer-events-none"
          >
            <div
              className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold flex items-center gap-2 ${
                toast.type === 'error'
                  ? 'bg-rose-600 border-rose-700 text-white'
                  : toast.type === 'info'
                  ? 'bg-slate-900 border-slate-800 text-white'
                  : 'bg-teal-700 border-teal-800 text-white'
              }`}
            >
              <span>{toast.message}</span>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col">
      {/* Desktop Top Navigation Bar (Strict 3-Zone Contract) */}
      <header className="no-print sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        {/* Desktop 3-Zone Header */}
        <div className="hidden md:flex max-w-7xl mx-auto px-6 h-16 items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('entry')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-teal-700 transition"
          >
            {state.settings.messName}
          </button>

          {/* Zone 2: 5 Clean Single-Line Nav Links */}
          <nav className="flex items-center gap-6" aria-label="মূল নেভিগেশন">
            {NAV_ITEMS.map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-5 text-sm font-semibold whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    isActive
                      ? 'border-teal-700 text-teal-800'
                      : 'border-transparent text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.desktopLabel}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Contextual Action */}
          <button
            type="button"
            onClick={() => setNotifOpen(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition"
          >
            <Bell className="w-4 h-4" />
            <span>
              নোটিফিকেশন{unreadCount > 0 ? ` (${toBnDigits(unreadCount)})` : ''}
            </span>
          </button>
        </div>

        {/* Mobile Compact Top App Bar (52px height) */}
        <div className="flex md:hidden h-[52px] px-4 items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('entry')}
            className="text-base font-bold tracking-tight text-slate-900 truncate"
          >
            {state.settings.messName}
          </button>
          <button
            type="button"
            onClick={() => setNotifOpen(true)}
            aria-label="নোটিফিকেশন"
            className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 transition"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="font-mono-num text-rose-600 font-bold">
                {toBnDigits(unreadCount)}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-12">
        {/* In-App Alarm / Reminder Alert Banner (only shown when reminder triggers or tested) */}
        {alarmBanner && (
          <div className="no-print mb-5 bg-amber-50 border border-amber-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-100 text-amber-800 shrink-0">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-amber-950">
                  {alarmBanner.title} · {formatTime12Bn(alarmBanner.time)}
                </div>
                <p className="text-xs sm:text-sm text-amber-900 mt-0.5">{alarmBanner.message}</p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={() => {
                  setSelectedDate(getDhakaDateString());
                  setActiveTab('entry');
                  setAlarmBanner(null);
                }}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-semibold whitespace-nowrap transition"
              >
                রিপোর্ট দেখুন
              </button>
              <button
                type="button"
                onClick={() => setAlarmBanner(null)}
                aria-label="অ্যালার্ম বন্ধ করুন"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-amber-800 hover:bg-amber-200/60 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {activeTab === 'entry' && (
          <MealEntryTab
            selectedDate={selectedDate}
            onChangeDate={setSelectedDate}
            members={state.members}
            mealsByDate={state.activeMonth.mealsByDate}
            updateLogsByDate={state.activeMonth.updateLogsByDate}
            deposits={state.activeMonth.deposits}
            settings={state.settings}
            scrollToReportToken={scrollToReportToken}
            onSaveMealAndDeposit={handleSaveMealAndDeposit}
            onToast={showToast}
          />
        )}

        {activeTab === 'bazaar' && (
          <BazaarExpensesTab
            members={state.members}
            activeMonth={state.activeMonth}
            onAddBazaar={handleAddBazaar}
            onDeleteBazaar={handleDeleteBazaar}
            onAddDeposit={handleAddDeposit}
            onDeleteDeposit={handleDeleteDeposit}
          />
        )}

        {activeTab === 'summary' && (
          <MonthlySummaryTab
            activeMonth={state.activeMonth}
            archives={state.archives}
            members={state.members}
            settings={state.settings}
            onUpdateExpenseHeadAmount={handleUpdateExpenseHeadAmount}
            onAddExpenseHead={handleAddExpenseHead}
            onDeleteExpenseHead={handleDeleteExpenseHead}
            onToggleExpenseMember={handleToggleExpenseMember}
            onToggleExpenseSplitMode={handleToggleExpenseSplitMode}
            onSetExpenseCustomAmount={handleSetExpenseCustomAmount}
            onResetAndArchiveMonth={handleResetAndArchiveMonth}
            onDeleteArchive={handleDeleteArchive}
            onToast={showToast}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            state={state}
            members={state.members}
            activeMonth={state.activeMonth}
            settings={state.settings}
            onUpdateSettings={handleUpdateSettings}
            onAddMember={handleAddMember}
            onUpdateMember={handleUpdateMember}
            onToggleMemberEnabled={handleToggleMemberEnabled}
            onSetManager={handleSetManager}
            onDeleteMember={handleDeleteMember}
            onResetAndArchiveMonth={handleResetAndArchiveMonth}
            onImportFullState={handleImportFullState}
            onTriggerTestReminder={handleTriggerTestReminder}
            onPreviewBorderPortal={() => setIsBorderPreview(true)}
            onToast={showToast}
          />
        )}
      </main>

      {/* Fixed Mobile Bottom Navigation Bar (4 Tabs, Thumb-Zone Friendly) */}
      <nav
        aria-label="মোবাইল নেভিগেশন"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe"
      >
        <div className="grid grid-cols-4 h-[58px]">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] transition-colors ${
                  isActive ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                <span className="text-[11px] font-semibold leading-none whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Manager Notification Drawer */}
      <NotificationDrawer
        open={notifOpen}
        onClose={() => setNotifOpen(false)}
        notifications={state.notifications}
        settings={state.settings}
        onMarkAllRead={() =>
          setState((prev) => ({
            ...prev,
            notifications: prev.notifications.map((n) => ({ ...n, read: true })),
          }))
        }
        onClearAll={() =>
          setState((prev) => ({
            ...prev,
            notifications: [],
          }))
        }
        onOpenReportForDate={(date) => {
          setSelectedDate(date);
          setActiveTab('entry');
          setScrollToReportToken((t) => t + 1);
        }}
      />

      {/* Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto md:max-w-sm z-50 flex justify-center md:justify-end pointer-events-none"
        >
          <div
            className={`pointer-events-auto px-4 py-3 rounded-xl shadow-lg border text-sm font-semibold flex items-center gap-2 ${
              toast.type === 'error'
                ? 'bg-rose-600 border-rose-700 text-white'
                : toast.type === 'info'
                ? 'bg-slate-900 border-slate-800 text-white'
                : 'bg-teal-700 border-teal-800 text-white'
            }`}
          >
            <span>{toast.message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
