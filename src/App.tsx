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
  createEmptyMonthData,
  createExpenseHeadsFromTemplates,
  loadAppState,
  saveAppState,
} from './data/initialState';
import {
  addBazaarToCloud,
  addDepositToCloud,
  archiveAndResetMonthInCloud,
  clearAllNotificationsInCloud,
  DEFAULT_ACTOR_ID,
  DEFAULT_OWNER_ID,
  deleteArchiveFromCloud,
  deleteBazaarFromCloud,
  deleteDayMealsFromCloud,
  deleteDepositFromCloud,
  deleteExpenseHeadFromCloud,
  deleteExpenseTemplateFromCloud,
  deleteMemberFromCloud,
  deleteMemberMealFromCloud,
  ensureMessWorkspaceInitialized,
  markAllNotificationsReadInCloud,
  migrateStateToCloud,
  pushNotificationToCloud,
  saveCurrentMonthBackupToCloud,
  saveMealAndDepositToCloud,
  saveWorkspaceSettingsToCloud,
  setManagerMemberInCloud,
  subscribeToMessData,
  updateActiveMonthKeyInCloud,
  upsertExpenseHeadToCloud,
  upsertExpenseTemplateToCloud,
  upsertMemberToCloud,
} from './services/firestoreSync';
import {
  ActiveTab,
  AppSettings,
  AppState,
  DailyMealEntry,
  DefaultExpenseTemplate,
  ExpenseHead,
  ManagerNotification,
  MealChangeItem,
  MealUpdateLog,
  Member,
  MonthlyArchive,
} from './types';
import {
  checkIsLateEntry,
  formatBengaliDate,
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
  const [fatalCloudError, setFatalCloudError] = useState<Error | null>(null);

  const ownerIdRef = useRef<string>(DEFAULT_OWNER_ID);
  const cloudReadyRef = useRef<boolean>(false);
  const initialLocalStateRef = useRef<AppState>(state);
  const firedRemindersRef = useRef<Set<string>>(new Set());
  const toastTimeoutRef = useRef<number | null>(null);

  if (fatalCloudError) {
    throw fatalCloudError;
  }

  useEffect(() => {
    const onRouteChange = () => setIsBorderUrlMode(checkIsBorderUrl());
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, []);

  // Persist to localStorage as local cache whenever state changes
  useEffect(() => {
    saveAppState(state);
  }, [state]);

  // Direct Cloud Sync (No login or email verification required)
  useEffect(() => {
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;

    const connectCloud = async () => {
      try {
        const meta = await ensureMessWorkspaceInitialized(initialLocalStateRef.current);
        if (cancelled) return;
        ownerIdRef.current = meta.ownerId || DEFAULT_OWNER_ID;
        cloudReadyRef.current = true;

        unsubscribe = subscribeToMessData(!isBorderUrlMode, ownerIdRef.current, {
          onState: (cloudState, latestOwnerId) => {
            if (cancelled) return;
            if (latestOwnerId) ownerIdRef.current = latestOwnerId;
            setState(cloudState);
          },
          onError: (err) => {
            if (cancelled) return;
            setFatalCloudError(err);
          },
        });
      } catch (err) {
        if (!cancelled) {
          setFatalCloudError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    };

    void connectCloud();

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [isBorderUrlMode]);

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

  const runCloudWrite = useCallback(
    (task: Promise<void>) => {
      task.catch((err) => {
        console.error('Cloud sync write failed:', err);
        showToast('ক্লাউডে সিঙ্ক করতে সমস্যা হয়েছে। ইন্টারনেট সংযোগ পরীক্ষা করুন।', 'error');
      });
    },
    [showToast]
  );

  const unreadCount = useMemo(
    () => state.notifications.filter((n) => !n.read).length,
    [state.notifications]
  );

  const pushNotification = useCallback(
    (notif: Omit<ManagerNotification, 'id' | 'read'>) => {
      const newNotif: ManagerNotification = {
        ...notif,
        id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        read: false,
      };
      setState((prev) => ({
        ...prev,
        notifications: [newNotif, ...prev.notifications].slice(0, 60),
      }));
      if (cloudReadyRef.current) {
        runCloudWrite(
          pushNotificationToCloud({
            ownerId: ownerIdRef.current,
            submittedByUid: DEFAULT_ACTOR_ID,
            notification: newNotif,
          })
        );
      }
    },
    [runCloudWrite]
  );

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

  // Tab 1 & Border Portal: Smart Overwrite Meal & Optional Deposit Handler
  const handleSaveMealAndDeposit = useCallback(
    (payload: {
      date: string;
      memberId: string;
      morning: number | null;
      noon: number | null;
      night: number | null;
      depositAmount: number | null;
      depositNote?: string;
      forceUpdateLog?: boolean;
      isExistingEdit?: boolean;
    }) => {
      const member = state.members.find((m) => m.id === payload.memberId);
      if (!member) return { saved: false, shouldOfferEmail: false };

      const existingDay = state.activeMonth.mealsByDate[payload.date] || {};
      const existingEntry: DailyMealEntry | undefined = existingDay[payload.memberId];

      const hasMealSubmission =
        payload.morning !== null ||
        payload.noon !== null ||
        payload.night !== null ||
        Boolean(payload.isExistingEdit && existingEntry);
      const hasDeposit = payload.depositAmount !== null && payload.depositAmount > 0;

      if (!hasMealSubmission && !hasDeposit) {
        return { saved: false, shouldOfferEmail: false };
      }

      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nowDhakaTime = getDhakaTimeString();

      const normPositive = (v: number | null | undefined): number | null =>
        v !== null && v !== undefined && !Number.isNaN(v) && v > 0 ? v : null;

      const prevMorning = normPositive(existingEntry?.morning);
      const prevNoon = normPositive(existingEntry?.noon);
      const prevNight = normPositive(existingEntry?.night);

      // Normalize 0 -> null so 0 meals are stored as null ('-' in DB and reports).
      // When editing a pre-filled existing entry, clearing a slot or choosing 0 clears it to null.
      const resolveSlot = (submitted: number | null, prevVal: number | null): number | null => {
        if (submitted !== null) return submitted > 0 ? submitted : null;
        if (payload.isExistingEdit) return null;
        return prevVal;
      };

      const nextMorning = resolveSlot(payload.morning, prevMorning);
      const nextNoon = resolveSlot(payload.noon, prevNoon);
      const nextNight = resolveSlot(payload.night, prevNight);

      // Detect exact changes against existing saved values (ignoring unchanged pre-filled slots)
      const modifiedChanges: MealChangeItem[] = [];
      const newlyAddedChanges: MealChangeItem[] = [];

      const checkSlot = (
        slot: 'morning' | 'noon' | 'night',
        slotLabel: string,
        nextVal: number | null,
        prevVal: number | null,
        wasTouched: boolean
      ) => {
        if (!wasTouched) return;
        if (prevVal === nextVal) return;
        const item: MealChangeItem = { slot, slotLabel, from: prevVal, to: nextVal };
        if (prevVal === null) {
          newlyAddedChanges.push(item);
        } else {
          modifiedChanges.push(item);
        }
      };

      checkSlot(
        'morning',
        'সকাল',
        nextMorning,
        prevMorning,
        payload.morning !== null || Boolean(payload.isExistingEdit)
      );
      checkSlot(
        'noon',
        'দুপুর',
        nextNoon,
        prevNoon,
        payload.noon !== null || Boolean(payload.isExistingEdit)
      );
      checkSlot(
        'night',
        'রাত',
        nextNight,
        prevNight,
        payload.night !== null || Boolean(payload.isExistingEdit)
      );

      const effectiveChanges = [...modifiedChanges, ...newlyAddedChanges];
      const hasEffectiveMealChange = effectiveChanges.length > 0;

      const lateCheck = hasEffectiveMealChange
        ? checkIsLateEntry(
            payload.date,
            state.settings.cutoffTimes,
            state.settings.morningDeadline,
            {
              morning: effectiveChanges.some((c) => c.slot === 'morning'),
              noon: effectiveChanges.some((c) => c.slot === 'noon'),
              night: effectiveChanges.some((c) => c.slot === 'night'),
            }
          )
        : { isLate: false };

      let createdUpdateLog: MealUpdateLog | undefined;
      if (
        hasMealSubmission &&
        hasEffectiveMealChange &&
        (modifiedChanges.length > 0 || lateCheck.isLate || payload.forceUpdateLog)
      ) {
        const logType: MealUpdateLog['type'] =
          (modifiedChanges.length > 0 || payload.forceUpdateLog) && lateCheck.isLate
            ? 'late_update'
            : lateCheck.isLate
            ? 'late'
            : 'update';

        createdUpdateLog = {
          id: `log_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
          date: payload.date,
          memberId: member.id,
          memberName: member.name,
          type: logType,
          changes: modifiedChanges.length > 0 ? modifiedChanges : effectiveChanges,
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

      const depositId = hasDeposit ? `dep_${nowMs}_${Math.random().toString(36).slice(2, 6)}` : '';
      const notifId = createdUpdateLog
        ? `notif_${nowMs}_${Math.random().toString(36).slice(2, 6)}`
        : '';
      const nextIsLate = lateCheck.isLate || existingEntry?.isLate || false;

      // Keep activeMonth.monthKey aligned if no entries exist in the old monthKey
      const submittedMonthKey = /^\d{4}-\d{2}-\d{2}$/.test(payload.date)
        ? payload.date.slice(0, 7)
        : state.activeMonth.monthKey;
      const hasEntriesInCurrentMonth =
        Object.entries(state.activeMonth.mealsByDate).some(
          ([d, dayMap]) =>
            d.startsWith(state.activeMonth.monthKey) &&
            dayMap &&
            Object.values(dayMap).some(
              (e) => e.morning !== null || e.noon !== null || e.night !== null
            )
        ) ||
        state.activeMonth.bazaarEntries.some((b) =>
          b.date.startsWith(state.activeMonth.monthKey)
        );
      const nextMonthKey =
        submittedMonthKey !== state.activeMonth.monthKey && !hasEntriesInCurrentMonth
          ? submittedMonthKey
          : state.activeMonth.monthKey;

      setState((prev) => {
        const nextMealsByDate = { ...prev.activeMonth.mealsByDate };
        if (hasMealSubmission) {
          const prevDay = { ...(nextMealsByDate[payload.date] || {}) };
          if (nextMorning === null && nextNoon === null && nextNight === null) {
            delete prevDay[payload.memberId];
            if (Object.keys(prevDay).length === 0) {
              delete nextMealsByDate[payload.date];
            } else {
              nextMealsByDate[payload.date] = prevDay;
            }
          } else {
            nextMealsByDate[payload.date] = {
              ...prevDay,
              [payload.memberId]: {
                memberId: payload.memberId,
                morning: nextMorning,
                noon: nextNoon,
                night: nextNight,
                updatedAt: nowIso,
                isLate: nextIsLate,
              },
            };
          }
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
                id: depositId,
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
            id: notifId,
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

      // Persist to Firestore in real time
      runCloudWrite(
        (async () => {
          if (nextMonthKey !== state.activeMonth.monthKey) {
            await updateActiveMonthKeyInCloud(nextMonthKey);
          }
          await saveMealAndDepositToCloud({
            ownerId: ownerIdRef.current,
            submittedByUid: DEFAULT_ACTOR_ID,
            monthKey: nextMonthKey,
            date: payload.date,
            memberId: payload.memberId,
            morning: nextMorning,
            noon: nextNoon,
            night: nextNight,
            isLate: nextIsLate,
            hasMealSubmission,
            deposit: hasDeposit
              ? {
                  id: depositId,
                  amount: payload.depositAmount!,
                  note: payload.depositNote || 'দৈনিক জমা',
                }
              : undefined,
            updateLog: createdUpdateLog,
            notification: createdUpdateLog
              ? {
                  id: notifId,
                  title: lateCheck.isLate ? '⏰ লেট মিল এন্ট্রি / আপডেট' : '🔄 মিল আপডেট হয়েছে',
                  message: formatUpdateLogSentence(createdUpdateLog),
                  date: payload.date,
                  time: nowDhakaTime,
                  type: lateCheck.isLate ? 'late_entry' : 'meal_update',
                  shouldOfferEmail,
                  relatedDate: payload.date,
                }
              : undefined,
          });
        })()
      );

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
    [
      state.members,
      state.activeMonth.monthKey,
      state.activeMonth.mealsByDate,
      state.activeMonth.bazaarEntries,
      state.settings,
      showToast,
      runCloudWrite,
    ]
  );

  // Tab 2 & Border Portal: Bazaar, Expense Heads & Deposits Handlers
  const handleAddBazaar = useCallback(
    (entry: {
      date: string;
      memberId: string;
      description: string;
      amount: number;
      addToDeposit: boolean;
    }) => {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nowDhakaTime = getDhakaTimeString();
      const bazaarId = `baz_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      const linkedDepositId = entry.addToDeposit
        ? `dep_baz_${nowMs}_${Math.random().toString(36).slice(2, 6)}`
        : undefined;
      const memberName =
        state.members.find((m) => m.id === entry.memberId)?.name || 'সদস্য';

      const entryMonthKey = /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
        ? entry.date.slice(0, 7)
        : state.activeMonth.monthKey;
      const hasEntriesInCurrentMonth =
        Object.entries(state.activeMonth.mealsByDate).some(
          ([d, dayMap]) =>
            d.startsWith(state.activeMonth.monthKey) &&
            dayMap &&
            Object.values(dayMap).some(
              (e) => e.morning !== null || e.noon !== null || e.night !== null
            )
        ) ||
        state.activeMonth.bazaarEntries.some((b) =>
          b.date.startsWith(state.activeMonth.monthKey)
        );
      const nextMonthKey =
        entryMonthKey !== state.activeMonth.monthKey && !hasEntriesInCurrentMonth
          ? entryMonthKey
          : state.activeMonth.monthKey;

      setState((prev) => ({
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
            id: `notif_${nowMs}`,
            title: '🛒 নতুন বাজার এন্ট্রি',
            message: `${memberName} — ${entry.description} (৳${entry.amount})`,
            date: entry.date,
            time: nowDhakaTime,
            type: 'bazaar' as const,
            read: false,
          },
          ...prev.notifications,
        ].slice(0, 60),
      }));

      runCloudWrite(
        (async () => {
          if (nextMonthKey !== state.activeMonth.monthKey) {
            await updateActiveMonthKeyInCloud(nextMonthKey);
          }
          await addBazaarToCloud({
            ownerId: ownerIdRef.current,
            submittedByUid: DEFAULT_ACTOR_ID,
            monthKey: nextMonthKey,
            bazaarId,
            date: entry.date,
            memberId: entry.memberId,
            memberName,
            description: entry.description,
            amount: entry.amount,
            linkedDepositId,
            dhakaTime: nowDhakaTime,
          });
        })()
      );

      showToast('✅ বাজার এন্ট্রি সফলভাবে যুক্ত হয়েছে!', 'success');
    },
    [
      state.members,
      state.activeMonth.monthKey,
      state.activeMonth.mealsByDate,
      state.activeMonth.bazaarEntries,
      showToast,
      runCloudWrite,
    ]
  );

  const handleDeleteBazaar = useCallback(
    (id: string) => {
      const target = state.activeMonth.bazaarEntries.find((b) => b.id === id);
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          bazaarEntries: prev.activeMonth.bazaarEntries.filter((b) => b.id !== id),
          deposits: target?.linkedDepositId
            ? prev.activeMonth.deposits.filter((d) => d.id !== target.linkedDepositId)
            : prev.activeMonth.deposits,
        },
      }));
      runCloudWrite(deleteBazaarFromCloud(id, target?.linkedDepositId));
      showToast('বাজার এন্ট্রি মুছে ফেলা হয়েছে।', 'info');
    },
    [state.activeMonth.bazaarEntries, showToast, runCloudWrite]
  );

  const syncExpenseHeadOrder = useCallback(
    (monthKey: string, head: ExpenseHead, order: number) => {
      runCloudWrite(
        upsertExpenseHeadToCloud({
          ownerId: ownerIdRef.current,
          monthKey,
          head,
          order,
        })
      );
    },
    [runCloudWrite]
  );

  const handleUpdateExpenseHeadAmount = useCallback(
    (headId: string, amount: number) => {
      const idx = state.activeMonth.expenseHeads.findIndex((h) => h.id === headId);
      const current = idx >= 0 ? state.activeMonth.expenseHeads[idx] : undefined;
      if (!current) return;
      const updated: ExpenseHead = { ...current, amount };

      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.map((h) =>
            h.id === headId ? updated : h
          ),
        },
      }));
      syncExpenseHeadOrder(state.activeMonth.monthKey, updated, idx + 1);
    },
    [state.activeMonth.monthKey, state.activeMonth.expenseHeads, syncExpenseHeadOrder]
  );

  const handleAddExpenseHead = useCallback(
    (name: string, amount: number, splitMode: 'equal' | 'meal_eaters' | 'custom' = 'equal') => {
      const newHead: ExpenseHead = {
        id: `exp_${Date.now()}`,
        name,
        amount,
        isDefault: false,
        splitMode,
        excludedMemberIds: [],
        includedMemberIds: [],
        customMemberAmounts: {},
      };
      const nextOrder = state.activeMonth.expenseHeads.length + 1;

      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: [...prev.activeMonth.expenseHeads, newHead],
        },
      }));
      syncExpenseHeadOrder(state.activeMonth.monthKey, newHead, nextOrder);
      showToast(`✅ নতুন খরচের খাত "${name}" যুক্ত হয়েছে!`, 'success');
    },
    [state.activeMonth.monthKey, state.activeMonth.expenseHeads.length, syncExpenseHeadOrder, showToast]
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
      runCloudWrite(deleteExpenseHeadFromCloud(state.activeMonth.monthKey, headId));
      showToast('খরচের খাত মুছে ফেলা হয়েছে।', 'info');
    },
    [state.activeMonth.monthKey, showToast, runCloudWrite]
  );

  const handleToggleExpenseMember = useCallback(
    (headId: string, memberId: string, currentlyParticipating?: boolean) => {
      const idx = state.activeMonth.expenseHeads.findIndex((h) => h.id === headId);
      const h = idx >= 0 ? state.activeMonth.expenseHeads[idx] : undefined;
      if (!h) return;

      const prevExcluded = h.excludedMemberIds || [];
      const prevIncluded = h.includedMemberIds || [];
      let updated: ExpenseHead;

      if (currentlyParticipating === true) {
        updated = {
          ...h,
          excludedMemberIds: prevExcluded.includes(memberId)
            ? prevExcluded
            : [...prevExcluded, memberId],
          includedMemberIds: prevIncluded.filter((id) => id !== memberId),
        };
      } else if (currentlyParticipating === false) {
        updated = {
          ...h,
          excludedMemberIds: prevExcluded.filter((id) => id !== memberId),
          includedMemberIds: prevIncluded.includes(memberId)
            ? prevIncluded
            : [...prevIncluded, memberId],
        };
      } else {
        const exists = prevExcluded.includes(memberId);
        updated = {
          ...h,
          excludedMemberIds: exists
            ? prevExcluded.filter((id) => id !== memberId)
            : [...prevExcluded, memberId],
        };
      }

      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.map((item) =>
            item.id === headId ? updated : item
          ),
        },
      }));
      syncExpenseHeadOrder(state.activeMonth.monthKey, updated, idx + 1);
    },
    [state.activeMonth.monthKey, state.activeMonth.expenseHeads, syncExpenseHeadOrder]
  );

  const handleToggleExpenseSplitMode = useCallback(
    (headId: string, nextMode?: 'equal' | 'meal_eaters' | 'custom') => {
      const idx = state.activeMonth.expenseHeads.findIndex((h) => h.id === headId);
      const h = idx >= 0 ? state.activeMonth.expenseHeads[idx] : undefined;
      if (!h) return;

      const resolved =
        nextMode ??
        (h.splitMode === 'meal_eaters'
          ? 'equal'
          : h.splitMode === 'equal'
          ? 'custom'
          : 'meal_eaters');
      const updated: ExpenseHead = { ...h, splitMode: resolved };

      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.map((item) =>
            item.id === headId ? updated : item
          ),
        },
      }));
      syncExpenseHeadOrder(state.activeMonth.monthKey, updated, idx + 1);
    },
    [state.activeMonth.monthKey, state.activeMonth.expenseHeads, syncExpenseHeadOrder]
  );

  const handleSetExpenseCustomAmount = useCallback(
    (headId: string, memberId: string, amount: number | null) => {
      const idx = state.activeMonth.expenseHeads.findIndex((h) => h.id === headId);
      const h = idx >= 0 ? state.activeMonth.expenseHeads[idx] : undefined;
      if (!h) return;

      const nextCustom = { ...(h.customMemberAmounts || {}) };
      if (amount === null) {
        delete nextCustom[memberId];
      } else {
        nextCustom[memberId] = amount;
      }
      const updated: ExpenseHead = { ...h, customMemberAmounts: nextCustom };

      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.map((item) =>
            item.id === headId ? updated : item
          ),
        },
      }));
      syncExpenseHeadOrder(state.activeMonth.monthKey, updated, idx + 1);
    },
    [state.activeMonth.monthKey, state.activeMonth.expenseHeads, syncExpenseHeadOrder]
  );

  const handleAddDeposit = useCallback(
    (entry: { date: string; memberId: string; amount: number; note?: string }) => {
      const nowMs = Date.now();
      const depositId = `dep_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          deposits: [
            ...prev.activeMonth.deposits,
            {
              id: depositId,
              date: entry.date,
              memberId: entry.memberId,
              amount: entry.amount,
              note: entry.note,
              source: 'manual',
              createdAt: new Date(nowMs).toISOString(),
            },
          ],
        },
      }));
      runCloudWrite(
        addDepositToCloud({
          ownerId: ownerIdRef.current,
          submittedByUid: DEFAULT_ACTOR_ID,
          monthKey: state.activeMonth.monthKey,
          depositId,
          date: entry.date,
          memberId: entry.memberId,
          amount: entry.amount,
          note: entry.note,
        })
      );
      showToast('✅ টাকা জমা সফলভাবে যুক্ত হয়েছে!', 'success');
    },
    [state.activeMonth.monthKey, showToast, runCloudWrite]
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
      runCloudWrite(deleteDepositFromCloud(id));
      showToast('জমা এন্ট্রি মুছে ফেলা হয়েছে।', 'info');
    },
    [showToast, runCloudWrite]
  );

  // Recurring Monthly Default Expense Head Templates (Settings Control)
  const handleAddExpenseTemplate = useCallback(
    (name: string, splitMode: 'equal' | 'meal_eaters' | 'custom') => {
      const maxOrder = state.expenseTemplates.reduce((max, t) => Math.max(max, t.order), 0);
      const newTpl: DefaultExpenseTemplate = {
        id: `tpl_${Date.now()}`,
        name,
        enabled: true,
        isDefault: true,
        splitMode,
        excludedMemberIds: [],
        order: maxOrder + 1,
      };
      const newHead: ExpenseHead = {
        id: newTpl.id,
        name: newTpl.name,
        amount: 0,
        isDefault: true,
        splitMode: newTpl.splitMode,
        excludedMemberIds: [],
        includedMemberIds: [],
        customMemberAmounts: {},
      };

      setState((prev) => ({
        ...prev,
        expenseTemplates: [...prev.expenseTemplates, newTpl],
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: [...prev.activeMonth.expenseHeads, newHead],
        },
      }));

      runCloudWrite(
        Promise.all([
          upsertExpenseTemplateToCloud({ ownerId: ownerIdRef.current, template: newTpl }),
          upsertExpenseHeadToCloud({
            ownerId: ownerIdRef.current,
            monthKey: state.activeMonth.monthKey,
            head: newHead,
            order: state.activeMonth.expenseHeads.length + 1,
          }),
        ]).then(() => undefined)
      );
      showToast(`✅ "${name}" প্রতি মাসের ডিফল্ট খাতে যুক্ত হয়েছে!`, 'success');
    },
    [
      state.expenseTemplates,
      state.activeMonth.monthKey,
      state.activeMonth.expenseHeads.length,
      showToast,
      runCloudWrite,
    ]
  );

  const handleToggleExpenseTemplate = useCallback(
    (id: string) => {
      const target = state.expenseTemplates.find((t) => t.id === id);
      if (!target) return;
      const updatedTpl: DefaultExpenseTemplate = { ...target, enabled: !target.enabled };
      const mk = state.activeMonth.monthKey;
      const existingHead = state.activeMonth.expenseHeads.find((h) => h.id === id);

      const addedHead: ExpenseHead | null =
        updatedTpl.enabled && !existingHead
          ? {
              id: updatedTpl.id,
              name: updatedTpl.name,
              amount: 0,
              isDefault: updatedTpl.isDefault,
              splitMode: updatedTpl.splitMode,
              excludedMemberIds: [...(updatedTpl.excludedMemberIds || [])],
              includedMemberIds: [],
              customMemberAmounts: {},
            }
          : null;

      setState((prev) => ({
        ...prev,
        expenseTemplates: prev.expenseTemplates.map((t) =>
          t.id === id ? updatedTpl : t
        ),
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: updatedTpl.enabled
            ? addedHead
              ? [...prev.activeMonth.expenseHeads, addedHead]
              : prev.activeMonth.expenseHeads
            : prev.activeMonth.expenseHeads.filter((h) => h.id !== id),
        },
      }));

      runCloudWrite(
        (async () => {
          await upsertExpenseTemplateToCloud({
            ownerId: ownerIdRef.current,
            template: updatedTpl,
          });
          if (updatedTpl.enabled && addedHead) {
            await upsertExpenseHeadToCloud({
              ownerId: ownerIdRef.current,
              monthKey: mk,
              head: addedHead,
              order: updatedTpl.order,
            });
          } else if (!updatedTpl.enabled) {
            await deleteExpenseHeadFromCloud(mk, id);
          }
        })()
      );

      showToast(
        updatedTpl.enabled
          ? `✅ "${updatedTpl.name}" চালু করা হয়েছে।`
          : `"${updatedTpl.name}" মাসিক শিট থেকে বন্ধ করা হয়েছে।`,
        'info'
      );
    },
    [
      state.expenseTemplates,
      state.activeMonth.monthKey,
      state.activeMonth.expenseHeads,
      showToast,
      runCloudWrite,
    ]
  );

  const handleUpdateExpenseTemplate = useCallback(
    (id: string, name: string, splitMode: 'equal' | 'meal_eaters' | 'custom') => {
      const target = state.expenseTemplates.find((t) => t.id === id);
      if (!target) return;
      const updatedTpl: DefaultExpenseTemplate = { ...target, name, splitMode };
      const headIdx = state.activeMonth.expenseHeads.findIndex((h) => h.id === id);
      const updatedHead: ExpenseHead | null =
        headIdx >= 0
          ? { ...state.activeMonth.expenseHeads[headIdx], name, splitMode }
          : null;

      setState((prev) => ({
        ...prev,
        expenseTemplates: prev.expenseTemplates.map((t) =>
          t.id === id ? updatedTpl : t
        ),
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: updatedHead
            ? prev.activeMonth.expenseHeads.map((h) =>
                h.id === id ? updatedHead : h
              )
            : prev.activeMonth.expenseHeads,
        },
      }));

      runCloudWrite(
        (async () => {
          await upsertExpenseTemplateToCloud({
            ownerId: ownerIdRef.current,
            template: updatedTpl,
          });
          if (updatedHead) {
            await upsertExpenseHeadToCloud({
              ownerId: ownerIdRef.current,
              monthKey: state.activeMonth.monthKey,
              head: updatedHead,
              order: headIdx + 1,
            });
          }
        })()
      );
      showToast('✅ খরচের খাত আপডেট হয়েছে!', 'success');
    },
    [
      state.expenseTemplates,
      state.activeMonth.monthKey,
      state.activeMonth.expenseHeads,
      showToast,
      runCloudWrite,
    ]
  );

  const handleDeleteExpenseTemplate = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        expenseTemplates: prev.expenseTemplates.filter((t) => t.id !== id),
        activeMonth: {
          ...prev.activeMonth,
          expenseHeads: prev.activeMonth.expenseHeads.filter((h) => h.id !== id),
        },
      }));
      runCloudWrite(
        Promise.all([
          deleteExpenseTemplateFromCloud(id),
          deleteExpenseHeadFromCloud(state.activeMonth.monthKey, id),
        ]).then(() => undefined)
      );
      showToast('ডিফল্ট খরচের খাত ডিলিট করা হয়েছে।', 'info');
    },
    [state.activeMonth.monthKey, showToast, runCloudWrite]
  );

  // Settings & Member Management Handlers
  const handleUpdateSettings = useCallback(
    (next: AppSettings) => {
      setState((prev) => ({ ...prev, settings: next }));
      runCloudWrite(
        saveWorkspaceSettingsToCloud({
          ownerId: ownerIdRef.current,
          activeMonthKey: state.activeMonth.monthKey,
          settings: next,
        })
      );
      showToast('✅ সেটিংস সফলভাবে সংরক্ষিত হয়েছে!', 'success');
    },
    [state.activeMonth.monthKey, showToast, runCloudWrite]
  );

  const handleAddMember = useCallback(
    (name: string, phone?: string) => {
      const maxOrder = state.members.reduce((max, m) => Math.max(max, m.order), 0);
      const newMember: Member = {
        id: `m_${Date.now()}`,
        name,
        phone: phone || '',
        enabled: true,
        order: maxOrder + 1,
      };
      setState((prev) => ({
        ...prev,
        members: [...prev.members, newMember],
      }));
      runCloudWrite(
        upsertMemberToCloud({ ownerId: ownerIdRef.current, member: newMember })
      );
      showToast(`✅ নতুন বর্ডার "${name}" যুক্ত হয়েছে!`, 'success');
    },
    [state.members, showToast, runCloudWrite]
  );

  const handleUpdateMember = useCallback(
    (id: string, name: string, phone?: string) => {
      const existing = state.members.find((m) => m.id === id);
      if (!existing) return;
      const updated: Member = { ...existing, name, phone: phone || '' };
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) => (m.id === id ? updated : m)),
      }));
      runCloudWrite(
        upsertMemberToCloud({ ownerId: ownerIdRef.current, member: updated })
      );
      showToast('✅ মেম্বারের তথ্য আপডেট হয়েছে!', 'success');
    },
    [state.members, showToast, runCloudWrite]
  );

  const handleToggleMemberEnabled = useCallback(
    (id: string) => {
      const existing = state.members.find((m) => m.id === id);
      if (!existing) return;
      const updated: Member = { ...existing, enabled: !existing.enabled };
      setState((prev) => ({
        ...prev,
        members: prev.members.map((m) => (m.id === id ? updated : m)),
      }));
      runCloudWrite(
        upsertMemberToCloud({ ownerId: ownerIdRef.current, member: updated })
      );
      showToast('বর্ডারের স্ট্যাটাস পরিবর্তন করা হয়েছে।', 'info');
    },
    [state.members, showToast, runCloudWrite]
  );

  const handleSetManager = useCallback(
    (id: string) => {
      const updatedMembers = state.members.map((m) => ({
        ...m,
        isManager: m.id === id,
      }));
      setState((prev) => ({
        ...prev,
        members: updatedMembers,
      }));
      runCloudWrite(
        setManagerMemberInCloud({
          ownerId: ownerIdRef.current,
          members: updatedMembers,
          managerId: id,
        })
      );
      showToast('👑 নতুন মেস ম্যানেজার নির্ধারণ করা হয়েছে!', 'success');
    },
    [state.members, showToast, runCloudWrite]
  );

  const handleDeleteMember = useCallback(
    (id: string) => {
      setState((prev) => ({
        ...prev,
        members: prev.members.filter((m) => m.id !== id),
      }));
      runCloudWrite(deleteMemberFromCloud(id));
      showToast('মেম্বার তালিকা থেকে মুছে ফেলা হয়েছে।', 'info');
    },
    [showToast, runCloudWrite]
  );

  const handleResetAndArchiveMonth = useCallback(
    (nextMonthKey: string) => {
      const oldMonthKey = state.activeMonth.monthKey;
      const isSameMonthReset = oldMonthKey === nextMonthKey;
      const nextExpenseHeads = createExpenseHeadsFromTemplates(state.expenseTemplates);

      const archiveId =
        isSameMonthReset || Boolean(state.archives[oldMonthKey])
          ? `${oldMonthKey}__reset_${Date.now()}`
          : oldMonthKey;

      const archiveEntry: MonthlyArchive = {
        ...state.activeMonth,
        archivedAt: new Date().toISOString(),
        backupType: isSameMonthReset ? 'current_reset' : 'month_close',
        membersSnapshot: state.members.map((m) => ({ ...m })),
      };

      setState((prev) => {
        const freshMonth = {
          ...createEmptyMonthData(nextMonthKey, prev.expenseTemplates),
          expenseHeads: nextExpenseHeads,
        };

        return {
          ...prev,
          archives: {
            ...prev.archives,
            [archiveId]: archiveEntry,
          },
          activeMonth: freshMonth,
        };
      });

      runCloudWrite(
        archiveAndResetMonthInCloud({
          ownerId: ownerIdRef.current,
          archivedByUid: DEFAULT_ACTOR_ID,
          oldMonthKey,
          nextMonthKey,
          archiveId,
          archiveSnapshot: archiveEntry,
          settings: state.settings,
          expenseTemplates: state.expenseTemplates,
        })
      );

      // Keep Meal Entry selectedDate aligned with the newly chosen month
      const todayDhaka = getDhakaDateString();
      if (nextMonthKey === getDhakaMonthKey()) {
        setSelectedDate(todayDhaka);
      } else if (/^\d{4}-\d{2}$/.test(nextMonthKey)) {
        setSelectedDate(`${nextMonthKey}-01`);
      }

      showToast(
        isSameMonthReset
          ? `🔄 ${formatBengaliMonth(nextMonthKey)} এর ব্যাকআপ আর্কাইভ ভল্টে সংরক্ষণ করে রিসেট করা হয়েছে!`
          : `🔄 ${formatBengaliMonth(oldMonthKey)} আর্কাইভ ভল্টে ব্যাকআপ হয়েছে এবং ${formatBengaliMonth(
              nextMonthKey
            )} শুরু হয়েছে!`,
        'success'
      );
    },
    [
      state.activeMonth,
      state.archives,
      state.members,
      state.expenseTemplates,
      state.settings,
      showToast,
      runCloudWrite,
    ]
  );

  const handleSaveCurrentMonthBackup = useCallback(() => {
    const monthKey = state.activeMonth.monthKey;
    const archiveId = `${monthKey}__backup_${Date.now()}`;
    const archiveEntry: MonthlyArchive = {
      ...state.activeMonth,
      mealsByDate: Object.fromEntries(
        Object.entries(state.activeMonth.mealsByDate).map(([d, row]) => [
          d,
          Object.fromEntries(
            Object.entries(row).map(([mid, entry]) => [mid, { ...entry }])
          ),
        ])
      ),
      updateLogsByDate: Object.fromEntries(
        Object.entries(state.activeMonth.updateLogsByDate).map(([d, logs]) => [
          d,
          logs.map((l) => ({ ...l, changes: l.changes.map((c) => ({ ...c })) })),
        ])
      ),
      bazaarEntries: state.activeMonth.bazaarEntries.map((b) => ({ ...b })),
      expenseHeads: state.activeMonth.expenseHeads.map((h) => ({
        ...h,
        excludedMemberIds: [...(h.excludedMemberIds || [])],
        includedMemberIds: h.includedMemberIds ? [...h.includedMemberIds] : undefined,
        customMemberAmounts: h.customMemberAmounts
          ? { ...h.customMemberAmounts }
          : undefined,
      })),
      deposits: state.activeMonth.deposits.map((dep) => ({ ...dep })),
      archivedAt: new Date().toISOString(),
      backupType: 'manual_backup',
      membersSnapshot: state.members.map((m) => ({ ...m })),
    };

    setState((prev) => ({
      ...prev,
      archives: {
        ...prev.archives,
        [archiveId]: archiveEntry,
      },
    }));

    runCloudWrite(
      saveCurrentMonthBackupToCloud({
        ownerId: ownerIdRef.current,
        archivedByUid: DEFAULT_ACTOR_ID,
        monthKey,
        archiveId,
        archiveSnapshot: archiveEntry,
      })
    );

    showToast(
      `💾 ${formatBengaliMonth(monthKey)} এর বর্তমান ডেটা ব্যাকআপ ভল্টে সংরক্ষিত হয়েছে!`,
      'success'
    );
  }, [state.activeMonth, state.members, showToast, runCloudWrite]);

  const handleDeleteArchive = useCallback(
    (archiveKey: string) => {
      const targetMonthKey = state.archives[archiveKey]?.monthKey || archiveKey.slice(0, 7);
      setState((prev) => {
        const nextArchives = { ...prev.archives };
        delete nextArchives[archiveKey];
        return {
          ...prev,
          archives: nextArchives,
        };
      });
      runCloudWrite(deleteArchiveFromCloud(archiveKey));
      showToast(
        `🗑️ ${formatBengaliMonth(targetMonthKey)} এর ব্যাকআপ স্থায়ীভাবে ডিলিট করা হয়েছে।`,
        'info'
      );
    },
    [state.archives, showToast, runCloudWrite]
  );

  const handleDeleteDayMeals = useCallback(
    (dateStr: string) => {
      if (!dateStr) return;
      const monthKey = state.activeMonth.monthKey;
      setState((prev) => {
        const nextMealsByDate = { ...prev.activeMonth.mealsByDate };
        delete nextMealsByDate[dateStr];
        const nextLogsByDate = { ...prev.activeMonth.updateLogsByDate };
        delete nextLogsByDate[dateStr];
        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            mealsByDate: nextMealsByDate,
            updateLogsByDate: nextLogsByDate,
          },
        };
      });
      runCloudWrite(deleteDayMealsFromCloud({ monthKey, date: dateStr }));
      showToast(`🗑️ ${formatBengaliDate(dateStr)} তারিখের রো ডিলিট করা হয়েছে।`, 'info');
    },
    [state.activeMonth.monthKey, showToast, runCloudWrite]
  );

  const handleEditCellMeals = useCallback(
    (payload: {
      date: string;
      memberId: string;
      morning: number | null;
      noon: number | null;
      night: number | null;
    }) => {
      const member = state.members.find((m) => m.id === payload.memberId);
      if (!member || !payload.date) return;

      const normPositive = (v: number | null | undefined): number | null =>
        v !== null && v !== undefined && !Number.isNaN(v) && v > 0
          ? Math.round(v * 100) / 100
          : null;

      const nextMorning = normPositive(payload.morning);
      const nextNoon = normPositive(payload.noon);
      const nextNight = normPositive(payload.night);
      const isAllEmpty = nextMorning === null && nextNoon === null && nextNight === null;
      const nowIso = new Date().toISOString();
      const monthKey = state.activeMonth.monthKey;
      const existingEntry = state.activeMonth.mealsByDate[payload.date]?.[payload.memberId];

      setState((prev) => {
        const nextMealsByDate = { ...prev.activeMonth.mealsByDate };
        const prevDay = { ...(nextMealsByDate[payload.date] || {}) };
        if (isAllEmpty) {
          delete prevDay[payload.memberId];
          if (Object.keys(prevDay).length === 0) {
            delete nextMealsByDate[payload.date];
          } else {
            nextMealsByDate[payload.date] = prevDay;
          }
        } else {
          nextMealsByDate[payload.date] = {
            ...prevDay,
            [payload.memberId]: {
              memberId: payload.memberId,
              morning: nextMorning,
              noon: nextNoon,
              night: nextNight,
              updatedAt: nowIso,
              isLate: existingEntry?.isLate || false,
            },
          };
        }
        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            mealsByDate: nextMealsByDate,
          },
        };
      });

      if (isAllEmpty) {
        runCloudWrite(
          deleteMemberMealFromCloud({
            monthKey,
            date: payload.date,
            memberId: payload.memberId,
          })
        );
        showToast(`🗑️ ${member.name} (${formatBengaliDate(payload.date)}) এর মিল মুছে ফেলা হয়েছে।`, 'info');
      } else {
        runCloudWrite(
          saveMealAndDepositToCloud({
            ownerId: ownerIdRef.current,
            submittedByUid: DEFAULT_ACTOR_ID,
            monthKey,
            date: payload.date,
            memberId: payload.memberId,
            morning: nextMorning,
            noon: nextNoon,
            night: nextNight,
            isLate: existingEntry?.isLate || false,
            hasMealSubmission: true,
          })
        );
        showToast(`✅ ${member.name} (${formatBengaliDate(payload.date)}) এর মিল আপডেট হয়েছে!`, 'success');
      }
    },
    [state.members, state.activeMonth.monthKey, state.activeMonth.mealsByDate, showToast, runCloudWrite]
  );

  const handleImportFullState = useCallback(
    (imported: AppState) => {
      const normalized: AppState = {
        ...imported,
        expenseTemplates:
          Array.isArray(imported.expenseTemplates) && imported.expenseTemplates.length > 0
            ? imported.expenseTemplates
            : state.expenseTemplates,
      };
      setState(normalized);
      runCloudWrite(
        (async () => {
          await saveWorkspaceSettingsToCloud({
            ownerId: ownerIdRef.current,
            activeMonthKey: normalized.activeMonth.monthKey,
            settings: normalized.settings,
          });
          await migrateStateToCloud(normalized, ownerIdRef.current, DEFAULT_ACTOR_ID);
        })()
      );
      showToast('✅ ব্যাকআপ ডাটা সফলভাবে রিস্টোর হয়েছে!', 'success');
    },
    [state.expenseTemplates, showToast, runCloudWrite]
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
          updateLogsByDate={state.activeMonth.updateLogsByDate}
          bazaarEntries={state.activeMonth.bazaarEntries}
          settings={state.settings}
          isPreviewFromManager={!isBorderUrlMode && isBorderPreview}
          onExitPreview={() => setIsBorderPreview(false)}
          onToast={showToast}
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

          {/* Zone 2: 4 Clean Single-Line Nav Links */}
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
            settings={state.settings}
            onAddBazaar={handleAddBazaar}
            onDeleteBazaar={handleDeleteBazaar}
            onAddDeposit={handleAddDeposit}
            onDeleteDeposit={handleDeleteDeposit}
            onToast={showToast}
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
            onDeleteDayMeals={handleDeleteDayMeals}
            onEditCellMeals={handleEditCellMeals}
            onSaveCurrentMonthBackup={handleSaveCurrentMonthBackup}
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
            expenseTemplates={state.expenseTemplates}
            onUpdateSettings={handleUpdateSettings}
            onAddExpenseTemplate={handleAddExpenseTemplate}
            onToggleExpenseTemplate={handleToggleExpenseTemplate}
            onUpdateExpenseTemplate={handleUpdateExpenseTemplate}
            onDeleteExpenseTemplate={handleDeleteExpenseTemplate}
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
                <span className="text-xs font-semibold leading-none whitespace-nowrap">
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
        onMarkAllRead={() => {
          const unreadIds = state.notifications.filter((n) => !n.read).map((n) => n.id);
          setState((prev) => ({
            ...prev,
            notifications: prev.notifications.map((n) => ({ ...n, read: true })),
          }));
          if (unreadIds.length > 0) {
            runCloudWrite(markAllNotificationsReadInCloud(unreadIds));
          }
        }}
        onClearAll={() => {
          const allIds = state.notifications.map((n) => n.id);
          setState((prev) => ({
            ...prev,
            notifications: [],
          }));
          if (allIds.length > 0) {
            runCloudWrite(clearAllNotificationsInCloud(allIds));
          }
        }}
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
