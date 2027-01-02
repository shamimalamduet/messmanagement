import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  BellRing,
  ClipboardEdit,
  Coins,
  Home,
  LayoutDashboard,
  Loader2,
  Lock,
  LogIn,
  Scale,
  Settings,
  ShieldCheck,
  ShoppingBasket,
  X,
} from 'lucide-react';
import { BazaarExpensesTab } from './components/BazaarExpensesTab';
import { BorderPortalView } from './components/BorderPortalView';
import { DashboardTab } from './components/DashboardTab';
import { DuesCarryForwardTab } from './components/DuesCarryForwardTab';
import { EstablishmentFundTab } from './components/EstablishmentFundTab';
import { HouseRentTab } from './components/HouseRentTab';
import { MealEntryTab } from './components/MealEntryTab';
import { MonthlySummaryTab } from './components/MonthlySummaryTab';
import { NotificationDrawer } from './components/NotificationDrawer';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { SettingsTab } from './components/SettingsTab';
import {
  createEmptyMonthData,
  createExpenseHeadsFromTemplates,
  loadAppState,
  saveAppState,
} from './data/initialState';
import { auth, BOOTSTRAPPED_ADMIN_EMAIL, googleProvider } from './firebase';
import {
  addBazaarToCloud,
  addDepositToCloud,
  addFundTransactionToCloud,
  addHouseRentPaymentToCloud,
  addMealLeaveToCloud,
  approveBazaarInCloud,
  approveDepositInCloud,
  archiveAndResetMonthInCloud,
  clearAllNotificationsInCloud,
  collectMonthlyEstablishmentBatchToCloud,
  collectMonthlyHouseRentBatchToCloud,
  copyMealsBatchToCloud,
  DEFAULT_ACTOR_ID,
  DEFAULT_OWNER_ID,
  deleteArchiveFromCloud,
  deleteBazaarFromCloud,
  deleteDayMealsFromCloud,
  deleteDepositFromCloud,
  deleteExpenseHeadFromCloud,
  deleteExpenseTemplateFromCloud,
  deleteFundTransactionFromCloud,
  deleteHouseRentPaymentFromCloud,
  deleteMealLeaveFromCloud,
  deleteMemberFromCloud,
  deleteMemberMealFromCloud,
  deletePortalPushFromCloud,
  ensureMessWorkspaceInitialized,
  markAllNotificationsReadInCloud,
  migrateStateToCloud,
  pushNotificationToCloud,
  restoreArchiveToActiveMonthInCloud,
  saveCurrentMonthBackupToCloud,
  saveMealAndDepositToCloud,
  saveMonthMetaToCloud,
  saveWorkspaceSettingsToCloud,
  sendPortalPushToCloud,
  setManagerMemberInCloud,
  subscribeToMessData,
  updateActiveMonthKeyInCloud,
  updateBazaarInCloud,
  updateDepositInCloud,
  updateFundTransactionInCloud,
  updateHouseRentPaymentInCloud,
  updatePortalPushInCloud,
  upsertExpenseHeadToCloud,
  upsertExpenseTemplateToCloud,
  upsertMemberToCloud,
} from './services/firestoreSync';
import {
  ActiveTab,
  AppSettings,
  AppState,
  BazaarRosterConfig,
  DailyMealEntry,
  DefaultExpenseTemplate,
  ExpenseHead,
  FundTransaction,
  FundTransactionType,
  HouseRentPayment,
  ManagerNotification,
  MealChangeItem,
  MealLeave,
  MealUpdateLog,
  Member,
  MonthlyArchive,
  PortalPushNotification,
} from './types';
import {
  calculateMonthlySummary,
  getMemberAdvanceBalances,
  round2,
} from './utils/calculations';
import {
  checkIsLateEntry,
  formatBengaliDate,
  formatBengaliMonth,
  formatTime12Bn,
  getDhakaDateString,
  getDhakaMonthKey,
  getDhakaTimeString,
  shiftDateString,
  toBnDigits,
} from './utils/dateAndFormat';
import {
  ensureNotificationAudioUnlocked,
  formatUpdateLogSentence,
  playReminderChime,
  showNativeAppNotification,
} from './utils/exports';
import { getActiveLeaveForMember } from './utils/rosterAndMedia';
import { sendBackendWebPush, subscribeToRealWebPush } from './utils/webPushClient';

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
  { id: 'dashboard', desktopLabel: 'ড্যাশবোর্ড', mobileLabel: 'হোম', icon: LayoutDashboard },
  { id: 'entry', desktopLabel: 'মিল', mobileLabel: 'মিল', icon: ClipboardEdit },
  { id: 'bazaar', desktopLabel: 'বাজার ও জমা', mobileLabel: 'বাজার', icon: ShoppingBasket },
  { id: 'summary', desktopLabel: 'সামারি', mobileLabel: 'সামারি', icon: BarChart3 },
  { id: 'balances', desktopLabel: 'দেনা-পাওনা', mobileLabel: 'জের', icon: Scale },
  { id: 'rent', desktopLabel: 'বাসা ভাড়া', mobileLabel: 'ভাড়া', icon: Home },
  { id: 'fund', desktopLabel: 'সংস্থাপন', mobileLabel: 'ফান্ড', icon: Coins },
  { id: 'settings', desktopLabel: 'সেটিংস', mobileLabel: 'সেটিং', icon: Settings },
];

const MANAGER_SCHED_FIRED_PREFIX = 'messkhata_manager_sched_fired_';

function parseManagerHHMMToMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

