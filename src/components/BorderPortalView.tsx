import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Calendar,
  CalendarOff,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CopyPlus,
  Download,
  Flame,
  Image as ImageIcon,
  List,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShoppingBasket,
  Trash2,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import {
  AppSettings,
  BazaarEntry,
  DailyMealEntry,
  DepositEntry,
  MealLeave,
  MealUpdateLog,
  Member,
  MonthData,
  PortalPushNotification,
} from '../types';
import {
  calculateDailySummary,
  calculateMonthlySummary,
  getBazaarPaymentSplit,
  getMemberAdvanceBalances,
  isGasLinkedDeposit,
  isPendingApproval,
  round2,
} from '../utils/calculations';
import {
  getActiveLeaveForMember,
  getBazaarDutyMember,
} from '../utils/rosterAndMedia';
import { BazaarItemPickerModal } from './BazaarItemPickerModal';
import { MemberAvatar } from './MemberAvatar';
import { PWAInstallButton } from './PWAInstallButton';
import { ReceiptPhotoPicker } from './ReceiptPhotoPicker';
import {
  getEffectiveBazaarCatalog,
  getEffectiveBazaarPickerMode,
} from '../utils/bazaarCatalog';
import {
  checkIsLateEntry,
  formatBengaliDate,
  formatBengaliMonth,
  formatMealCount,
  formatMealNum,
  formatTaka,
  formatTime12Bn,
  getDhakaClockDisplay,
  getDhakaDateString,
  getDhakaTimeString,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  shiftDateString,
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildDailyReportText,
  buildMailtoUrl,
  buildWhatsAppShareUrl,
  CapturedReportPng,
  captureReportCardPng,
  copyTextToClipboard,
  ensureNotificationAudioUnlocked,
  formatUpdateLogSentence,
  playReminderChime,
  sanitizeWhatsAppGroupUrl,
  showNativeAppNotification,
} from '../utils/exports';
import {
  formatAlignedKeyValueBlock,
  formatAlignedTextTable,
  wrapCodeBlock,
} from '../utils/textTable';
import { PORTAL_FIREBASE_TARGETS } from '../firebase';
import { DEFAULT_OWNER_ID } from '../services/firestoreSync';
import {
  getCurrentWebPushStatus,
  subscribeToRealWebPush,
  WebPushStatus,
} from '../utils/webPushClient';