function checkIsBorderUrl(): boolean {
  if (typeof window === 'undefined') return false;
  if (
    typeof document !== 'undefined' &&
    document.documentElement?.dataset?.portalMode === 'border'
  ) {
    return true;
  }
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
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [scrollToReportToken, setScrollToReportToken] = useState<number>(0);
  const [selectedDate, setSelectedDate] = useState<string>(() => getDhakaDateString());
  const [notifOpen, setNotifOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [alarmBanner, setAlarmBanner] = useState<AlarmBannerState | null>(null);
  const [isBorderUrlMode, setIsBorderUrlMode] = useState<boolean>(() => checkIsBorderUrl());
  const [isBorderPreview, setIsBorderPreview] = useState<boolean>(false);
  const [fatalCloudError, setFatalCloudError] = useState<Error | null>(null);
  const [authUser, setAuthUser] = useState<User | null>(() => auth.currentUser);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [showManagerLoginModal, setShowManagerLoginModal] = useState<boolean>(false);

  const ownerIdRef = useRef<string>(DEFAULT_OWNER_ID);
  const cloudReadyRef = useRef<boolean>(false);
  const hasCloudSnapshotRef = useRef<boolean>(false);
  const migratedEstRef = useRef<boolean>(false);
  const resetInFlightRef = useRef<string | null>(null);
  const initialLocalStateRef = useRef<AppState>(state);
  const firedRemindersRef = useRef<Set<string>>(new Set());
  const toastTimeoutRef = useRef<number | null>(null);

  const isAuthenticatedAdmin = Boolean(
    authUser?.emailVerified &&
      authUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );
  const isManagerLocked = Boolean(state.settings.managerLockEnabled) && !isAuthenticatedAdmin;

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => setAuthUser(u));
    return () => unsub();
  }, []);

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

  useEffect(() => {
    const unlock = () => ensureNotificationAudioUnlocked();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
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

        if (
          !isBorderUrlMode &&
          typeof Notification !== 'undefined' &&
          Notification.permission === 'granted'
        ) {
          void subscribeToRealWebPush('manager', ownerIdRef.current, undefined, false);
        }

        unsubscribe = subscribeToMessData(!isBorderUrlMode, ownerIdRef.current, {
          onState: (cloudState, latestOwnerId) => {
            if (cancelled) return;
            if (latestOwnerId) ownerIdRef.current = latestOwnerId;
            hasCloudSnapshotRef.current = true;
            // Ignore stale intermediate snapshots while a month reset/archive commit is still in flight
            if (resetInFlightRef.current && cloudState.activeMonth.monthKey !== resetInFlightRef.current) {
              return;
            }
            if (resetInFlightRef.current && cloudState.activeMonth.monthKey === resetInFlightRef.current) {
              resetInFlightRef.current = null;
            }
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

  // One-time cloud migration: ensure 'সংস্থাপন ফান্ড' row exists inside activeMonth's মোট খরচের হিসাব
  useEffect(() => {
    if (
      !cloudReadyRef.current ||
      !hasCloudSnapshotRef.current ||
      migratedEstRef.current ||
      isBorderUrlMode ||
      isManagerLocked
    ) {
      return;
    }
    const migrationKey = `messkhata_migrated_est_v2_${state.activeMonth.monthKey}`;
    try {
      if (localStorage.getItem(migrationKey) === '1') {
        migratedEstRef.current = true;
        return;
      }
    } catch {
      // ignore storage errors
    }

    const existingTpl = state.expenseTemplates.find(
      (t) => t.id === 'exp_establishment' || t.name.includes('সংস্থাপন')
    );
    const hasEstHead = state.activeMonth.expenseHeads.some(
      (h) => h.id === 'exp_establishment' || h.name.includes('সংস্থাপন')
    );
    if (hasEstHead) {
      migratedEstRef.current = true;
      try {
        localStorage.setItem(migrationKey, '1');
      } catch {
        // ignore storage errors
      }
      return;
    }

    migratedEstRef.current = true;
    try {
      localStorage.setItem(migrationKey, '1');
    } catch {
      // ignore storage errors
    }

    const feePerMember = state.settings.establishmentMonthlyFee ?? 100;
    const excluded = existingTpl ? [...(existingTpl.excludedMemberIds || [])] : [];
    const splitMode = existingTpl?.splitMode || 'equal';
    const eligibleMembers = state.members.filter(
      (m) => m.enabled && !excluded.includes(m.id)
    );
    const estAmount =
      splitMode !== 'custom' && feePerMember > 0
        ? round2(feePerMember * eligibleMembers.length)
        : 0;
    const maxTplOrder = state.expenseTemplates.reduce((max, t) => Math.max(max, t.order), 0);

    const newTpl: DefaultExpenseTemplate = existingTpl || {
      id: 'exp_establishment',
      name: 'সংস্থাপন ফান্ড',
      enabled: true,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: [],
      order: maxTplOrder + 1,
    };
    const newHead: ExpenseHead = {
      id: newTpl.id,
      name: newTpl.name || 'সংস্থাপন ফান্ড',
      amount: estAmount,
      isDefault: true,
      splitMode,
      excludedMemberIds: excluded,
      includedMemberIds: [],
      customMemberAmounts: {},
    };

    setState((prev) => ({
      ...prev,
      expenseTemplates: prev.expenseTemplates.some(
        (t) => t.id === newTpl.id || t.name.includes('সংস্থাপন')
      )
        ? prev.expenseTemplates
        : [...prev.expenseTemplates, newTpl],
      activeMonth: {
        ...prev.activeMonth,
        expenseHeads: prev.activeMonth.expenseHeads.some(
          (h) => h.id === newHead.id || h.name.includes('সংস্থাপন')
        )
          ? prev.activeMonth.expenseHeads
          : [...prev.activeMonth.expenseHeads, newHead],
      },
    }));

    const mk = state.activeMonth.monthKey;
    const order = state.activeMonth.expenseHeads.length + 1;
    void Promise.all([
      existingTpl
        ? Promise.resolve()
        : upsertExpenseTemplateToCloud({ ownerId: ownerIdRef.current, template: newTpl }),
      upsertExpenseHeadToCloud({
        ownerId: ownerIdRef.current,
        monthKey: mk,
        head: newHead,
        order,
      }),
    ]).catch((err) => {
      console.error('Establishment head migration failed:', err);
    });
  }, [
    state.expenseTemplates,
    state.activeMonth.expenseHeads,
    state.activeMonth.monthKey,
    state.members,
    state.settings.establishmentMonthlyFee,
    isBorderUrlMode,
    isManagerLocked,
  ]);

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

  const handleSignInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await signInWithPopup(auth, googleProvider);
      const email = res.user.email || '';
      if (
        res.user.emailVerified &&
        email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
      ) {
        setShowManagerLoginModal(false);
        showToast(`✅ ম্যানেজার হিসেবে সাইন ইন সম্পন্ন (${email})!`, 'success');
      } else {
        showToast(
          `সাইন ইন হয়েছে (${email}), তবে ম্যানেজার আনলকের জন্য ${BOOTSTRAPPED_ADMIN_EMAIL} প্রয়োজন।`,
          'info'
        );
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        showToast('Google সাইন ইন করা যায়নি। পপআপ অনুমতি পরীক্ষা করুন।', 'error');
      }
    } finally {
      setAuthLoading(false);
    }
  }, [showToast]);

  const handleSignOut = useCallback(async () => {
    try {
      await signOut(auth);
      showToast('সাইন আউট সম্পন্ন হয়েছে।', 'info');
    } catch {
      showToast('সাইন আউট করতে সমস্যা হয়েছে।', 'error');
    }
  }, [showToast]);

  const guardManagerAction = useCallback((): boolean => {
    if (!isManagerLocked) return true;
    setShowManagerLoginModal(true);
    showToast('🔒 এই কাজের জন্য ম্যানেজার Google লগইন প্রয়োজন।', 'info');
    return false;
  }, [isManagerLocked, showToast]);

  // Firestore rules block meal writes when borderPortalEnabled is false unless signed in as the admin manager.
  // Checking up front prevents optimistic local updates followed by a permission-denied cloud sync error.
  const guardMealWrite = useCallback(
    (fromPortal = false): boolean => {
      if (state.settings.borderPortalEnabled !== false) return true;
      if (!fromPortal && isAuthenticatedAdmin) return true;
      if (fromPortal) {
        showToast('🔒 বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — নতুন করে মিল দেওয়া যাবে না।', 'error');
        return false;
      }
      setShowManagerLoginModal(true);
      showToast(
        '🔒 পোর্টাল বন্ধ আছে — মিল পরিবর্তন করতে ম্যানেজার Google অ্যাকাউন্টে লগইন করুন অথবা আগে পোর্টাল চালু করুন।',
        'info'
      );
      return false;
    },
    [state.settings.borderPortalEnabled, isAuthenticatedAdmin, showToast]
  );

  // Firestore rules block bazaar and deposit writes when borderPortalEnabled is false unless signed in as the admin manager.
  const guardBazaarDepositWrite = useCallback(
    (fromPortal = false): boolean => {
      if (state.settings.borderPortalEnabled !== false) return true;
      if (!fromPortal && isAuthenticatedAdmin) return true;
      if (fromPortal) {
        showToast('🔒 বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — বাজার বা জমা এন্ট্রি পরিবর্তন করা যাবে না।', 'error');
        return false;
      }
      setShowManagerLoginModal(true);
      showToast(
        '🔒 পোর্টাল বন্ধ আছে — বাজার বা জমা এন্ট্রি পরিবর্তন করতে ম্যানেজার Google অ্যাকাউন্টে লগইন করুন অথবা আগে পোর্টাল চালু করুন।',
        'info'
      );
      return false;
    },
    [state.settings.borderPortalEnabled, isAuthenticatedAdmin, showToast]
  );

  // Helper to delta-sync gas cylinder entries into the monthly fixed expense head (`exp_gas`)
  const applyGasExpenseDelta = useCallback(
    (
      heads: ExpenseHead[],
      delta: number
    ): { nextHeads: ExpenseHead[]; changedHead: ExpenseHead | null; order: number } => {
      const roundedDelta = Math.round(delta * 100) / 100;
      if (Math.abs(roundedDelta) < 0.001) {
        return { nextHeads: heads, changedHead: null, order: 0 };
      }
      let idx = heads.findIndex((h) => h.id === 'exp_gas');
      if (idx < 0) {
        idx = heads.findIndex((h) => h.name.includes('গ্যাস'));
      }
      if (idx >= 0) {
        const current = heads[idx];
        const nextAmount = Math.max(
          0,
          Math.round(((current.amount || 0) + roundedDelta) * 100) / 100
        );
        const updated: ExpenseHead = { ...current, amount: nextAmount };
        const nextHeads = heads.map((h, i) => (i === idx ? updated : h));
        return { nextHeads, changedHead: updated, order: idx + 1 };
      }
      if (roundedDelta > 0) {
        const created: ExpenseHead = {
          id: 'exp_gas',
          name: 'গ্যাস সিলিন্ডার',
          amount: roundedDelta,
          isDefault: true,
          splitMode: 'equal',
          excludedMemberIds: [],
          includedMemberIds: [],
          customMemberAmounts: {},
        };
        return {
          nextHeads: [...heads, created],
          changedHead: created,
          order: heads.length + 1,
        };
      }
      return { nextHeads: heads, changedHead: null, order: 0 };
    },
    []
  );

  // Live monthly calculation for Border Portal advance balance display
  const activeAdvanceCashAvailable = useMemo(() => {
    if (!isBorderUrlMode && !isBorderPreview) return undefined;
    return calculateMonthlySummary(state.activeMonth, state.members).cashInHandBeforeFixed;
  }, [isBorderUrlMode, isBorderPreview, state.activeMonth, state.members]);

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
      void showNativeAppNotification({
        title,
        body: message,
        tag: `messkhata_manager_${timeStr}`,
        isPortal: false,
        silent: !state.settings.reminderSound,
      });
    },
    [pushNotification, state.settings.reminderSound]
  );

  // Automatic Reminder & Scheduled Report Scheduler for Manager App (Asia/Dhaka time)
  useEffect(() => {
    if (isBorderUrlMode || isBorderPreview || !state.settings.reminderEnabled) return;

    const wasFiredToday = (storageKey: string): boolean => {
      if (firedRemindersRef.current.has(storageKey)) return true;
      try {
        return window.localStorage.getItem(storageKey) === '1';
      } catch {
        return false;
      }
    };

    const markFiredToday = (storageKey: string) => {
      firedRemindersRef.current.add(storageKey);
      try {
        window.localStorage.setItem(storageKey, '1');
      } catch {
        // Ignore storage errors
      }
    };

    const checkSchedule = () => {
      const today = getDhakaDateString();
      const nowHHMM = getDhakaTimeString();
      const nowMins = parseManagerHHMMToMinutes(nowHHMM);
      if (nowMins === null) return;

      const customTitle =
        state.settings.reminderTitle?.trim() || '⏰ ম্যানেজার মিল রিমাইন্ডার';
      const customMessage =
        state.settings.reminderMessage?.trim() ||
        `সকাল ${formatTime12Bn(state.settings.morningDeadline)} এর মধ্যে আজকের মিল এন্ট্রি নিশ্চিত করুন।`;

      for (const rTime of state.settings.reminderTimes) {
        const schedMins = parseManagerHHMMToMinutes(rTime);
        if (schedMins === null) continue;
        const diff = nowMins - schedMins;
        if (diff < 0 || diff > 30) continue;

        const key = `${MANAGER_SCHED_FIRED_PREFIX}rem_${today}_${rTime}`;
        if (!wasFiredToday(key)) {
          markFiredToday(key);
          fireReminderAlarm(
            `${customTitle} (${formatTime12Bn(rTime)})`,
            customMessage,
            nowHHMM
          );
          break;
        }
      }

      for (const sTime of state.settings.scheduledReportTimes) {
        const schedMins = parseManagerHHMMToMinutes(sTime);
        if (schedMins === null) continue;
        const diff = nowMins - schedMins;
        if (diff < 0 || diff > 30) continue;

        const key = `${MANAGER_SCHED_FIRED_PREFIX}rep_${today}_${sTime}`;
        if (!wasFiredToday(key)) {
          markFiredToday(key);
          fireReminderAlarm(
            '📊 দৈনিক রিপোর্ট শেয়ারের সময়',
            `এখন ${formatTime12Bn(sTime)} — দৈনিক মিল রিপোর্ট PNG আকারে WhatsApp ও ইমেইলে শেয়ার করুন।`,
            nowHHMM
          );
          break;
        }
      }
    };

    checkSchedule();
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkSchedule();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', checkSchedule);
    const interval = window.setInterval(checkSchedule, 15000);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', checkSchedule);
      window.clearInterval(interval);
    };
  }, [
    isBorderUrlMode,
    isBorderPreview,
    state.settings.reminderEnabled,
    state.settings.reminderTimes,
    state.settings.reminderTitle,
    state.settings.reminderMessage,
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
      requireDepositApproval?: boolean;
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

      if (hasMealSubmission && !guardMealWrite(Boolean(payload.requireDepositApproval))) {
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

        const depositApprovalStatus: 'pending' | 'approved' =
          payload.requireDepositApproval ? 'pending' : 'approved';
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
                approvalStatus: depositApprovalStatus,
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
        } else if (hasDeposit && payload.requireDepositApproval) {
          nextNotifications.unshift({
            id: `notif_dep_${nowMs}`,
            title: '💰 নতুন নগদ জমা (এপ্রুভালের অপেক্ষায়)',
            message: `${member.name} — ৳${toBnDigits(payload.depositAmount!)} (${payload.depositNote || 'দৈনিক জমা'})`,
            date: payload.date,
            time: nowDhakaTime,
            type: 'bazaar',
            read: false,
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

      const pendingDepNotification =
        !createdUpdateLog && hasDeposit && payload.requireDepositApproval
          ? {
              id: `notif_dep_${nowMs}`,
              title: '💰 নতুন নগদ জমা (এপ্রুভালের অপেক্ষায়)',
              message: `${member.name} — ৳${toBnDigits(payload.depositAmount!)} (${payload.depositNote || 'দৈনিক জমা'})`,
              date: payload.date,
              time: nowDhakaTime,
              type: 'bazaar' as const,
              shouldOfferEmail: false,
              relatedDate: payload.date,
            }
          : undefined;

      // Persist to Firestore in real time
      runCloudWrite(
        (async () => {
          if (nextMonthKey !== state.activeMonth.monthKey) {
            await updateActiveMonthKeyInCloud(nextMonthKey);
          }
          await saveMealAndDepositToCloud({
            ownerId: ownerIdRef.current,
            submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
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
                  approvalStatus: payload.requireDepositApproval ? 'pending' : 'approved',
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
              : pendingDepNotification,
          });
        })()
      );

      if (createdUpdateLog) {
        void sendBackendWebPush({
          target: 'manager',
          title: lateCheck.isLate
            ? `⏰ লেট মিল এন্ট্রি — ${state.settings.messName}`
            : `🔄 মিল আপডেট — ${state.settings.messName}`,
          message: formatUpdateLogSentence(createdUpdateLog),
          silent: !state.settings.reminderSound,
          tag: `messkhata_mgr_meal_${payload.date}_${member.id}`,
          url: '/',
        });
      }
      if (hasDeposit && payload.requireDepositApproval) {
        void sendBackendWebPush({
          target: 'manager',
          title: `💰 নতুন জমা (এপ্রুভাল বাকি) — ${state.settings.messName}`,
          message: `${member.name} — ৳${toBnDigits(payload.depositAmount!)}`,
          silent: !state.settings.reminderSound,
          tag: `messkhata_mgr_dep_${depositId}`,
          url: '/',
        });
      }

      if (hasMealSubmission && hasDeposit) {
        showToast(
          payload.requireDepositApproval
            ? '✅ মিল সেভ হয়েছে; নগদ জমা ম্যানেজারের এপ্রুভালের জন্য পাঠানো হয়েছে!'
            : '✅ মিল এবং টাকা জমা সফলভাবে সেভ হয়েছে!',
          'success'
        );
      } else if (hasDeposit) {
        showToast(
          payload.requireDepositApproval
            ? '⏳ টাকা জমা ম্যানেজারের এপ্রুভালের জন্য পাঠানো হয়েছে!'
            : '✅ আজকের টাকা জমা সফলভাবে সেভ হয়েছে!',
          'success'
        );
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
      authUser?.uid,
      guardMealWrite,
      showToast,
      runCloudWrite,
    ]
  );

  // Tab 2 & Border Portal: Bazaar, Gas Cylinder, Expense Heads & Deposits Handlers
  const handleAddBazaar = useCallback(
    (entry: {
      date: string;
      memberId: string;
      category?: 'bazaar' | 'gas';
      description: string;
      amount: number;
      addToDeposit: boolean;
      advanceAmount?: number;
      cashAmount?: number;
      receiptImage?: string;
      requiresApproval?: boolean;
    }) => {
      if (!guardBazaarDepositWrite(Boolean(entry.requiresApproval))) return;
      const approvalStatus: 'pending' | 'approved' = entry.requiresApproval
        ? 'pending'
        : 'approved';
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const nowDhakaTime = getDhakaTimeString();
      const category: 'bazaar' | 'gas' = entry.category === 'gas' ? 'gas' : 'bazaar';
      const isGas = category === 'gas';
      const cleanDesc = isGas ? 'গ্যাস সিলিন্ডার' : entry.description.trim() || 'দৈনিক বাজার';
      const totalAmt = round2(entry.amount);

      let advAmt = 0;
      let cashAmt = totalAmt;
      if (!entry.addToDeposit) {
        if (
          typeof entry.advanceAmount === 'number' &&
          typeof entry.cashAmount === 'number' &&
          !Number.isNaN(entry.advanceAmount) &&
          !Number.isNaN(entry.cashAmount)
        ) {
          advAmt = round2(Math.min(totalAmt, Math.max(0, entry.advanceAmount)));
          cashAmt = round2(Math.max(0, totalAmt - advAmt));
        } else {
          const balances = getMemberAdvanceBalances(
            state.activeMonth.bazaarEntries,
            state.activeMonth.deposits
          );
          const memberAvail = Math.max(0, balances[entry.memberId]?.available ?? 0);
          advAmt = round2(Math.min(totalAmt, memberAvail));
          cashAmt = round2(Math.max(0, totalAmt - advAmt));
        }
      }
      const isSplit = advAmt > 0 && cashAmt > 0;
      const depNote = isSplit
        ? `${isGas ? 'গ্যাস সিলিন্ডার' : `বাজার বাবদ (${cleanDesc})`} · নগদ অংশ (এ্যাডভান্স ৳${toBnDigits(advAmt)} + নগদ ৳${toBnDigits(cashAmt)})`
        : isGas
          ? 'গ্যাস সিলিন্ডার বাবদ'
          : `বাজার বাবদ (${cleanDesc})`;

      const bazaarId = `baz_${nowMs}_${Math.random().toString(36).slice(2, 6)}`;
      const linkedDepositId =
        cashAmt > 0 ? `dep_baz_${nowMs}_${Math.random().toString(36).slice(2, 6)}` : undefined;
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

      const gasSync =
        isGas && approvalStatus === 'approved'
          ? applyGasExpenseDelta(state.activeMonth.expenseHeads, totalAmt)
          : { nextHeads: state.activeMonth.expenseHeads, changedHead: null, order: 0 };

      setState((prev) => {
        const innerGas =
          isGas && approvalStatus === 'approved'
            ? applyGasExpenseDelta(prev.activeMonth.expenseHeads, totalAmt)
            : { nextHeads: prev.activeMonth.expenseHeads };
        const pendingSuffix = approvalStatus === 'pending' ? ' (এপ্রুভালের অপেক্ষায়)' : '';
        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            monthKey: nextMonthKey,
            expenseHeads: innerGas.nextHeads,
            bazaarEntries: [
              ...prev.activeMonth.bazaarEntries,
              {
                id: bazaarId,
                date: entry.date,
                memberId: entry.memberId,
                category,
                description: cleanDesc,
                amount: totalAmt,
                advanceAmount: advAmt,
                cashAmount: cashAmt,
                linkedDepositId,
                receiptImage: entry.receiptImage,
                approvalStatus,
                createdAt: nowIso,
              },
            ],
            deposits:
              linkedDepositId && cashAmt > 0
                ? [
                    ...prev.activeMonth.deposits,
                    {
                      id: linkedDepositId,
                      date: entry.date,
                      memberId: entry.memberId,
                      amount: cashAmt,
                      note: depNote,
                      source: 'bazaar',
                      approvalStatus,
                      createdAt: nowIso,
                    },
                  ]
                : prev.activeMonth.deposits,
          },
          notifications: [
            {
              id: `notif_${nowMs}`,
              title: isGas
                ? `🔥 নতুন গ্যাস সিলিন্ডার এন্ট্রি${pendingSuffix}`
                : `🛒 নতুন বাজার এন্ট্রি${pendingSuffix}`,
              message: isSplit
                ? `${memberName} — ${cleanDesc} (মোট ৳${toBnDigits(totalAmt)}: এ্যাডভান্স ৳${toBnDigits(advAmt)} + নগদ ৳${toBnDigits(cashAmt)})${pendingSuffix}`
                : `${memberName} — ${cleanDesc} (৳${toBnDigits(totalAmt)})${pendingSuffix}`,
              date: entry.date,
              time: nowDhakaTime,
              type: 'bazaar' as const,
              read: false,
            },
            ...prev.notifications,
          ].slice(0, 60),
        };
      });

      runCloudWrite(
        (async () => {
          if (nextMonthKey !== state.activeMonth.monthKey) {
            await updateActiveMonthKeyInCloud(nextMonthKey);
          }
          await addBazaarToCloud({
            ownerId: ownerIdRef.current,
            submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
            monthKey: nextMonthKey,
            bazaarId,
            date: entry.date,
            memberId: entry.memberId,
            memberName,
            category,
            description: cleanDesc,
            amount: totalAmt,
            advanceAmount: advAmt,
            cashAmount: cashAmt,
            linkedDepositId,
            linkedDepositAmount: cashAmt > 0 ? cashAmt : undefined,
            linkedDepositNote: depNote,
            receiptImage: entry.receiptImage,
            approvalStatus,
            dhakaTime: nowDhakaTime,
          });
          if (gasSync.changedHead) {
            await upsertExpenseHeadToCloud({
              ownerId: ownerIdRef.current,
              monthKey: nextMonthKey,
              head: gasSync.changedHead,
              order: gasSync.order,
            });
          }
        })()
      );

      if (approvalStatus === 'pending') {
        void sendBackendWebPush({
          target: 'manager',
          title: isGas
            ? `🔥 নতুন গ্যাস এন্ট্রি (এপ্রুভাল বাকি) — ${state.settings.messName}`
            : `🛒 নতুন বাজার এন্ট্রি (এপ্রুভাল বাকি) — ${state.settings.messName}`,
          message: `${memberName} — ${cleanDesc} (৳${toBnDigits(totalAmt)})`,
          silent: !state.settings.reminderSound,
          tag: `messkhata_mgr_baz_${bazaarId}`,
          url: '/',
        });
      }

      showToast(
        approvalStatus === 'pending'
          ? `⏳ ${isGas ? 'গ্যাস সিলিন্ডার' : 'বাজার'} এন্ট্রি (৳${toBnDigits(totalAmt)}) ম্যানেজারের এপ্রুভালের জন্য পাঠানো হয়েছে!`
          : isSplit
            ? `✅ মোট ৳${toBnDigits(totalAmt)} সংরক্ষিত — এ্যাডভান্স ৳${toBnDigits(advAmt)} + নগদ ৳${toBnDigits(cashAmt)} (জমায় যুক্ত)!`
            : isGas
              ? '🔥 গ্যাস সিলিন্ডার যুক্ত ও মাসিক খরচের হিসাবে আপডেট হয়েছে!'
              : cashAmt > 0
                ? '✅ বাজার এন্ট্রি (নগদ · জমায় যুক্ত) সংরক্ষিত হয়েছে!'
                : `✅ বাজার এন্ট্রি (এ্যাডভান্স থেকে ৳${toBnDigits(advAmt)}) সংরক্ষিত হয়েছে!`,
        'success'
      );
    },
    [
      guardBazaarDepositWrite,
      state.members,
      state.activeMonth.monthKey,
      state.activeMonth.mealsByDate,
      state.activeMonth.bazaarEntries,
      state.activeMonth.deposits,
      state.activeMonth.expenseHeads,
      authUser?.uid,
      applyGasExpenseDelta,
      showToast,
      runCloudWrite,
    ]
  );

  const handleUpdateBazaar = useCallback(
    (entry: {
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
    }) => {
      const existing = state.activeMonth.bazaarEntries.find((b) => b.id === entry.id);
      if (!existing) return;
      const isPending = existing.approvalStatus === 'pending';
      if (!guardBazaarDepositWrite(isPending && isBorderUrlMode)) return;
      if (!isPending && !guardManagerAction()) return;

      const prevIsGas = existing.category === 'gas';
      const nextIsGas = entry.category === 'gas';
      const cleanDesc = nextIsGas ? 'গ্যাস সিলিন্ডার' : entry.description.trim() || 'দৈনিক বাজার';
      const totalAmt = round2(entry.amount);
      const gasDelta = isPending
        ? 0
        : (nextIsGas ? totalAmt : 0) - (prevIsGas ? existing.amount : 0);

      let advAmt = 0;
      let cashAmt = totalAmt;
      if (!entry.addToDeposit) {
        if (
          typeof entry.advanceAmount === 'number' &&
          typeof entry.cashAmount === 'number' &&
          !Number.isNaN(entry.advanceAmount) &&
          !Number.isNaN(entry.cashAmount)
        ) {
          advAmt = round2(Math.min(totalAmt, Math.max(0, entry.advanceAmount)));
          cashAmt = round2(Math.max(0, totalAmt - advAmt));
        } else {
          const balances = getMemberAdvanceBalances(
            state.activeMonth.bazaarEntries,
            state.activeMonth.deposits,
            entry.id
          );
          const memberAvail = Math.max(0, balances[entry.memberId]?.available ?? 0);
          advAmt = round2(Math.min(totalAmt, memberAvail));
          cashAmt = round2(Math.max(0, totalAmt - advAmt));
        }
      }
      const isSplit = advAmt > 0 && cashAmt > 0;
      const prevDepId = existing.linkedDepositId || undefined;
      const nextDepId =
        cashAmt > 0
          ? prevDepId || `dep_baz_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
          : undefined;
      const depNote = isSplit
        ? `${nextIsGas ? 'গ্যাস সিলিন্ডার' : `বাজার বাবদ (${cleanDesc})`} · নগদ অংশ (এ্যাডভান্স ৳${toBnDigits(advAmt)} + নগদ ৳${toBnDigits(cashAmt)})`
        : nextIsGas
          ? 'গ্যাস সিলিন্ডার বাবদ'
          : `বাজার বাবদ (${cleanDesc})`;
      const nowIso = new Date().toISOString();

      const gasSync = applyGasExpenseDelta(state.activeMonth.expenseHeads, gasDelta);

      setState((prev) => {
        const innerGas = applyGasExpenseDelta(prev.activeMonth.expenseHeads, gasDelta);
        let nextDeposits = [...prev.activeMonth.deposits];
        if (prevDepId && nextDepId && prevDepId === nextDepId) {
          const found = nextDeposits.some((d) => d.id === prevDepId);
          if (found) {
            nextDeposits = nextDeposits.map((d) =>
              d.id === prevDepId
                ? {
                    ...d,
                    date: entry.date,
                    memberId: entry.memberId,
                    amount: cashAmt,
                    note: depNote,
                    source: 'bazaar' as const,
                    ...(isPending ? { approvalStatus: 'pending' as const } : {}),
                  }
                : d
            );
          } else {
            nextDeposits.push({
              id: nextDepId,
              date: entry.date,
              memberId: entry.memberId,
              amount: cashAmt,
              note: depNote,
              source: 'bazaar' as const,
              approvalStatus: isPending ? 'pending' : 'approved',
              createdAt: nowIso,
            });
          }
        } else {
          if (prevDepId) {
            nextDeposits = nextDeposits.filter((d) => d.id !== prevDepId);
          }
          if (nextDepId && cashAmt > 0) {
            nextDeposits.push({
              id: nextDepId,
              date: entry.date,
              memberId: entry.memberId,
              amount: cashAmt,
              note: depNote,
              source: 'bazaar' as const,
              approvalStatus: isPending ? 'pending' : 'approved',
              createdAt: nowIso,
            });
          }
        }

        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            expenseHeads: innerGas.nextHeads,
            bazaarEntries: prev.activeMonth.bazaarEntries.map((b) =>
              b.id === entry.id
                ? {
                    ...b,
                    date: entry.date,
                    memberId: entry.memberId,
                    category: entry.category,
                    description: cleanDesc,
                    amount: totalAmt,
                    advanceAmount: advAmt,
                    cashAmount: cashAmt,
                    linkedDepositId: nextDepId,
                    receiptImage: entry.receiptImage,
                  }
                : b
            ),
            deposits: nextDeposits,
          },
        };
      });

      runCloudWrite(
        (async () => {
          await updateBazaarInCloud({
            ownerId: ownerIdRef.current,
            submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
            monthKey: state.activeMonth.monthKey,
            bazaarId: entry.id,
            date: entry.date,
            memberId: entry.memberId,
            category: entry.category,
            description: cleanDesc,
            amount: totalAmt,
            advanceAmount: advAmt,
            cashAmount: cashAmt,
            prevLinkedDepositId: prevDepId,
            nextLinkedDepositId: nextDepId,
            nextLinkedDepositAmount: cashAmt > 0 ? cashAmt : undefined,
            nextLinkedDepositNote: depNote,
            receiptImage: entry.receiptImage,
            ...(isPending ? { approvalStatus: 'pending' as const } : {}),
          });
          if (gasSync.changedHead) {
            await upsertExpenseHeadToCloud({
              ownerId: ownerIdRef.current,
              monthKey: state.activeMonth.monthKey,
              head: gasSync.changedHead,
              order: gasSync.order,
            });
          }
        })()
      );

      showToast(
        isSplit
          ? `✅ আপডেট হয়েছে — এ্যাডভান্স ৳${toBnDigits(advAmt)} + নগদ ৳${toBnDigits(cashAmt)}!`
          : '✅ এন্ট্রি সফলভাবে আপডেট হয়েছে!',
        'success'
      );
    },
    [
      guardManagerAction,
      guardBazaarDepositWrite,
      isBorderUrlMode,
      state.activeMonth.bazaarEntries,
      state.activeMonth.deposits,
      state.activeMonth.expenseHeads,
      state.activeMonth.monthKey,
      authUser?.uid,
      applyGasExpenseDelta,
      runCloudWrite,
      showToast,
    ]
  );

  const handleSaveBazaarRoster = useCallback(
    (nextRoster: BazaarRosterConfig) => {
      if (!guardManagerAction()) return;
      const nextSettings: AppSettings = {
        ...state.settings,
        bazaarRoster: nextRoster,
      };
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          bazaarRoster: nextRoster,
        },
      }));
      runCloudWrite(
        saveWorkspaceSettingsToCloud({
          ownerId: ownerIdRef.current,
          activeMonthKey: state.activeMonth.monthKey,
          settings: nextSettings,
        })
      );
    },
    [guardManagerAction, state.settings, state.activeMonth.monthKey, runCloudWrite]
  );

  const handleDeleteBazaar = useCallback(
    (id: string) => {
      const target = state.activeMonth.bazaarEntries.find((b) => b.id === id);
      const isPending = target?.approvalStatus === 'pending';
      if (!guardBazaarDepositWrite(isPending && isBorderUrlMode)) return;
      if (!isPending && !guardManagerAction()) return;
      const isGas = target?.category === 'gas';
      const wasApproved = !isPending;
      const gasSync =
        isGas && wasApproved && target
          ? applyGasExpenseDelta(state.activeMonth.expenseHeads, -target.amount)
          : { nextHeads: state.activeMonth.expenseHeads, changedHead: null, order: 0 };

      setState((prev) => {
        const innerGas =
          isGas && wasApproved && target
            ? applyGasExpenseDelta(prev.activeMonth.expenseHeads, -target.amount)
            : { nextHeads: prev.activeMonth.expenseHeads };
        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            expenseHeads: innerGas.nextHeads,
            bazaarEntries: prev.activeMonth.bazaarEntries.filter((b) => b.id !== id),
            deposits: target?.linkedDepositId
              ? prev.activeMonth.deposits.filter((d) => d.id !== target.linkedDepositId)
              : prev.activeMonth.deposits,
          },
        };
      });

      runCloudWrite(
        (async () => {
          await deleteBazaarFromCloud(id, target?.linkedDepositId);
          if (gasSync.changedHead) {
            await upsertExpenseHeadToCloud({
              ownerId: ownerIdRef.current,
              monthKey: state.activeMonth.monthKey,
              head: gasSync.changedHead,
              order: gasSync.order,
            });
          }
        })()
      );
      showToast(
        isGas && wasApproved
          ? '🔥 গ্যাস সিলিন্ডার এন্ট্রি মুছে ফেলা ও মাসিক হিসাব সমন্বয় করা হয়েছে।'
          : isGas
          ? 'পেন্ডিং গ্যাস সিলিন্ডার এন্ট্রি মুছে ফেলা হয়েছে।'
          : 'বাজার এন্ট্রি মুছে ফেলা হয়েছে।',
        'info'
      );
    },
    [
      guardManagerAction,
      guardBazaarDepositWrite,
      isBorderUrlMode,
      state.activeMonth.bazaarEntries,
      state.activeMonth.expenseHeads,
      state.activeMonth.monthKey,
      applyGasExpenseDelta,
      showToast,
      runCloudWrite,
    ]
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

  const handleEnsureEstablishmentHead = useCallback(
    (mode: 'equal' | 'meal_eaters' | 'custom' = 'equal') => {
      const existing = state.activeMonth.expenseHeads.find(
        (h) => h.id === 'exp_establishment' || h.name.includes('সংস্থাপন')
      );
      if (existing) {
        showToast('সংস্থাপন ফান্ড খাতটি আগেই টেবিলে যুক্ত আছে।', 'info');
        return;
      }

      const feePerMember = Math.max(0, Number(state.settings.establishmentMonthlyFee ?? 100) || 100);
      const activeMembersList = state.members.filter((m) => m.enabled);
      const customAmounts: Record<string, number> = {};
      if (mode === 'custom' && feePerMember > 0) {
        activeMembersList.forEach((m) => {
          customAmounts[m.id] = feePerMember;
        });
      }
      const newHead: ExpenseHead = {
        id: 'exp_establishment',
        name: 'সংস্থাপন ফান্ড',
        amount: mode === 'custom' ? 0 : round2(feePerMember * activeMembersList.length),
        isDefault: true,
        splitMode: mode,
        excludedMemberIds: [],
        includedMemberIds: [],
        customMemberAmounts: customAmounts,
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
      showToast(
        mode === 'custom'
          ? '✅ সংস্থাপন ফান্ড (কাস্টম / হাতে লেখার ঘর) মোট খরচের হিসাবে যুক্ত হয়েছে!'
          : '✅ সংস্থাপন ফান্ড (অটো বণ্টন) মোট খরচের হিসাবে যুক্ত হয়েছে!',
        'success'
      );
    },
    [
      state.activeMonth.expenseHeads,
      state.activeMonth.monthKey,
      state.members,
      state.settings.establishmentMonthlyFee,
      syncExpenseHeadOrder,
      showToast,
    ]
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
      if (!guardBazaarDepositWrite(false)) return;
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
    [guardBazaarDepositWrite, state.activeMonth.monthKey, showToast, runCloudWrite]
  );

  const handleUpdateDeposit = useCallback(
    (entry: { id: string; date: string; memberId: string; amount: number; note?: string }) => {
      const existing = state.activeMonth.deposits.find((d) => d.id === entry.id);
      if (!existing) return;
      const isPending = existing.approvalStatus === 'pending';
      if (!guardBazaarDepositWrite(isPending && isBorderUrlMode)) return;
      if (!isPending && !guardManagerAction()) return;

      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          deposits: prev.activeMonth.deposits.map((d) =>
            d.id === entry.id
              ? {
                  ...d,
                  date: entry.date,
                  memberId: entry.memberId,
                  amount: entry.amount,
                  note: entry.note,
                }
              : d
          ),
        },
      }));

      runCloudWrite(
        updateDepositInCloud({
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          depositId: entry.id,
          date: entry.date,
          memberId: entry.memberId,
          amount: entry.amount,
          note: entry.note,
          source: existing.source,
          ...(isPending ? { approvalStatus: 'pending' as const } : {}),
        })
      );
      showToast('✅ জমা এন্ট্রি আপডেট হয়েছে!', 'success');
    },
    [guardManagerAction, guardBazaarDepositWrite, isBorderUrlMode, state.activeMonth.deposits, authUser?.uid, runCloudWrite, showToast]
  );

  const handleApproveBazaar = useCallback(
    (id: string) => {
      if (!guardManagerAction()) return;
      const target = state.activeMonth.bazaarEntries.find((b) => b.id === id);
      if (!target || target.approvalStatus !== 'pending') return;

      const isGas = target.category === 'gas';
      const gasSync = isGas
        ? applyGasExpenseDelta(state.activeMonth.expenseHeads, target.amount)
        : { nextHeads: state.activeMonth.expenseHeads, changedHead: null, order: 0 };

      setState((prev) => {
        const innerGas = isGas
          ? applyGasExpenseDelta(prev.activeMonth.expenseHeads, target.amount)
          : { nextHeads: prev.activeMonth.expenseHeads };
        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            expenseHeads: innerGas.nextHeads,
            bazaarEntries: prev.activeMonth.bazaarEntries.map((b) =>
              b.id === id ? { ...b, approvalStatus: 'approved' as const } : b
            ),
            deposits: target.linkedDepositId
              ? prev.activeMonth.deposits.map((d) =>
                  d.id === target.linkedDepositId
                    ? { ...d, approvalStatus: 'approved' as const }
                    : d
                )
              : prev.activeMonth.deposits,
          },
        };
      });

      runCloudWrite(
        (async () => {
          await approveBazaarInCloud(id, target.linkedDepositId);
          if (gasSync.changedHead) {
            await upsertExpenseHeadToCloud({
              ownerId: ownerIdRef.current,
              monthKey: state.activeMonth.monthKey,
              head: gasSync.changedHead,
              order: gasSync.order,
            });
          }
        })()
      );

      showToast(
        isGas
          ? '✅ গ্যাস সিলিন্ডার এন্ট্রি এপ্রুভ ও মাসিক ফিক্সড বিলে যুক্ত হয়েছে!'
          : '✅ বাজার এন্ট্রি এপ্রুভ ও চূড়ান্ত হিসাবে যুক্ত হয়েছে!',
        'success'
      );
    },
    [
      guardManagerAction,
      state.activeMonth.bazaarEntries,
      state.activeMonth.expenseHeads,
      state.activeMonth.monthKey,
      applyGasExpenseDelta,
      runCloudWrite,
      showToast,
    ]
  );

  const handleApproveDeposit = useCallback(
    (id: string) => {
      if (!guardManagerAction()) return;
      const target = state.activeMonth.deposits.find((d) => d.id === id);
      if (!target || target.approvalStatus !== 'pending') return;

      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          deposits: prev.activeMonth.deposits.map((d) =>
            d.id === id ? { ...d, approvalStatus: 'approved' as const } : d
          ),
        },
      }));

      runCloudWrite(approveDepositInCloud(id));
      showToast('✅ নগদ জমা এপ্রুভ ও চূড়ান্ত হিসাবে যুক্ত হয়েছে!', 'success');
    },
    [guardManagerAction, state.activeMonth.deposits, runCloudWrite, showToast]
  );

  const handleDeleteDeposit = useCallback(
    (id: string) => {
      const target = state.activeMonth.deposits.find((d) => d.id === id);
      const isPending = target?.approvalStatus === 'pending';
      if (!guardBazaarDepositWrite(isPending && isBorderUrlMode)) return;
      if (!isPending && !guardManagerAction()) return;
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
    [guardManagerAction, guardBazaarDepositWrite, isBorderUrlMode, state.activeMonth.deposits, showToast, runCloudWrite]
  );

  // Copy Yesterday's Meals (for all active members skipping existing entries & active leaves)
  const handleCopyYesterdayMeals = useCallback(
    (targetDate: string) => {
      if (!guardMealWrite(false)) return;
      const yesterday = shiftDateString(targetDate, -1);
      const yDay = state.activeMonth.mealsByDate[yesterday] || {};
      const tDay = state.activeMonth.mealsByDate[targetDate] || {};
      const nowIso = new Date().toISOString();
      const toCopy: Array<{
        memberId: string;
        morning: number | null;
        noon: number | null;
        night: number | null;
        isLate: boolean;
      }> = [];
      let skippedLeaves = 0;

      for (const m of state.members) {
        if (!m.enabled) continue;
        const existingTarget = tDay[m.id];
        if (
          existingTarget &&
          ((existingTarget.morning !== null && existingTarget.morning > 0) ||
            (existingTarget.noon !== null && existingTarget.noon > 0) ||
            (existingTarget.night !== null && existingTarget.night > 0))
        ) {
          continue;
        }
        const yEntry = yDay[m.id];
        if (!yEntry) continue;
        const mVal = yEntry.morning !== null && yEntry.morning > 0 ? yEntry.morning : null;
        const nVal = yEntry.noon !== null && yEntry.noon > 0 ? yEntry.noon : null;
        const niVal = yEntry.night !== null && yEntry.night > 0 ? yEntry.night : null;
        if (mVal === null && nVal === null && niVal === null) continue;

        if (getActiveLeaveForMember(state.mealLeaves, m.id, targetDate)) {
          skippedLeaves += 1;
          continue;
        }
        toCopy.push({ memberId: m.id, morning: mVal, noon: nVal, night: niVal, isLate: false });
      }

      if (toCopy.length === 0) {
        showToast(
          skippedLeaves > 0
            ? `কপি করার মতো নতুন মিল নেই (${toBnDigits(skippedLeaves)} জন ছুটিতে আছেন)।`
            : 'কপি করার মতো নতুন কোনো মিল পাওয়া যায়নি।',
          'info'
        );
        return;
      }

      setState((prev) => {
        const nextDay = { ...(prev.activeMonth.mealsByDate[targetDate] || {}) };
        for (const item of toCopy) {
          nextDay[item.memberId] = {
            memberId: item.memberId,
            morning: item.morning,
            noon: item.noon,
            night: item.night,
            updatedAt: nowIso,
            isLate: false,
          };
        }
        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            mealsByDate: {
              ...prev.activeMonth.mealsByDate,
              [targetDate]: nextDay,
            },
          },
        };
      });

      runCloudWrite(
        copyMealsBatchToCloud({
          ownerId: ownerIdRef.current,
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          monthKey: state.activeMonth.monthKey,
          targetDate,
          entries: toCopy,
        })
      );

      showToast(
        `✅ ${toBnDigits(toCopy.length)} জন সদস্যের গতকালের মিল কপি হয়েছে${
          skippedLeaves > 0 ? ` (${toBnDigits(skippedLeaves)} জন ছুটি বাদে)` : ''
        }!`,
        'success'
      );
    },
    [
      guardMealWrite,
      state.activeMonth.mealsByDate,
      state.activeMonth.monthKey,
      state.members,
      state.mealLeaves,
      authUser?.uid,
      runCloudWrite,
      showToast,
    ]
  );

  // Meal-Off / Leave Mode Handlers
  const handleAddMealLeave = useCallback(
    (payload: { memberId: string; startDate: string; endDate: string; reason?: string }) => {
      const leave: MealLeave = {
        id: `leave_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        memberId: payload.memberId,
        startDate: payload.startDate,
        endDate: payload.endDate,
        reason: payload.reason,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        mealLeaves: [leave, ...(prev.mealLeaves || [])],
      }));
      runCloudWrite(
        addMealLeaveToCloud({
          ownerId: ownerIdRef.current,
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          leave,
        })
      );
      showToast('🏖️ ছুটি / মিল অফ সংরক্ষিত হয়েছে!', 'success');
    },
    [authUser?.uid, runCloudWrite, showToast]
  );

  const handleDeleteMealLeave = useCallback(
    (leaveId: string) => {
      if (!guardManagerAction()) return;
      setState((prev) => ({
        ...prev,
        mealLeaves: (prev.mealLeaves || []).filter((l) => l.id !== leaveId),
      }));
      runCloudWrite(deleteMealLeaveFromCloud(leaveId));
      showToast('ছুটি তালিকা থেকে মুছে ফেলা হয়েছে।', 'info');
    },
    [guardManagerAction, runCloudWrite, showToast]
  );

  // Allows borders to cancel/remove their own meal-off schedule from the Border Portal
  const handleBorderDeleteMealLeave = useCallback(
    (leaveId: string) => {
      setState((prev) => ({
        ...prev,
        mealLeaves: (prev.mealLeaves || []).filter((l) => l.id !== leaveId),
      }));
      runCloudWrite(deleteMealLeaveFromCloud(leaveId));
      showToast('মিল অফ (ছুটি) বাতিল করা হয়েছে।', 'info');
    },
    [runCloudWrite, showToast]
  );

  // Month Meta: Opening Balance (Carry-Forward) & Monthly Settled Status
  const handleUpdateOpeningBalance = useCallback(
    (memberId: string, amount: number) => {
      if (!guardManagerAction()) return;
      const nextOpening: Record<string, number> = {
        ...(state.activeMonth.openingBalances || {}),
      };
      if (Math.abs(amount) < 0.01) {
        delete nextOpening[memberId];
      } else {
        nextOpening[memberId] = Math.round(amount * 100) / 100;
      }
      const currentSettled = state.activeMonth.settledMemberIds || [];
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          openingBalances: nextOpening,
        },
      }));
      runCloudWrite(
        saveMonthMetaToCloud({
          ownerId: ownerIdRef.current,
          monthKey: state.activeMonth.monthKey,
          openingBalances: nextOpening,
          settledMemberIds: currentSettled,
        })
      );
      showToast('✅ পূর্বের জের আপডেট হয়েছে!', 'success');
    },
    [
      guardManagerAction,
      state.activeMonth.openingBalances,
      state.activeMonth.settledMemberIds,
      state.activeMonth.monthKey,
      runCloudWrite,
      showToast,
    ]
  );

  const handleBatchUpdateOpeningBalances = useCallback(
    (rawNextOpening: Record<string, number>, message?: string) => {
      if (!guardManagerAction()) return;
      const sanitized: Record<string, number> = {};
      Object.entries(rawNextOpening || {}).forEach(([memberId, val]) => {
        const num = Number(val);
        if (Number.isFinite(num) && Math.abs(num) >= 0.01) {
          sanitized[memberId] = Math.round(num * 100) / 100;
        }
      });
      const currentSettled = state.activeMonth.settledMemberIds || [];
      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          openingBalances: sanitized,
        },
      }));
      runCloudWrite(
        saveMonthMetaToCloud({
          ownerId: ownerIdRef.current,
          monthKey: state.activeMonth.monthKey,
          openingBalances: sanitized,
          settledMemberIds: currentSettled,
        })
      );
      showToast(message || '✅ পূর্বের জের আপডেট হয়েছে!', 'success');
    },
    [
      guardManagerAction,
      state.activeMonth.settledMemberIds,
      state.activeMonth.monthKey,
      runCloudWrite,
      showToast,
    ]
  );

  const handleToggleMemberSettled = useCallback(
    (memberId: string) => {
      if (!guardManagerAction()) return;
      const prevSettled = state.activeMonth.settledMemberIds || [];
      const isNowSettled = !prevSettled.includes(memberId);
      const nextSettled = isNowSettled
        ? [...prevSettled, memberId]
        : prevSettled.filter((id) => id !== memberId);
      const currentOpening = state.activeMonth.openingBalances || {};

      setState((prev) => ({
        ...prev,
        activeMonth: {
          ...prev.activeMonth,
          settledMemberIds: nextSettled,
        },
      }));
      runCloudWrite(
        saveMonthMetaToCloud({
          ownerId: ownerIdRef.current,
          monthKey: state.activeMonth.monthKey,
          openingBalances: currentOpening,
          settledMemberIds: nextSettled,
        })
      );
      showToast(
        isNowSettled ? '✅ পরিশোধিত হিসেবে চিহ্নিত করা হয়েছে!' : 'বাকি হিসেবে পরিবর্তন করা হয়েছে।',
        isNowSettled ? 'success' : 'info'
      );
    },
    [
      guardManagerAction,
      state.activeMonth.settledMemberIds,
      state.activeMonth.openingBalances,
      state.activeMonth.monthKey,
      runCloudWrite,
      showToast,
    ]
  );

  const handleToggleArchiveMemberSettled = useCallback(
    (archiveKey: string, memberId: string) => {
      if (!guardManagerAction()) return;
      const targetArchive = state.archives[archiveKey];
      if (!targetArchive) return;
      const targetMonthKey = targetArchive.monthKey;
      const prevSettled = targetArchive.settledMemberIds || [];
      const isNowSettled = !prevSettled.includes(memberId);
      const nextSettled = isNowSettled
        ? [...prevSettled, memberId]
        : prevSettled.filter((id) => id !== memberId);
      const currentOpening = targetArchive.openingBalances || {};

      setState((prev) => {
        const nextArchives: Record<string, MonthlyArchive> = { ...prev.archives };
        for (const [k, arch] of Object.entries(nextArchives)) {
          if (arch?.monthKey === targetMonthKey) {
            nextArchives[k] = {
              ...arch,
              settledMemberIds: nextSettled,
            };
          }
        }
        return {
          ...prev,
          archives: nextArchives,
        };
      });

      runCloudWrite(
        saveMonthMetaToCloud({
          ownerId: ownerIdRef.current,
          monthKey: targetMonthKey,
          openingBalances: currentOpening,
          settledMemberIds: nextSettled,
        })
      );
      showToast(
        isNowSettled
          ? `✅ ${formatBengaliMonth(targetMonthKey)}-এর হিসাব পরিশোধিত করা হয়েছে!`
          : `${formatBengaliMonth(targetMonthKey)}-এর হিসাব বাকি হিসেবে পরিবর্তন করা হয়েছে।`,
        isNowSettled ? 'success' : 'info'
      );
    },
    [guardManagerAction, state.archives, runCloudWrite, showToast]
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

      const estFeePerMember = state.settings.establishmentMonthlyFee ?? 100;
      const estExcluded = updatedTpl.excludedMemberIds || [];
      const estEligibleCount = state.members.filter(
        (m) => m.enabled && !estExcluded.includes(m.id)
      ).length;
      const initialHeadAmount =
        updatedTpl.id === 'exp_establishment' &&
        updatedTpl.splitMode !== 'custom' &&
        estFeePerMember > 0
          ? round2(estFeePerMember * estEligibleCount)
          : 0;

      const addedHead: ExpenseHead | null =
        updatedTpl.enabled && !existingHead
          ? {
              id: updatedTpl.id,
              name: updatedTpl.name,
              amount: initialHeadAmount,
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
      state.members,
      state.settings.establishmentMonthlyFee,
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
      if (!guardManagerAction()) return;

      let updatedEstHead: ExpenseHead | null = null;
      let estHeadOrder = 1;
      if ((next.establishmentMonthlyFee ?? 0) !== (state.settings.establishmentMonthlyFee ?? 0)) {
        const estIdx = state.activeMonth.expenseHeads.findIndex(
          (h) => h.id === 'exp_establishment'
        );
        if (estIdx >= 0) {
          const estHead = state.activeMonth.expenseHeads[estIdx];
          if (estHead.splitMode !== 'custom') {
            const excluded = new Set(estHead.excludedMemberIds || []);
            const included = new Set(estHead.includedMemberIds || []);
            const mealMap = new Map<string, number>();
            Object.values(state.activeMonth.mealsByDate).forEach((dayMeals) => {
              Object.entries(dayMeals).forEach(([mid, entry]) => {
                const total =
                  (entry.morning || 0) + (entry.noon || 0) + (entry.night || 0);
                mealMap.set(mid, (mealMap.get(mid) || 0) + total);
              });
            });
            const participatingCount = state.members.filter((m) => {
              if (included.has(m.id)) return true;
              if (!m.enabled || excluded.has(m.id)) return false;
              if (estHead.splitMode === 'meal_eaters') {
                return (mealMap.get(m.id) || 0) > 0;
              }
              return true;
            }).length;
            updatedEstHead = {
              ...estHead,
              amount: round2((next.establishmentMonthlyFee ?? 0) * participatingCount),
            };
            estHeadOrder = estIdx + 1;
          }
        }
      }

      setState((prev) => ({
        ...prev,
        settings: next,
        activeMonth: updatedEstHead
          ? {
              ...prev.activeMonth,
              expenseHeads: prev.activeMonth.expenseHeads.map((h) =>
                h.id === 'exp_establishment' ? updatedEstHead! : h
              ),
            }
          : prev.activeMonth,
      }));

      runCloudWrite(
        (async () => {
          await saveWorkspaceSettingsToCloud({
            ownerId: ownerIdRef.current,
            activeMonthKey: state.activeMonth.monthKey,
            settings: next,
          });
          if (updatedEstHead) {
            await upsertExpenseHeadToCloud({
              ownerId: ownerIdRef.current,
              monthKey: state.activeMonth.monthKey,
              head: updatedEstHead,
              order: estHeadOrder,
            });
          }
        })()
      );
      showToast('✅ সেটিংস সফলভাবে সংরক্ষিত হয়েছে!', 'success');
    },
    [
      guardManagerAction,
      state.activeMonth.monthKey,
      state.activeMonth.expenseHeads,
      state.activeMonth.mealsByDate,
      state.members,
      state.settings.establishmentMonthlyFee,
      showToast,
      runCloudWrite,
    ]
  );

  const handleToggleBorderPortal = useCallback(
    (enabled: boolean) => {
      if (!guardManagerAction()) return;
      const next: AppSettings = {
        ...state.settings,
        borderPortalEnabled: enabled,
      };
      setState((prev) => ({
        ...prev,
        settings: next,
      }));
      runCloudWrite(
        saveWorkspaceSettingsToCloud({
          ownerId: ownerIdRef.current,
          activeMonthKey: state.activeMonth.monthKey,
          settings: next,
        })
      );
      showToast(
        enabled
          ? '🟢 বর্ডার পোর্টাল চালু করা হয়েছে — এখন সবাই মিল দিতে পারবে।'
          : isAuthenticatedAdmin
          ? '🔒 বর্ডার পোর্টাল বন্ধ করা হয়েছে — এখন শুধু আপনি (অ্যাডমিন) মিল পরিবর্তন করতে পারবেন।'
          : '🔒 বর্ডার পোর্টাল বন্ধ করা হয়েছে — নতুন মিল দিতে Google সাইন ইন লাগবে (বা পোর্টাল আবার চালু করুন)।',
        enabled ? 'success' : 'info'
      );
    },
    [
      guardManagerAction,
      isAuthenticatedAdmin,
      state.settings,
      state.activeMonth.monthKey,
      showToast,
      runCloudWrite,
    ]
  );

  const handleAddMember = useCallback(
    (
      name: string,
      phone?: string,
      admissionFee?: number,
      photoUrl?: string,
      joinedDate?: string
    ) => {
      const maxOrder = state.members.reduce((max, m) => Math.max(max, m.order), 0);
      const nowMs = Date.now();
      const cleanJoinedDate =
        joinedDate && /^\d{4}-\d{2}-\d{2}$/.test(joinedDate.trim())
          ? joinedDate.trim()
          : getDhakaDateString();
      const newMember: Member = {
        id: `m_${nowMs}`,
        name,
        phone: phone || '',
        photoUrl: photoUrl || undefined,
        joinedDate: cleanJoinedDate,
        enabled: true,
        order: maxOrder + 1,
      };
      const cleanFee =
        typeof admissionFee === 'number' && !Number.isNaN(admissionFee) && admissionFee > 0
          ? round2(admissionFee)
          : 0;
      const admissionTx: FundTransaction | null =
        cleanFee > 0
          ? {
              id: `fund_adm_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'admission_fee',
              date: getDhakaDateString(),
              monthKey: state.activeMonth.monthKey,
              amount: cleanFee,
              memberId: newMember.id,
              memberName: name,
              description: 'নতুন বর্ডার ভর্তি ফি',
              createdAt: new Date(nowMs).toISOString(),
            }
          : null;

      setState((prev) => ({
        ...prev,
        members: [...prev.members, newMember],
        fundTransactions: admissionTx
          ? [admissionTx, ...(prev.fundTransactions || [])]
          : prev.fundTransactions,
      }));

      runCloudWrite(
        (async () => {
          await upsertMemberToCloud({ ownerId: ownerIdRef.current, member: newMember });
          if (admissionTx) {
            await addFundTransactionToCloud({
              ownerId: ownerIdRef.current,
              submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
              tx: admissionTx,
            });
          }
        })()
      );
      showToast(
        admissionTx
          ? `✅ নতুন বর্ডার "${name}" যুক্ত ও ৳${toBnDigits(cleanFee)} ভর্তি ফি সংস্থাপন তহবিলে জমা হয়েছে!`
          : `✅ নতুন বর্ডার "${name}" যুক্ত হয়েছে!`,
        'success'
      );
    },
    [state.members, state.activeMonth.monthKey, authUser?.uid, showToast, runCloudWrite]
  );

  const handleUpdateMember = useCallback(
    (id: string, name: string, phone?: string, photoUrl?: string, joinedDate?: string) => {
      const existing = state.members.find((m) => m.id === id);
      if (!existing) return;
      const cleanJoinedDate =
        joinedDate !== undefined
          ? /^\d{4}-\d{2}-\d{2}$/.test(joinedDate.trim())
            ? joinedDate.trim()
            : undefined
          : existing.joinedDate;
      const updated: Member = {
        ...existing,
        name,
        phone: phone || '',
        photoUrl: photoUrl !== undefined ? photoUrl || undefined : existing.photoUrl,
        joinedDate: cleanJoinedDate,
      };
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

  // Establishment & Admission Reserve Fund Handlers
  const handleAddFundTransaction = useCallback(
    (entry: {
      type: FundTransactionType;
      date: string;
      monthKey?: string;
      amount: number;
      memberId?: string;
      memberName?: string;
      description: string;
      receiptImage?: string;
    }) => {
      if (!guardManagerAction()) return;
      const nowMs = Date.now();
      const tx: FundTransaction = {
        id: `fund_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        type: entry.type,
        date: entry.date,
        monthKey: entry.monthKey || entry.date.slice(0, 7) || state.activeMonth.monthKey,
        amount: round2(entry.amount),
        memberId: entry.memberId || '',
        memberName: entry.memberName || 'মেস সাধারণ',
        description: entry.description.trim() || 'সংস্থাপন লেনদেন',
        receiptImage: entry.receiptImage,
        createdAt: new Date(nowMs).toISOString(),
      };
      setState((prev) => ({
        ...prev,
        fundTransactions: [tx, ...(prev.fundTransactions || [])],
      }));
      runCloudWrite(
        addFundTransactionToCloud({
          ownerId: ownerIdRef.current,
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          tx,
        })
      );
      showToast(
        entry.type === 'expense'
          ? '🧾 সংস্থাপন তহবিল থেকে খরচ রেকর্ড হয়েছে!'
          : '💰 সংস্থাপন তহবিলে টাকা জমা হয়েছে!',
        'success'
      );
    },
    [guardManagerAction, state.activeMonth.monthKey, authUser?.uid, runCloudWrite, showToast]
  );

  const handleUpdateFundTransaction = useCallback(
    (tx: FundTransaction) => {
      if (!guardManagerAction()) return;
      setState((prev) => ({
        ...prev,
        fundTransactions: (prev.fundTransactions || []).map((item) =>
          item.id === tx.id ? tx : item
        ),
      }));
      runCloudWrite(
        updateFundTransactionInCloud({
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          tx,
        })
      );
      showToast('✅ সংস্থাপন তহবিলের তথ্য আপডেট হয়েছে!', 'success');
    },
    [guardManagerAction, authUser?.uid, runCloudWrite, showToast]
  );

  const handleDeleteFundTransaction = useCallback(
    (txId: string) => {
      if (!guardManagerAction()) return;
      setState((prev) => ({
        ...prev,
        fundTransactions: (prev.fundTransactions || []).filter((item) => item.id !== txId),
      }));
      runCloudWrite(deleteFundTransactionFromCloud(txId));
      showToast('🗑️ সংস্থাপন তহবিলের এন্ট্রি মুছে ফেলা হয়েছে।', 'info');
    },
    [guardManagerAction, runCloudWrite, showToast]
  );

  const handleCollectMonthlyEstablishmentShares = useCallback(
    (
      entries: Array<{ memberId: string; amount: number }>,
      monthKey: string,
      descriptionSuffix = ''
    ) => {
      if (!guardManagerAction()) return;
      const validEntries = entries.filter((e) => e.memberId && e.amount > 0);
      if (validEntries.length === 0) return;
      const nowMs = Date.now();
      const todayStr = getDhakaDateString();
      const createdAt = new Date(nowMs).toISOString();
      const suffix = descriptionSuffix ? ` ${descriptionSuffix}` : '';
      const batchItems: FundTransaction[] = validEntries.map((item, idx) => {
        const mem = state.members.find((m) => m.id === item.memberId);
        return {
          id: `fund_m_${nowMs}_${idx}_${item.memberId.slice(0, 6)}`,
          type: 'monthly_fee',
          date: todayStr,
          monthKey,
          amount: round2(item.amount),
          memberId: item.memberId,
          memberName: mem?.name || item.memberId,
          description: `${formatBengaliMonth(monthKey)} মাসিক সংস্থাপন ফি${suffix}`,
          createdAt,
        };
      });
      const totalAmt = round2(batchItems.reduce((s, item) => s + item.amount, 0));

      setState((prev) => ({
        ...prev,
        fundTransactions: [...batchItems, ...(prev.fundTransactions || [])],
      }));
      runCloudWrite(
        collectMonthlyEstablishmentBatchToCloud({
          ownerId: ownerIdRef.current,
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          items: batchItems,
        })
      );
      showToast(
        `✅ ${toBnDigits(batchItems.length)} জন সদস্যের মোট ৳${toBnDigits(totalAmt)} সংস্থাপন ফান্ডে উত্তোলন হয়েছে!`,
        'success'
      );
    },
    [guardManagerAction, state.members, authUser?.uid, runCloudWrite, showToast]
  );

  // Member-wise House Rent Payment Handlers
  const handleAddRentPayment = useCallback(
    (entry: {
      date: string;
      monthKey: string;
      memberId: string;
      memberName: string;
      amount: number;
      note?: string;
    }) => {
      if (!guardManagerAction()) return;
      const nowMs = Date.now();
      const payment: HouseRentPayment = {
        id: `rent_${nowMs}_${Math.random().toString(36).slice(2, 6)}`,
        date: entry.date,
        monthKey: entry.monthKey,
        memberId: entry.memberId,
        memberName: entry.memberName || 'বর্ডার',
        amount: round2(entry.amount),
        note: entry.note?.trim() || '',
        createdAt: new Date(nowMs).toISOString(),
      };
      setState((prev) => ({
        ...prev,
        houseRentPayments: [payment, ...(prev.houseRentPayments || [])],
      }));
      runCloudWrite(
        addHouseRentPaymentToCloud({
          ownerId: ownerIdRef.current,
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          payment,
        })
      );
      showToast(
        `🏠 ${payment.memberName}-এর ৳${toBnDigits(payment.amount)} বাসা ভাড়া জমা হয়েছে!`,
        'success'
      );
    },
    [guardManagerAction, authUser?.uid, runCloudWrite, showToast]
  );

  const handleUpdateRentPayment = useCallback(
    (payment: HouseRentPayment) => {
      if (!guardManagerAction()) return;
      setState((prev) => ({
        ...prev,
        houseRentPayments: (prev.houseRentPayments || []).map((item) =>
          item.id === payment.id ? payment : item
        ),
      }));
      runCloudWrite(
        updateHouseRentPaymentInCloud({
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          payment,
        })
      );
      showToast('✅ বাসা ভাড়ার তথ্য আপডেট হয়েছে!', 'success');
    },
    [guardManagerAction, authUser?.uid, runCloudWrite, showToast]
  );

  const handleDeleteRentPayment = useCallback(
    (paymentId: string) => {
      if (!guardManagerAction()) return;
      setState((prev) => ({
        ...prev,
        houseRentPayments: (prev.houseRentPayments || []).filter((item) => item.id !== paymentId),
      }));
      runCloudWrite(deleteHouseRentPaymentFromCloud(paymentId));
      showToast('🗑️ বাসা ভাড়ার এন্ট্রি মুছে ফেলা হয়েছে।', 'info');
    },
    [guardManagerAction, runCloudWrite, showToast]
  );

  const handleCollectBatchRentPayments = useCallback(
    (
      entries: Array<{ memberId: string; memberName: string; amount: number }>,
      monthKey: string,
      note = ''
    ) => {
      if (!guardManagerAction()) return;
      const valid = entries.filter((e) => e.memberId && e.amount > 0);
      if (valid.length === 0) return;
      const nowMs = Date.now();
      const todayStr = getDhakaDateString();
      const createdAt = new Date(nowMs).toISOString();
      const batchItems: HouseRentPayment[] = valid.map((item, idx) => ({
        id: `rent_b_${nowMs}_${idx}_${item.memberId.slice(0, 6)}`,
        date: todayStr,
        monthKey,
        memberId: item.memberId,
        memberName: item.memberName || item.memberId,
        amount: round2(item.amount),
        note: note || `${formatBengaliMonth(monthKey)} বাসা ভাড়া পরিশোধ`,
        createdAt,
      }));
      const totalAmt = round2(batchItems.reduce((s, item) => s + item.amount, 0));

      setState((prev) => ({
        ...prev,
        houseRentPayments: [...batchItems, ...(prev.houseRentPayments || [])],
      }));
      runCloudWrite(
        collectMonthlyHouseRentBatchToCloud({
          ownerId: ownerIdRef.current,
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          items: batchItems,
        })
      );
      showToast(
        `✅ ${toBnDigits(batchItems.length)} জন সদস্যের মোট ৳${toBnDigits(totalAmt)} বাসা ভাড়া জমা রেকর্ড হয়েছে!`,
        'success'
      );
    },
    [guardManagerAction, authUser?.uid, runCloudWrite, showToast]
  );

  const handleApplyRentHeadFromArchive = useCallback(
    (sourceHead: ExpenseHead, sourceMonthKey: string) => {
      if (!guardManagerAction()) return;
      const monthKey = state.activeMonth.monthKey;
      const existingIdx = state.activeMonth.expenseHeads.findIndex(
        (h) =>
          h.id === 'exp_rent' ||
          h.name.trim().includes('বাসা') ||
          h.name.trim().includes('ভাড়া') ||
          h.name.trim().includes('ভাড়া')
      );
      const nextHead: ExpenseHead = {
        id: existingIdx >= 0 ? state.activeMonth.expenseHeads[existingIdx].id : 'exp_rent',
        name: existingIdx >= 0 ? state.activeMonth.expenseHeads[existingIdx].name : 'বাসা ভাড়া',
        amount: Math.max(0, Number(sourceHead.amount) || 0),
        isDefault: true,
        splitMode: sourceHead.splitMode || 'custom',
        excludedMemberIds: [...(sourceHead.excludedMemberIds || [])],
        includedMemberIds: [...(sourceHead.includedMemberIds || [])],
        customMemberAmounts: { ...(sourceHead.customMemberAmounts || {}) },
      };
      const order = existingIdx >= 0 ? existingIdx + 1 : state.activeMonth.expenseHeads.length + 1;
      setState((prev) => {
        const nextHeads =
          existingIdx >= 0
            ? prev.activeMonth.expenseHeads.map((h, i) => (i === existingIdx ? nextHead : h))
            : [...prev.activeMonth.expenseHeads, nextHead];
        return {
          ...prev,
          activeMonth: {
            ...prev.activeMonth,
            expenseHeads: nextHeads,
          },
        };
      });
      runCloudWrite(
        upsertExpenseHeadToCloud({
          ownerId: ownerIdRef.current,
          monthKey,
          head: nextHead,
          order,
        })
      );
      showToast(
        `✅ ${formatBengaliMonth(sourceMonthKey)}-এর নির্ধারিত বাসা ভাড়া ${formatBengaliMonth(
          monthKey
        )}-এ কপি হয়েছে!`,
        'success'
      );
    },
    [
      guardManagerAction,
      state.activeMonth.monthKey,
      state.activeMonth.expenseHeads,
      showToast,
      runCloudWrite,
    ]
  );

  const handleResetAndArchiveMonth = useCallback(
    (nextMonthKey: string, carryForwardBalances?: Record<string, number>) => {
      if (!guardManagerAction()) return;
      const oldMonthKey = state.activeMonth.monthKey;
      const isSameMonthReset = oldMonthKey === nextMonthKey;
      const estMonthlyFee = state.settings.establishmentMonthlyFee ?? 100;
      const nextExpenseHeads = createExpenseHeadsFromTemplates(
        state.expenseTemplates,
        state.members,
        estMonthlyFee,
        isSameMonthReset ? undefined : state.activeMonth.expenseHeads
      );
      const nextOpening = !isSameMonthReset && carryForwardBalances ? carryForwardBalances : {};

      const archiveId =
        isSameMonthReset || Boolean(state.archives[oldMonthKey])
          ? `${oldMonthKey}__reset_${Date.now()}`
          : oldMonthKey;

      const archiveEntry: MonthlyArchive = {
        ...state.activeMonth,
        archivedAt: new Date().toISOString(),
        backupType: isSameMonthReset ? 'current_reset' : 'month_close',
        membersSnapshot: state.members.map((m) => ({ ...m })),
        fundTransactionsSnapshot: (state.fundTransactions || []).map((t) => ({ ...t })),
        houseRentPaymentsSnapshot: (state.houseRentPayments || []).map((p) => ({ ...p })),
      };

      setState((prev) => {
        const freshMonth = {
          ...createEmptyMonthData(
            nextMonthKey,
            prev.expenseTemplates,
            nextOpening,
            prev.members,
            estMonthlyFee
          ),
          expenseHeads: nextExpenseHeads,
          openingBalances: nextOpening,
          settledMemberIds: [],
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

      if (!isSameMonthReset) {
        resetInFlightRef.current = nextMonthKey;
      }

      runCloudWrite(
        archiveAndResetMonthInCloud({
          ownerId: ownerIdRef.current,
          archivedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          oldMonthKey,
          nextMonthKey,
          archiveId,
          archiveSnapshot: archiveEntry,
          settings: state.settings,
          expenseTemplates: state.expenseTemplates,
          members: state.members,
          nextOpeningBalances: nextOpening,
        })
          .then((res) => {
            if (res?.strippedMedia) {
              showToast(
                'ℹ️ ছবির সাইজ বেশি হওয়ায় হিসাবের সম্পূর্ণ ডেটা নিরাপদে সংরক্ষিত হয়েছে (রশিদ/প্রোফাইল ছবি বাদে)।',
                'info'
              );
            }
          })
          .finally(() => {
            if (resetInFlightRef.current === nextMonthKey) {
              resetInFlightRef.current = null;
            }
          })
      );

      // Keep Meal Entry selectedDate aligned with the newly chosen month
      const todayDhaka = getDhakaDateString();
      if (nextMonthKey === getDhakaMonthKey()) {
        setSelectedDate(todayDhaka);
      } else if (/^\d{4}-\d{2}$/.test(nextMonthKey)) {
        setSelectedDate(`${nextMonthKey}-01`);
      }

      const carryCount = Object.keys(nextOpening).length;
      showToast(
        isSameMonthReset
          ? `🔄 ${formatBengaliMonth(nextMonthKey)} এর ব্যাকআপ আর্কাইভ ভল্টে সংরক্ষণ করে রিসেট করা হয়েছে!`
          : `🔄 ${formatBengaliMonth(oldMonthKey)} আর্কাইভ হয়েছে এবং ${formatBengaliMonth(
              nextMonthKey
            )} শুরু হয়েছে${carryCount > 0 ? ` (${toBnDigits(carryCount)} জনের জের যুক্ত)` : ''}!`,
        'success'
      );
    },
    [
      guardManagerAction,
      state.activeMonth,
      state.archives,
      state.members,
      state.fundTransactions,
      state.houseRentPayments,
      state.expenseTemplates,
      state.settings,
      authUser?.uid,
      showToast,
      runCloudWrite,
    ]
  );

  const handleRestoreArchive = useCallback(
    (archiveKey: string, autoBackupCurrent: boolean) => {
      if (!guardManagerAction()) return;
      const targetArchive = state.archives[archiveKey];
      if (!targetArchive) return;

      let autoBackup: { archiveId: string; snapshot: MonthlyArchive } | undefined;
      if (autoBackupCurrent) {
        const curMk = state.activeMonth.monthKey;
        const backupId = `${curMk}__backup_${Date.now()}`;
        autoBackup = {
          archiveId: backupId,
          snapshot: {
            ...state.activeMonth,
            archivedAt: new Date().toISOString(),
            backupType: 'manual_backup',
            membersSnapshot: state.members.map((m) => ({ ...m })),
            fundTransactionsSnapshot: (state.fundTransactions || []).map((t) => ({ ...t })),
            houseRentPaymentsSnapshot: (state.houseRentPayments || []).map((p) => ({ ...p })),
          },
        };
      }

      const restoredMonth = {
        monthKey: targetArchive.monthKey,
        mealsByDate: targetArchive.mealsByDate || {},
        updateLogsByDate: targetArchive.updateLogsByDate || {},
        bazaarEntries: targetArchive.bazaarEntries || [],
        expenseHeads: targetArchive.expenseHeads || [],
        deposits: targetArchive.deposits || [],
        openingBalances: targetArchive.openingBalances || {},
        settledMemberIds: targetArchive.settledMemberIds || [],
      };

      setState((prev) => {
        // Optimistically merge missing target-month fund/rent entries without duplicating or deleting other months
        const existingFundIds = new Set((prev.fundTransactions || []).map((t) => t.id));
        const missingFunds = (targetArchive.fundTransactionsSnapshot || []).filter(
          (t) => t && t.monthKey === targetArchive.monthKey && !existingFundIds.has(t.id)
        );
        const existingRentIds = new Set((prev.houseRentPayments || []).map((p) => p.id));
        const missingRents = (targetArchive.houseRentPaymentsSnapshot || []).filter(
          (p) => p && p.monthKey === targetArchive.monthKey && !existingRentIds.has(p.id)
        );

        return {
          ...prev,
          archives: autoBackup
            ? { ...prev.archives, [autoBackup.archiveId]: autoBackup.snapshot }
            : prev.archives,
          activeMonth: restoredMonth,
          fundTransactions:
            missingFunds.length > 0
              ? [...(prev.fundTransactions || []), ...missingFunds]
              : prev.fundTransactions,
          houseRentPayments:
            missingRents.length > 0
              ? [...(prev.houseRentPayments || []), ...missingRents]
              : prev.houseRentPayments,
        };
      });

      runCloudWrite(
        restoreArchiveToActiveMonthInCloud({
          ownerId: ownerIdRef.current,
          submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
          archive: targetArchive,
          settings: state.settings,
          autoBackupBeforeRestore: autoBackup,
        }).then((res) => {
          if (res?.strippedMedia) {
            showToast(
              'ℹ️ অটো-ব্যাকআপে ছবির সাইজ বেশি হওয়ায় হিসাবের সম্পূর্ণ ডেটা নিরাপদে সংরক্ষিত হয়েছে (রশিদ/প্রোফাইল ছবি বাদে)।',
              'info'
            );
          }
        })
      );

      showToast(
        `♻️ ${formatBengaliMonth(targetArchive.monthKey)} এর ব্যাকআপ সফলভাবে রিস্টোর হয়েছে!`,
        'success'
      );
    },
    [
      guardManagerAction,
      state.archives,
      state.activeMonth,
      state.members,
      state.fundTransactions,
      state.houseRentPayments,
      state.settings,
      authUser?.uid,
      runCloudWrite,
      showToast,
    ]
  );

  const handleSaveCurrentMonthBackup = useCallback(() => {
    if (!guardManagerAction()) return;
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
      fundTransactionsSnapshot: (state.fundTransactions || []).map((t) => ({ ...t })),
      houseRentPaymentsSnapshot: (state.houseRentPayments || []).map((p) => ({ ...p })),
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
        archivedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
        monthKey,
        archiveId,
        archiveSnapshot: archiveEntry,
      }).then((res) => {
        if (res?.strippedMedia) {
          showToast(
            'ℹ️ ছবির সাইজ বেশি হওয়ায় হিসাবের সম্পূর্ণ ডেটা নিরাপদে সংরক্ষিত হয়েছে (রশিদ/প্রোফাইল ছবি বাদে)।',
            'info'
          );
        }
      })
    );

    showToast(
      `💾 ${formatBengaliMonth(monthKey)} এর বর্তমান ডেটা ব্যাকআপ ভল্টে সংরক্ষিত হয়েছে!`,
      'success'
    );
  }, [
    guardManagerAction,
    state.activeMonth,
    state.members,
    state.fundTransactions,
    state.houseRentPayments,
    authUser?.uid,
    showToast,
    runCloudWrite,
  ]);

  const handleDeleteArchive = useCallback(
    (archiveKey: string) => {
      if (!guardManagerAction()) return;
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
    [guardManagerAction, state.archives, showToast, runCloudWrite]
  );

  const handleDeleteDayMeals = useCallback(
    (dateStr: string) => {
      if (!guardManagerAction()) return;
      if (!guardMealWrite(false)) return;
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
    [guardManagerAction, guardMealWrite, state.activeMonth.monthKey, showToast, runCloudWrite]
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
      if (!guardMealWrite(false)) return;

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
            submittedByUid: authUser?.uid || DEFAULT_ACTOR_ID,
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
    [
      guardMealWrite,
      authUser?.uid,
      state.members,
      state.activeMonth.monthKey,
      state.activeMonth.mealsByDate,
      showToast,
      runCloudWrite,
    ]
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
    const customTitle =
      state.settings.reminderTitle?.trim() || '⏰ ম্যানেজার মিল রিমাইন্ডার';
    const customMessage =
      state.settings.reminderMessage?.trim() ||
      `সকাল ${formatTime12Bn(state.settings.morningDeadline)} এর মধ্যে সকল বর্ডার তাদের আজকের মিল এন্ট্রি দিন।`;
    fireReminderAlarm(customTitle, customMessage, getDhakaTimeString());
    void sendBackendWebPush({
      target: 'manager',
      title: customTitle,
      message: customMessage,
      silent: !state.settings.reminderSound,
      tag: `messkhata_manager_test_${Date.now()}`,
      url: '/',
    });
  }, [
    fireReminderAlarm,
    state.settings.morningDeadline,
    state.settings.reminderTitle,
    state.settings.reminderMessage,
    state.settings.reminderSound,
  ]);

  const handleSendPortalPush = useCallback(
    async (payload: { title: string; message: string; playSound?: boolean }) => {
      if (!guardManagerAction()) return false;
      const cleanTitle = payload.title.trim().slice(0, 120) || '📢 ম্যানেজার নোটিফিকেশন';
      const cleanMessage = payload.message.trim().slice(0, 500);
      if (!cleanMessage) return false;

      const pushItem: PortalPushNotification = {
        id: `push_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        message: cleanMessage,
        date: getDhakaDateString(),
        time: getDhakaTimeString(),
        playSound: payload.playSound !== false,
        createdAt: new Date().toISOString(),
      };

      setState((prev) => ({
        ...prev,
        portalPushes: [pushItem, ...(prev.portalPushes || [])].slice(0, 30),
      }));

      if (cloudReadyRef.current) {
        try {
          await sendPortalPushToCloud({
            ownerId: ownerIdRef.current,
            submittedByUid: DEFAULT_ACTOR_ID,
            push: pushItem,
          });
        } catch (err) {
          console.error('Portal push failed:', err);
          showToast('পোর্টালে পুশ পাঠাতে সমস্যা হয়েছে। ইন্টারনেট সংযোগ পরীক্ষা করুন।', 'error');
          return false;
        }
      }

      void sendBackendWebPush({
        target: 'portal',
        title: `${cleanTitle} — ${state.settings.messName}`,
        message: cleanMessage,
        silent: !pushItem.playSound,
        tag: `messkhata_portal_push_${pushItem.id}`,
        url: '/border/',
      });

      showToast('📢 পোর্টাল অ্যাপে রিয়েল-টাইম নোটিফিকেশন পাঠানো হয়েছে!', 'success');
      return true;
    },
    [guardManagerAction, state.settings.messName, showToast]
  );

  const handleUpdatePortalPush = useCallback(
    async (
      pushId: string,
      payload: { title: string; message: string; playSound: boolean }
    ) => {
      if (!guardManagerAction()) return false;
      const cleanTitle = payload.title.trim().slice(0, 120) || '📢 ম্যানেজার নোটিফিকেশন';
      const cleanMessage = payload.message.trim().slice(0, 500);
      if (!cleanMessage) return false;

      const nextDate = getDhakaDateString();
      const nextTime = getDhakaTimeString();

      setState((prev) => ({
        ...prev,
        portalPushes: (prev.portalPushes || []).map((p) =>
          p.id === pushId
            ? {
                ...p,
                title: cleanTitle,
                message: cleanMessage,
                playSound: payload.playSound,
                date: nextDate,
                time: nextTime,
              }
            : p
        ),
      }));

      if (cloudReadyRef.current) {
        try {
          await updatePortalPushInCloud({
            pushId,
            title: cleanTitle,
            message: cleanMessage,
            playSound: payload.playSound,
            date: nextDate,
            time: nextTime,
          });
        } catch (err) {
          console.error('Portal push update failed:', err);
          showToast('নোটিফিকেশন মেসেজ আপডেট করতে সমস্যা হয়েছে।', 'error');
          return false;
        }
      }

      void sendBackendWebPush({
        target: 'portal',
        title: `${cleanTitle} — ${state.settings.messName}`,
        message: cleanMessage,
        silent: !payload.playSound,
        tag: `messkhata_portal_push_${pushId}`,
        url: '/border/',
      });

      showToast('✅ নোটিফিকেশন মেসেজ ও সাউন্ড আপডেট হয়েছে!', 'success');
      return true;
    },
    [guardManagerAction, state.settings.messName, showToast]
  );

  const handleDeletePortalPush = useCallback(
    (pushId: string) => {
      if (!guardManagerAction()) return;
      setState((prev) => ({
        ...prev,
        portalPushes: (prev.portalPushes || []).filter((p) => p.id !== pushId),
      }));
      if (cloudReadyRef.current) {
        runCloudWrite(deletePortalPushFromCloud(pushId));
      }
      showToast('পুশ বার্তা মুছে ফেলা হয়েছে।', 'info');
    },
    [guardManagerAction, runCloudWrite, showToast]
  );

  // Dedicated zero-menu Border Entry Portal when opened via ?mode=border link (or previewed)
  if (isBorderUrlMode || isBorderPreview) {
    return (
      <>
        <BorderPortalView
          members={state.members}
          mealsByDate={state.activeMonth.mealsByDate}
          updateLogsByDate={state.activeMonth.updateLogsByDate}
          bazaarEntries={state.activeMonth.bazaarEntries}
          deposits={state.activeMonth.deposits}
          activeMonth={state.activeMonth}
          mealLeaves={state.mealLeaves}
          portalPushes={state.portalPushes || []}
          advanceCashAvailable={activeAdvanceCashAvailable}
          settings={state.settings}
          isPreviewFromManager={!isBorderUrlMode && isBorderPreview}
          onExitPreview={() => setIsBorderPreview(false)}
          onToast={showToast}
          onSaveMealAndDeposit={(payload) => {
            if (state.settings.borderPortalEnabled === false) {
              showToast(
                'বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — নতুন করে মিল দেওয়া যাবে না।',
                'error'
              );
              return { saved: false, shouldOfferEmail: false };
            }
            return handleSaveMealAndDeposit(payload);
          }}
          onAddBazaar={(entry) => {
            if (!guardBazaarDepositWrite(true)) return;
            handleAddBazaar(entry);
          }}
          onUpdateBazaar={(entry) => {
            if (!guardBazaarDepositWrite(true)) return;
            handleUpdateBazaar(entry);
          }}
          onDeleteBazaar={(id) => {
            if (!guardBazaarDepositWrite(true)) return;
            handleDeleteBazaar(id);
          }}
          onUpdateDeposit={(entry) => {
            if (!guardBazaarDepositWrite(true)) return;
            handleUpdateDeposit(entry);
          }}
          onDeleteDeposit={(id) => {
            if (!guardBazaarDepositWrite(true)) return;
            handleDeleteDeposit(id);
          }}
          onAddMealLeave={handleAddMealLeave}
          onDeleteMealLeave={handleBorderDeleteMealLeave}
        />

        <OfflineIndicator />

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
        <div className="hidden md:flex max-w-7xl mx-auto px-4 lg:px-6 h-16 items-center justify-between gap-4 lg:gap-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 hover:text-teal-700 transition cursor-pointer"
          >
            {state.settings.messName}
          </button>

          {/* Zone 2: Clean Single-Line Nav Links */}
          <nav className="flex items-center gap-3.5 lg:gap-5 overflow-x-auto no-scrollbar" aria-label="মূল নেভিগেশন">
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

          {/* Zone 3: PWA Install + Manager Lock Pill + Notifications */}
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact onToast={showToast} />
            {isManagerLocked ? (
              <button
                type="button"
                onClick={() => setShowManagerLoginModal(true)}
                className="min-h-[40px] px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>আনলক</span>
              </button>
            ) : isAuthenticatedAdmin ? (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                title={`ম্যানেজার: ${authUser?.email || ''}`}
                className="min-h-[40px] px-3 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>অ্যাডমিন</span>
              </button>
            ) : null}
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
        </div>

        {/* Mobile Compact Top App Bar (54px height) */}
        <div className="flex md:hidden h-[54px] px-3 items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="min-w-0 flex-1 text-left text-base font-bold tracking-tight text-slate-900 truncate py-1"
          >
            {state.settings.messName}
          </button>
          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact onToast={showToast} />
            {isManagerLocked && (
              <button
                type="button"
                onClick={() => setShowManagerLoginModal(true)}
                aria-label="ম্যানেজার আনলক"
                className="min-h-[40px] min-w-[40px] px-2 rounded-xl border border-amber-300 bg-amber-50 text-amber-800 inline-flex items-center justify-center active:scale-95 transition"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="নোটিফিকেশন"
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 active:scale-95 transition"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="font-mono-num text-rose-600 font-bold">
                  {toBnDigits(unreadCount)}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-2.5 sm:px-6 pt-3 sm:pt-5 pb-24 md:pb-12 overflow-x-clip">
        {isManagerLocked && (
          <div className="no-print mb-4 px-3.5 sm:px-4 py-2.5 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
            <span className="inline-flex items-start sm:items-center gap-1.5 font-medium leading-relaxed">
              <Lock className="w-3.5 h-3.5 text-amber-700 shrink-0 mt-0.5 sm:mt-0" />
              <span>ম্যানেজার সিকিউরিটি লক চালু আছে — এডিট, ডিলিট ও সেটিংস পরিবর্তনে Google সাইন ইন লাগবে।</span>
            </span>
            <button
              type="button"
              onClick={() => setShowManagerLoginModal(true)}
              className="w-full sm:w-auto min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-semibold whitespace-nowrap text-center transition"
            >
              Google দিয়ে আনলক
            </button>
          </div>
        )}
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

        {activeTab === 'dashboard' && (
          <DashboardTab
            members={state.members}
            activeMonth={state.activeMonth}
            archives={state.archives}
            fundTransactions={state.fundTransactions || []}
            houseRentPayments={state.houseRentPayments || []}
            mealLeaves={state.mealLeaves || []}
            settings={state.settings}
            onNavigateTab={setActiveTab}
          />
        )}

        {activeTab === 'entry' && (
          <MealEntryTab
            selectedDate={selectedDate}
            onChangeDate={setSelectedDate}
            members={state.members}
            mealsByDate={state.activeMonth.mealsByDate}
            updateLogsByDate={state.activeMonth.updateLogsByDate}
            deposits={state.activeMonth.deposits}
            mealLeaves={state.mealLeaves}
            settings={state.settings}
            scrollToReportToken={scrollToReportToken}
            isManagerLocked={isManagerLocked}
            onRequireManagerLogin={() => setShowManagerLoginModal(true)}
            onSaveMealAndDeposit={handleSaveMealAndDeposit}
            onCopyYesterdayMeals={handleCopyYesterdayMeals}
            onAddMealLeave={handleAddMealLeave}
            onDeleteMealLeave={handleDeleteMealLeave}
            onToggleBorderPortal={handleToggleBorderPortal}
            onToast={showToast}
          />
        )}

        {activeTab === 'bazaar' && (
          <BazaarExpensesTab
            members={state.members}
            activeMonth={state.activeMonth}
            mealLeaves={state.mealLeaves}
            settings={state.settings}
            isManagerLocked={isManagerLocked}
            onRequireManagerLogin={() => setShowManagerLoginModal(true)}
            onAddBazaar={handleAddBazaar}
            onUpdateBazaar={handleUpdateBazaar}
            onDeleteBazaar={handleDeleteBazaar}
            onApproveBazaar={handleApproveBazaar}
            onAddDeposit={handleAddDeposit}
            onUpdateDeposit={handleUpdateDeposit}
            onDeleteDeposit={handleDeleteDeposit}
            onApproveDeposit={handleApproveDeposit}
            onSaveBazaarRoster={handleSaveBazaarRoster}
            onAddMealLeave={handleAddMealLeave}
            onDeleteMealLeave={handleDeleteMealLeave}
            onToast={showToast}
          />
        )}

        {activeTab === 'rent' && (
          <HouseRentTab
            members={state.members}
            activeMonth={state.activeMonth}
            archives={state.archives}
            houseRentPayments={state.houseRentPayments || []}
            settings={state.settings}
            isManagerLocked={isManagerLocked}
            onRequireManagerLogin={() => setShowManagerLoginModal(true)}
            onAddRentPayment={handleAddRentPayment}
            onUpdateRentPayment={handleUpdateRentPayment}
            onDeleteRentPayment={handleDeleteRentPayment}
            onCollectBatchRentPayments={handleCollectBatchRentPayments}
            onSetMemberRentShare={(headId, memberId, amount) => {
              if (!guardManagerAction()) return;
              handleSetExpenseCustomAmount(headId, memberId, amount);
            }}
            onApplyRentHeadFromArchive={handleApplyRentHeadFromArchive}
            onOpenMonthlySummary={() => setActiveTab('summary')}
            onToast={showToast}
          />
        )}

        {activeTab === 'fund' && (
          <EstablishmentFundTab
            members={state.members}
            activeMonth={state.activeMonth}
            archives={state.archives}
            fundTransactions={state.fundTransactions || []}
            settings={state.settings}
            isManagerLocked={isManagerLocked}
            onRequireManagerLogin={() => setShowManagerLoginModal(true)}
            onAddFundTransaction={handleAddFundTransaction}
            onUpdateFundTransaction={handleUpdateFundTransaction}
            onDeleteFundTransaction={handleDeleteFundTransaction}
            onCollectMonthlyEstablishmentShares={handleCollectMonthlyEstablishmentShares}
            onOpenMonthlySummary={() => setActiveTab('summary')}
            onToast={showToast}
          />
        )}

        {activeTab === 'balances' && (
          <DuesCarryForwardTab
            members={state.members}
            activeMonth={state.activeMonth}
            archives={state.archives}
            settings={state.settings}
            isManagerLocked={isManagerLocked}
            onRequireManagerLogin={() => setShowManagerLoginModal(true)}
            onUpdateOpeningBalance={handleUpdateOpeningBalance}
            onBatchUpdateOpeningBalances={handleBatchUpdateOpeningBalances}
            onToggleMemberSettled={handleToggleMemberSettled}
            onToggleArchiveMemberSettled={handleToggleArchiveMemberSettled}
            onOpenMonthlySummary={() => setActiveTab('summary')}
            onToast={showToast}
          />
        )}

        {activeTab === 'summary' && (
          <MonthlySummaryTab
            activeMonth={state.activeMonth}
            archives={state.archives}
            members={state.members}
            fundTransactions={state.fundTransactions || []}
            houseRentPayments={state.houseRentPayments || []}
            settings={state.settings}
            onUpdateExpenseHeadAmount={(headId, amount) => {
              if (!guardManagerAction()) return;
              handleUpdateExpenseHeadAmount(headId, amount);
            }}
            onAddExpenseHead={(name, amount, splitMode) => {
              if (!guardManagerAction()) return;
              handleAddExpenseHead(name, amount, splitMode);
            }}
            onDeleteExpenseHead={(headId) => {
              if (!guardManagerAction()) return;
              handleDeleteExpenseHead(headId);
            }}
            onToggleExpenseMember={(headId, memberId, currentlyParticipating) => {
              if (!guardManagerAction()) return;
              handleToggleExpenseMember(headId, memberId, currentlyParticipating);
            }}
            onToggleExpenseSplitMode={(headId, nextMode) => {
              if (!guardManagerAction()) return;
              handleToggleExpenseSplitMode(headId, nextMode);
            }}
            onSetExpenseCustomAmount={(headId, memberId, amount) => {
              if (!guardManagerAction()) return;
              handleSetExpenseCustomAmount(headId, memberId, amount);
            }}
            onDeleteDayMeals={handleDeleteDayMeals}
            onEditCellMeals={(payload) => {
              if (!guardManagerAction()) return;
              handleEditCellMeals(payload);
            }}
            onSaveCurrentMonthBackup={handleSaveCurrentMonthBackup}
            onUpdateOpeningBalance={handleUpdateOpeningBalance}
            onToggleMemberSettled={handleToggleMemberSettled}
            onResetAndArchiveMonth={handleResetAndArchiveMonth}
            onRestoreArchive={handleRestoreArchive}
            onDeleteArchive={handleDeleteArchive}
            onCollectMonthlyEstablishmentShares={handleCollectMonthlyEstablishmentShares}
            onEnsureEstablishmentHead={(mode) => {
              if (!guardManagerAction()) return;
              handleEnsureEstablishmentHead(mode);
            }}
            onOpenFundTab={() => setActiveTab('fund')}
            isManagerLocked={isManagerLocked}
            onRequireManagerLogin={() => setShowManagerLoginModal(true)}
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
            portalPushes={state.portalPushes || []}
            userEmail={authUser?.email}
            userPhotoUrl={authUser?.photoURL}
            isAuthenticatedAdmin={isAuthenticatedAdmin}
            isManagerLocked={isManagerLocked}
            authLoading={authLoading}
            onSignInWithGoogle={() => void handleSignInWithGoogle()}
            onSignOut={() => void handleSignOut()}
            onRequireManagerLogin={() => setShowManagerLoginModal(true)}
            onUpdateSettings={handleUpdateSettings}
            onAddExpenseTemplate={(name, splitMode) => {
              if (!guardManagerAction()) return;
              handleAddExpenseTemplate(name, splitMode);
            }}
            onToggleExpenseTemplate={(id) => {
              if (!guardManagerAction()) return;
              handleToggleExpenseTemplate(id);
            }}
            onUpdateExpenseTemplate={(id, name, splitMode) => {
              if (!guardManagerAction()) return;
              handleUpdateExpenseTemplate(id, name, splitMode);
            }}
            onDeleteExpenseTemplate={(id) => {
              if (!guardManagerAction()) return;
              handleDeleteExpenseTemplate(id);
            }}
            onAddMember={(name, phone, admissionFee, photoUrl, joinedDate) => {
              if (!guardManagerAction()) return;
              handleAddMember(name, phone, admissionFee, photoUrl, joinedDate);
            }}
            onUpdateMember={(id, name, phone, photoUrl, joinedDate) => {
              if (!guardManagerAction()) return;
              handleUpdateMember(id, name, phone, photoUrl, joinedDate);
            }}
            onToggleMemberEnabled={(id) => {
              if (!guardManagerAction()) return;
              handleToggleMemberEnabled(id);
            }}
            onSetManager={(id) => {
              if (!guardManagerAction()) return;
              handleSetManager(id);
            }}
            onDeleteMember={(id) => {
              if (!guardManagerAction()) return;
              handleDeleteMember(id);
            }}
            onResetAndArchiveMonth={handleResetAndArchiveMonth}
            onImportFullState={(imported) => {
              if (!guardManagerAction()) return;
              handleImportFullState(imported);
            }}
            onTriggerTestReminder={handleTriggerTestReminder}
            onSendPortalPush={handleSendPortalPush}
            onUpdatePortalPush={handleUpdatePortalPush}
            onDeletePortalPush={handleDeletePortalPush}
            onPreviewBorderPortal={() => setIsBorderPreview(true)}
            onToast={showToast}
          />
        )}
      </main>

      {/* Fixed Mobile Bottom Navigation Bar (7 Tabs, Thumb-Zone Friendly) */}
      <nav
        aria-label="মোবাইল নেভিগেশন"
        className="no-print md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200/90 shadow-[0_-2px_12px_rgba(15,23,42,0.05)] pb-safe"
      >
        <div className="grid grid-cols-8 h-[60px]">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center justify-center gap-1 min-h-[44px] active:bg-slate-100/70 transition-colors cursor-pointer ${
                  isActive ? 'text-teal-700' : 'text-slate-500 hover:text-slate-900'
                }`}
              >
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute top-0 left-1/2 -translate-x-1/2 w-6 h-[2.5px] rounded-b-full bg-teal-700"
                  />
                )}
                <Icon className={`w-4 h-4 ${isActive ? 'stroke-[2.3]' : 'stroke-[1.8]'}`} />
                <span className={`text-[9.5px] leading-none whitespace-nowrap ${isActive ? 'font-bold' : 'font-semibold'}`}>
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
        portalPushes={state.portalPushes || []}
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
        onSendPortalPush={handleSendPortalPush}
        onUpdatePortalPush={handleUpdatePortalPush}
        onDeletePortalPush={handleDeletePortalPush}
        onOpenPortalScheduleSettings={() => setActiveTab('settings')}
      />

      {/* Manager Google Login Modal (shown when Manager Lock intercepts an action) */}
      {showManagerLoginModal && (
        <div
          className="no-print fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowManagerLoginModal(false);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">ম্যানেজার লগইন প্রয়োজন</h3>
                  <p className="text-xs text-slate-500">সিকিউরিটি লক চালু রয়েছে</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowManagerLoginModal(false)}
                aria-label="বন্ধ করুন"
                className="p-2 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              এডিট, ডিলিট, মাস রিসেট, ব্যাকআপ রিস্টোর ও সেটিংস পরিবর্তনের জন্য অনুমোদিত ম্যানেজার
              Google অ্যাকাউন্ট (
              <strong className="font-mono-num text-slate-900 break-all">{BOOTSTRAPPED_ADMIN_EMAIL}</strong>)
              দিয়ে সাইন ইন করুন।
            </p>
            {authUser?.email && !isAuthenticatedAdmin && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                বর্তমান লগইন ({authUser.email}) অনুমোদিত ম্যানেজার ইমেইল নয়। অন্য অ্যাকাউন্ট নির্বাচন
                করুন।
              </div>
            )}
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowManagerLoginModal(false)}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs sm:text-sm font-semibold text-slate-700"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={authLoading}
                onClick={() => void handleSignInWithGoogle()}
                className="flex-[1.6] min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                {authLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LogIn className="w-4 h-4" />
                )}
                Google সাইন ইন
              </button>
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator />

      {/* Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-6 right-3 left-3 md:left-auto md:max-w-sm z-50 flex justify-center md:justify-end pointer-events-none"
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