interface BorderPortalViewProps {
  members: Member[];
  mealsByDate: Record<string, Record<string, DailyMealEntry>>;
  updateLogsByDate?: Record<string, MealUpdateLog[]>;
  bazaarEntries: BazaarEntry[];
  deposits?: DepositEntry[];
  activeMonth?: MonthData;
  mealLeaves?: MealLeave[];
  portalPushes?: PortalPushNotification[];
  advanceCashAvailable?: number;
  settings: AppSettings;
  isPreviewFromManager?: boolean;
  onExitPreview?: () => void;
  userEmail?: string | null;
  onSignOut?: () => void;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
  onSaveMealAndDeposit: (payload: {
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
    saved: boolean;
    shouldOfferEmail: boolean;
    updateLog?: MealUpdateLog;
  };
  onAddBazaar: (entry: {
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
  }) => void;
  onUpdateBazaar?: (entry: {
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
  onDeleteBazaar?: (id: string) => void;
  onUpdateDeposit?: (entry: {
    id: string;
    date: string;
    memberId: string;
    amount: number;
    note?: string;
  }) => void;
  onDeleteDeposit?: (id: string) => void;
  onAddMealLeave?: (leave: {
    memberId: string;
    startDate: string;
    endDate: string;
    reason?: string;
  }) => void;
  onDeleteMealLeave?: (leaveId: string) => void;
}

type PortalMode = 'meal' | 'leave' | 'bazaar';
const MORNING_QUICK_VALUES = [0.5, 1, 1.5, 2] as const;
const MAIN_MEAL_QUICK_VALUES = [1, 2, 3, 4] as const;
const LEAVE_DURATION_PRESETS = [1, 2, 3, 4, 7];

function countInclusiveDays(start: string, end: string): number {
  if (!start || !end) return 0;
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (Number.isNaN(s) || Number.isNaN(e) || e < s) return 0;
  return Math.floor((e - s) / 86400000) + 1;
}

const PORTAL_SEEN_PUSHES_KEY = 'messkhata_portal_seen_pushes_v1';
const PORTAL_READ_DRAWER_KEY = 'messkhata_portal_drawer_read_v1';
const PORTAL_SCHED_FIRED_PREFIX = 'messkhata_portal_sched_fired_';
const PORTAL_SOUND_ENABLED_KEY = 'messkhata_portal_sound_enabled_v1';

function parseHHMMToMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (Number.isNaN(h) || Number.isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

function readStoredIdList(key: string): string[] {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function writeStoredIdList(key: string, ids: string[]): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(ids.slice(-60)));
  } catch {
    // Ignore storage errors
  }
}

export const BorderPortalView: React.FC<BorderPortalViewProps> = ({
  members,
  mealsByDate,
  updateLogsByDate = {},
  bazaarEntries,
  deposits = [],
  activeMonth,
  mealLeaves = [],
  portalPushes = [],
  settings,
  isPreviewFromManager = false,
  onExitPreview,
  userEmail,
  onSignOut,
  onToast,
  onSaveMealAndDeposit,
  onAddBazaar,
  onUpdateBazaar,
  onDeleteBazaar,
  onUpdateDeposit,
  onDeleteDeposit,
  onAddMealLeave,
  onDeleteMealLeave,
}) => {
  const reportCardRef = useRef<HTMLDivElement>(null);
  const [cameFromManager] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('from') === 'manager') {
        return true;
      }
      return window.sessionStorage.getItem('messkhata_portal_from_manager') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('from') === 'manager') {
        window.sessionStorage.setItem('messkhata_portal_from_manager', '1');
        window.history.replaceState({}, '', '/border/');
      }
    } catch {
      // Ignore history/storage errors
    }
  }, []);

  const showManagerBackBtn = Boolean(isPreviewFromManager || cameFromManager);
  const handleExitToManager = () => {
    try {
      window.sessionStorage.removeItem('messkhata_portal_from_manager');
    } catch {
      // Ignore storage errors
    }
    if (isPreviewFromManager && onExitPreview) {
      onExitPreview();
    } else if (typeof window !== 'undefined') {
      window.location.assign('/');
    }
  };

  const activeMembers = useMemo(
    () => [...members].filter((m) => m.enabled).sort((a, b) => a.order - b.order),
    [members]
  );

  const [portalMode, setPortalMode] = useState<PortalMode>('meal');
  const [date, setDate] = useState<string>(() => getDhakaDateString());
  const [memberId, setMemberId] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('messkhata_border_last_member_id');
      if (saved && activeMembers.some((m) => m.id === saved)) return saved;
    } catch {
      // Ignore storage access errors
    }
    return activeMembers[0]?.id || '';
  });
  const [nowClock, setNowClock] = useState<string>(() => getDhakaClockDisplay());

  // Meal Entry state
  const [morningInput, setMorningInput] = useState<string>('');
  const [noonInput, setNoonInput] = useState<string>('');
  const [nightInput, setNightInput] = useState<string>('');
  const [depositInput, setDepositInput] = useState<string>('');
  const [markAsUpdateReport, setMarkAsUpdateReport] = useState<boolean>(false);
  const [lastSavedNotice, setLastSavedNotice] = useState<string | null>(null);
  const [lastMealWaText, setLastMealWaText] = useState<string | null>(null);
  const [lateEmailInfo, setLateEmailInfo] = useState<{
    subject: string;
    body: string;
    summaryText: string;
  } | null>(null);

  // Live Daily Report PNG / WhatsApp Share State
  const [downloadingPng, setDownloadingPng] = useState(false);
  const [sharingWhatsApp, setSharingWhatsApp] = useState(false);
  const [preparedSharePng, setPreparedSharePng] = useState<CapturedReportPng | null>(null);
  const [waFallbackReady, setWaFallbackReady] = useState(false);
  const [canNativeFileShare, setCanNativeFileShare] = useState(false);
  const [copiedReportText, setCopiedReportText] = useState(false);
  const [fontsReadyTick, setFontsReadyTick] = useState(0);

  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (active) setFontsReadyTick((t) => t + 1);
      });
    }
    return () => {
      active = false;
    };
  }, []);
  const [historyChunkTab, setHistoryChunkTab] = useState<0 | 1 | 2>(() => {
    const dayNum = Number(getDhakaDateString().split('-')[2] || '1');
    if (dayNum <= 10) return 0;
    if (dayNum <= 20) return 1;
    return 2;
  });
  const [memberHistoryTab, setMemberHistoryTab] = useState<
    'meal' | 'bazaar' | 'deposit' | 'summary'
  >('meal');
  const [previewReceipt, setPreviewReceipt] = useState<{ title: string; image: string } | null>(
    null
  );
  const memberHistorySectionRef = useRef<HTMLElement | null>(null);

  // Bazaar Entry state
  const [bazaarDate, setBazaarDate] = useState<string>(() => getDhakaDateString());
  const [paymentSource, setPaymentSource] = useState<'cash' | 'advance'>('cash');
  const [bazaarCategory, setBazaarCategory] = useState<'bazaar' | 'gas'>('bazaar');
  const [bazaarDesc, setBazaarDesc] = useState<string>('');
  const [bazaarAmount, setBazaarAmount] = useState<string>('');
  const [bazaarReceipt, setBazaarReceipt] = useState<string>('');
  const [uploadingReceipt, setUploadingReceipt] = useState<boolean>(false);
  const [bazaarSavedNotice, setBazaarSavedNotice] = useState<string | null>(null);
  const [lastBazaarWaText, setLastBazaarWaText] = useState<string | null>(null);
  const [editingBazaarId, setEditingBazaarId] = useState<string | null>(null);
  const [confirmDeleteBazaarId, setConfirmDeleteBazaarId] = useState<string | null>(null);
  const [editingDepositId, setEditingDepositId] = useState<string | null>(null);
  const [editDepositDate, setEditDepositDate] = useState<string>('');
  const [editDepositAmount, setEditDepositAmount] = useState<string>('');
  const [editDepositNote, setEditDepositNote] = useState<string>('');
  const [confirmDeleteDepositId, setConfirmDeleteDepositId] = useState<string | null>(null);
  const [showItemPicker, setShowItemPicker] = useState<boolean>(false);
  const bazaarFormSectionRef = useRef<HTMLElement | null>(null);
  const showMemberPhotos = settings.showMemberPhotos !== false;
  const bazaarCatalog = useMemo(() => getEffectiveBazaarCatalog(settings), [settings]);
  const bazaarPickerMode = getEffectiveBazaarPickerMode(settings);

  // Multi-day Meal-Off / Leave state
  const [leaveStartDate, setLeaveStartDate] = useState<string>(() =>
    shiftDateString(getDhakaDateString(), 1)
  );
  const [leaveEndDate, setLeaveEndDate] = useState<string>(() =>
    shiftDateString(getDhakaDateString(), 3)
  );
  const [leaveReason, setLeaveReason] = useState<string>('');
  const [leaveSavedNotice, setLeaveSavedNotice] = useState<string | null>(null);
  const [lastLeaveWaText, setLastLeaveWaText] = useState<string | null>(null);
  const [confirmCancelLeaveId, setConfirmCancelLeaveId] = useState<string | null>(null);
  const [showPastLeaves, setShowPastLeaves] = useState<boolean>(false);

  const [pendingFutureMeal, setPendingFutureMeal] = useState<{
    morning: number | null;
    noon: number | null;
    night: number | null;
    depositAmount: number | null;
  } | null>(null);

  // Portal Notification state (Scheduled 09:00 reminder + Instant Manager Push)
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const [portalBellOpen, setPortalBellOpen] = useState<boolean>(false);
  const [portalAlertBanner, setPortalAlertBanner] = useState<{
    id: string;
    source: 'schedule' | 'push';
    title: string;
    message: string;
    time: string;
  } | null>(null);
  const [readDrawerIds, setReadDrawerIds] = useState<string[]>(() =>
    readStoredIdList(PORTAL_READ_DRAWER_KEY)
  );
  const [portalLocalSound, setPortalLocalSound] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(PORTAL_SOUND_ENABLED_KEY) !== '0';
    } catch {
      return true;
    }
  });
  const [dismissedPermissionPrompt, setDismissedPermissionPrompt] = useState<boolean>(false);
  const [webPushStatus, setWebPushStatus] = useState<WebPushStatus>('default');
  const [subscribingPush, setSubscribingPush] = useState<boolean>(false);
  const firedSchedRef = useRef<Set<string>>(new Set());
  const seenPushIdsRef = useRef<Set<string>>(new Set(readStoredIdList(PORTAL_SEEN_PUSHES_KEY)));
  const pushesInitializedRef = useRef<boolean>(false);

  const togglePortalLocalSound = useCallback(() => {
    setPortalLocalSound((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(PORTAL_SOUND_ENABLED_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      if (next) {
        ensureNotificationAudioUnlocked();
        playReminderChime();
      }
      if (onToast) {
        onToast(
          next
            ? '🔊 পোর্টাল নোটিফিকেশন সাউন্ড চালু হয়েছে!'
            : '🔇 পোর্টাল নোটিফিকেশন সাউন্ড বন্ধ (সাইলেন্ট) করা হয়েছে।',
          'info'
        );
      }
      return next;
    });
  }, [onToast]);

  useEffect(() => {
    const unlock = () => ensureNotificationAudioUnlocked();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (activeMembers.length > 0 && !activeMembers.some((m) => m.id === memberId)) {
      let preferredId = activeMembers[0].id;
      try {
        const saved = window.localStorage.getItem('messkhata_border_last_member_id');
        if (saved && activeMembers.some((m) => m.id === saved)) {
          preferredId = saved;
        }
      } catch {
        // Ignore storage errors
      }
      setMemberId(preferredId);
    }
  }, [activeMembers, memberId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowClock(getDhakaClockDisplay());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const configuredPortalTimes = useMemo(() => {
    const raw =
      Array.isArray(settings.portalReminderTimes) && settings.portalReminderTimes.length > 0
        ? settings.portalReminderTimes
        : ['09:00'];
    return raw.filter((t) => /^\d{1,2}:\d{2}$/.test(t.trim()));
  }, [settings.portalReminderTimes]);

  const unreadPushCount = useMemo(
    () => portalPushes.filter((p) => !readDrawerIds.includes(p.id)).length,
    [portalPushes, readDrawerIds]
  );

  const postMessageToPortalSW = useCallback(async (payload: Record<string, unknown>) => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
    try {
      let reg = await navigator.serviceWorker.getRegistration('/border/');
      if (
        !reg &&
        typeof document !== 'undefined' &&
        document.documentElement?.dataset?.portalMode === 'border'
      ) {
        reg = await navigator.serviceWorker.register('/portal-sw.js', { scope: '/border/' });
      }
      const targetWorker = reg?.active || reg?.waiting || reg?.installing;
      if (targetWorker) {
        targetWorker.postMessage(payload);
      }
      return reg || null;
    } catch {
      return null;
    }
  }, []);

  const syncConfigToPortalSW = useCallback(
    async (triggerCheck = false) => {
      const reg = await postMessageToPortalSW({
        type: 'SYNC_PORTAL_CONFIG',
        config: {
          messName: settings.messName,
          portalReminderEnabled: settings.portalReminderEnabled !== false,
          portalReminderTimes: configuredPortalTimes,
          portalReminderTitle:
            settings.portalReminderTitle?.trim() || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার',
          portalReminderMessage:
            settings.portalReminderMessage?.trim() ||
            'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।',
          portalReminderSound: settings.portalReminderSound !== false,
          portalLocalSound,
          projectId: PORTAL_FIREBASE_TARGETS.projectId,
          databaseId: PORTAL_FIREBASE_TARGETS.databaseId,
          apiKey: PORTAL_FIREBASE_TARGETS.apiKey,
        },
        markSchedKeys: Array.from(firedSchedRef.current).map((k) =>
          k.replace(PORTAL_SCHED_FIRED_PREFIX, '')
        ),
        markPushIds: Array.from(seenPushIdsRef.current),
      });
      if (triggerCheck && reg) {
        const target = reg.active || reg.waiting;
        if (target) {
          target.postMessage({ type: 'CHECK_PORTAL_NOTIFICATIONS_NOW' });
        }
      }
      return reg;
    },
    [
      postMessageToPortalSW,
      settings.messName,
      settings.portalReminderEnabled,
      settings.portalReminderTitle,
      settings.portalReminderMessage,
      settings.portalReminderSound,
      configuredPortalTimes,
      portalLocalSound,
    ]
  );

  useEffect(() => {
    void syncConfigToPortalSW(false);
  }, [syncConfigToPortalSW]);

  // Keep real closed-app VAPID Web Push status & subscription synced for Border Portal
  useEffect(() => {
    let active = true;
    const syncPush = async () => {
      const status = await getCurrentWebPushStatus('portal');
      if (!active) return;
      setWebPushStatus(status);
      if (notifPermission === 'granted') {
        const res = await subscribeToRealWebPush('portal', DEFAULT_OWNER_ID, memberId, false);
        if (active) setWebPushStatus(res.status);
      }
    };
    void syncPush();
    return () => {
      active = false;
    };
  }, [notifPermission, memberId]);

  const handleRequestPortalNotifications = async () => {
    ensureNotificationAudioUnlocked();
    if (typeof window === 'undefined' || !('Notification' in window)) {
      const status = await getCurrentWebPushStatus('portal');
      setWebPushStatus(status);
      if (onToast) {
        onToast(
          status === 'ios-needs-homescreen'
            ? 'iPhone/iPad-এ ব্যাকগ্রাউন্ড পুশ পেতে আগে Share -> Add to Home Screen করে অ্যাপ ওপেন করুন।'
            : 'এই ব্রাউজারে নেটিভ নোটিফিকেশন সাপোর্ট করে না; ইন-অ্যাপ অ্যালার্ট কাজ করবে।',
          'info'
        );
      }
      return;
    }
    setSubscribingPush(true);
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        setDismissedPermissionPrompt(true);
        const reg = await syncConfigToPortalSW(true);
        if (reg && 'periodicSync' in reg) {
          try {
            const pSync = (reg as ServiceWorkerRegistration & {
              periodicSync?: {
                register: (tag: string, options?: { minInterval: number }) => Promise<void>;
              };
            }).periodicSync;
            if (pSync) {
              await pSync.register('messkhata-portal-reminder', {
                minInterval: 15 * 60 * 1000,
              });
            }
          } catch {
            // Periodic Background Sync is optional across browsers
          }
        }
        const pushRes = await subscribeToRealWebPush('portal', DEFAULT_OWNER_ID, memberId, false);
        setWebPushStatus(pushRes.status);
        playReminderChime();
        void showNativeAppNotification({
          title: `🔔 ${settings.messName} রিয়েল-টাইম পুশ চালু`,
          body: 'অ্যাপ পুরোপুরি বন্ধ থাকলেও নির্ধারিত সময় ও ম্যানেজারের মেসেজ সাথে সাথে পৌঁছে যাবে।',
          tag: 'messkhata_portal_enabled',
          isPortal: true,
        });
        if (onToast) {
          onToast(
            pushRes.status === 'subscribed'
              ? '🔔 রিয়েল-টাইম ব্যাকগ্রাউন্ড পুশ চালু হয়েছে (অ্যাপ বন্ধ থাকলেও নোটিফিকেশন আসবে)!'
              : '🔔 ভাসমান পোর্টাল নোটিফিকেশন চালু হয়েছে!',
            'success'
          );
        }
      } else if (onToast) {
        setWebPushStatus('denied');
        onToast('নোটিফিকেশন অনুমতি দেওয়া হয়নি; ইন-অ্যাপ অ্যালার্ট চালু থাকবে।', 'info');
      }
    } catch {
      if (onToast) onToast('নোটিফিকেশন চালু করা যায়নি।', 'error');
    } finally {
      setSubscribingPush(false);
    }
  };

  const handleTestPortalNotification = () => {
    ensureNotificationAudioUnlocked();
    const nowTime = getDhakaTimeString();
    const baseTitle =
      settings.portalReminderTitle?.trim() || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার';
    const title = `${baseTitle} — ${settings.messName}`;
    const msg =
      settings.portalReminderMessage?.trim() ||
      'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।';
    const shouldPlay = settings.portalReminderSound !== false && portalLocalSound;

    setPortalAlertBanner({
      id: `test_${Date.now()}`,
      source: 'schedule',
      title,
      message: msg,
      time: nowTime,
    });
    if (shouldPlay) {
      playReminderChime();
    }
    void showNativeAppNotification({
      title,
      body: msg,
      tag: `messkhata_portal_test_${Date.now()}`,
      isPortal: true,
      silent: !shouldPlay,
    });
  };

  const markAllPortalPushesRead = useCallback(() => {
    if (portalPushes.length === 0) return;
    const merged = Array.from(new Set([...readDrawerIds, ...portalPushes.map((p) => p.id)]));
    setReadDrawerIds(merged);
    writeStoredIdList(PORTAL_READ_DRAWER_KEY, merged);
  }, [portalPushes, readDrawerIds]);

  // Scheduled Portal Reminder Checker (default 09:00 Asia/Dhaka, configurable in Main App)
  useEffect(() => {
    if (settings.portalReminderEnabled === false) return;
    if (configuredPortalTimes.length === 0) return;

    const checkPortalSchedule = () => {
      const today = getDhakaDateString();
      const nowHHMM = getDhakaTimeString();
      const nowMins = parseHHMMToMinutes(nowHHMM);
      if (nowMins === null) return;

      for (const rTime of configuredPortalTimes) {
        const schedMins = parseHHMMToMinutes(rTime);
        if (schedMins === null) continue;
        const diff = nowMins - schedMins;
        // Fire on exact minute OR if opened within 45 mins after scheduled time (and not fired yet today)
        if (diff < 0 || diff > 45) continue;

        const storageKey = `${PORTAL_SCHED_FIRED_PREFIX}${today}_${rTime}`;
        let alreadyFired = firedSchedRef.current.has(storageKey);
        if (!alreadyFired) {
          try {
            alreadyFired = window.localStorage.getItem(storageKey) === '1';
          } catch {
            // Ignore storage errors
          }
        }
        if (alreadyFired) continue;

        firedSchedRef.current.add(storageKey);
        try {
          window.localStorage.setItem(storageKey, '1');
        } catch {
          // Ignore storage errors
        }
        void postMessageToPortalSW({ type: 'MARK_PORTAL_FIRED', schedKey: `${today}_${rTime}` });

        const customTitle =
          settings.portalReminderTitle?.trim() || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার';
        const title = `${customTitle} (${formatTime12Bn(rTime)})`;
        const msg =
          settings.portalReminderMessage?.trim() ||
          'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।';
        const shouldPlay = settings.portalReminderSound !== false && portalLocalSound;

        setPortalAlertBanner({
          id: `sched_${today}_${rTime}`,
          source: 'schedule',
          title,
          message: msg,
          time: nowHHMM,
        });
        if (shouldPlay) {
          playReminderChime();
        }
        void showNativeAppNotification({
          title: `${title} — ${settings.messName}`,
          body: msg,
          tag: `messkhata_portal_sched_${today}_${rTime}`,
          isPortal: true,
          silent: !shouldPlay,
        });
        break;
      }
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        checkPortalSchedule();
        void postMessageToPortalSW({ type: 'CHECK_PORTAL_NOTIFICATIONS_NOW' });
      }
    };

    checkPortalSchedule();
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    const interval = window.setInterval(checkPortalSchedule, 15000);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.clearInterval(interval);
    };
  }, [
    settings.portalReminderEnabled,
    settings.portalReminderTitle,
    settings.portalReminderMessage,
    settings.portalReminderSound,
    settings.messName,
    portalLocalSound,
    configuredPortalTimes,
    postMessageToPortalSW,
  ]);

  // Keep active push banner text updated if edited in Main App
  useEffect(() => {
    setPortalAlertBanner((prev) => {
      if (!prev || prev.source !== 'push') return prev;
      const updated = portalPushes.find((p) => p.id === prev.id);
      if (!updated) return prev;
      if (
        updated.title === prev.title &&
        updated.message === prev.message &&
        (updated.time || prev.time) === prev.time
      ) {
        return prev;
      }
      return {
        ...prev,
        title: updated.title,
        message: updated.message,
        time: updated.time || prev.time,
      };
    });
  }, [portalPushes]);

  // Real-time Instant Push Listener (Manager App -> Border Portal App)
  useEffect(() => {
    if (portalPushes.length === 0) {
      pushesInitializedRef.current = true;
      return;
    }

    const nowMs = Date.now();
    const unseen = portalPushes.filter((p) => !seenPushIdsRef.current.has(p.id));
    if (unseen.length === 0) {
      pushesInitializedRef.current = true;
      return;
    }

    const freshToPop = unseen.filter((p) => {
      if (pushesInitializedRef.current) return true;
      const ts = Date.parse(p.createdAt);
      return !Number.isNaN(ts) && nowMs - ts <= 15 * 60 * 1000;
    });

    // Mark all currently loaded pushes as seen so they don't re-alert on reload
    for (const p of unseen) {
      seenPushIdsRef.current.add(p.id);
    }
    writeStoredIdList(PORTAL_SEEN_PUSHES_KEY, Array.from(seenPushIdsRef.current));
    pushesInitializedRef.current = true;

    if (freshToPop.length > 0) {
      const latest = freshToPop[0];
      void postMessageToPortalSW({ type: 'MARK_PORTAL_FIRED', pushId: latest.id });
      const shouldPlay = latest.playSound !== false && portalLocalSound;
      setPortalAlertBanner({
        id: latest.id,
        source: 'push',
        title: latest.title,
        message: latest.message,
        time: latest.time || getDhakaTimeString(),
      });
      if (shouldPlay) {
        playReminderChime();
      }
      void showNativeAppNotification({
        title: `${latest.title} — ${settings.messName}`,
        body: latest.message,
        tag: `messkhata_portal_push_${latest.id}`,
        isPortal: true,
        silent: !shouldPlay,
      });
    }
  }, [portalPushes, settings.messName, portalLocalSound, postMessageToPortalSW]);

  const todayDhaka = getDhakaDateString();
  const tomorrowDhaka = shiftDateString(todayDhaka, 1);
  const isPortalMealEntryEnabled = settings.borderPortalEnabled !== false;
  const dateMode = settings.borderPortalDateMode || 'today_tomorrow';
  const minAllowedDate = dateMode === 'any' ? undefined : todayDhaka;
  const maxAllowedDate =
    dateMode === 'today_only'
      ? todayDhaka
      : dateMode === 'today_tomorrow'
      ? tomorrowDhaka
      : undefined;

  const isDateAllowed = useCallback(
    (d: string) => {
      if (minAllowedDate && d < minAllowedDate) return false;
      if (maxAllowedDate && d > maxAllowedDate) return false;
      return true;
    },
    [minAllowedDate, maxAllowedDate]
  );

  // Clamp date automatically when dateMode changes
  useEffect(() => {
    if (!isDateAllowed(date)) {
      setDate(todayDhaka);
    }
  }, [date, isDateAllowed, todayDhaka]);

  const selectedMember = activeMembers.find((m) => m.id === memberId);
  const selectedMemberLeave = useMemo(
    () => getActiveLeaveForMember(mealLeaves, memberId, date),
    [mealLeaves, memberId, date]
  );
  const yesterdayMemberMeal = memberId
    ? mealsByDate[shiftDateString(date, -1)]?.[memberId]
    : undefined;
  const dutyToday = useMemo(
    () => getBazaarDutyMember(date, members, settings.bazaarRoster, mealLeaves),
    [date, members, settings.bazaarRoster, mealLeaves]
  );
  const depositAmountById = useMemo(() => {
    const map = new Map<string, number>();
    for (const dep of deposits) {
      map.set(dep.id, Math.max(0, Number(dep.amount) || 0));
    }
    return map;
  }, [deposits]);
  const memberAdvanceMap = useMemo(
    () => getMemberAdvanceBalances(bazaarEntries, deposits),
    [bazaarEntries, deposits]
  );
  const selectedMemberAdv = Math.max(0, round2(memberAdvanceMap[memberId]?.available ?? 0));
  const parsedPortalBazaarAmt = parseBnOrEnNumber(bazaarAmount);
  const hasValidPortalBazaarAmt = !Number.isNaN(parsedPortalBazaarAmt) && parsedPortalBazaarAmt > 0;
  const cleanPortalBazaarAmt = hasValidPortalBazaarAmt ? round2(parsedPortalBazaarAmt) : 0;
  const portalNoAdvance = paymentSource === 'advance' && selectedMemberAdv <= 0;
  const portalIsSplit =
    paymentSource === 'advance' &&
    selectedMemberAdv > 0 &&
    hasValidPortalBazaarAmt &&
    cleanPortalBazaarAmt > selectedMemberAdv;
  const portalAdvUsed =
    paymentSource === 'advance' ? round2(Math.min(cleanPortalBazaarAmt, selectedMemberAdv)) : 0;
  const portalCashSplit =
    paymentSource === 'advance'
      ? round2(Math.max(0, cleanPortalBazaarAmt - portalAdvUsed))
      : cleanPortalBazaarAmt;
  const portalRemainingAdv = round2(Math.max(0, selectedMemberAdv - portalAdvUsed));
  const dayMeals = mealsByDate[date] || {};
  const dayLogs = updateLogsByDate[date] || [];
  const hasUpdates = dayLogs.length > 0;
  const isUpdateMode = hasUpdates;
  const existingEntry = memberId ? dayMeals[memberId] : undefined;
  const hasExistingMealEntry = Boolean(
    existingEntry &&
      ((existingEntry.morning !== null && existingEntry.morning > 0) ||
        (existingEntry.noon !== null && existingEntry.noon > 0) ||
        (existingEntry.night !== null && existingEntry.night > 0) ||
        Boolean(existingEntry.updatedAt))
  );

  // Auto-prefill previously saved meals for selected member & date so user can edit directly
  // Auto-check the update report checkbox when editing an existing entry on the same date
  useEffect(() => {
    setMorningInput(
      existingEntry?.morning !== null &&
        existingEntry?.morning !== undefined &&
        existingEntry.morning > 0
        ? toBnDigits(String(existingEntry.morning))
        : ''
    );
    setNoonInput(
      existingEntry?.noon !== null &&
        existingEntry?.noon !== undefined &&
        existingEntry.noon > 0
        ? toBnDigits(String(existingEntry.noon))
        : ''
    );
    setNightInput(
      existingEntry?.night !== null &&
        existingEntry?.night !== undefined &&
        existingEntry.night > 0
        ? toBnDigits(String(existingEntry.night))
        : ''
    );
    setDepositInput('');
    setMarkAsUpdateReport(hasExistingMealEntry);
  }, [
    memberId,
    date,
    hasExistingMealEntry,
    existingEntry?.morning,
    existingEntry?.noon,
    existingEntry?.night,
  ]);

  // Keep the 10-day history tab aligned when user changes the selected date
  useEffect(() => {
    const dayNum = Number(date.split('-')[2] || '1');
    if (dayNum >= 1 && dayNum <= 10) setHistoryChunkTab(0);
    else if (dayNum <= 20) setHistoryChunkTab(1);
    else setHistoryChunkTab(2);
  }, [date]);

  // Selected member's all-days date-wise meal history split into 3 ten-day tabs (১-১০, ১১-২০, ২১-শেষ)
  const memberMealHistory = useMemo(() => {
    const existingKeys = Object.keys(mealsByDate)
      .filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))
      .sort((a, b) => a.localeCompare(b));
    const dateMonth = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? date.slice(0, 7)
      : getDhakaDateString().slice(0, 7);
    const monthKey =
      existingKeys.length === 0 || existingKeys.some((k) => k.startsWith(dateMonth))
        ? dateMonth
        : existingKeys[existingKeys.length - 1].slice(0, 7);

    const [yStr, mStr] = monthKey.split('-');
    const yearNum = Number(yStr) || 2026;
    const monthNum = Number(mStr) || 1;
    const daysInMonth = new Date(yearNum, monthNum, 0).getDate();

    type HistoryRow = {
      dateKey: string;
      dayNum: number;
      morning: number | null;
      noon: number | null;
      night: number | null;
      total: number;
      onLeave: boolean;
    };

    const allRows: HistoryRow[] = [];
    let totalMorning = 0;
    let totalNoon = 0;
    let totalNight = 0;
    let eatenDays = 0;

    for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
      const dd = String(dayNum).padStart(2, '0');
      const dateKey = `${monthKey}-${dd}`;
      const entry = memberId ? mealsByDate[dateKey]?.[memberId] : undefined;
      const m =
        entry?.morning !== null && entry?.morning !== undefined && entry.morning > 0
          ? entry.morning
          : null;
      const n =
        entry?.noon !== null && entry?.noon !== undefined && entry.noon > 0 ? entry.noon : null;
      const ni =
        entry?.night !== null && entry?.night !== undefined && entry.night > 0
          ? entry.night
          : null;
      const total = round2((m ?? 0) + (n ?? 0) + (ni ?? 0));
      if (m) totalMorning = round2(totalMorning + m);
      if (n) totalNoon = round2(totalNoon + n);
      if (ni) totalNight = round2(totalNight + ni);
      if (total > 0) eatenDays += 1;

      allRows.push({
        dateKey,
        dayNum,
        morning: m,
        noon: n,
        night: ni,
        total,
        onLeave: memberId ? Boolean(getActiveLeaveForMember(mealLeaves, memberId, dateKey)) : false,
      });
    }

    const buildChunk = (index: 0 | 1 | 2, startDay: number, endDay: number) => {
      const rows = allRows.slice(startDay - 1, endDay);
      const cMorning = round2(rows.reduce((acc, r) => acc + (r.morning ?? 0), 0));
      const cNoon = round2(rows.reduce((acc, r) => acc + (r.noon ?? 0), 0));
      const cNight = round2(rows.reduce((acc, r) => acc + (r.night ?? 0), 0));
      const cTotal = round2(cMorning + cNoon + cNight);
      return {
        index,
        startDay,
        endDay,
        label: `${toBnDigits(startDay)}–${toBnDigits(endDay)} তারিখ`,
        shortLabel: `${toBnDigits(startDay)}–${toBnDigits(endDay)}`,
        rows,
        morning: cMorning,
        noon: cNoon,
        night: cNight,
        total: cTotal,
      };
    };

    const chunks = [
      buildChunk(0, 1, Math.min(10, daysInMonth)),
      buildChunk(1, 11, Math.min(20, daysInMonth)),
      buildChunk(2, 21, daysInMonth),
    ] as const;

    return {
      monthKey,
      daysInMonth,
      chunks,
      totalMorning,
      totalNoon,
      totalNight,
      grandTotal: round2(totalMorning + totalNoon + totalNight),
      eatenDays,
    };
  }, [mealsByDate, mealLeaves, memberId, date]);

  const activeHistoryChunk = memberMealHistory.chunks[historyChunkTab] || memberMealHistory.chunks[0];

  const dailySummary = useMemo(
    () => calculateDailySummary(members, dayMeals),
    [members, dayMeals]
  );

  const reportText = useMemo(
    () =>
      buildDailyReportText(date, dailySummary, dayLogs, settings, isUpdateMode, {
        format: 'whatsapp',
      }),
    [date, dailySummary, dayLogs, settings, isUpdateMode, fontsReadyTick]
  );

  const whatsappTextUrl = useMemo(() => buildWhatsAppShareUrl(reportText), [reportText]);
  const directManagerWaUrl = useMemo(
    () =>
      settings.managerWhatsApp.trim()
        ? buildWhatsAppShareUrl(reportText, settings.managerWhatsApp)
        : null,
    [reportText, settings.managerWhatsApp]
  );

  const lateStatus = useMemo(
    () =>
      checkIsLateEntry(date, settings.cutoffTimes, settings.morningDeadline, {
        morning: true,
        noon: true,
        night: true,
      }),
    [date, settings.cutoffTimes, settings.morningDeadline, nowClock]
  );

  // Selected member's full monthly bazaar, gas & deposit summary (matches calculations.ts)
  const memberFinanceSummary = useMemo(() => {
    const gasLinkedDepositIds = new Set(
      bazaarEntries
        .filter((b) => b.category === 'gas' && !isPendingApproval(b))
        .map((g) => g.linkedDepositId)
        .filter((id): id is string => Boolean(id))
    );

    const bazaarList = [...bazaarEntries]
      .filter((b) => b.memberId === memberId)
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));

    let pureBazaarTotal = 0;
    let pureBazaarCount = 0;
    let gasBazaarTotal = 0;
    let gasBazaarCount = 0;
    let bazaarAdvanceUsed = 0;
    let bazaarOwnPocket = 0;
    let pendingBazaarCount = 0;

    for (const item of bazaarList) {
      if (isPendingApproval(item)) {
        pendingBazaarCount += 1;
        continue;
      }
      const amt = Math.max(0, Number(item.amount) || 0);
      const split = getBazaarPaymentSplit(item, depositAmountById);
      bazaarAdvanceUsed += split.advanceAmount;
      bazaarOwnPocket += split.cashAmount;
      if (item.category === 'gas') {
        gasBazaarTotal += amt;
        gasBazaarCount += 1;
      } else {
        pureBazaarTotal += amt;
        pureBazaarCount += 1;
      }
    }

    const depositList = [...deposits]
      .filter((d) => d.memberId === memberId)
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id))
      .map((dep) => {
        const kind: 'advance' | 'bazaar' | 'gas' =
          dep.source === 'bazaar'
            ? isGasLinkedDeposit(dep, gasLinkedDepositIds)
              ? 'gas'
              : 'bazaar'
            : 'advance';
        return { ...dep, kind };
      });

    let advanceDepositTotal = 0;
    let approvedCashDepositCount = 0;
    let pendingDepositCount = 0;
    let bazaarCreditTotal = 0;
    let gasCreditTotal = 0;
    for (const dep of depositList) {
      if (isPendingApproval(dep)) {
        if (dep.kind === 'advance') pendingDepositCount += 1;
        continue;
      }
      const amt = Math.max(0, Number(dep.amount) || 0);
      if (dep.kind === 'advance') {
        advanceDepositTotal += amt;
        approvedCashDepositCount += 1;
      } else if (dep.kind === 'bazaar') {
        bazaarCreditTotal += amt;
      } else {
        gasCreditTotal += amt;
      }
    }

    const cashDepositList = depositList.filter((dep) => dep.kind === 'advance');

    return {
      bazaarList,
      pureBazaarTotal: round2(pureBazaarTotal),
      pureBazaarCount,
      gasBazaarTotal: round2(gasBazaarTotal),
      gasBazaarCount,
      pendingBazaarCount,
      totalBazaarPlusGas: round2(pureBazaarTotal + gasBazaarTotal),
      bazaarAdvanceUsed: round2(bazaarAdvanceUsed),
      bazaarOwnPocket: round2(bazaarOwnPocket),
      depositList,
      cashDepositList,
      approvedCashDepositCount,
      pendingDepositCount,
      advanceDepositTotal: round2(advanceDepositTotal),
      bazaarCreditTotal: round2(bazaarCreditTotal),
      gasCreditTotal: round2(gasCreditTotal),
      totalCredit: round2(advanceDepositTotal + bazaarCreditTotal + gasCreditTotal),
      advanceRemaining: selectedMemberAdv,
    };
  }, [bazaarEntries, deposits, depositAmountById, memberId, selectedMemberAdv]);

  const effectiveMonthData: MonthData = useMemo(
    () =>
      activeMonth ?? {
        monthKey: memberMealHistory.monthKey,
        mealsByDate,
        updateLogsByDate,
        bazaarEntries,
        expenseHeads: [],
        deposits,
      },
    [activeMonth, memberMealHistory.monthKey, mealsByDate, updateLogsByDate, bazaarEntries, deposits]
  );

  const monthlyCalc = useMemo(
    () => calculateMonthlySummary(effectiveMonthData, members),
    [effectiveMonthData, members]
  );

  const selectedMemberCalcRow = useMemo(
    () => monthlyCalc.rows.find((r) => r.member.id === memberId) || null,
    [monthlyCalc.rows, memberId]
  );

  // Selected member's recent bazaar entries (latest 5)
  const memberRecentBazaar = useMemo(
    () => memberFinanceSummary.bazaarList.slice(0, 5),
    [memberFinanceSummary.bazaarList]
  );

  const jumpToMemberHistory = useCallback(
    (tab: 'meal' | 'bazaar' | 'deposit' | 'summary') => {
      setMemberHistoryTab(tab);
      setPortalMode('meal');
      window.setTimeout(() => {
        memberHistorySectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 40);
    },
    []
  );

  // Selected member's active/upcoming & recent past meal-off leaves
  const memberActiveLeaves = useMemo(
    () =>
      [...mealLeaves]
        .filter((l) => l.memberId === memberId && l.endDate >= todayDhaka)
        .sort((a, b) => a.startDate.localeCompare(b.startDate)),
    [mealLeaves, memberId, todayDhaka]
  );

  const memberPastLeaves = useMemo(
    () =>
      [...mealLeaves]
        .filter((l) => l.memberId === memberId && l.endDate < todayDhaka)
        .sort((a, b) => b.endDate.localeCompare(a.endDate))
        .slice(0, 5),
    [mealLeaves, memberId, todayDhaka]
  );

  const leaveDayCount = useMemo(
    () => countInclusiveDays(leaveStartDate, leaveEndDate),
    [leaveStartDate, leaveEndDate]
  );

  // Clear cached PNG when report inputs change
  useEffect(() => {
    setPreparedSharePng(null);
    setWaFallbackReady(false);
  }, [date, mealsByDate, updateLogsByDate, isUpdateMode]);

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
    setMarkAsUpdateReport(hasExistingMealEntry);
  };

  const notify = useCallback(
    (msg: string, type: 'success' | 'info' | 'error' = 'success') => {
      onToast?.(msg, type);
    },
    [onToast]
  );

  const captureReportCanvas = useCallback(async (): Promise<CapturedReportPng> => {
    return captureReportCardPng(reportCardRef.current, {
      dateStr: date,
      summary: dailySummary,
      updateLogs: dayLogs,
      settings,
      isUpdateMode,
      clockDisplay: nowClock,
    });
  }, [date, dailySummary, dayLogs, settings, isUpdateMode, nowClock]);

  const triggerPngDownload = (dataUrl: string, fileName: string) => {
    const link = document.createElement('a');
    link.download = fileName;
    link.href = dataUrl;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const copyBlobToClipboard = async (blob: Blob): Promise<boolean> => {
    try {
      if (navigator.clipboard && 'ClipboardItem' in window) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  const handleDownloadReportPng = useCallback(async () => {
    setDownloadingPng(true);
    try {
      const captured = await captureReportCanvas();
      triggerPngDownload(captured.dataUrl, captured.fileName);
      notify(
        isUpdateMode
          ? '🖼️ আপডেট রিপোর্ট PNG ইমেজ ডাউনলোড হয়েছে!'
          : '🖼️ দৈনিক মিল রিপোর্ট PNG ইমেজ ডাউনলোড হয়েছে!',
        'success'
      );
    } catch (err) {
      console.error('Border portal PNG capture failed:', err);
      notify('ইমেজ তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setDownloadingPng(false);
    }
  }, [captureReportCanvas, isUpdateMode, notify]);

  const handleSharePreparedNative = async (captured: CapturedReportPng) => {
    const pngFile = new File([captured.blob], captured.fileName, { type: 'image/png' });
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };
    if (typeof nav.share !== 'function' || !nav.canShare?.({ files: [pngFile] })) {
      return false;
    }
    await nav.share({
      files: [pngFile],
      title: `${isUpdateMode ? 'আপডেট রিপোর্ট' : 'দৈনিক মিল রিপোর্ট'} (${formatBengaliDate(
        date
      )}) — ${settings.messName}`,
      text: `${isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট'} — ${formatBengaliDate(
        date
      )}`,
    });
    return true;
  };

  const handleShareReportWhatsApp = async () => {
    // If already prepared on previous tap, invoke native share immediately within user gesture
    if (preparedSharePng && canNativeFileShare) {
      try {
        const shared = await handleSharePreparedNative(preparedSharePng);
        if (shared) {
          notify('📲 PNG রিপোর্ট WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!', 'success');
          return;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }

    setSharingWhatsApp(true);
    setWaFallbackReady(false);
    try {
      const captured = await captureReportCanvas();
      setPreparedSharePng(captured);

      const pngFile = new File([captured.blob], captured.fileName, { type: 'image/png' });
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      const supportsFileShare =
        typeof nav.share === 'function' && Boolean(nav.canShare?.({ files: [pngFile] }));
      setCanNativeFileShare(supportsFileShare);

      if (supportsFileShare) {
        try {
          await handleSharePreparedNative(captured);
          notify('📲 PNG রিপোর্ট WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!', 'success');
          return;
        } catch (shareErr) {
          if (shareErr instanceof DOMException && shareErr.name === 'AbortError') {
            return;
          }
          // Fall through if NotAllowedError (gesture expired during render) or iframe restriction
        }
      }

      const copiedImg = await copyBlobToClipboard(captured.blob);
      triggerPngDownload(captured.dataUrl, captured.fileName);
      setWaFallbackReady(true);

      if (copiedImg) {
        notify(
          '🖼️ PNG ইমেজ কপি ও ডাউনলোড হয়েছে! WhatsApp-এ গিয়ে Paste (Ctrl+V) বা ছবি অ্যাটাচ করুন।',
          'success'
        );
      } else {
        notify(
          '🖼️ PNG ইমেজ ডাউনলোড হয়েছে! এখন WhatsApp খুলে ছবিটি অ্যাটাচ করে পাঠান।',
          'info'
        );
      }
    } catch (err) {
      console.error('Border portal WhatsApp PNG share failed:', err);
      notify('PNG ইমেজ শেয়ার করতে সমস্যা হয়েছে। টেক্সট শেয়ার ব্যবহার করুন।', 'error');
      setWaFallbackReady(true);
    } finally {
      setSharingWhatsApp(false);
    }
  };

  const handleCopyReportText = async () => {
    const ok = await copyTextToClipboard(reportText);
    if (ok) {
      setCopiedReportText(true);
      notify('📋 রিপোর্ট টেক্সট কপি হয়েছে!', 'success');
      window.setTimeout(() => setCopiedReportText(false), 2000);
    } else {
      notify('টেক্সট কপি করা যায়নি।', 'error');
    }
  };

  const handleWhatsAppTextClick = async (e: React.MouseEvent<HTMLAnchorElement>) => {
    const isMobile =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '');
    if (isMobile && typeof navigator.share === 'function') {
      e.preventDefault();
      try {
        await navigator.share({ text: reportText });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fallback: copy clean text and let link open wa.me
        const copied = await copyTextToClipboard(reportText);
        if (copied) {
          notify('📋 পরিষ্কার রিপোর্ট টেক্সট কপি হয়েছে!', 'info');
        }
        window.location.href = whatsappTextUrl;
        return;
      }
    }
    const copied = await copyTextToClipboard(reportText);
    if (copied) {
      notify('📋 পরিষ্কার রিপোর্ট টেক্সট কপি হয়েছে — WhatsApp-এ সরাসরি Paste করুন!', 'success');
    }
  };

  const persistBorderMember = (id: string) => {
    try {
      if (id) window.localStorage.setItem('messkhata_border_last_member_id', id);
    } catch {
      // Ignore storage errors
    }
  };

  const executeBorderMealSave = (vals: {
    morning: number | null;
    noon: number | null;
    night: number | null;
    depositAmount: number | null;
  }) => {
    if (!isPortalMealEntryEnabled) {
      notify('ম্যানেজার বর্তমানে নতুন মিল এন্ট্রি বন্ধ রেখেছেন।', 'error');
      return;
    }
    persistBorderMember(memberId);

    const res = onSaveMealAndDeposit({
      date,
      memberId,
      morning: vals.morning,
      noon: vals.noon,
      night: vals.night,
      depositAmount: vals.depositAmount,
      depositNote: 'বর্ডার পোর্টাল থেকে জমা',
      forceUpdateLog: markAsUpdateReport,
      isExistingEdit: hasExistingMealEntry,
      requireDepositApproval: true,
    });

    if (res.saved) {
      setPendingFutureMeal(null);
      const wasMarkedUpdate = markAsUpdateReport || Boolean(res.updateLog) || hasExistingMealEntry;
      setDepositInput('');
      setMarkAsUpdateReport(
        hasExistingMealEntry ||
          vals.morning !== null ||
          vals.noon !== null ||
          vals.night !== null
      );
      const memberLabel = selectedMember?.name || 'সদস্য';
      const totalMealVal =
        (vals.morning ?? 0) + (vals.noon ?? 0) + (vals.night ?? 0);
      const hasAnyMeal =
        (vals.morning !== null && vals.morning > 0) ||
        (vals.noon !== null && vals.noon > 0) ||
        (vals.night !== null && vals.night > 0);
      const infoPairs: Array<[string, string]> = [
        ['সদস্য', memberLabel],
        ['তারিখ', formatBengaliDate(date)],
      ];
      if (vals.depositAmount && vals.depositAmount > 0) {
        infoPairs.push(['নগদ জমা', formatTaka(vals.depositAmount)]);
      }
      setLastSavedNotice(
        `${memberLabel} — ${formatBengaliDate(date)} তারিখের ${
          wasMarkedUpdate ? 'আপডেট ' : ''
        }এন্ট্রি সংরক্ষিত হয়েছে।${
          vals.depositAmount && vals.depositAmount > 0
            ? ' (নগদ জমা ম্যানেজারের এপ্রুভালের অপেক্ষায়)'
            : ''
        }`
      );
      setLastMealWaText(
        [
          `${wasMarkedUpdate ? '🔄 *মিল আপডেট' : '🍽️ *মিল এন্ট্রি'} (${settings.messName})*`,
          ...wrapCodeBlock([
            ...formatAlignedKeyValueBlock(infoPairs, { style: 'colon', minLabelWidth: 7 }),
            '',
            ...formatAlignedTextTable({
              headers: ['সকাল', 'দুপুর', 'রাত', 'মোট'],
              rows: [
                [
                  formatMealNum(vals.morning),
                  formatMealNum(vals.noon),
                  formatMealNum(vals.night),
                  hasAnyMeal ? formatMealNum(totalMealVal) : '-',
                ],
              ],
              columns: [
                { align: 'center', minWidth: 5, equalGroup: 'meal' },
                { align: 'center', minWidth: 5, equalGroup: 'meal' },
                { align: 'center', minWidth: 5, equalGroup: 'meal' },
                { align: 'center', minWidth: 5, equalGroup: 'meal' },
              ],
              colGap: 2,
            }),
          ]),
        ].join('\n')
      );
      if (res.shouldOfferEmail && res.updateLog) {
        const sentence = formatUpdateLogSentence(res.updateLog);
        setLateEmailInfo({
          subject: `🔄 মিল আপডেট অ্যালার্ট (${formatBengaliDate(date)}) — ${settings.messName}`,
          body: `সম্মানিত ম্যানেজার,\n\nসময়সীমা পার হওয়ার পর নিচের মিল এন্ট্রি/আপডেট দেওয়া হয়েছে:\n\n• ${sentence}\n• তারিখ: ${formatBengaliDate(date)}\n\n— ${settings.messName}`,
          summaryText: sentence,
        });
      } else if (res.updateLog) {
        const sentence = formatUpdateLogSentence(res.updateLog);
        setLateEmailInfo({
          subject: `🔄 মিল আপডেট রিপোর্ট (${formatBengaliDate(date)}) — ${settings.messName}`,
          body: `সম্মানিত ম্যানেজার,\n\nনিচের মিল আপডেট দেওয়া হয়েছে:\n\n• ${sentence}\n• তারিখ: ${formatBengaliDate(date)}\n\n— ${settings.messName}`,
          summaryText: sentence,
        });
      } else {
        setLateEmailInfo(null);
      }
    }
  };

  const handleMealSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberId) return;
    if (!isPortalMealEntryEnabled) {
      notify('ম্যানেজার বর্তমানে নতুন মিল এন্ট্রি বন্ধ রেখেছেন।', 'error');
      return;
    }
    if (!isDateAllowed(date)) {
      notify('এই তারিখে এন্ট্রি অনুমোদিত নয়। অনুগ্রহ করে অনুমোদিত তারিখ নির্বাচন করুন।', 'error');
      return;
    }

    const mVal = parseOptionalNum(morningInput);
    const nVal = parseOptionalNum(noonInput);
    const niVal = parseOptionalNum(nightInput);
    const depVal = parseOptionalNum(depositInput);

    if (
      !hasExistingMealEntry &&
      mVal === null &&
      nVal === null &&
      niVal === null &&
      (depVal === null || depVal <= 0)
    ) {
      return;
    }

    const payload = {
      morning: mVal,
      noon: nVal,
      night: niVal,
      depositAmount: depVal && depVal > 0 ? depVal : null,
    };

    if (settings.warnFutureDateEntry !== false && date > tomorrowDhaka) {
      setPendingFutureMeal(payload);
      return;
    }

    executeBorderMealSave(payload);
  };

  const cancelEditPendingBazaar = () => {
    setEditingBazaarId(null);
    setBazaarDate(getDhakaDateString());
    setPaymentSource('cash');
    setBazaarCategory('bazaar');
    setBazaarDesc('');
    setBazaarAmount('');
    setBazaarReceipt('');
  };

  const startEditPendingBazaar = (item: BazaarEntry) => {
    if (!isPortalMealEntryEnabled) {
      notify('বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — বাজার এন্ট্রি এডিট করা যাবে না।', 'error');
      return;
    }
    if (!isPendingApproval(item)) {
      notify('এই এন্ট্রিটি ইতিমধ্যে এপ্রুভ হয়ে গেছে, আর এডিট করা যাবে না।', 'error');
      return;
    }
    const split = getBazaarPaymentSplit(item, depositAmountById);
    setEditingBazaarId(item.id);
    setConfirmDeleteBazaarId(null);
    setBazaarDate(item.date);
    setBazaarCategory(item.category === 'gas' ? 'gas' : 'bazaar');
    setBazaarDesc(item.category === 'gas' ? '' : item.description);
    setBazaarAmount(String(item.amount));
    setPaymentSource(split.advanceAmount > 0 ? 'advance' : 'cash');
    setBazaarReceipt(item.receiptImage || '');
    setPortalMode('bazaar');
    setTimeout(() => {
      bazaarFormSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleConfirmDeletePendingBazaar = (item: BazaarEntry) => {
    if (!onDeleteBazaar) return;
    if (!isPortalMealEntryEnabled) {
      setConfirmDeleteBazaarId(null);
      notify('বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — বাজার এন্ট্রি মুছে ফেলা যাবে না।', 'error');
      return;
    }
    if (!isPendingApproval(item)) {
      setConfirmDeleteBazaarId(null);
      notify('এই এন্ট্রিটি ইতিমধ্যে এপ্রুভ হয়ে গেছে, আর ডিলিট করা যাবে না।', 'error');
      return;
    }
    if (editingBazaarId === item.id) {
      cancelEditPendingBazaar();
    }
    onDeleteBazaar(item.id);
    setConfirmDeleteBazaarId(null);
  };

  const startEditPendingDeposit = (dep: DepositEntry) => {
    if (!isPortalMealEntryEnabled) {
      notify('বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — জমা এডিট করা যাবে না।', 'error');
      return;
    }
    if (!isPendingApproval(dep)) {
      notify('এই জমাটি ইতিমধ্যে এপ্রুভ হয়ে গেছে, আর এডিট করা যাবে না।', 'error');
      return;
    }
    setEditingDepositId(dep.id);
    setConfirmDeleteDepositId(null);
    setEditDepositDate(dep.date);
    setEditDepositAmount(String(dep.amount));
    setEditDepositNote(dep.note || '');
  };

  const handleSavePendingDeposit = (dep: DepositEntry) => {
    if (!onUpdateDeposit) return;
    if (!isPortalMealEntryEnabled) {
      setEditingDepositId(null);
      notify('বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — জমা এডিট করা যাবে না।', 'error');
      return;
    }
    if (!isPendingApproval(dep)) {
      setEditingDepositId(null);
      notify('এই জমাটি ইতিমধ্যে এপ্রুভ হয়ে গেছে, আর এডিট করা যাবে না।', 'error');
      return;
    }
    const amt = parseBnOrEnNumber(editDepositAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      notify('সঠিক জমার পরিমাণ লিখুন।', 'error');
      return;
    }
    onUpdateDeposit({
      id: dep.id,
      date: editDepositDate || dep.date,
      memberId: dep.memberId,
      amount: round2(amt),
      note: editDepositNote.trim() || 'বর্ডার পোর্টাল থেকে জমা',
    });
    setEditingDepositId(null);
  };

  const handleConfirmDeletePendingDeposit = (dep: DepositEntry) => {
    if (!onDeleteDeposit) return;
    if (!isPortalMealEntryEnabled) {
      setConfirmDeleteDepositId(null);
      notify('বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — জমা ডিলিট করা যাবে না।', 'error');
      return;
    }
    if (!isPendingApproval(dep)) {
      setConfirmDeleteDepositId(null);
      notify('এই জমাটি ইতিমধ্যে এপ্রুভ হয়ে গেছে, আর ডিলিট করা যাবে না।', 'error');
      return;
    }
    if (editingDepositId === dep.id) {
      setEditingDepositId(null);
    }
    onDeleteDeposit(dep.id);
    setConfirmDeleteDepositId(null);
  };

  const handleBazaarSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPortalMealEntryEnabled) {
      notify('বর্ডার পোর্টাল বর্তমানে বন্ধ আছে — নতুন করে বাজার এন্ট্রি দেওয়া যাবে না।', 'error');
      return;
    }
    const amt = parseBnOrEnNumber(bazaarAmount);
    if (!memberId || Number.isNaN(amt) || amt <= 0) return;

    if (editingBazaarId) {
      const target = bazaarEntries.find((b) => b.id === editingBazaarId);
      if (!target || !isPendingApproval(target)) {
        cancelEditPendingBazaar();
        notify('এই এন্ট্রিটি ইতিমধ্যে এপ্রুভ হয়ে গেছে বা মুছে ফেলা হয়েছে।', 'error');
        return;
      }
    }

    const cleanAmt = round2(amt);
    const memberLabel = selectedMember?.name || 'সদস্য';
    const availAdv = Math.max(0, round2(memberAdvanceMap[memberId]?.available ?? 0));

    if (paymentSource === 'advance' && availAdv <= 0) {
      notify(
        `⚠️ ${memberLabel}-এর নামে কোনো এ্যাডভান্স জমা নেই। "নগদ টাকা" সিলেক্ট করুন অথবা আগে এ্যাডভান্স জমা দিন।`,
        'error'
      );
      return;
    }

    const isGas = bazaarCategory === 'gas';
    const cleanDesc = isGas
      ? 'গ্যাস সিলিন্ডার'
      : toBnDigits(bazaarDesc.trim() || 'দৈনিক বাজার');
    const addToDeposit = paymentSource === 'cash';
    const advAmt = paymentSource === 'advance' ? round2(Math.min(cleanAmt, availAdv)) : 0;
    const cashAmt =
      paymentSource === 'advance' ? round2(Math.max(0, cleanAmt - advAmt)) : cleanAmt;
    const isSplit = advAmt > 0 && cashAmt > 0;

    if (editingBazaarId && onUpdateBazaar) {
      onUpdateBazaar({
        id: editingBazaarId,
        date: bazaarDate,
        memberId,
        category: bazaarCategory,
        description: cleanDesc,
        amount: cleanAmt,
        addToDeposit,
        advanceAmount: advAmt,
        cashAmount: cashAmt,
        receiptImage: bazaarReceipt || undefined,
      });
      setBazaarSavedNotice(
        `${memberLabel} — ${cleanDesc} (মোট ${formatTaka(cleanAmt)}) পেন্ডিং এন্ট্রি আপডেট হয়েছে। ম্যানেজারের এপ্রুভালের অপেক্ষায় রয়েছে।`
      );
      cancelEditPendingBazaar();
      return;
    }

    onAddBazaar({
      date: bazaarDate,
      memberId,
      category: bazaarCategory,
      description: cleanDesc,
      amount: cleanAmt,
      addToDeposit,
      advanceAmount: advAmt,
      cashAmount: cashAmt,
      receiptImage: bazaarReceipt || undefined,
      requiresApproval: true,
    });

    const sourceLabel = isSplit
      ? `এ্যাডভান্স ${formatTaka(advAmt)} + নগদ ${formatTaka(cashAmt)} (জমায় যুক্ত)`
      : addToDeposit
      ? 'নগদ টাকা (জমায় যুক্ত)'
      : 'এ্যাডভান্স থেকে';

    setBazaarSavedNotice(
      `${memberLabel} — ${cleanDesc} (মোট ${formatTaka(cleanAmt)} · ${sourceLabel}) এন্ট্রি পাঠানো হয়েছে। ম্যানেজারের এপ্রুভালের অপেক্ষায় রয়েছে।`
    );
    setLastBazaarWaText(
      [
        `${isGas ? '🔥 *গ্যাস সিলিন্ডার এন্ট্রি' : '🛒 *বাজার এন্ট্রি'} (${settings.messName})*`,
        ...wrapCodeBlock(
          formatAlignedKeyValueBlock(
            [
              ['বাজারকারী', memberLabel],
              ['তারিখ', formatBengaliDate(bazaarDate)],
              ['খাত', isGas ? 'গ্যাস সিলিন্ডার' : 'দৈনিক বাজার'],
              ['মাধ্যম', sourceLabel],
              ['বিবরণ', cleanDesc],
            ],
            {
              style: 'colon',
              minLabelWidth: 9,
              footer: ['মোট খরচ', formatTaka(cleanAmt)],
            }
          )
        ),
      ].join('\n')
    );
    setBazaarDesc('');
    setBazaarAmount('');
    setBazaarReceipt('');
  };

  const handleLeaveStartChange = (newStart: string) => {
    if (!newStart) return;
    const prevDuration = Math.max(1, countInclusiveDays(leaveStartDate, leaveEndDate));
    setLeaveStartDate(newStart);
    if (!leaveEndDate || leaveEndDate < newStart) {
      setLeaveEndDate(shiftDateString(newStart, prevDuration - 1));
    }
  };

  const handleApplyLeavePreset = (days: number) => {
    const base = leaveStartDate || tomorrowDhaka;
    setLeaveStartDate(base);
    setLeaveEndDate(shiftDateString(base, days - 1));
  };

  const handleLeaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberId || !onAddMealLeave) return;
    if (!leaveStartDate || !leaveEndDate || leaveEndDate < leaveStartDate) {
      notify('শেষের তারিখ শুরুর তারিখের সমান বা পরের হতে হবে।', 'error');
      return;
    }

    const cleanReason = leaveReason.trim().slice(0, 120);
    const days = countInclusiveDays(leaveStartDate, leaveEndDate);
    const memberLabel = selectedMember?.name || 'সদস্য';

    persistBorderMember(memberId);
    onAddMealLeave({
      memberId,
      startDate: leaveStartDate,
      endDate: leaveEndDate,
      reason: cleanReason || undefined,
    });

    const startLabel = formatBengaliDate(leaveStartDate).split(',')[0];
    const endLabel = formatBengaliDate(leaveEndDate).split(',')[0];
    const rangeText = leaveStartDate === leaveEndDate ? startLabel : `${startLabel} — ${endLabel}`;

    setLeaveSavedNotice(
      `${memberLabel} — ${rangeText} (${toBnDigits(days)} দিন) মিল অফ সেভ হয়েছে।`
    );
    const leavePairs: Array<[string, string]> = [
      ['সদস্য', memberLabel],
      ['সময়কাল', rangeText],
      ['মোট দিন', `${toBnDigits(days)} দিন`],
    ];
    if (cleanReason) {
      leavePairs.push(['কারণ', cleanReason]);
    }
    setLastLeaveWaText(
      [
        `🏖️ *মিল অফ / ছুটি (${settings.messName})*`,
        ...wrapCodeBlock(
          formatAlignedKeyValueBlock(leavePairs, { style: 'colon', minLabelWidth: 7 })
        ),
      ].join('\n')
    );
    setLeaveReason('');
  };

  const handleConfirmCancelLeave = (leaveId: string) => {
    if (!onDeleteMealLeave) return;
    onDeleteMealLeave(leaveId);
    setConfirmCancelLeaveId(null);
    setLeaveSavedNotice(null);
    setLastLeaveWaText(null);
  };

  const hasMealInput =
    morningInput.trim() !== '' ||
    noonInput.trim() !== '' ||
    nightInput.trim() !== '' ||
    (depositInput.trim() !== '' && parseBnOrEnNumber(depositInput) > 0);
  const canSubmitMeal = hasMealInput || hasExistingMealEntry;

  const latestLogsToShow = dayLogs.slice(-4).reverse();

  const safeWhatsAppGroupUrl = sanitizeWhatsAppGroupUrl(settings.managerWhatsAppGroupUrl);
  const hasManagerWhatsAppPhone = (settings.managerWhatsApp || '').replace(/[^\d]/g, '').length >= 10;

  const renderWhatsAppActions = (text: string, directLabel: string) => {
    const prefilledPickerUrl = buildWhatsAppShareUrl(text);
    if (safeWhatsAppGroupUrl) {
      return (
        <div className="space-y-1.5">
          <div className="flex flex-wrap gap-1.5">
            <a
              href={prefilledPickerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 min-w-[175px] min-h-[36px] px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>গ্রুপে টেক্সটসহ পাঠান</span>
            </a>
            {hasManagerWhatsAppPhone && (
              <a
                href={buildWhatsAppShareUrl(text, settings.managerWhatsApp)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] px-2.5 py-1.5 rounded-lg border border-emerald-600 bg-white hover:bg-emerald-50 text-emerald-800 text-xs font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition"
              >
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                <span>ম্যানেজারের নম্বরে</span>
              </a>
            )}
          </div>
          <p className="text-[11px] leading-snug text-emerald-800/80">
            <strong>“গ্রুপে টেক্সটসহ পাঠান”</strong> চাপলে পুরো মেসেজসহ WhatsApp খুলবে — শুধু আপনার মেস গ্রুপটি সিলেক্ট করে Send চাপুন।
          </p>
        </div>
      );
    }
    return (
      <a
        href={buildWhatsAppShareUrl(text, settings.managerWhatsApp)}
        target="_blank"
        rel="noopener noreferrer"
        className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
      >
        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{directLabel}</span>
      </a>
    );
  };

  const memberQuickSummary = selectedMember ? (
    <div className="space-y-2.5 pt-2.5 border-t border-slate-100">
      {/* Row 1: Meals, Bazaar Cost (separate), Cash Deposit (separate) */}
      <div className="grid grid-cols-3 divide-x divide-slate-200 items-start">
        <button
          type="button"
          onClick={() => jumpToMemberHistory('meal')}
          className="text-left pr-2 py-0.5 hover:opacity-80 transition cursor-pointer min-w-0"
        >
          <div className="text-[11px] font-medium text-slate-500 truncate">মোট মিল</div>
          <div className="text-base sm:text-lg font-bold font-bn-num text-teal-800 leading-tight mt-0.5 truncate">
            {formatMealCount(memberMealHistory.grandTotal)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => jumpToMemberHistory('bazaar')}
          className="text-left px-2 sm:px-3 py-0.5 hover:opacity-80 transition cursor-pointer min-w-0"
        >
          <div className="text-[11px] font-medium text-slate-500 truncate">বাজার খরচ</div>
          <div className="text-base sm:text-lg font-bold font-bn-num text-slate-900 leading-tight mt-0.5 truncate">
            {formatTaka(Math.round(memberFinanceSummary.pureBazaarTotal))}
          </div>
          {memberFinanceSummary.gasBazaarTotal > 0 && (
            <div className="text-[10.5px] text-orange-700 font-bn-num truncate mt-0.5">
              + গ্যাস {formatTaka(Math.round(memberFinanceSummary.gasBazaarTotal))}
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => jumpToMemberHistory('deposit')}
          className="text-left pl-2 sm:pl-3 py-0.5 hover:opacity-80 transition cursor-pointer min-w-0"
        >
          <div className="text-[11px] font-medium text-slate-500 truncate">শুধু জমা</div>
          <div className="text-base sm:text-lg font-bold font-bn-num text-emerald-800 leading-tight mt-0.5 truncate">
            {formatTaka(Math.round(memberFinanceSummary.advanceDepositTotal))}
          </div>
          {memberFinanceSummary.advanceRemaining > 0 && (
            <div className="text-[10.5px] text-slate-500 font-bn-num truncate mt-0.5">
              এ্যাড. বাকি {formatTaka(Math.round(memberFinanceSummary.advanceRemaining))}
            </div>
          )}
        </button>
      </div>

      {/* Row 2: Unified Total Deposit & Total Cost Box */}
      {(() => {
        const totalPayable = Math.round(selectedMemberCalcRow?.totalPayable ?? 0);
        const totalCredit = Math.round(memberFinanceSummary.totalCredit);
        const isSettled = Boolean(selectedMemberCalcRow?.isSettled);
        const netBal = isSettled
          ? 0
          : Math.round(selectedMemberCalcRow?.balance ?? totalCredit - totalPayable);
        return (
          <button
            type="button"
            onClick={() => jumpToMemberHistory('summary')}
            className="w-full text-left rounded-xl bg-slate-50/85 hover:bg-slate-100/85 border border-slate-200/80 px-3 py-2 space-y-1.5 transition cursor-pointer"
          >
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
              <span>মোট জমা ও খরচ</span>
              {monthlyCalc.mealRate > 0 && (
                <span className="font-bn-num text-slate-500">
                  মিল রেট: ৳{toBnDigits(monthlyCalc.mealRate.toFixed(2))}
                </span>
              )}
            </div>
            <div className="grid grid-cols-3 divide-x divide-slate-200 text-left">
              <div className="pr-2 min-w-0">
                <div className="text-[10.5px] text-slate-500 truncate">মোট জমা</div>
                <div className="text-sm font-bold font-bn-num text-emerald-800 truncate">
                  {formatTaka(totalCredit)}
                </div>
              </div>
              <div className="px-2.5 min-w-0">
                <div className="text-[10.5px] text-slate-500 truncate">মোট খরচ</div>
                <div className="text-sm font-bold font-bn-num text-slate-900 truncate">
                  {formatTaka(totalPayable)}
                </div>
              </div>
              <div className="pl-2.5 min-w-0">
                <div className="text-[10.5px] text-slate-500 truncate">
                  {isSettled ? 'পরিশোধিত' : netBal > 0 ? 'পাবে' : netBal < 0 ? 'দিবে' : 'হিসাব'}
                </div>
                <div
                  className={`text-sm font-bold font-bn-num truncate ${
                    isSettled
                      ? 'text-emerald-700'
                      : netBal > 0
                      ? 'text-emerald-700'
                      : netBal < 0
                      ? 'text-rose-700'
                      : 'text-slate-600'
                  }`}
                >
                  {isSettled
                    ? '৳০'
                    : netBal > 0
                    ? `+${formatTaka(netBal)}`
                    : netBal < 0
                    ? `-${formatTaka(Math.abs(netBal))}`
                    : '৳০'}
                </div>
              </div>
            </div>
          </button>
        );
      })()}
    </div>
  ) : null;

  return (
    <div className="min-h-screen bg-[#F6F8FB] text-slate-900 flex flex-col overflow-x-clip">
      {/* Minimal Distraction-Free Header */}
      <header className="bg-white border-b border-slate-200 px-3 sm:px-4 py-1.5 sm:py-2.5">
        <div className="max-w-2xl mx-auto flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1 flex items-baseline gap-1.5">
            <h1 className="text-sm sm:text-lg font-bold text-slate-900 truncate">
              {settings.messName}
            </h1>
            <p className="text-[10.5px] sm:text-xs text-slate-500 truncate hidden xs:inline sm:inline">
              · পোর্টাল
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {isPortalMealEntryEnabled && (
              <button
                type="button"
                onClick={() => {
                  setPortalBellOpen((v) => !v);
                  markAllPortalPushesRead();
                }}
                aria-label="পোর্টাল নোটিফিকেশন"
                className={`relative min-h-[32px] px-2 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition ${
                  portalBellOpen
                    ? 'border-sky-600 bg-sky-600 text-white'
                    : unreadPushCount > 0 || notifPermission === 'default'
                    ? 'border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-800'
                    : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
                }`}
              >
                {unreadPushCount > 0 ? (
                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Bell className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="hidden sm:inline">অ্যালার্ট</span>
                {unreadPushCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-md bg-rose-600 text-white text-[10px] font-bold">
                    {toBnDigits(unreadPushCount)}
                  </span>
                )}
              </button>
            )}
            <PWAInstallButton
              compact
              isPortal
              showFallbackAlways
              onToast={onToast}
            />
            {showManagerBackBtn ? (
              <button
                type="button"
                onClick={handleExitToManager}
                className="min-h-[32px] px-2.5 py-1 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] sm:text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0 transition"
              >
                ম্যানেজার প্যানেল
              </button>
            ) : onSignOut ? (
              <button
                type="button"
                onClick={onSignOut}
                title={userEmail || 'সাইন আউট'}
                className="min-h-[32px] px-2 py-1 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">সাইন আউট</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Main Centered Fresh Interface */}
      <main
        className={`flex-1 w-full max-w-2xl mx-auto px-2.5 sm:px-4 py-2 sm:py-3.5 ${
          !isPortalMealEntryEnabled ? 'flex flex-col justify-center' : 'space-y-2 sm:space-y-3'
        }`}
      >
        {!isPortalMealEntryEnabled ? (
          <section className="py-10 sm:py-16">
            <div className="w-full max-w-md mx-auto p-6 sm:p-8 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-100 text-rose-700 mx-auto flex items-center justify-center">
                <Lock className="w-6 h-6" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-rose-950">
                মিল এন্ট্রি সাময়িকভাবে বন্ধ আছে
              </h2>
              <p className="text-xs sm:text-sm text-rose-800 leading-relaxed">
                ম্যানেজার বর্তমানে পোর্টাল থেকে নতুন মিল, বাজার ও জমা এন্ট্রি বন্ধ রেখেছেন। আবার চালু হলে এখান থেকে ব্যবহার করতে পারবেন।
              </p>
            </div>
          </section>
        ) : (
          <>
        {/* Compact One-Tap Notification Permission Bar */}
        {notifPermission === 'default' && !dismissedPermissionPrompt && (
          <section className="rounded-xl border border-sky-200 bg-sky-50/90 px-2.5 py-1.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <BellRing className="w-3.5 h-3.5 text-sky-700 shrink-0" />
              <p className="text-[11px] sm:text-xs font-semibold text-slate-800 truncate">
                অ্যাপ বন্ধ থাকলেও অ্যালার্ট পান ({configuredPortalTimes.map((t) => formatTime12Bn(t)).join(', ')})
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={subscribingPush}
                onClick={() => void handleRequestPortalNotifications()}
                className="min-h-[28px] px-2.5 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 text-white text-[11px] font-semibold whitespace-nowrap transition disabled:opacity-60"
              >
                {subscribingPush ? 'চালু হচ্ছে...' : 'পুশ চালু'}
              </button>
              <button
                type="button"
                onClick={() => setDismissedPermissionPrompt(true)}
                aria-label="বন্ধ করুন"
                className="p-1 rounded-md text-slate-400 hover:bg-sky-100 hover:text-slate-700 transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </section>
        )}

        {/* Live Alert Banner (Scheduled 09:00 or Instant Manager Push) */}
        {portalAlertBanner && (
          <section
            role="alert"
            className={`rounded-2xl border p-3.5 sm:p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              portalAlertBanner.source === 'push'
                ? 'bg-sky-50 border-sky-300 text-sky-950'
                : 'bg-amber-50 border-amber-300 text-amber-950'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`p-2 rounded-xl shrink-0 ${
                  portalAlertBanner.source === 'push'
                    ? 'bg-sky-100 text-sky-800'
                    : 'bg-amber-100 text-amber-800'
                }`}
              >
                <BellRing className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-bold flex flex-wrap items-center gap-1.5">
                  <span>{portalAlertBanner.title}</span>
                  <span className="text-[11px] font-semibold opacity-75">
                    · {formatTime12Bn(portalAlertBanner.time)}
                  </span>
                </div>
                <p className="text-xs sm:text-sm mt-0.5 leading-relaxed opacity-90">
                  {portalAlertBanner.message}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              {notifPermission === 'default' && (
                <button
                  type="button"
                  onClick={() => void handleRequestPortalNotifications()}
                  className="min-h-[34px] px-3 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold whitespace-nowrap transition"
                >
                  ফোনে অ্যালার্ট চালু
                </button>
              )}
              <button
                type="button"
                onClick={() => setPortalAlertBanner(null)}
                className="min-h-[34px] px-3 py-1.5 rounded-xl bg-white/90 hover:bg-white border border-slate-200 text-xs font-semibold text-slate-800 whitespace-nowrap transition"
              >
                ঠিক আছে
              </button>
            </div>
          </section>
        )}

        {/* Collapsible Notification & Permission Panel (toggled from Header Bell) */}
        {portalBellOpen && (
          <section className="bg-white border border-sky-200 rounded-2xl p-4 space-y-3 shadow-xs">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-sky-700" />
                <h2 className="text-sm font-bold text-slate-900">পোর্টাল নোটিফিকেশন ও সময়সূচি</h2>
              </div>
              <button
                type="button"
                onClick={() => setPortalBellOpen(false)}
                aria-label="বন্ধ করুন"
                className="p-1 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <div className="inline-flex items-center gap-1.5 text-slate-700">
                <Clock className="w-3.5 h-3.5 text-sky-700 shrink-0" />
                <span>
                  দৈনিক নির্ধারিত সময়:{' '}
                  <strong className="text-slate-900">
                    {settings.portalReminderEnabled === false
                      ? 'বন্ধ আছে'
                      : configuredPortalTimes.map((t) => formatTime12Bn(t)).join(', ')}
                  </strong>
                  {' · '}
                  <span
                    className={
                      settings.portalReminderSound !== false && portalLocalSound
                        ? 'text-emerald-700 font-semibold'
                        : 'text-slate-500 font-semibold'
                    }
                  >
                    {settings.portalReminderSound === false
                      ? 'ম্যানেজার সাইলেন্ট'
                      : portalLocalSound
                      ? 'সাউন্ড অন'
                      : 'সাউন্ড অফ'}
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={togglePortalLocalSound}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 transition ${
                    portalLocalSound
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {portalLocalSound ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span>{portalLocalSound ? 'সাউন্ড: অন' : 'সাউন্ড: অফ'}</span>
                </button>
                <button
                  type="button"
                  disabled={subscribingPush}
                  onClick={() => void handleRequestPortalNotifications()}
                  className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold transition disabled:opacity-60 ${
                    webPushStatus === 'subscribed'
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
                      : notifPermission === 'granted'
                      ? 'bg-teal-50 border border-teal-200 text-teal-800'
                      : 'bg-sky-700 hover:bg-sky-800 text-white'
                  }`}
                >
                  {subscribingPush
                    ? 'চালু হচ্ছে...'
                    : webPushStatus === 'subscribed'
                    ? 'ব্যাকগ্রাউন্ড পুশ সক্রিয় ✓'
                    : notifPermission === 'granted'
                    ? 'নোটিফিকেশন চালু ✓ (পুশ সিঙ্ক)'
                    : 'রিয়েল-টাইম পুশ চালু করুন'}
                </button>
                <button
                  type="button"
                  onClick={handleTestPortalNotification}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                >
                  টেস্ট
                </button>
              </div>
              {webPushStatus === 'ios-needs-homescreen' && (
                <div className="w-full text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  iPhone/iPad-এ অ্যাপ বন্ধ থাকলেও পুশ পেতে Share বাটন থেকে "Add to Home Screen" করে অ্যাপটি ইনস্টল করুন।
                </div>
              )}
            </div>

            {portalPushes.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-2">
                এখনো ম্যানেজার থেকে কোনো সরাসরি নোটিফিকেশন পাঠানো হয়নি।
              </p>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {portalPushes.slice(0, 10).map((p) => (
                  <div
                    key={p.id}
                    className="p-2.5 rounded-xl bg-sky-50/50 border border-sky-100 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">{p.title}</span>
                      <span className="text-[11px] text-slate-500 shrink-0">
                        {formatBengaliDate(p.date).split(',')[0]} · {formatTime12Bn(p.time)}
                      </span>
                    </div>
                    <p className="text-slate-700 leading-relaxed">{p.message}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Clean 3-Option Segmented Mode Switch: Meal Entry, Meal Off (Leave), Bazaar Entry */}
        <div className="bg-white border border-slate-200 rounded-xl p-0.5 grid grid-cols-3 gap-0.5">
          <button
            type="button"
            onClick={() => setPortalMode('meal')}
            className={`min-h-[34px] px-1.5 sm:px-3 py-1 rounded-lg text-[11.5px] sm:text-sm font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer ${
              portalMode === 'meal'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <UtensilsCrossed className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">মিল এন্ট্রি</span>
          </button>

          <button
            type="button"
            onClick={() => setPortalMode('leave')}
            className={`min-h-[34px] px-1.5 sm:px-3 py-1 rounded-lg text-[11.5px] sm:text-sm font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer ${
              portalMode === 'leave'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <CalendarOff className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              মিল অফ
              {memberActiveLeaves.length > 0 ? ` (${toBnDigits(memberActiveLeaves.length)})` : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setPortalMode('bazaar')}
            className={`min-h-[34px] px-1.5 sm:px-3 py-1 rounded-lg text-[11.5px] sm:text-sm font-semibold flex items-center justify-center gap-1 sm:gap-1.5 transition cursor-pointer ${
              portalMode === 'bazaar'
                ? 'bg-teal-700 text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <ShoppingBasket className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">বাজার এন্ট্রি</span>
          </button>
        </div>

        {/* Quiet Single-Line Bazaar Duty Strip */}
        {dutyToday.isScheduled && dutyToday.member && (
          <div className="px-2 py-0.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] sm:text-xs text-slate-600">
            <div className="flex items-center gap-1 min-w-0">
              <ShoppingBasket
                className={`w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 ${
                  dutyToday.isAlternateActing ? 'text-amber-600' : 'text-teal-700'
                }`}
              />
              <span className="truncate">
                {date === todayDhaka ? 'আজকের বাজার:' : 'বাজার ডিউটি:'}{' '}
                <strong className="font-semibold text-slate-900">{dutyToday.member.name}</strong>
                {dutyToday.isAlternateActing && dutyToday.primaryMember ? (
                  <span className="text-amber-700">
                    {' '}
                    · বিকল্প ({dutyToday.primaryMember.name} ছুটিতে)
                  </span>
                ) : dutyToday.alternateMember ? (
                  <span className="text-slate-500">
                    {' '}
                    · বিকল্প: {dutyToday.alternateMember.name}
                  </span>
                ) : null}
              </span>
            </div>
            {dutyToday.member.id === memberId && (
              <span
                className={`font-semibold whitespace-nowrap ${
                  dutyToday.isAlternateActing ? 'text-amber-700' : 'text-teal-700'
                }`}
              >
                {dutyToday.isAlternateActing ? 'আপনার বিকল্প পালা' : 'আপনার পালা'}
              </span>
            )}
          </div>
        )}

        {/* Shared Member Selection Card */}
        <section className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 sm:p-3.5 space-y-2">
          <div className="flex items-center gap-2">
            <label
              htmlFor="border-member-select"
              className="text-xs font-semibold text-slate-600 shrink-0 whitespace-nowrap"
            >
              নাম:
            </label>
            {selectedMember && (
              <MemberAvatar member={selectedMember} show={showMemberPhotos} size="sm" />
            )}
            {activeMembers.length === 0 ? (
              <p className="text-xs sm:text-sm text-slate-500">কোনো সক্রিয় বর্ডার পাওয়া যায়নি।</p>
            ) : (
              <select
                id="border-member-select"
                value={memberId}
                onChange={(e) => {
                  setMemberId(e.target.value);
                  persistBorderMember(e.target.value);
                  setLastSavedNotice(null);
                  setBazaarSavedNotice(null);
                  setLeaveSavedNotice(null);
                  setConfirmCancelLeaveId(null);
                }}
                className="flex-1 min-w-0 min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-lg border border-slate-300 bg-white text-sm sm:text-base font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-600"
              >
                {activeMembers.map((m) => {
                  const entry = dayMeals[m.id];
                  const hasEntry = Boolean(
                    entry &&
                      ((entry.morning !== null && entry.morning > 0) ||
                        (entry.noon !== null && entry.noon > 0) ||
                        (entry.night !== null && entry.night > 0))
                  );
                  const onLeave = Boolean(getActiveLeaveForMember(mealLeaves, m.id, date));
                  return (
                    <option key={m.id} value={m.id}>
                      {m.name} {onLeave ? '[ছুটি]' : ''} {hasEntry ? '✓' : ''}
                    </option>
                  );
                })}
              </select>
            )}
          </div>

          {portalMode !== 'meal' && memberQuickSummary}
        </section>

        {/* MODE 1: MEAL ENTRY + LIVE ALL-BORDERS REPORT */}
        {portalMode === 'meal' && activeMembers.length > 0 && (
          <>
            <section className="bg-white border border-slate-200 rounded-xl sm:rounded-2xl p-2.5 sm:p-4 space-y-2 sm:space-y-3">
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
                <div className="flex items-baseline gap-1.5 min-w-0">
                  <h2 className="text-sm sm:text-base font-bold text-slate-900 whitespace-nowrap">
                    দৈনিক মিল এন্ট্রি
                  </h2>
                  <span className="text-[11px] sm:text-xs text-slate-500 truncate">
                    · শেষ: {formatTime12Bn(settings.morningDeadline || '10:00')}
                  </span>
                </div>
                {isPortalMealEntryEnabled && hasMealInput && (
                  <button
                    type="button"
                    onClick={clearMealInputs}
                    className="inline-flex items-center gap-1 text-[11px] sm:text-xs font-medium text-slate-500 hover:text-slate-800 px-1.5 py-0.5 rounded-lg hover:bg-slate-100 cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                    মুছুন
                  </button>
                )}
              </div>

              {!isPortalMealEntryEnabled ? (
                <div className="p-4 sm:p-5 rounded-xl bg-rose-50 border border-rose-200 text-center space-y-2">
                  <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 mx-auto flex items-center justify-center">
                    <Lock className="w-5 h-5" />
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-rose-950">
                    মিল এন্ট্রি সাময়িকভাবে বন্ধ আছে
                  </h3>
                  <p className="text-xs sm:text-sm text-rose-800 leading-relaxed max-w-md mx-auto">
                    ম্যানেজার বর্তমানে পোর্টাল থেকে নতুন মিল এন্ট্রি বন্ধ রেখেছেন। আবার চালু হলে এখান থেকে মিল দিতে পারবেন। নিচে আপনার পূর্বের মিল ও হিসাব দেখতে পারবেন।
                  </p>
                </div>
              ) : (
                <>
              {date === todayDhaka && lateStatus.isLate && (
                <p className="text-[11px] sm:text-xs text-amber-800 bg-amber-50/80 border border-amber-200/80 rounded-lg px-2 py-1 font-medium leading-tight">
                  সময়সীমা ({formatTime12Bn(lateStatus.passedCutoff || settings.morningDeadline)}) পার হয়েছে — এটি লেট এন্ট্রি হিসেবে যুক্ত হবে।
                </p>
              )}

              <form onSubmit={handleMealSubmit} className="space-y-1.5 sm:space-y-2.5">
                {/* Date Picker with Quick Prev/Next/Today */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label
                      htmlFor="border-meal-date"
                      className="text-[11px] sm:text-xs font-semibold text-slate-600 truncate"
                    >
                      তারিখ
                      {dateMode !== 'any' && (
                        <span className="font-normal text-slate-400">
                          {' '}
                          ({dateMode === 'today_only' ? 'শুধু আজ' : 'আজ ও কাল'})
                        </span>
                      )}
                    </label>
                    <span className="text-[11px] sm:text-xs font-medium text-teal-700 truncate">
                      {formatBengaliDate(date)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1 sm:gap-1.5 w-full">
                    <button
                      type="button"
                      disabled={!isDateAllowed(shiftDateString(date, -1))}
                      onClick={() => {
                        const prev = shiftDateString(date, -1);
                        if (isDateAllowed(prev)) setDate(prev);
                      }}
                      aria-label="পূর্বের দিন"
                      className="min-h-[34px] sm:min-h-[38px] min-w-[32px] sm:min-w-[36px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <div className="relative flex-1 min-w-0">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="border-meal-date"
                        type="date"
                        value={date}
                        min={minAllowedDate}
                        max={maxAllowedDate}
                        onChange={(e) => {
                          if (!e.target.value) return;
                          if (!isDateAllowed(e.target.value)) {
                            notify('এই তারিখে এন্ট্রি সীমাবদ্ধ রয়েছে।', 'info');
                            return;
                          }
                          setDate(e.target.value);
                        }}
                        className="w-full min-w-0 min-h-[34px] sm:min-h-[38px] pl-8 pr-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-semibold font-bn-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-600"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={!isDateAllowed(shiftDateString(date, 1))}
                      onClick={() => {
                        const next = shiftDateString(date, 1);
                        if (isDateAllowed(next)) setDate(next);
                      }}
                      aria-label="পরের দিন"
                      className="min-h-[34px] sm:min-h-[38px] min-w-[32px] sm:min-w-[36px] flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    {date !== todayDhaka && (
                      <button
                        type="button"
                        onClick={() => setDate(todayDhaka)}
                        className="min-h-[34px] sm:min-h-[38px] px-2.5 rounded-lg border border-teal-300 bg-teal-50 hover:bg-teal-100 text-[11px] sm:text-xs font-semibold text-teal-800 whitespace-nowrap shrink-0 transition"
                      >
                        আজ
                      </button>
                    )}
                  </div>
                </div>

                {selectedMemberLeave && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-amber-50/80 border border-amber-200/80 text-[11px] sm:text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {formatBengaliDate(selectedMemberLeave.startDate).split(',')[0]} —{' '}
                      {formatBengaliDate(selectedMemberLeave.endDate).split(',')[0]} পর্যন্ত মিল অফ রয়েছে
                      {selectedMemberLeave.reason ? ` (${selectedMemberLeave.reason})` : ''}।
                    </span>
                    <button
                      type="button"
                      onClick={() => setPortalMode('leave')}
                      className="font-semibold text-amber-900 underline whitespace-nowrap cursor-pointer"
                    >
                      পরিবর্তন
                    </button>
                  </div>
                )}

                {yesterdayMemberMeal && (
                  <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500 px-0.5">
                    <span className="font-bn-num truncate">
                      গতকাল: স {formatMealNum(yesterdayMemberMeal.morning)} · দু{' '}
                      {formatMealNum(yesterdayMemberMeal.noon)} · রা{' '}
                      {formatMealNum(yesterdayMemberMeal.night)}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMorningInput(
                          yesterdayMemberMeal.morning && yesterdayMemberMeal.morning > 0
                            ? toBnDigits(String(yesterdayMemberMeal.morning))
                            : ''
                        );
                        setNoonInput(
                          yesterdayMemberMeal.noon && yesterdayMemberMeal.noon > 0
                            ? toBnDigits(String(yesterdayMemberMeal.noon))
                            : ''
                        );
                        setNightInput(
                          yesterdayMemberMeal.night && yesterdayMemberMeal.night > 0
                            ? toBnDigits(String(yesterdayMemberMeal.night))
                            : ''
                        );
                        notify('গতকালের মিল বসানো হয়েছে।', 'info');
                      }}
                      className="font-semibold text-teal-700 hover:text-teal-900 inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <CopyPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      গতকালের মিল বসান
                    </button>
                  </div>
                )}

                {/* 3 Compact Inline Meal Rows (label + input + quick buttons on one line) */}
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {(
                    [
                      {
                        key: 'morning',
                        label: 'সকাল',
                        value: morningInput,
                        setter: setMorningInput,
                        saved: existingEntry?.morning,
                        quickValues: MORNING_QUICK_VALUES,
                      },
                      {
                        key: 'noon',
                        label: 'দুপুর',
                        value: noonInput,
                        setter: setNoonInput,
                        saved: existingEntry?.noon,
                        quickValues: MAIN_MEAL_QUICK_VALUES,
                      },
                      {
                        key: 'night',
                        label: 'রাত',
                        value: nightInput,
                        setter: setNightInput,
                        saved: existingEntry?.night,
                        quickValues: MAIN_MEAL_QUICK_VALUES,
                      },
                    ] as const
                  ).map((field) => {
                    const currentNum = field.value === '' ? null : parseBnOrEnNumber(field.value);
                    const savedNum =
                      field.saved !== null && field.saved !== undefined && field.saved > 0
                        ? field.saved
                        : null;
                    const isChangedFromSaved =
                      hasExistingMealEntry &&
                      (currentNum ?? 0) !== (savedNum ?? 0) &&
                      savedNum !== null;
                    return (
                      <div
                        key={field.key}
                        className="py-1.5 sm:py-2 first:pt-2 last:pb-1 flex items-center gap-1 sm:gap-2"
                      >
                        <div className="w-[38px] sm:w-12 shrink-0 leading-tight">
                          <label
                            htmlFor={`portal-${field.key}`}
                            className="block text-xs sm:text-sm font-semibold text-slate-800"
                          >
                            {field.label}
                          </label>
                          {isChangedFromSaved && (
                            <span className="block text-[9.5px] sm:text-[10.5px] font-bn-num text-slate-400">
                              আগে:{formatMealNum(field.saved)}
                            </span>
                          )}
                        </div>

                        <input
                          id={`portal-${field.key}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="—"
                          value={field.value}
                          onChange={(e) =>
                            field.setter(sanitizeBnNumberInput(e.target.value, true))
                          }
                          className="w-[46px] sm:w-20 shrink-0 min-h-[36px] sm:min-h-[40px] px-1 sm:px-2 rounded-lg border-2 border-slate-300 bg-white text-sm sm:text-lg font-bold font-bn-num text-slate-900 text-center shadow-inner placeholder:font-normal placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-600"
                        />

                        <div className="flex-1 min-w-0 grid grid-cols-4 gap-1 sm:gap-1.5">
                          {field.quickValues.map((qv) => {
                            const selected =
                              field.value !== '' && parseBnOrEnNumber(field.value) === qv;
                            return (
                              <button
                                key={qv}
                                type="button"
                                onClick={() =>
                                  field.setter(selected ? '' : toBnDigits(String(qv)))
                                }
                                className={`min-h-[36px] sm:min-h-[40px] px-0.5 sm:px-1.5 rounded-lg text-xs sm:text-sm font-bold font-bn-num border border-b-2 shadow-xs transition-all active:translate-y-[1px] active:border-b active:shadow-none cursor-pointer select-none ${
                                  selected
                                    ? 'bg-teal-700 text-white border-teal-800 border-b-teal-950 shadow-sm'
                                    : 'bg-gradient-to-b from-white to-slate-50 text-slate-800 border-slate-300 border-b-slate-400 hover:from-teal-50 hover:to-teal-50/70 hover:text-teal-900 hover:border-teal-400 hover:border-b-teal-600'
                                }`}
                              >
                                {toBnDigits(String(qv))}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Combined Update-Report Checkbox + Optional Daily Deposit Row */}
                <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-600 cursor-pointer select-none min-w-0">
                    <input
                      type="checkbox"
                      checked={markAsUpdateReport}
                      onChange={(e) => setMarkAsUpdateReport(e.target.checked)}
                      className="h-3.5 w-3.5 sm:h-4 sm:w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600 shrink-0"
                    />
                    <span className="truncate">
                      আপডেট রিপোর্ট
                      {hasExistingMealEntry && (
                        <span className="text-slate-400 hidden sm:inline"> · পূর্বের মিল থাকায় চালু</span>
                      )}
                    </span>
                  </label>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <label
                      htmlFor="portal-deposit"
                      className="text-[11px] sm:text-xs font-medium text-slate-600 whitespace-nowrap"
                    >
                      জমা:
                    </label>
                    <div className="relative w-24 sm:w-32">
                      <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs sm:text-sm font-semibold text-slate-400 pointer-events-none">
                        ৳
                      </span>
                      <input
                        id="portal-deposit"
                        type="text"
                        inputMode="decimal"
                        placeholder="০"
                        value={depositInput}
                        onChange={(e) => setDepositInput(sanitizeBnNumberInput(e.target.value, true))}
                        className="w-full min-h-[34px] sm:min-h-[38px] pl-5 pr-2 rounded-lg border border-slate-300 bg-white text-xs sm:text-sm font-bold font-bn-num text-slate-900 text-right placeholder:font-normal placeholder:text-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-600"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!canSubmitMeal}
                  className="w-full min-h-[40px] sm:min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed font-semibold text-sm sm:text-base flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer"
                >
                  <Save className="w-4 h-4" />
                  {hasExistingMealEntry
                    ? 'মিল আপডেট করুন'
                    : markAsUpdateReport
                    ? 'আপডেটসহ সেভ করুন'
                    : 'মিল সেভ করুন'}
                </button>
              </form>
                </>
              )}

              {lastSavedNotice && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm font-medium space-y-2">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{lastSavedNotice}</span>
                  </div>
                  {lastMealWaText &&
                    renderWhatsAppActions(lastMealWaText, 'ম্যানেজারকে WhatsApp-এ নিশ্চিতকরণ পাঠান')}
                </div>
              )}

              {memberQuickSummary}

              {lateEmailInfo && settings.managerEmails.trim() !== '' && (
                <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 space-y-2.5">
                  <div className="text-xs font-bold text-rose-800">
                    মিল আপডেট — ম্যানেজারকে Gmail-এ জানান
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

            {/* SELECTED BORDER'S PERSONAL HISTORY: MEALS (3 TEN-DAY TABS), BAZAAR & DEPOSITS */}
            <section
              ref={memberHistorySectionRef}
              className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 scroll-mt-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 truncate flex items-center gap-2 min-w-0">
                  {selectedMember && (
                    <MemberAvatar member={selectedMember} show={showMemberPhotos} size="sm" />
                  )}
                  <span className="truncate">{selectedMember?.name || 'সদস্য'}-এর হিসাব</span>
                </h3>
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  {formatBengaliMonth(memberMealHistory.monthKey)}
                </span>
              </div>

              {/* Section Underline Tabs: মিল | বাজার | শুধু জমা | মোট হিসাব */}
              <div className="grid grid-cols-4 border-b border-slate-200 -mx-1 px-1">
                <button
                  type="button"
                  onClick={() => setMemberHistoryTab('meal')}
                  className={`min-h-[42px] py-2 px-1 text-xs sm:text-sm font-semibold border-b-2 transition inline-flex items-center justify-center gap-1 cursor-pointer ${
                    memberHistoryTab === 'meal'
                      ? 'border-teal-700 text-teal-800'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <UtensilsCrossed className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                  <span className="truncate">মিল</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMemberHistoryTab('bazaar')}
                  className={`min-h-[42px] py-2 px-1 text-xs sm:text-sm font-semibold border-b-2 transition inline-flex items-center justify-center gap-1 cursor-pointer ${
                    memberHistoryTab === 'bazaar'
                      ? 'border-amber-600 text-amber-800'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <ShoppingBasket className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                  <span className="truncate">বাজার</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMemberHistoryTab('deposit')}
                  className={`min-h-[42px] py-2 px-1 text-xs sm:text-sm font-semibold border-b-2 transition inline-flex items-center justify-center gap-1 cursor-pointer ${
                    memberHistoryTab === 'deposit'
                      ? 'border-emerald-700 text-emerald-800'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Wallet className="w-3.5 h-3.5 shrink-0 hidden sm:inline" />
                  <span className="truncate">শুধু জমা</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMemberHistoryTab('summary')}
                  className={`min-h-[42px] py-2 px-1 text-xs sm:text-sm font-semibold border-b-2 transition inline-flex items-center justify-center gap-1 cursor-pointer ${
                    memberHistoryTab === 'summary'
                      ? 'border-slate-800 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <span className="truncate">মোট হিসাব</span>
                </button>
              </div>

              {memberHistoryTab === 'meal' && (
                <>
              {/* 3 Ten-Day Range Tabs: ১–১০ | ১১–২০ | ২১–৩১ */}
              <div className="bg-slate-100 border border-slate-200 rounded-xl p-1 grid grid-cols-3 gap-1">
                {memberMealHistory.chunks.map((chunk) => {
                  const isActive = chunk.index === historyChunkTab;
                  return (
                    <button
                      key={chunk.index}
                      type="button"
                      onClick={() => setHistoryChunkTab(chunk.index)}
                      className={`min-h-[36px] px-2 py-1.5 rounded-lg text-xs font-semibold font-bn-num transition flex flex-col sm:flex-row items-center justify-center sm:gap-1 cursor-pointer ${
                        isActive
                          ? 'bg-teal-700 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-white/80 hover:text-slate-900'
                      }`}
                    >
                      <span className="whitespace-nowrap">{chunk.label}</span>
                      {chunk.total > 0 && (
                        <span
                          className={`text-[10.5px] font-bold ${
                            isActive ? 'text-teal-100' : 'text-teal-700'
                          }`}
                        >
                          ({formatMealCount(chunk.total)})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead className="bg-slate-100 text-slate-700 border-b border-slate-200">
                      <tr>
                        <th className="text-left py-2 px-3 font-semibold text-xs">তারিখ</th>
                        <th className="text-center py-2 px-2 font-semibold text-xs">সকাল</th>
                        <th className="text-center py-2 px-2 font-semibold text-xs">দুপুর</th>
                        <th className="text-center py-2 px-2 font-semibold text-xs">রাত</th>
                        <th className="text-center py-2 px-2.5 font-semibold text-xs">মোট</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeHistoryChunk.rows.map((hRow) => {
                        const isSelectedDay = hRow.dateKey === date;
                        const canJump = isDateAllowed(hRow.dateKey);
                        const fullBn = formatBengaliDate(hRow.dateKey);
                        const dateShort = fullBn.split(',')[0];
                        const dayPart = fullBn.split(',')[1]?.trim();
                        return (
                          <tr
                            key={hRow.dateKey}
                            onClick={() => {
                              if (canJump) setDate(hRow.dateKey);
                            }}
                            className={`${
                              isSelectedDay
                                ? 'bg-teal-50/90'
                                : 'bg-white hover:bg-slate-50/80'
                            } ${canJump ? 'cursor-pointer' : ''} transition`}
                          >
                            <td className="py-1.5 px-3 text-xs font-medium text-slate-800 whitespace-nowrap">
                              <span
                                className={`font-bn-num ${
                                  isSelectedDay
                                    ? 'font-bold text-teal-800'
                                    : hRow.total > 0
                                    ? 'font-semibold text-slate-900'
                                    : 'font-medium text-slate-600'
                                }`}
                              >
                                {dateShort}
                              </span>
                              {dayPart && (
                                <span className="text-[10.5px] text-slate-400 ml-1 hidden sm:inline">
                                  ({dayPart})
                                </span>
                              )}
                              {isSelectedDay && (
                                <span className="ml-1 text-[10.5px] font-semibold text-teal-700">
                                  · নির্বাচিত
                                </span>
                              )}
                              {hRow.onLeave && hRow.total === 0 && (
                                <span className="ml-1 text-[10.5px] font-semibold text-amber-700">
                                  · ছুটি
                                </span>
                              )}
                            </td>
                            <td
                              className={`text-center py-1.5 px-2 font-bn-num ${
                                hRow.morning !== null
                                  ? 'font-bold text-slate-900'
                                  : 'text-slate-400'
                              }`}
                            >
                              {formatMealNum(hRow.morning)}
                            </td>
                            <td
                              className={`text-center py-1.5 px-2 font-bn-num ${
                                hRow.noon !== null
                                  ? 'font-bold text-slate-900'
                                  : 'text-slate-400'
                              }`}
                            >
                              {formatMealNum(hRow.noon)}
                            </td>
                            <td
                              className={`text-center py-1.5 px-2 font-bn-num ${
                                hRow.night !== null
                                  ? 'font-bold text-slate-900'
                                  : 'text-slate-400'
                              }`}
                            >
                              {formatMealNum(hRow.night)}
                            </td>
                            <td
                              className={`text-center py-1.5 px-2.5 font-bn-num font-bold ${
                                hRow.total > 0 ? 'text-teal-800' : 'text-slate-400'
                              }`}
                            >
                              {hRow.total > 0 ? formatMealCount(hRow.total) : '-'}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="text-xs sm:text-sm font-bold">
                      <tr className="bg-slate-50 border-t border-slate-200 text-slate-800">
                        <td className="py-1.5 px-3 text-xs font-semibold">
                          {activeHistoryChunk.shortLabel} তারিখের মোট
                        </td>
                        <td className="text-center py-1.5 px-2 font-bn-num">
                          {formatMealCount(activeHistoryChunk.morning)}
                        </td>
                        <td className="text-center py-1.5 px-2 font-bn-num">
                          {formatMealCount(activeHistoryChunk.noon)}
                        </td>
                        <td className="text-center py-1.5 px-2 font-bn-num">
                          {formatMealCount(activeHistoryChunk.night)}
                        </td>
                        <td className="text-center py-1.5 px-2.5 font-bn-num text-teal-800">
                          {formatMealCount(activeHistoryChunk.total)}
                        </td>
                      </tr>
                      <tr className="bg-teal-50/70 border-t border-slate-300 text-slate-900">
                        <td className="py-2 px-3 text-xs">
                          মাসের সর্বমোট ({toBnDigits(memberMealHistory.eatenDays)} দিন)
                        </td>
                        <td className="text-center py-2 px-2 font-bn-num">
                          {formatMealCount(memberMealHistory.totalMorning)}
                        </td>
                        <td className="text-center py-2 px-2 font-bn-num">
                          {formatMealCount(memberMealHistory.totalNoon)}
                        </td>
                        <td className="text-center py-2 px-2 font-bn-num">
                          {formatMealCount(memberMealHistory.totalNight)}
                        </td>
                        <td className="text-center py-2 px-2.5 font-bn-num text-teal-900">
                          {formatMealCount(memberMealHistory.grandTotal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
                </>
              )}

              {memberHistoryTab === 'bazaar' && (
                <div className="space-y-2.5">
                  {memberFinanceSummary.bazaarList.length === 0 ? (
                    <div className="py-6 text-center space-y-2.5">
                      <p className="text-xs sm:text-sm text-slate-500">
                        এই মাসে এখনো কোনো বাজার এন্ট্রি নেই।
                      </p>
                      {isPortalMealEntryEnabled && (
                        <button
                          type="button"
                          onClick={() => setPortalMode('bazaar')}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          বাজার এন্ট্রি দিন
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <p className="text-xs text-slate-500 font-bn-num px-0.5">
                        নিজ পকেট:{' '}
                        <strong className="text-slate-800">
                          {formatTaka(Math.round(memberFinanceSummary.bazaarOwnPocket))}
                        </strong>{' '}
                        · এ্যাডভান্স:{' '}
                        <strong className="text-slate-800">
                          {formatTaka(Math.round(memberFinanceSummary.bazaarAdvanceUsed))}
                        </strong>
                        {memberFinanceSummary.gasBazaarTotal > 0 && (
                          <>
                            {' '}
                            · গ্যাস:{' '}
                            <strong className="text-orange-700">
                              {formatTaka(Math.round(memberFinanceSummary.gasBazaarTotal))}
                            </strong>
                          </>
                        )}
                      </p>

                      <div className="border border-slate-200 rounded-xl overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs sm:text-sm border-collapse">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="text-left py-2 px-3 font-semibold text-xs whitespace-nowrap">
                                  তারিখ
                                </th>
                                <th className="text-left py-2 px-2 font-semibold text-xs">
                                  বিবরণ
                                </th>
                                <th className="text-right py-2 px-3 font-semibold text-xs whitespace-nowrap">
                                  টাকা
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {memberFinanceSummary.bazaarList.map((item) => {
                                const split = getBazaarPaymentSplit(item, depositAmountById);
                                const isGasItem = item.category === 'gas';
                                const pendingApproval = isPendingApproval(item);
                                const dateShort = formatBengaliDate(item.date).split(',')[0];
                                return (
                                  <tr
                                    key={item.id}
                                    className={
                                      pendingApproval
                                        ? 'bg-rose-50 hover:bg-rose-100/70 border-l-4 border-l-rose-500'
                                        : 'bg-white hover:bg-slate-50/70'
                                    }
                                  >
                                    <td
                                      className={`py-2 px-3 text-xs font-bn-num whitespace-nowrap align-top ${
                                        pendingApproval ? 'text-rose-800 font-semibold' : 'text-slate-600'
                                      }`}
                                    >
                                      {dateShort}
                                    </td>
                                    <td className="py-2 px-2 align-top min-w-[140px]">
                                      <div
                                        className={`font-semibold leading-snug flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${
                                          pendingApproval ? 'text-rose-900' : 'text-slate-900'
                                        }`}
                                      >
                                        <span>{item.description}</span>
                                        {isGasItem && (
                                          <span className="text-[11px] font-medium text-orange-700">
                                            · গ্যাস
                                          </span>
                                        )}
                                        {pendingApproval && (
                                          <span className="text-[10px] font-bold text-rose-700 bg-rose-100 border border-rose-200 px-1.5 py-0.5 rounded">
                                            এপ্রুভাল বাকি
                                          </span>
                                        )}
                                        {item.receiptImage && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setPreviewReceipt({
                                                title: `${dateShort} — ${item.description}`,
                                                image: item.receiptImage!,
                                              })
                                            }
                                            className="text-[11px] font-medium text-teal-700 hover:text-teal-900 underline inline-flex items-center gap-0.5 cursor-pointer"
                                          >
                                            <ImageIcon className="w-3 h-3" />
                                            রশিদ
                                          </button>
                                        )}
                                      </div>
                                      <div
                                        className={`text-[11px] mt-0.5 font-bn-num ${
                                          pendingApproval ? 'text-rose-700' : 'text-slate-500'
                                        }`}
                                      >
                                        {split.isSplit
                                          ? `এ্যাডভান্স ${formatTaka(Math.round(split.advanceAmount))} + নগদ ${formatTaka(Math.round(split.cashAmount))}`
                                          : split.cashAmount > 0
                                          ? isGasItem
                                            ? 'নিজ পকেট (গ্যাস জমা)'
                                            : 'নিজ পকেট (জমায় যুক্ত)'
                                          : 'এ্যাডভান্স থেকে'}
                                      </div>
                                    </td>
                                    <td
                                      className={`py-2 px-3 text-right font-bn-num font-bold whitespace-nowrap align-top ${
                                        pendingApproval
                                          ? 'text-rose-700'
                                          : isGasItem
                                          ? 'text-orange-800'
                                          : 'text-slate-900'
                                      }`}
                                    >
                                      <div>{formatTaka(Math.round(item.amount))}</div>
                                      {pendingApproval && (onUpdateBazaar || onDeleteBazaar) && (
                                        <div className="mt-1 flex items-center justify-end gap-1">
                                          {confirmDeleteBazaarId === item.id ? (
                                            <>
                                              <button
                                                type="button"
                                                onClick={() => handleConfirmDeletePendingBazaar(item)}
                                                className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                                              >
                                                মুছুন
                                              </button>
                                              <button
                                                type="button"
                                                onClick={() => setConfirmDeleteBazaarId(null)}
                                                className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-700 text-[10px] font-semibold cursor-pointer"
                                              >
                                                না
                                              </button>
                                            </>
                                          ) : (
                                            <>
                                              {onUpdateBazaar && (
                                                <button
                                                  type="button"
                                                  onClick={() => startEditPendingBazaar(item)}
                                                  title="এডিট করুন"
                                                  aria-label="পেন্ডিং বাজার এডিট করুন"
                                                  className="p-1 rounded border border-rose-200 bg-white text-slate-600 hover:text-teal-700 hover:border-teal-300 cursor-pointer"
                                                >
                                                  <Pencil className="w-3 h-3" />
                                                </button>
                                              )}
                                              {onDeleteBazaar && (
                                                <button
                                                  type="button"
                                                  onClick={() => setConfirmDeleteBazaarId(item.id)}
                                                  title="ডিলিট করুন"
                                                  aria-label="পেন্ডিং বাজার ডিলিট করুন"
                                                  className="p-1 rounded border border-rose-200 bg-white text-rose-600 hover:bg-rose-100 cursor-pointer"
                                                >
                                                  <Trash2 className="w-3 h-3" />
                                                </button>
                                              )}
                                            </>
                                          )}
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot className="text-xs sm:text-sm font-bold">
                              <tr className="bg-slate-50 border-t border-slate-200 text-slate-900">
                                <td colSpan={2} className="py-2 px-3 text-xs">
                                  মোট বাজার ({toBnDigits(memberFinanceSummary.pureBazaarCount)} বার)
                                  {memberFinanceSummary.pendingBazaarCount > 0 && (
                                    <span className="ml-1.5 text-[10px] font-semibold text-rose-700">
                                      ({toBnDigits(memberFinanceSummary.pendingBazaarCount)}টি এপ্রুভাল বাকি)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-bn-num whitespace-nowrap">
                                  {formatTaka(Math.round(memberFinanceSummary.pureBazaarTotal))}
                                </td>
                              </tr>
                              {memberFinanceSummary.gasBazaarTotal > 0 && (
                                <tr className="bg-orange-50/50 border-t border-slate-200 text-orange-900">
                                  <td colSpan={2} className="py-1.5 px-3 text-xs font-semibold">
                                    গ্যাস সিলিন্ডার ({toBnDigits(memberFinanceSummary.gasBazaarCount)} বার)
                                  </td>
                                  <td className="py-1.5 px-3 text-right font-bn-num whitespace-nowrap">
                                    {formatTaka(Math.round(memberFinanceSummary.gasBazaarTotal))}
                                  </td>
                                </tr>
                              )}
                            </tfoot>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {memberHistoryTab === 'deposit' && (
                <div className="space-y-2.5">
                  {memberFinanceSummary.cashDepositList.length === 0 ? (
                    <p className="py-5 text-center text-xs sm:text-sm text-slate-500">
                      এই মাসে এখনো কোনো নগদ বা এ্যাডভান্স জমা নেই।
                    </p>
                  ) : (
                    <>
                      {memberFinanceSummary.advanceRemaining > 0 && (
                        <p className="text-xs text-slate-500 font-bn-num px-0.5">
                          শুধু জমা (নগদ/এ্যাডভান্স):{' '}
                          <strong className="text-slate-800">
                            {formatTaka(Math.round(memberFinanceSummary.advanceDepositTotal))}
                          </strong>{' '}
                          · এ্যাড. বাকি:{' '}
                          <strong className="text-teal-800">
                            {formatTaka(Math.round(memberFinanceSummary.advanceRemaining))}
                          </strong>
                        </p>
                      )}

                      <div className="border border-slate-200 rounded-xl overflow-hidden">
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs sm:text-sm border-collapse">
                            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                              <tr>
                                <th className="text-left py-2 px-3 font-semibold text-xs whitespace-nowrap">
                                  তারিখ
                                </th>
                                <th className="text-left py-2 px-2 font-semibold text-xs">
                                  বিবরণ
                                </th>
                                <th className="text-right py-2 px-3 font-semibold text-xs whitespace-nowrap">
                                  টাকা
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {memberFinanceSummary.cashDepositList.map((dep) => {
                                const pendingApproval = isPendingApproval(dep);
                                const dateShort = formatBengaliDate(dep.date).split(',')[0];
                                const titleText = dep.note?.trim() || 'নগদ জমা';
                                const isEditingDep = pendingApproval && editingDepositId === dep.id;
                                return (
                                  <tr
                                    key={dep.id}
                                    className={
                                      pendingApproval
                                        ? 'bg-rose-50 hover:bg-rose-100/70 border-l-4 border-l-rose-500'
                                        : 'bg-white hover:bg-slate-50/70'
                                    }
                                  >
                                    {isEditingDep ? (
                                      <td colSpan={3} className="p-2.5">
                                        <div className="space-y-2">
                                          <div className="grid grid-cols-2 gap-2">
                                            <input
                                              type="date"
                                              value={editDepositDate}
                                              onChange={(e) => setEditDepositDate(e.target.value)}
                                              className="w-full min-h-[34px] px-2 rounded-lg border border-rose-300 bg-white text-xs font-bn-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/25"
                                            />
                                            <input
                                              type="text"
                                              inputMode="decimal"
                                              value={editDepositAmount}
                                              onChange={(e) =>
                                                setEditDepositAmount(
                                                  sanitizeBnNumberInput(e.target.value)
                                                )
                                              }
                                              placeholder="টাকা"
                                              className="w-full min-h-[34px] px-2 rounded-lg border border-rose-300 bg-white text-xs font-bold font-bn-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/25"
                                            />
                                          </div>
                                          <input
                                            type="text"
                                            value={editDepositNote}
                                            onChange={(e) => setEditDepositNote(e.target.value)}
                                            placeholder="মন্তব্য (ঐচ্ছিক)"
                                            className="w-full min-h-[34px] px-2 rounded-lg border border-rose-300 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/25"
                                          />
                                          <div className="flex items-center justify-end gap-1.5">
                                            <button
                                              type="button"
                                              onClick={() => setEditingDepositId(null)}
                                              className="px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                                            >
                                              বাতিল
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => handleSavePendingDeposit(dep)}
                                              className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                                            >
                                              <Save className="w-3 h-3" />
                                              আপডেট
                                            </button>
                                          </div>
                                        </div>
                                      </td>
                                    ) : (
                                      <>
                                        <td
                                          className={`py-2 px-3 text-xs font-bn-num whitespace-nowrap align-top ${
                                            pendingApproval
                                              ? 'text-rose-800 font-semibold'
                                              : 'text-slate-600'
                                          }`}
                                        >
                                          {dateShort}
                                        </td>
                                        <td className="py-2 px-2 align-top min-w-[140px]">
                                          <div
                                            className={`font-semibold leading-snug flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${
                                              pendingApproval ? 'text-rose-900' : 'text-slate-900'
                                            }`}
                                          >
                                            <span>{titleText}</span>
                                            {pendingApproval && (
                                              <span className="text-[10px] font-bold text-rose-700 bg-rose-100 border border-rose-200 px-1.5 py-0.5 rounded">
                                                এপ্রুভাল বাকি
                                              </span>
                                            )}
                                          </div>
                                        </td>
                                        <td
                                          className={`py-2 px-3 text-right font-bn-num font-bold whitespace-nowrap align-top ${
                                            pendingApproval ? 'text-rose-700' : 'text-emerald-800'
                                          }`}
                                        >
                                          <div>{formatTaka(Math.round(dep.amount))}</div>
                                          {pendingApproval && (onUpdateDeposit || onDeleteDeposit) && (
                                            <div className="mt-1 flex items-center justify-end gap-1">
                                              {confirmDeleteDepositId === dep.id ? (
                                                <>
                                                  <button
                                                    type="button"
                                                    onClick={() =>
                                                      handleConfirmDeletePendingDeposit(dep)
                                                    }
                                                    className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                                                  >
                                                    মুছুন
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => setConfirmDeleteDepositId(null)}
                                                    className="px-1.5 py-0.5 rounded bg-white border border-slate-300 text-slate-700 text-[10px] font-semibold cursor-pointer"
                                                  >
                                                    না
                                                  </button>
                                                </>
                                              ) : (
                                                <>
                                                  {onUpdateDeposit && (
                                                    <button
                                                      type="button"
                                                      onClick={() => startEditPendingDeposit(dep)}
                                                      title="এডিট করুন"
                                                      aria-label="পেন্ডিং জমা এডিট করুন"
                                                      className="p-1 rounded border border-rose-200 bg-white text-slate-600 hover:text-teal-700 hover:border-teal-300 cursor-pointer"
                                                    >
                                                      <Pencil className="w-3 h-3" />
                                                    </button>
                                                  )}
                                                  {onDeleteDeposit && (
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        setConfirmDeleteDepositId(dep.id)
                                                      }
                                                      title="ডিলিট করুন"
                                                      aria-label="পেন্ডিং জমা ডিলিট করুন"
                                                      className="p-1 rounded border border-rose-200 bg-white text-rose-600 hover:bg-rose-100 cursor-pointer"
                                                    >
                                                      <Trash2 className="w-3 h-3" />
                                                    </button>
                                                  )}
                                                </>
                                              )}
                                            </div>
                                          )}
                                        </td>
                                      </>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot className="text-xs sm:text-sm font-bold">
                              <tr className="bg-emerald-50/70 border-t border-slate-200 text-emerald-950">
                                <td colSpan={2} className="py-2 px-3 text-xs">
                                  মোট শুধু জমা ({toBnDigits(memberFinanceSummary.approvedCashDepositCount)} বার)
                                  {memberFinanceSummary.pendingDepositCount > 0 && (
                                    <span className="ml-1.5 text-[10px] font-semibold text-rose-700">
                                      ({toBnDigits(memberFinanceSummary.pendingDepositCount)}টি এপ্রুভাল বাকি)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 text-right font-bn-num whitespace-nowrap">
                                  {formatTaka(Math.round(memberFinanceSummary.advanceDepositTotal))}
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {memberHistoryTab === 'summary' &&
                (() => {
                  const totalPayable = Math.round(selectedMemberCalcRow?.totalPayable ?? 0);
                  const mealCost = Math.round(selectedMemberCalcRow?.mealCost ?? 0);
                  const fixedCost = Math.max(0, totalPayable - mealCost);
                  const totalCredit = Math.round(memberFinanceSummary.totalCredit);
                  const isSettled = Boolean(selectedMemberCalcRow?.isSettled);
                  const openingBalance = Math.round(selectedMemberCalcRow?.openingBalance ?? 0);
                  const netBal = isSettled
                    ? 0
                    : Math.round(selectedMemberCalcRow?.balance ?? totalCredit - totalPayable);
                  return (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs sm:text-sm">
                      <div className="font-bold text-slate-900 pb-1.5 border-b border-slate-200/80 flex items-center justify-between">
                        <span>মোট জমা ও খরচ</span>
                        {monthlyCalc.mealRate > 0 && (
                          <span className="text-[11px] font-semibold font-bn-num text-slate-500">
                            মিল রেট: ৳{toBnDigits(monthlyCalc.mealRate.toFixed(2))}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>শুধু জমা (নগদ / এ্যাডভান্স)</span>
                        <span className="font-bn-num font-semibold text-slate-900">
                          {formatTaka(Math.round(memberFinanceSummary.advanceDepositTotal))}
                        </span>
                      </div>
                      {memberFinanceSummary.bazaarCreditTotal > 0 && (
                        <div className="flex items-center justify-between text-slate-600">
                          <span>বাজার বাবদ (নিজ পকেট)</span>
                          <span className="font-bn-num font-semibold text-slate-900">
                            {formatTaka(Math.round(memberFinanceSummary.bazaarCreditTotal))}
                          </span>
                        </div>
                      )}
                      {memberFinanceSummary.gasCreditTotal > 0 && (
                        <div className="flex items-center justify-between text-slate-600">
                          <span>গ্যাস বাবদ</span>
                          <span className="font-bn-num font-semibold text-orange-800">
                            {formatTaka(Math.round(memberFinanceSummary.gasCreditTotal))}
                          </span>
                        </div>
                      )}
                      {openingBalance !== 0 && (
                        <div className="flex items-center justify-between text-slate-600">
                          <span>পূর্বের জের</span>
                          <span
                            className={`font-bn-num font-semibold ${
                              openingBalance > 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {openingBalance > 0
                              ? `+${formatTaka(openingBalance)}`
                              : `-${formatTaka(Math.abs(openingBalance))}`}
                          </span>
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/80 font-bold text-emerald-800">
                        <span>সর্বমোট জমা</span>
                        <span className="font-bn-num">{formatTaka(totalCredit)}</span>
                      </div>

                      <div className="pt-1.5 border-t border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between text-slate-600">
                          <span>মিল খরচ ({formatMealCount(memberMealHistory.grandTotal)} মিল)</span>
                          <span className="font-bn-num font-semibold text-slate-900">
                            {formatTaka(mealCost)}
                          </span>
                        </div>
                        {fixedCost > 0 && (
                          <div className="flex items-center justify-between text-slate-600">
                            <span>গ্যাস ও ফিক্সড বিল</span>
                            <span className="font-bn-num font-semibold text-slate-900">
                              {formatTaka(fixedCost)}
                            </span>
                          </div>
                        )}
                        <div className="flex items-center justify-between font-bold text-slate-900 pt-1 border-t border-slate-200/60">
                          <span>সর্বমোট খরচ</span>
                          <span className="font-bn-num">{formatTaka(totalPayable)}</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-1.5 border-t border-slate-300 font-bold">
                        <span className="text-slate-800">
                          {isSettled ? 'ব্যালেন্স' : netBal > 0 ? 'পাবে' : netBal < 0 ? 'দিবে' : 'ব্যালেন্স'}
                        </span>
                        <span
                          className={`font-bn-num ${
                            isSettled
                              ? 'text-emerald-700'
                              : netBal > 0
                              ? 'text-emerald-700'
                              : netBal < 0
                              ? 'text-rose-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {isSettled
                            ? '৳০ (পরিশোধিত)'
                            : netBal > 0
                            ? `+${formatTaka(netBal)}`
                            : netBal < 0
                            ? `-${formatTaka(Math.abs(netBal))}`
                            : '৳০ (পরিশোধিত)'}
                        </span>
                      </div>
                    </div>
                  );
                })()}
            </section>

            {/* LIVE ALL-BORDERS DAILY / UPDATE REPORT + PNG DOWNLOAD & WHATSAPP SHARE */}
            <section className="space-y-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  সকল বর্ডারের দৈনিক রিপোর্ট
                </h3>
                <p className="text-xs text-slate-500 font-bn-num">
                  {toBnDigits(dailySummary.enteredCount)}/{toBnDigits(dailySummary.activeMemberCount)} জন
                  {hasUpdates ? ` · আপডেট ${toBnDigits(dayLogs.length)}` : ''}
                </p>
              </div>

              {/* Shareable Report Card (Explicit inline hex/rgb styles for html2canvas safety) */}
              <div
                ref={reportCardRef}
                style={{
                  width: '100%',
                  backgroundColor: '#ffffff',
                  borderRadius: '18px',
                  border: '1px solid #cbd5e1',
                  overflow: 'hidden',
                  color: '#020617',
                  fontFamily: "'Noto Sans Bengali', 'Hind Siliguri', sans-serif",
                }}
              >
                {/* Header Banner: Always Normal Blue (#1a73e8) */}
                <div
                  style={{
                    backgroundColor: '#1a73e8',
                    color: '#ffffff',
                    padding: '15px 14px',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'flex-start',
                      gap: '8px',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '16px', fontWeight: 700, lineHeight: 1.35 }}>
                        {isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট'}
                      </div>
                      <div style={{ fontSize: '12px', fontWeight: 600, color: '#f8fafc', marginTop: '2px', lineHeight: 1.35 }}>
                        {settings.messName}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div style={{ fontSize: '12.5px', fontWeight: 600, lineHeight: 1.35 }}>
                        {formatBengaliDate(date)}
                      </div>
                      <div style={{ fontSize: '11px', fontWeight: 500, color: '#f1f5f9', marginTop: '2px' }}>
                        এন্ট্রি: {toBnDigits(dailySummary.enteredCount)}/
                        {toBnDigits(dailySummary.activeMemberCount)} জন
                      </div>
                    </div>
                  </div>
                </div>

                {/* Body */}
                <div style={{ padding: '12px 14px 14px 14px', backgroundColor: '#ffffff' }}>
                  {/* 4 Summary Stat Boxes */}
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                      gap: '7px',
                      marginBottom: '11px',
                    }}
                  >
                    <div
                      style={{
                        backgroundColor: '#fffbeb',
                        border: '1px solid #fde68a',
                        borderRadius: '10px',
                        padding: '7px 4px',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#92400e' }}>সকাল</div>
                      <div
                        style={{
                          fontSize: '20px',
                          fontWeight: 700,
                          color: '#78350f',
                          marginTop: '1px',
                          lineHeight: 1.2,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatMealCount(dailySummary.totalMorning)}
                      </div>
                    </div>

                    <div
                      style={{
                        backgroundColor: '#ecfdf5',
                        border: '1px solid #a7f3d0',
                        borderRadius: '10px',
                        padding: '7px 4px',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#065f46' }}>দুপুর</div>
                      <div
                        style={{
                          fontSize: '20px',
                          fontWeight: 700,
                          color: '#064e3b',
                          marginTop: '1px',
                          lineHeight: 1.2,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatMealCount(dailySummary.totalNoon)}
                      </div>
                    </div>

                    <div
                      style={{
                        backgroundColor: '#eef2ff',
                        border: '1px solid #c7d2fe',
                        borderRadius: '10px',
                        padding: '7px 4px',
                        textAlign: 'center',
                      }}
                    >
                      <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#3730a3' }}>রাত</div>
                      <div
                        style={{
                          fontSize: '20px',
                          fontWeight: 700,
                          color: '#312e81',
                          marginTop: '1px',
                          lineHeight: 1.2,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatMealCount(dailySummary.totalNight)}
                      </div>
                    </div>

                    <div
                      style={{
                        backgroundColor: '#eff6ff',
                        border: '1px solid #bfdbfe',
                        borderRadius: '10px',
                        padding: '7px 4px',
                        textAlign: 'center',
                      }}
                    >
                      <div
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 600,
                          color: '#1e40af',
                        }}
                      >
                        সর্বমোট
                      </div>
                      <div
                        style={{
                          fontSize: '20px',
                          fontWeight: 700,
                          color: '#1d4ed8',
                          marginTop: '1px',
                          lineHeight: 1.2,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {formatMealCount(dailySummary.grandTotal)}
                      </div>
                    </div>
                  </div>

                  {/* All Borders Meal Table */}
                  <div
                    style={{
                      border: '1px solid #cbd5e1',
                      borderRadius: '10px',
                      overflow: 'hidden',
                    }}
                  >
                    <table
                      style={{
                        width: '100%',
                        borderCollapse: 'collapse',
                        fontSize: '13.5px',
                      }}
                    >
                      <thead>
                        <tr
                          style={{
                            backgroundColor: '#f1f5f9',
                            color: '#0f172a',
                            borderBottom: '1px solid #cbd5e1',
                          }}
                        >
                          <th
                            style={{
                              textAlign: 'left',
                              padding: '8px 10px',
                              fontWeight: 700,
                              fontSize: '12.5px',
                            }}
                          >
                            মেম্বারের নাম
                          </th>
                          <th
                            style={{
                              textAlign: 'center',
                              padding: '8px 6px',
                              fontWeight: 700,
                              fontSize: '12.5px',
                            }}
                          >
                            সকাল
                          </th>
                          <th
                            style={{
                              textAlign: 'center',
                              padding: '8px 6px',
                              fontWeight: 700,
                              fontSize: '12.5px',
                            }}
                          >
                            দুপুর
                          </th>
                          <th
                            style={{
                              textAlign: 'center',
                              padding: '8px 6px',
                              fontWeight: 700,
                              fontSize: '12.5px',
                            }}
                          >
                            রাত
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {dailySummary.rows.map((row, index) => {
                          const isCurrent = row.member.id === memberId;
                          return (
                            <tr
                              key={row.member.id}
                              onClick={() => {
                                setMemberId(row.member.id);
                                persistBorderMember(row.member.id);
                              }}
                              style={{
                                backgroundColor: isCurrent
                                  ? '#f0fdfa'
                                  : index % 2 === 0
                                  ? '#ffffff'
                                  : '#f8fafc',
                                borderBottom:
                                  index < dailySummary.rows.length - 1
                                    ? '1px solid #e2e8f0'
                                    : 'none',
                                cursor: 'pointer',
                              }}
                            >
                                <td
                                  style={{
                                    padding: '8px 10px',
                                    fontSize: '13.5px',
                                    fontWeight: isCurrent ? 700 : 600,
                                    color: isCurrent ? '#0f766e' : '#0f172a',
                                  }}
                                >
                                  {row.member.name}
                                  {getActiveLeaveForMember(mealLeaves, row.member.id, date) &&
                                  row.total === 0 ? (
                                    <span
                                      style={{
                                        marginLeft: '5px',
                                        fontSize: '10.5px',
                                        color: '#92400e',
                                        backgroundColor: '#fef3c7',
                                        padding: '1px 5px',
                                        borderRadius: '4px',
                                        fontWeight: 600,
                                      }}
                                    >
                                      ছুটি
                                    </span>
                                  ) : null}
                                  {row.isLate ? (
                                    <span
                                      style={{
                                        marginLeft: '5px',
                                        fontSize: '11px',
                                        color: '#b45309',
                                        fontWeight: 600,
                                      }}
                                    >
                                      (⏰ লেট)
                                    </span>
                                  ) : null}
                                </td>
                                <td
                                  style={{
                                    textAlign: 'center',
                                    padding: '8px 6px',
                                    fontSize: '15.5px',
                                    color: row.morning !== null ? '#0f172a' : '#64748b',
                                    fontWeight: row.morning !== null ? 700 : 500,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {formatMealNum(row.morning)}
                                </td>
                                <td
                                  style={{
                                    textAlign: 'center',
                                    padding: '8px 6px',
                                    fontSize: '15.5px',
                                    color: row.noon !== null ? '#0f172a' : '#64748b',
                                    fontWeight: row.noon !== null ? 700 : 500,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {formatMealNum(row.noon)}
                                </td>
                                <td
                                  style={{
                                    textAlign: 'center',
                                    padding: '8px 6px',
                                    fontSize: '15.5px',
                                    color: row.night !== null ? '#0f172a' : '#64748b',
                                    fontWeight: row.night !== null ? 700 : 500,
                                    fontVariantNumeric: 'tabular-nums',
                                  }}
                                >
                                  {formatMealNum(row.night)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr
                            style={{
                              backgroundColor: '#e2e8f0',
                              borderTop: '1.5px solid #94a3b8',
                              fontWeight: 700,
                              color: '#0f172a',
                            }}
                          >
                            <td style={{ padding: '9px 10px', fontSize: '13.5px' }}>সর্বমোট মিল</td>
                            <td
                              style={{
                                textAlign: 'center',
                                padding: '9px 6px',
                                fontSize: '15.5px',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatMealCount(dailySummary.totalMorning)}
                            </td>
                            <td
                              style={{
                                textAlign: 'center',
                                padding: '9px 6px',
                                fontSize: '15.5px',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatMealCount(dailySummary.totalNoon)}
                            </td>
                            <td
                              style={{
                                textAlign: 'center',
                                padding: '9px 6px',
                                fontSize: '15.5px',
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatMealCount(dailySummary.totalNight)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>

                    {/* Update / Late Entry Logs (placed at bottom of report) */}
                    {isUpdateMode && latestLogsToShow.length > 0 && (
                      <div
                        style={{
                          backgroundColor: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          borderRadius: '10px',
                          padding: '9px 11px',
                          marginTop: '10px',
                          color: '#334155',
                        }}
                      >
                        <div style={{ fontSize: '12px', fontWeight: 700, marginBottom: '3px', color: '#0f172a' }}>
                          ⚠️ সর্বশেষ মিল পরিবর্তন / লেট এন্ট্রি:
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                          {latestLogsToShow.map((log) => (
                            <div key={log.id} style={{ fontSize: '12px', fontWeight: 500, lineHeight: 1.4, color: '#1e293b' }}>
                              • {formatUpdateLogSentence(log)}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Card Footer Stamp */}
                    <div
                      style={{
                        marginTop: '10px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        fontSize: '12px',
                        fontWeight: 600,
                        color: '#334155',
                      }}
                    >
                      <span>তৈরির সময়: {nowClock} (ঢাকা)</span>
                      <span>মোট মিল: {formatMealCount(dailySummary.grandTotal)}</span>
                    </div>
                  </div>
                </div>

                {/* Report PNG Download & WhatsApp Share Action Bar */}
                <div className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadReportPng}
                      disabled={downloadingPng}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition active:scale-[0.99] cursor-pointer"
                    >
                      {downloadingPng ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Download className="w-4 h-4" />
                      )}
                      PNG ডাউনলোড
                    </button>

                    <button
                      type="button"
                      onClick={handleShareReportWhatsApp}
                      disabled={sharingWhatsApp}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white font-semibold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition active:scale-[0.99] cursor-pointer"
                    >
                      {sharingWhatsApp ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <MessageCircle className="w-4 h-4" />
                      )}
                      WhatsApp (PNG)
                    </button>
                  </div>

                  {waFallbackReady && (
                    <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
                      <p className="text-xs text-emerald-900 leading-relaxed">
                        PNG ইমেজ কপি ও ডাউনলোড হয়েছে। WhatsApp খুলে{' '}
                        <strong>Paste (Ctrl+V)</strong> বা ছবিটি অ্যাটাচ করুন:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {preparedSharePng && canNativeFileShare && (
                          <button
                            type="button"
                            onClick={() => void handleSharePreparedNative(preparedSharePng)}
                            className="min-h-[34px] px-3 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                          >
                            শেয়ার শিট খুলুন
                          </button>
                        )}
                        <a
                          href={directManagerWaUrl || 'https://web.whatsapp.com/'}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[34px] px-3 py-1 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          WhatsApp খুলুন
                        </a>
                        <a
                          href={whatsappTextUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => void handleWhatsAppTextClick(e)}
                          className="min-h-[34px] px-3 py-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                        >
                          টেক্সট পাঠান
                        </a>
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={handleCopyReportText}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-100 inline-flex items-center gap-1.5 transition cursor-pointer"
                    >
                      {copiedReportText ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedReportText ? 'কপি হয়েছে' : 'টেক্সট কপি'}
                    </button>

                    <a
                      href={whatsappTextUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={(e) => void handleWhatsAppTextClick(e)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold text-emerald-700 hover:text-emerald-900 hover:bg-emerald-50 inline-flex items-center gap-1.5 transition"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      WhatsApp টেক্সট
                    </a>
                  </div>
                </div>
            </section>
          </>
        )}

        {/* MODE 2: MULTI-DAY MEAL-OFF / LEAVE */}
        {portalMode === 'leave' && activeMembers.length > 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h2 className="text-base font-bold text-slate-900">মিল অফ (ছুটি)</h2>
            </div>

            <form onSubmit={handleLeaveSubmit} className="space-y-3.5">
              {/* Quick Duration Presets */}
              <div>
                <span className="block text-xs font-semibold text-slate-600 mb-1.5">
                  কত দিন
                </span>
                <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
                  {LEAVE_DURATION_PRESETS.map((days) => {
                    const isSelected = leaveDayCount === days;
                    return (
                      <button
                        key={days}
                        type="button"
                        onClick={() => handleApplyLeavePreset(days)}
                        className={`min-h-[36px] px-1 sm:px-1.5 rounded-lg text-[11px] sm:text-xs font-semibold font-bn-num border transition cursor-pointer ${
                          isSelected
                            ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                            : 'bg-slate-50 text-slate-800 border-slate-300 hover:bg-amber-50 hover:border-amber-400'
                        }`}
                      >
                        {toBnDigits(days)} দিন
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Start & End Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label
                    htmlFor="portal-leave-start"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    শুরুর তারিখ
                  </label>
                  <input
                    id="portal-leave-start"
                    type="date"
                    value={leaveStartDate}
                    min={todayDhaka}
                    onChange={(e) => handleLeaveStartChange(e.target.value)}
                    required
                    className="w-full min-w-0 min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold font-bn-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-600"
                  />
                </div>
                <div className="min-w-0">
                  <label
                    htmlFor="portal-leave-end"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    শেষের তারিখ
                  </label>
                  <input
                    id="portal-leave-end"
                    type="date"
                    value={leaveEndDate}
                    min={leaveStartDate || todayDhaka}
                    onChange={(e) => e.target.value && setLeaveEndDate(e.target.value)}
                    required
                    className="w-full min-w-0 min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold font-bn-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-600"
                  />
                </div>
              </div>

              {leaveDayCount <= 0 && (
                <p className="text-xs text-rose-700 font-medium">
                  শেষের তারিখ শুরুর তারিখের সমান বা পরের দিন দিন।
                </p>
              )}

              {/* Optional Reason */}
              <div>
                <label
                  htmlFor="portal-leave-reason"
                  className="block text-xs font-semibold text-slate-600 mb-1"
                >
                  কারণ (ঐচ্ছিক)
                </label>
                <input
                  id="portal-leave-reason"
                  type="text"
                  maxLength={120}
                  placeholder="যেমন: বাড়ি যাওয়া, অফিস ট্যুর..."
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500/25 focus:border-amber-600"
                />
              </div>

              <p className="text-[11px] text-slate-500">
                ছুটির সময় রিপোর্টে ‘ছুটি’ দেখাবে এবং বাজার ডিউটি বিকল্প সদস্যের কাছে যাবে।
              </p>

              <button
                type="submit"
                disabled={!onAddMealLeave || leaveDayCount <= 0}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-sm sm:text-base font-semibold flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer"
              >
                <CalendarOff className="w-4 h-4" />
                মিল অফ সেভ করুন ({leaveDayCount > 0 ? `${toBnDigits(leaveDayCount)} দিন` : '০ দিন'})
              </button>
            </form>

            {leaveSavedNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium space-y-2">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{leaveSavedNotice}</span>
                </div>
                {lastLeaveWaText &&
                  renderWhatsAppActions(lastLeaveWaText, 'ম্যানেজারকে WhatsApp-এ জানান')}
              </div>
            )}

            {/* Active & Upcoming Leaves List */}
            <div className="pt-3 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-700">
                  {selectedMember?.name || 'আপনার'} চলমান ও আসন্ন মিল অফ (
                  {toBnDigits(memberActiveLeaves.length)})
                </h3>
                {memberPastLeaves.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowPastLeaves((v) => !v)}
                    className="text-[11px] font-medium text-slate-500 hover:text-slate-800 underline cursor-pointer"
                  >
                    {showPastLeaves
                      ? 'পূর্বেরগুলো লুকান'
                      : `পূর্বের ছুটি (${toBnDigits(memberPastLeaves.length)})`}
                  </button>
                )}
              </div>

              {memberActiveLeaves.length === 0 ? (
                <p className="py-3 text-xs text-slate-500 text-center">
                  কোনো চলমান বা আসন্ন মিল অফ নেই।
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {memberActiveLeaves.map((leave) => {
                    const days = countInclusiveDays(leave.startDate, leave.endDate);
                    const isRunning = leave.startDate <= todayDhaka && leave.endDate >= todayDhaka;
                    const isConfirming = confirmCancelLeaveId === leave.id;
                    const startText = formatBengaliDate(leave.startDate).split(',')[0];
                    const endText = formatBengaliDate(leave.endDate).split(',')[0];
                    return (
                      <div
                        key={leave.id}
                        className="py-2.5 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-xs sm:text-sm font-semibold text-slate-900 font-bn-num">
                            {leave.startDate === leave.endDate
                              ? startText
                              : `${startText} — ${endText}`}
                            <span className="font-normal text-slate-500">
                              {' '}
                              · {toBnDigits(days)} দিন
                            </span>
                            <span
                              className={`text-xs font-semibold ${
                                isRunning ? 'text-amber-700' : 'text-teal-700'
                              }`}
                            >
                              {' '}
                              · {isRunning ? 'চলমান' : 'আসন্ন'}
                            </span>
                          </div>
                          {leave.reason && (
                            <p className="text-xs text-slate-500 truncate">{leave.reason}</p>
                          )}
                        </div>

                        {onDeleteMealLeave &&
                          (isConfirming ? (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleConfirmCancelLeave(leave.id)}
                                className="min-h-[30px] px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                              >
                                হ্যাঁ, বাতিল
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmCancelLeaveId(null)}
                                className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                              >
                                না
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelLeaveId(leave.id)}
                              className="min-h-[32px] px-2 rounded-lg text-rose-600 hover:bg-rose-50 text-xs font-semibold inline-flex items-center gap-1 shrink-0 transition cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              বাতিল
                            </button>
                          ))}
                      </div>
                    );
                  })}
                </div>
              )}

              {showPastLeaves && memberPastLeaves.length > 0 && (
                <div className="pt-2 border-t border-slate-100 divide-y divide-slate-100">
                  {memberPastLeaves.map((leave) => {
                    const days = countInclusiveDays(leave.startDate, leave.endDate);
                    const startText = formatBengaliDate(leave.startDate).split(',')[0];
                    const endText = formatBengaliDate(leave.endDate).split(',')[0];
                    return (
                      <div
                        key={leave.id}
                        className="py-1.5 flex items-center justify-between gap-2 text-xs text-slate-500"
                      >
                        <span className="truncate font-bn-num">
                          {leave.startDate === leave.endDate
                            ? startText
                            : `${startText} — ${endText}`}
                          {leave.reason ? ` · ${leave.reason}` : ''}
                        </span>
                        <span className="font-bn-num whitespace-nowrap">
                          {toBnDigits(days)} দিন
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {/* MODE 3: BAZAAR ENTRY */}
        {portalMode === 'bazaar' && activeMembers.length > 0 && (
          <section
            ref={bazaarFormSectionRef}
            className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4"
          >
            <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900">
                {editingBazaarId ? 'পেন্ডিং এন্ট্রি এডিট করুন' : 'বাজার এন্ট্রি'}
              </h2>
              {editingBazaarId && (
                <button
                  type="button"
                  onClick={cancelEditPendingBazaar}
                  className="text-xs font-semibold text-slate-600 hover:text-slate-900 px-2.5 py-1 rounded-lg border border-slate-300 bg-slate-50 cursor-pointer"
                >
                  বাতিল
                </button>
              )}
            </div>

            {editingBazaarId && (
              <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center justify-between gap-2">
                <span>ম্যানেজার এপ্রুভ করার আগে আপনি এই এন্ট্রিটি সংশোধন করছেন।</span>
              </div>
            )}

            {!isPortalMealEntryEnabled ? (
              <div className="p-4 sm:p-5 rounded-xl bg-rose-50 border border-rose-200 text-center space-y-2">
                <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 mx-auto flex items-center justify-center">
                  <Lock className="w-5 h-5" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-rose-950">
                  বাজার এন্ট্রি সাময়িকভাবে বন্ধ আছে
                </h3>
                <p className="text-xs sm:text-sm text-rose-800 leading-relaxed max-w-md mx-auto">
                  ম্যানেজার বর্তমানে বর্ডার পোর্টাল বন্ধ রেখেছেন। পোর্টাল আবার চালু হলে এখান থেকে নতুন বাজার এন্ট্রি বা পেন্ডিং এন্ট্রি পরিবর্তন করতে পারবেন।
                </p>
              </div>
            ) : (
            <form onSubmit={handleBazaarSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="portal-bazaar-date"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  তারিখ
                </label>
                <input
                  id="portal-bazaar-date"
                  type="date"
                  value={bazaarDate}
                  onChange={(e) => e.target.value && setBazaarDate(e.target.value)}
                  required
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold font-bn-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-600"
                />
              </div>

              {/* RIGHT BEFORE বাজারের বিবরণ: বাজার অথবা গ্যাস সিলিন্ডার Radio Buttons */}
              <div>
                <span className="block text-xs font-semibold text-slate-700 mb-1">
                  খরচের ধরন
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`min-w-0 flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                      bazaarCategory === 'bazaar'
                        ? 'bg-teal-50 border-teal-600 text-teal-900 ring-1 ring-teal-600'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="portalBazaarCategory"
                      value="bazaar"
                      checked={bazaarCategory === 'bazaar'}
                      onChange={() => setBazaarCategory('bazaar')}
                      className="h-4 w-4 text-teal-700 focus:ring-teal-600 shrink-0"
                    />
                    <ShoppingBasket className="w-4 h-4 text-teal-700 shrink-0" />
                    <span className="text-xs sm:text-sm font-semibold truncate">বাজার</span>
                  </label>

                  <label
                    className={`min-w-0 flex items-center gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                      bazaarCategory === 'gas'
                        ? 'bg-orange-50 border-orange-500 text-orange-950 ring-1 ring-orange-500'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="portalBazaarCategory"
                      value="gas"
                      checked={bazaarCategory === 'gas'}
                      onChange={() => setBazaarCategory('gas')}
                      className="h-4 w-4 text-orange-600 focus:ring-orange-500 shrink-0"
                    />
                    <Flame className="w-4 h-4 text-orange-600 shrink-0" />
                    <span className="text-xs sm:text-sm font-semibold truncate">গ্যাস সিলিন্ডার</span>
                  </label>
                </div>
              </div>

              {/* Description shown ONLY when বাজার is selected */}
              {bazaarCategory === 'bazaar' ? (
                <div>
                  <label
                    htmlFor="portal-bazaar-desc"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    বাজারের বিবরণ
                  </label>
                  <div className="flex items-stretch gap-2">
                    <input
                      id="portal-bazaar-desc"
                      type="text"
                      placeholder="যেমন: চাল, ডাল, মাছ, মুরগি, সবজি..."
                      value={bazaarDesc}
                      onChange={(e) => setBazaarDesc(e.target.value)}
                      className="flex-1 min-w-0 min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowItemPicker(true)}
                      className="min-h-[42px] px-3 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 text-xs font-semibold inline-flex items-center gap-1 shrink-0 cursor-pointer transition"
                    >
                      <List className="w-3.5 h-3.5" />
                      তালিকা
                    </button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-orange-800 bg-orange-50/70 border border-orange-200/80 rounded-xl px-3 py-2">
                  গ্যাস খরচ মিল রেটে যোগ হবে না — সবার সমান ভাগে যুক্ত হবে।
                </p>
              )}

              {/* Total Cost */}
              <div>
                <label
                  htmlFor="portal-bazaar-amount"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  {bazaarCategory === 'gas' ? 'গ্যাস সিলিন্ডারের দাম (৳)' : 'মোট বাজার খরচ (৳)'}
                </label>
                <input
                  id="portal-bazaar-amount"
                  type="text"
                  inputMode="decimal"
                  required
                  placeholder={bazaarCategory === 'gas' ? 'যেমন: ১৪৫০' : 'যেমন: ৫০০'}
                  value={bazaarAmount}
                  onChange={(e) => setBazaarAmount(sanitizeBnNumberInput(e.target.value, true))}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-lg font-bold font-bn-num text-slate-900 placeholder:font-sans placeholder:font-normal placeholder:text-sm placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500/25 focus:border-teal-600"
                />
              </div>

              {/* Payment Source */}
              <div className="space-y-2.5">
                <span className="block text-xs font-semibold text-slate-700">
                  খরচের মাধ্যম
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <label
                    className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                      paymentSource === 'cash'
                        ? 'bg-teal-50 border-teal-600 text-teal-900 ring-1 ring-teal-600'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="portalPaymentSource"
                      value="cash"
                      checked={paymentSource === 'cash'}
                      onChange={() => setPaymentSource('cash')}
                      className="mt-0.5 h-4 w-4 text-teal-700 focus:ring-teal-600"
                    />
                    <span className="text-xs sm:text-sm font-semibold leading-tight">
                      নগদ টাকা
                      <span className="block text-[11px] font-normal text-slate-500 mt-0.5">
                        নিজ পকেট
                      </span>
                    </span>
                  </label>

                  <label
                    className={`flex items-start gap-2 p-2.5 rounded-xl border cursor-pointer transition ${
                      paymentSource === 'advance'
                        ? portalNoAdvance
                          ? 'bg-rose-50 border-rose-500 text-rose-900 ring-1 ring-rose-400'
                          : 'bg-sky-50 border-sky-600 text-sky-950 ring-1 ring-sky-600'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="radio"
                      name="portalPaymentSource"
                      value="advance"
                      checked={paymentSource === 'advance'}
                      onChange={() => setPaymentSource('advance')}
                      className="mt-0.5 h-4 w-4 text-sky-700 focus:ring-sky-600"
                    />
                    <span className="text-xs sm:text-sm font-semibold leading-tight">
                      এ্যাডভান্স
                      <span className="block text-[11px] font-medium font-bn-num text-slate-500 mt-0.5">
                        জমা: {formatTaka(selectedMemberAdv)}
                      </span>
                    </span>
                  </label>
                </div>

                {paymentSource === 'advance' &&
                  (portalNoAdvance ? (
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 flex flex-wrap items-center justify-between gap-2">
                      <span>কোনো এ্যাডভান্স জমা নেই (৳০)।</span>
                      <button
                        type="button"
                        onClick={() => setPaymentSource('cash')}
                        className="font-semibold text-teal-800 underline whitespace-nowrap cursor-pointer"
                      >
                        নগদ টাকা সিলেক্ট করুন
                      </button>
                    </div>
                  ) : portalIsSplit ? (
                    <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs space-y-2">
                      <div className="font-semibold text-amber-900">
                        অটো-স্প্লিট (এ্যাডভান্স কম থাকায়)
                      </div>
                      <div className="grid grid-cols-3 divide-x divide-amber-200/80 text-center">
                        <div className="pr-2">
                          <div className="text-[10.5px] text-slate-600">এ্যাডভান্স</div>
                          <div className="text-sm font-bold font-bn-num text-sky-900">
                            {formatTaka(portalAdvUsed)}
                          </div>
                        </div>
                        <div className="px-2">
                          <div className="text-[10.5px] text-slate-600">
                            {bazaarCategory === 'gas' ? 'গ্যাস জমা' : 'নগদ জমা'}
                          </div>
                          <div className="text-sm font-bold font-bn-num text-teal-900">
                            {formatTaka(portalCashSplit)}
                          </div>
                        </div>
                        <div className="pl-2">
                          <div className="text-[10.5px] text-slate-600">মোট</div>
                          <div className="text-sm font-bold font-bn-num text-slate-900">
                            {formatTaka(cleanPortalBazaarAmt)}
                          </div>
                        </div>
                      </div>
                    </div>
                  ) : hasValidPortalBazaarAmt ? (
                    <div className="text-xs text-emerald-800 font-bn-num flex items-center justify-between gap-2 px-0.5">
                      <span>এ্যাডভান্স থেকে {formatTaka(cleanPortalBazaarAmt)} কাটা হবে</span>
                      <span className="font-semibold">বাকি: {formatTaka(portalRemainingAdv)}</span>
                    </div>
                  ) : null)}
              </div>

              {/* Optional Receipt/Memo Photo Upload or Camera Capture */}
              <ReceiptPhotoPicker
                label="রশিদ / মেমোর ছবি (ঐচ্ছিক)"
                value={bazaarReceipt || undefined}
                onChange={(img) => setBazaarReceipt(img || '')}
                onBusyChange={setUploadingReceipt}
                onNotify={notify}
              />

              <button
                type="submit"
                disabled={uploadingReceipt}
                className={`w-full min-h-[44px] px-5 py-2.5 rounded-xl text-white font-semibold text-sm sm:text-base flex items-center justify-center gap-2 transition active:scale-[0.99] disabled:opacity-60 cursor-pointer ${
                  bazaarCategory === 'gas'
                    ? 'bg-orange-600 hover:bg-orange-700'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {editingBazaarId ? (
                  <>
                    <Save className="w-4 h-4" />
                    আপডেট সেভ করুন
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    {bazaarCategory === 'gas' ? 'গ্যাস সিলিন্ডার সেভ করুন' : 'বাজার এন্ট্রি সেভ করুন'}
                  </>
                )}
              </button>
            </form>
            )}

            {bazaarSavedNotice && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium space-y-2">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>{bazaarSavedNotice}</span>
                </div>
                {lastBazaarWaText &&
                  renderWhatsAppActions(
                    lastBazaarWaText,
                    'ম্যানেজারকে WhatsApp-এ বাজারের তথ্য পাঠান'
                  )}
              </div>
            )}

            {/* Selected Border's Recent Bazaar Entries */}
            {memberRecentBazaar.length > 0 && (
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-xs font-semibold text-slate-600">সাম্প্রতিক এন্ট্রি</h3>
                    {memberFinanceSummary.pendingBazaarCount > 0 && (
                      <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded font-bn-num whitespace-nowrap">
                        {toBnDigits(memberFinanceSummary.pendingBazaarCount)}টি পেন্ডিং
                      </span>
                    )}
                  </div>
                  {memberFinanceSummary.bazaarList.length > 5 && (
                    <button
                      type="button"
                      onClick={() => jumpToMemberHistory('bazaar')}
                      className="text-xs font-semibold text-teal-700 hover:text-teal-900 cursor-pointer shrink-0"
                    >
                      সব দেখুন
                    </button>
                  )}
                </div>
                <div className="space-y-1.5 text-xs sm:text-sm">
                  {memberRecentBazaar.map((item) => {
                    const split = getBazaarPaymentSplit(item, depositAmountById);
                    const isGasItem = item.category === 'gas';
                    const pendingApproval = isPendingApproval(item);
                    return (
                      <div
                        key={item.id}
                        className={`py-2 px-2.5 rounded-xl flex items-center justify-between gap-2 border ${
                          pendingApproval
                            ? 'bg-rose-50 border-rose-200 border-l-4 border-l-rose-500'
                            : 'bg-white border-slate-100'
                        }`}
                      >
                        <div className="min-w-0">
                          <div
                            className={`font-semibold flex flex-wrap items-center gap-x-1.5 gap-y-0.5 ${
                              pendingApproval ? 'text-rose-900' : 'text-slate-900'
                            }`}
                          >
                            <span className="truncate">{item.description}</span>
                            {isGasItem && (
                              <span className="text-[11px] font-medium text-orange-700 shrink-0">
                                · গ্যাস
                              </span>
                            )}
                            {pendingApproval ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-700 bg-rose-100 border border-rose-200 px-1.5 py-0.5 rounded shrink-0">
                                <Clock className="w-2.5 h-2.5" />
                                পেন্ডিং
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded shrink-0">
                                <Check className="w-2.5 h-2.5" />
                                এপ্রুভড
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-[11px] font-bn-num ${
                              pendingApproval ? 'text-rose-700' : 'text-slate-500'
                            }`}
                          >
                            {formatBengaliDate(item.date).split(',')[0]} ·{' '}
                            {split.isSplit
                              ? `এ্যাডভান্স ${formatTaka(split.advanceAmount)} + নগদ ${formatTaka(split.cashAmount)}`
                              : split.cashAmount > 0
                              ? isGasItem
                                ? 'গ্যাস জমা'
                                : 'নিজ পকেট'
                              : 'এ্যাডভান্স থেকে'}
                            {pendingApproval && ' · ম্যানেজারের এপ্রুভাল বাকি'}
                          </div>
                        </div>
                        <div className="shrink-0 text-right space-y-1">
                          <div
                            className={`font-bn-num text-sm font-bold whitespace-nowrap ${
                              pendingApproval
                                ? 'text-rose-700'
                                : isGasItem
                                ? 'text-orange-800'
                                : 'text-slate-900'
                            }`}
                          >
                            {formatTaka(item.amount)}
                          </div>
                          {pendingApproval && (onUpdateBazaar || onDeleteBazaar) && (
                            <div className="flex items-center justify-end gap-1.5">
                              {confirmDeleteBazaarId === item.id ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmDeletePendingBazaar(item)}
                                    className="min-h-[30px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    মুছুন
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteBazaarId(null)}
                                    className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 text-[11px] font-semibold cursor-pointer"
                                  >
                                    না
                                  </button>
                                </>
                              ) : (
                                <>
                                  {onUpdateBazaar && (
                                    <button
                                      type="button"
                                      onClick={() => startEditPendingBazaar(item)}
                                      title="এডিট করুন"
                                      aria-label="পেন্ডিং এন্ট্রি এডিট করুন"
                                      className={`min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-lg border bg-white cursor-pointer ${
                                        editingBazaarId === item.id
                                          ? 'border-teal-500 text-teal-700 bg-teal-50'
                                          : 'border-rose-200 text-slate-600 hover:text-teal-700 hover:border-teal-300'
                                      }`}
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {onDeleteBazaar && (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteBazaarId(item.id)}
                                      title="ডিলিট করুন"
                                      aria-label="পেন্ডিং এন্ট্রি ডিলিট করুন"
                                      className="min-w-[32px] min-h-[32px] inline-flex items-center justify-center rounded-lg border border-rose-200 bg-white text-rose-600 hover:bg-rose-100 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}
          </>
        )}
      </main>

      {/* Future Date Confirmation Modal */}
      {pendingFutureMeal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  ভবিষ্যতের তারিখে মিল সেভ করবেন?
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  <strong>{formatBengaliDate(date)}</strong> এখনো আসেনি। আপনি কি নিশ্চিতভাবে এই
                  তারিখে আপনার মিল এন্ট্রি সংরক্ষণ করতে চান?
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingFutureMeal(null)}
                className="flex-1 min-h-[42px] px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-800"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => executeBorderMealSave(pendingFutureMeal)}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold"
              >
                হ্যাঁ, সেভ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Receipt Image Lightbox Modal */}
      {previewReceipt && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/75 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewReceipt(null)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                {previewReceipt.title}
              </div>
              <button
                type="button"
                onClick={() => setPreviewReceipt(null)}
                aria-label="বন্ধ করুন"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 bg-slate-50 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={previewReceipt.image}
                alt={previewReceipt.title}
                className="max-w-full max-h-[68vh] rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}

      <BazaarItemPickerModal
        isOpen={showItemPicker}
        onClose={() => setShowItemPicker(false)}
        currentDescription={bazaarDesc}
        items={bazaarCatalog}
        displayMode={bazaarPickerMode}
        onApply={(nextDesc) => setBazaarDesc(nextDesc)}
      />
    </div>
  );
};
