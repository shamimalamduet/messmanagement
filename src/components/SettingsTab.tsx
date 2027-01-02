import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  BellRing,
  Calendar,
  Camera,
  Check,
  Coins,
  Copy,
  CreditCard,
  Crown,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  List,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  Power,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  ShoppingBasket,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../firebase';
import { DEFAULT_OWNER_ID } from '../services/firestoreSync';
import {
  AppSettings,
  AppState,
  BazaarCatalogItem,
  BazaarItemPickerMode,
  DefaultExpenseTemplate,
  Member,
  MonthData,
  PortalPushNotification,
} from '../types';
import {
  DEFAULT_BAZAAR_CATALOG,
  PRESET_BAZAAR_ICONS,
  getEffectiveBazaarCatalog,
  getEffectiveBazaarPickerMode,
} from '../utils/bazaarCatalog';
import { compressMemberAvatar } from '../utils/memberAvatar';
import { MemberAvatar } from './MemberAvatar';
import { calculateMonthlySummary } from '../utils/calculations';
import {
  BN_MONTHS,
  formatBengaliDate,
  formatBengaliMonth,
  formatMealCount,
  formatTaka,
  formatTime12Bn,
  getDhakaDateString,
  getDhakaMonthKey,
  getNextMonthKey,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildWhatsAppShareUrl,
  copyTextToClipboard,
  ensureNotificationAudioUnlocked,
  exportMonthlyExcel,
  getBorderPortalUrl,
  playReminderChime,
  sanitizeWhatsAppGroupUrl,
} from '../utils/exports';
import { formatAlignedKeyValueBlock, wrapCodeBlock } from '../utils/textTable';
import {
  getCurrentWebPushStatus,
  subscribeToRealWebPush,
  WebPushStatus,
} from '../utils/webPushClient';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsTabProps {
  state: AppState;
  members: Member[];
  activeMonth: MonthData;
  settings: AppSettings;
  expenseTemplates: DefaultExpenseTemplate[];
  portalPushes?: PortalPushNotification[];
  userEmail?: string | null;
  userPhotoUrl?: string | null;
  isAuthenticatedAdmin?: boolean;
  isManagerLocked?: boolean;
  authLoading?: boolean;
  onSignInWithGoogle?: () => void;
  onSignOut?: () => void;
  onRequireManagerLogin?: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onAddExpenseTemplate: (name: string, splitMode: 'equal' | 'meal_eaters' | 'custom') => void;
  onToggleExpenseTemplate: (id: string) => void;
  onUpdateExpenseTemplate: (
    id: string,
    name: string,
    splitMode: 'equal' | 'meal_eaters' | 'custom'
  ) => void;
  onDeleteExpenseTemplate: (id: string) => void;
  onAddMember: (
    name: string,
    phone?: string,
    admissionFee?: number,
    photoUrl?: string,
    joinedDate?: string
  ) => void;
  onUpdateMember: (
    id: string,
    name: string,
    phone?: string,
    photoUrl?: string,
    joinedDate?: string
  ) => void;
  onToggleMemberEnabled: (id: string) => void;
  onSetManager: (id: string) => void;
  onDeleteMember: (id: string) => void;
  onResetAndArchiveMonth: (
    nextMonthKey: string,
    carryForwardBalances?: Record<string, number>
  ) => void;
  onImportFullState: (imported: AppState) => void;
  onTriggerTestReminder: () => void;
  onSendPortalPush?: (payload: {
    title: string;
    message: string;
    playSound?: boolean;
  }) => Promise<boolean> | boolean;
  onUpdatePortalPush?: (
    pushId: string,
    payload: { title: string; message: string; playSound: boolean }
  ) => Promise<boolean> | boolean;
  onDeletePortalPush?: (pushId: string) => void;
  onPreviewBorderPortal: () => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

type SettingsCategory = 'general' | 'notifications' | 'members' | 'expenses' | 'roster' | 'system';

const SPLIT_MODE_LABELS: Record<'equal' | 'meal_eaters' | 'custom', string> = {
  meal_eaters: 'যারা খেয়েছে',
  equal: 'সক্রিয় বর্ডার',
  custom: 'কাস্টম',
};

const QUICK_MANAGER_TIMES = ['09:30', '09:50', '10:00', '17:00'];
const QUICK_PORTAL_TIMES = ['08:30', '09:00', '09:30', '17:00'];

const QUICK_PUSH_PRESETS = [
  {
    label: 'সকালের মিল এন্ট্রি',
    title: '🍽️ সকালের মিল এন্ট্রি রিমাইন্ডার',
    message: 'সবাই অনুগ্রহ করে সকাল ১০:০০ টার আগে পোর্টাল অ্যাপে আজকের মিল এন্ট্রি দিন।',
  },
  {
    label: 'বাজার ডিউটি',
    title: '🛒 আজকের বাজার ডিউটি রিমাইন্ডার',
    message: 'আজকের বাজার শেষে অনুগ্রহ করে পোর্টাল অ্যাপে বাজার খরচ ও ভাউচার ছবি আপলোড করুন।',
  },
  {
    label: 'মাসিক জমা',
    title: '💰 মাসিক মেস টাকা জমা',
    message: 'অনুগ্রহ করে মাসের নির্ধারিত জমা ও সংস্থাপন ফি দ্রুত পরিশোধ করুন।',
  },
];

export const SettingsTab: React.FC<SettingsTabProps> = ({
  state,
  members,
  activeMonth,
  settings,
  expenseTemplates,
  portalPushes = [],
  userEmail,
  userPhotoUrl,
  isAuthenticatedAdmin = false,
  isManagerLocked = false,
  authLoading = false,
  onSignInWithGoogle,
  onSignOut,
  onRequireManagerLogin,
  onUpdateSettings,
  onAddExpenseTemplate,
  onToggleExpenseTemplate,
  onUpdateExpenseTemplate,
  onDeleteExpenseTemplate,
  onAddMember,
  onUpdateMember,
  onToggleMemberEnabled,
  onSetManager,
  onDeleteMember,
  onResetAndArchiveMonth,
  onImportFullState,
  onTriggerTestReminder,
  onSendPortalPush,
  onUpdatePortalPush,
  onDeletePortalPush,
  onToast,
}) => {
  const [activeCategory, setActiveCategory] = useState<SettingsCategory>('general');

  // Form-backed settings drafts
  const [messName, setMessName] = useState(settings.messName);
  const [managerEmails, setManagerEmails] = useState(settings.managerEmails);
  const [managerWhatsApp, setManagerWhatsApp] = useState(settings.managerWhatsApp);
  const [managerWhatsAppGroupUrl, setManagerWhatsAppGroupUrl] = useState(
    settings.managerWhatsAppGroupUrl || ''
  );
  const [cutoffStr, setCutoffStr] = useState(settings.cutoffTimes.join(', '));
  const [morningDeadline, setMorningDeadline] = useState(settings.morningDeadline || '10:00');
  const [scheduledStr, setScheduledStr] = useState(settings.scheduledReportTimes.join(', '));
  const [emailOnLateUpdate, setEmailOnLateUpdate] = useState(settings.emailOnLateUpdate);
  const [warnFutureDateEntry, setWarnFutureDateEntry] = useState(
    settings.warnFutureDateEntry !== false
  );
  const [borderPortalDateMode, setBorderPortalDateMode] = useState<
    'today_tomorrow' | 'today_only' | 'any'
  >(settings.borderPortalDateMode || 'today_tomorrow');

  // Manager auto-reminder drafts
  const [reminderEnabled, setReminderEnabled] = useState(settings.reminderEnabled);
  const [reminderTimesList, setReminderTimesList] = useState<string[]>(
    settings.reminderTimes && settings.reminderTimes.length > 0
      ? settings.reminderTimes
      : ['09:30', '09:50']
  );
  const [newManagerTime, setNewManagerTime] = useState<string>('09:30');
  const [reminderTitle, setReminderTitle] = useState<string>(
    settings.reminderTitle || '⏰ ম্যানেজার মিল রিমাইন্ডার'
  );
  const [reminderMessage, setReminderMessage] = useState<string>(
    settings.reminderMessage || 'আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।'
  );
  const [reminderSound, setReminderSound] = useState(settings.reminderSound);

  // Portal auto-reminder drafts
  const [portalReminderEnabled, setPortalReminderEnabled] = useState<boolean>(
    settings.portalReminderEnabled !== false
  );
  const [portalReminderTimes, setPortalReminderTimes] = useState<string[]>(
    settings.portalReminderTimes && settings.portalReminderTimes.length > 0
      ? settings.portalReminderTimes
      : ['09:00']
  );
  const [newPortalTime, setNewPortalTime] = useState<string>('09:00');
  const [portalReminderTitle, setPortalReminderTitle] = useState<string>(
    settings.portalReminderTitle || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার'
  );
  const [portalReminderMessage, setPortalReminderMessage] = useState<string>(
    settings.portalReminderMessage || 'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।'
  );
  const [portalReminderSound, setPortalReminderSound] = useState<boolean>(
    settings.portalReminderSound !== false
  );

  // Payment & fees drafts
  const [bkash, setBkash] = useState(settings.paymentInfo?.bkash || '');
  const [nagad, setNagad] = useState(settings.paymentInfo?.nagad || '');
  const [rocket, setRocket] = useState(settings.paymentInfo?.rocket || '');
  const [paymentNote, setPaymentNote] = useState(settings.paymentInfo?.note || '');
  const [establishmentMonthlyFee, setEstablishmentMonthlyFee] = useState<string>(() =>
    String(settings.establishmentMonthlyFee ?? 100)
  );
  const [newMemberAdmissionFee, setNewMemberAdmissionFee] = useState<string>(() =>
    String(settings.newMemberAdmissionFee ?? 500)
  );

  // Roster drafts
  const [rosterEnabled, setRosterEnabled] = useState(settings.bazaarRoster?.enabled ?? true);
  const [rosterStartDate, setRosterStartDate] = useState(
    settings.bazaarRoster?.startDate || `${activeMonth.monthKey}-01`
  );
  const [rosterOrder, setRosterOrder] = useState<string[]>(
    settings.bazaarRoster?.memberOrder || []
  );
  const [rosterCustom, setRosterCustom] = useState<Record<string, string>>(
    settings.bazaarRoster?.customAssignments || {}
  );
  const [overrideDate, setOverrideDate] = useState<string>(() => getDhakaDateString());
  const [overrideMemberId, setOverrideMemberId] = useState<string>('');

  // Instant portal push composer state
  const [pushTitle, setPushTitle] = useState<string>('📢 ম্যানেজার নোটিফিকেশন');
  const [pushMessage, setPushMessage] = useState<string>(
    'সবাই অনুগ্রহ করে পোর্টাল অ্যাপে আজকের মিল এন্ট্রি দিন।'
  );
  const [pushSound, setPushSound] = useState<boolean>(true);
  const [pushSending, setPushSending] = useState<boolean>(false);
  const [editingPushId, setEditingPushId] = useState<string | null>(null);
  const [editPushTitle, setEditPushTitle] = useState<string>('');
  const [editPushMessage, setEditPushMessage] = useState<string>('');
  const [editPushSound, setEditPushSound] = useState<boolean>(true);
  const [editPushSaving, setEditPushSaving] = useState<boolean>(false);

  // Members & Templates local edit state
  const [newTplName, setNewTplName] = useState('');
  const [newTplMode, setNewTplMode] = useState<'equal' | 'meal_eaters' | 'custom'>('equal');
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [editTplName, setEditTplName] = useState('');
  const [editTplMode, setEditTplMode] = useState<'equal' | 'meal_eaters' | 'custom'>('equal');
  const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(null);

  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [newMemberJoinedDate, setNewMemberJoinedDate] = useState<string>(() => getDhakaDateString());
  const [newMemberPhoto, setNewMemberPhoto] = useState<string>('');
  const [collectAdmissionFee, setCollectAdmissionFee] = useState<boolean>(true);
  const [newMemberFeeInput, setNewMemberFeeInput] = useState<string>(() =>
    String(settings.newMemberAdmissionFee ?? 500)
  );
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editJoinedDate, setEditJoinedDate] = useState<string>('');
  const [editPhoto, setEditPhoto] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Bazaar item catalog & picker display mode drafts
  const [catalogItems, setCatalogItems] = useState<BazaarCatalogItem[]>(() =>
    getEffectiveBazaarCatalog(settings)
  );
  const [itemPickerMode, setItemPickerMode] = useState<BazaarItemPickerMode>(() =>
    getEffectiveBazaarPickerMode(settings)
  );
  const [newItemName, setNewItemName] = useState('');
  const [newItemIcon, setNewItemIcon] = useState('🛒');
  const [showNewIconPicker, setShowNewIconPicker] = useState(false);
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editItemName, setEditItemName] = useState('');
  const [editItemIcon, setEditItemIcon] = useState('🛍️');
  const [showEditIconPicker, setShowEditIconPicker] = useState(false);

  // Month reset & system tools
  const [showResetModal, setShowResetModal] = useState(false);
  const [downloadBeforeReset, setDownloadBeforeReset] = useState(true);
  const [nextMonthInput, setNextMonthInput] = useState(() =>
    getNextMonthKey(activeMonth.monthKey)
  );
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const [mgrWebPushStatus, setMgrWebPushStatus] = useState<WebPushStatus>('default');
  const [mgrSubscribingPush, setMgrSubscribingPush] = useState<boolean>(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const syncDraftsFromSettings = () => {
    setMessName(settings.messName);
    setManagerEmails(settings.managerEmails);
    setManagerWhatsApp(settings.managerWhatsApp);
    setManagerWhatsAppGroupUrl(settings.managerWhatsAppGroupUrl || '');
    setCutoffStr(settings.cutoffTimes.join(', '));
    setMorningDeadline(settings.morningDeadline || '10:00');
    setScheduledStr(settings.scheduledReportTimes.join(', '));
    setEmailOnLateUpdate(settings.emailOnLateUpdate);
    setWarnFutureDateEntry(settings.warnFutureDateEntry !== false);
    setBorderPortalDateMode(settings.borderPortalDateMode || 'today_tomorrow');
    setReminderEnabled(settings.reminderEnabled);
    setReminderTimesList(
      settings.reminderTimes && settings.reminderTimes.length > 0
        ? settings.reminderTimes
        : ['09:30', '09:50']
    );
    setReminderTitle(settings.reminderTitle || '⏰ ম্যানেজার মিল রিমাইন্ডার');
    setReminderMessage(
      settings.reminderMessage || 'আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।'
    );
    setReminderSound(settings.reminderSound);
    setPortalReminderEnabled(settings.portalReminderEnabled !== false);
    setPortalReminderTimes(
      settings.portalReminderTimes && settings.portalReminderTimes.length > 0
        ? settings.portalReminderTimes
        : ['09:00']
    );
    setPortalReminderTitle(
      settings.portalReminderTitle || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার'
    );
    setPortalReminderMessage(
      settings.portalReminderMessage || 'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।'
    );
    setPortalReminderSound(settings.portalReminderSound !== false);
    setBkash(settings.paymentInfo?.bkash || '');
    setNagad(settings.paymentInfo?.nagad || '');
    setRocket(settings.paymentInfo?.rocket || '');
    setPaymentNote(settings.paymentInfo?.note || '');
    setEstablishmentMonthlyFee(String(settings.establishmentMonthlyFee ?? 100));
    setNewMemberAdmissionFee(String(settings.newMemberAdmissionFee ?? 500));
    setRosterEnabled(settings.bazaarRoster?.enabled ?? true);
    setRosterStartDate(settings.bazaarRoster?.startDate || `${activeMonth.monthKey}-01`);
    setRosterOrder(settings.bazaarRoster?.memberOrder || []);
    setRosterCustom(settings.bazaarRoster?.customAssignments || {});
    setCatalogItems(getEffectiveBazaarCatalog(settings));
    setItemPickerMode(getEffectiveBazaarPickerMode(settings));
  };

  useEffect(() => {
    syncDraftsFromSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, activeMonth.monthKey]);

  useEffect(() => {
    setNewMemberFeeInput(String(settings.newMemberAdmissionFee ?? 500));
  }, [settings.newMemberAdmissionFee]);

  useEffect(() => {
    let active = true;
    const syncMgrPush = async () => {
      const status = await getCurrentWebPushStatus('manager');
      if (!active) return;
      setMgrWebPushStatus(status);
      if (notifPermission === 'granted') {
        const res = await subscribeToRealWebPush('manager', DEFAULT_OWNER_ID, undefined, false);
        if (active) setMgrWebPushStatus(res.status);
      }
    };
    void syncMgrPush();
    return () => {
      active = false;
    };
  }, [notifPermission]);

  const borderPortalUrl = useMemo(() => getBorderPortalUrl(), []);

  const borderWhatsAppShareUrl = useMemo(() => {
    const cutoffs = Array.isArray(settings.cutoffTimes) ? settings.cutoffTimes : [];
    const infoPairs: Array<[string, string]> = [
      ['মেস', settings.messName],
      ['সকাল শেষ সময়', formatTime12Bn(cutoffs[0] || settings.morningDeadline || '08:30')],
      ['দুপুর শেষ সময়', formatTime12Bn(cutoffs[1] || settings.morningDeadline || '10:00')],
      ['রাত শেষ সময়', formatTime12Bn(cutoffs[2] || '17:00')],
    ];
    const msg = [
      `🍽️ *দৈনিক মিল ও বাজার এন্ট্রি লিংক*`,
      ...wrapCodeBlock(formatAlignedKeyValueBlock(infoPairs, { style: 'colon', minLabelWidth: 12 })),
      `🔗 এন্ট্রি লিংক:`,
      borderPortalUrl,
    ].join('\n');
    return buildWhatsAppShareUrl(msg);
  }, [borderPortalUrl, settings.messName, settings.cutoffTimes, settings.morningDeadline]);

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => a.order - b.order),
    [members]
  );

  const sortedTemplates = useMemo(
    () => [...expenseTemplates].sort((a, b) => a.order - b.order),
    [expenseTemplates]
  );

  const monthlyCalc = useMemo(
    () => calculateMonthlySummary(activeMonth, members),
    [activeMonth, members]
  );

  const parseTimesList = (raw: string, fallback: string[]): string[] => {
    const valid = raw
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^\d{1,2}:\d{2}$/.test(s))
      .map((s) => {
        const [h, m] = s.split(':');
        return `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
      });
    return valid.length > 0 ? valid : fallback;
  };

  const effectiveRosterOrder = useMemo(() => {
    const enabledIds = sortedMembers
      .filter((m) => m.enabled && !m.name.includes('গেস্ট'))
      .map((m) => m.id);
    if (rosterOrder.length === 0) return enabledIds;
    return rosterOrder.filter((id) => members.some((m) => m.id === id && m.enabled));
  }, [rosterOrder, sortedMembers, members]);

  const hasUnsavedChanges = useMemo(() => {
    const normTimes = (arr: string[] | undefined, fallback: string[]) =>
      JSON.stringify(arr && arr.length > 0 ? arr : fallback);

    const parsedCutoff = JSON.stringify(parseTimesList(cutoffStr, ['08:30', '10:00', '17:00']));
    const origCutoff = JSON.stringify(settings.cutoffTimes);

    const parsedScheduled = JSON.stringify(
      parseTimesList(scheduledStr, ['09:30', '10:00', '17:00'])
    );
    const origScheduled = JSON.stringify(settings.scheduledReportTimes);

    const draftEst = Math.max(
      0,
      Math.round((parseBnOrEnNumber(establishmentMonthlyFee) || 0) * 100) / 100
    );
    const draftAdm = Math.max(
      0,
      Math.round((parseBnOrEnNumber(newMemberAdmissionFee) || 0) * 100) / 100
    );

    const origRosterStart = settings.bazaarRoster?.startDate || `${activeMonth.monthKey}-01`;
    const origRosterOrder = settings.bazaarRoster?.memberOrder || [];
    const origRosterCustom = settings.bazaarRoster?.customAssignments || {};

    return (
      messName.trim() !== settings.messName.trim() ||
      managerEmails.trim() !== settings.managerEmails.trim() ||
      managerWhatsApp.trim() !== settings.managerWhatsApp.trim() ||
      managerWhatsAppGroupUrl.trim() !== (settings.managerWhatsAppGroupUrl || '').trim() ||
      parsedCutoff !== origCutoff ||
      morningDeadline !== (settings.morningDeadline || '10:00') ||
      parsedScheduled !== origScheduled ||
      emailOnLateUpdate !== settings.emailOnLateUpdate ||
      warnFutureDateEntry !== (settings.warnFutureDateEntry !== false) ||
      borderPortalDateMode !== (settings.borderPortalDateMode || 'today_tomorrow') ||
      reminderEnabled !== settings.reminderEnabled ||
      JSON.stringify(reminderTimesList) !==
        normTimes(settings.reminderTimes, ['09:30', '09:50']) ||
      reminderTitle.trim() !== (settings.reminderTitle || '⏰ ম্যানেজার মিল রিমাইন্ডার') ||
      reminderMessage.trim() !==
        (settings.reminderMessage || 'আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।') ||
      reminderSound !== settings.reminderSound ||
      portalReminderEnabled !== (settings.portalReminderEnabled !== false) ||
      JSON.stringify(portalReminderTimes) !== normTimes(settings.portalReminderTimes, ['09:00']) ||
      portalReminderTitle.trim() !==
        (settings.portalReminderTitle || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার') ||
      portalReminderMessage.trim() !==
        (settings.portalReminderMessage || 'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।') ||
      portalReminderSound !== (settings.portalReminderSound !== false) ||
      bkash.trim() !== (settings.paymentInfo?.bkash || '').trim() ||
      nagad.trim() !== (settings.paymentInfo?.nagad || '').trim() ||
      rocket.trim() !== (settings.paymentInfo?.rocket || '').trim() ||
      paymentNote.trim() !== (settings.paymentInfo?.note || '').trim() ||
      draftEst !== (settings.establishmentMonthlyFee ?? 100) ||
      draftAdm !== (settings.newMemberAdmissionFee ?? 500) ||
      rosterEnabled !== (settings.bazaarRoster?.enabled ?? true) ||
      rosterStartDate !== origRosterStart ||
      JSON.stringify(rosterOrder) !== JSON.stringify(origRosterOrder) ||
      JSON.stringify(rosterCustom) !== JSON.stringify(origRosterCustom) ||
      itemPickerMode !== getEffectiveBazaarPickerMode(settings) ||
      JSON.stringify(catalogItems) !== JSON.stringify(getEffectiveBazaarCatalog(settings))
    );
  }, [
    messName,
    managerEmails,
    managerWhatsApp,
    managerWhatsAppGroupUrl,
    cutoffStr,
    morningDeadline,
    scheduledStr,
    emailOnLateUpdate,
    warnFutureDateEntry,
    borderPortalDateMode,
    reminderEnabled,
    reminderTimesList,
    reminderTitle,
    reminderMessage,
    reminderSound,
    portalReminderEnabled,
    portalReminderTimes,
    portalReminderTitle,
    portalReminderMessage,
    portalReminderSound,
    bkash,
    nagad,
    rocket,
    paymentNote,
    establishmentMonthlyFee,
    newMemberAdmissionFee,
    rosterEnabled,
    rosterStartDate,
    rosterOrder,
    rosterCustom,
    itemPickerMode,
    catalogItems,
    settings,
    activeMonth.monthKey,
  ]);

  const handleSaveAllSettings = () => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    const rawGroupUrl = managerWhatsAppGroupUrl.trim();
    const cleanGroupUrl = sanitizeWhatsAppGroupUrl(rawGroupUrl);
    if (rawGroupUrl && !cleanGroupUrl) {
      onToast(
        'সঠিক WhatsApp গ্রুপ লিংক দিন (যেমন: https://chat.whatsapp.com/...)।',
        'error'
      );
      return;
    }
    onUpdateSettings({
      messName: messName.trim() || 'মেসখাতা',
      managerEmails: managerEmails.trim(),
      managerWhatsApp: managerWhatsApp.trim(),
      managerWhatsAppGroupUrl: cleanGroupUrl,
      cutoffTimes: parseTimesList(cutoffStr, ['08:30', '10:00', '17:00']),
      morningDeadline: /^\d{1,2}:\d{2}$/.test(morningDeadline) ? morningDeadline : '10:00',
      emailOnLateUpdate,
      scheduledReportTimes: parseTimesList(scheduledStr, ['09:30', '10:00', '17:00']),
      reminderEnabled,
      reminderTimes:
        reminderTimesList.length > 0 ? reminderTimesList.slice(0, 6) : ['09:30', '09:50'],
      reminderTitle: reminderTitle.trim() || '⏰ ম্যানেজার মিল রিমাইন্ডার',
      reminderMessage:
        reminderMessage.trim() || 'আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।',
      reminderSound,
      autoPngOnScheduledReport: false,
      warnFutureDateEntry,
      borderPortalDateMode,
      borderPortalEnabled: settings.borderPortalEnabled !== false,
      managerLockEnabled: Boolean(settings.managerLockEnabled),
      paymentInfo: {
        bkash: bkash.trim(),
        nagad: nagad.trim(),
        rocket: rocket.trim(),
        note: paymentNote.trim(),
      },
      bazaarRoster: {
        ...settings.bazaarRoster,
        enabled: rosterEnabled,
        startDate: /^\d{4}-\d{2}-\d{2}$/.test(rosterStartDate)
          ? rosterStartDate
          : `${activeMonth.monthKey}-01`,
        memberOrder: effectiveRosterOrder,
        customAssignments: rosterCustom,
      },
      portalReminderEnabled,
      portalReminderTimes:
        portalReminderTimes.length > 0 ? portalReminderTimes.slice(0, 6) : ['09:00'],
      portalReminderTitle:
        portalReminderTitle.trim() || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার',
      portalReminderMessage:
        portalReminderMessage.trim() || 'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।',
      portalReminderSound,
      establishmentMonthlyFee: Math.max(
        0,
        Math.round((parseBnOrEnNumber(establishmentMonthlyFee) || 0) * 100) / 100
      ),
      newMemberAdmissionFee: Math.max(
        0,
        Math.round((parseBnOrEnNumber(newMemberAdmissionFee) || 0) * 100) / 100
      ),
      bazaarItemCatalog: catalogItems,
      bazaarItemPickerMode: itemPickerMode,
      showMemberPhotos: settings.showMemberPhotos !== false,
    });
  };

  const handleCopyBorderLink = async () => {
    const ok = await copyTextToClipboard(borderPortalUrl);
    if (ok) {
      setLinkCopied(true);
      onToast('🔗 বর্ডার এন্ট্রি লিংক কপি হয়েছে! এখন WhatsApp গ্রুপে শেয়ার করুন।', 'success');
      window.setTimeout(() => setLinkCopied(false), 2200);
    } else {
      onToast('লিংক কপি করা যায়নি।', 'error');
    }
  };

  const handleAddManagerTime = (timeVal?: string) => {
    const raw = timeVal || newManagerTime;
    if (!/^\d{1,2}:\d{2}$/.test(raw)) return;
    const [h, m] = raw.split(':');
    const norm = `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
    setReminderTimesList((prev) => (prev.includes(norm) ? prev : [...prev, norm].sort().slice(0, 6)));
  };

  const handleAddPortalTime = (timeVal?: string) => {
    const raw = timeVal || newPortalTime;
    if (!/^\d{1,2}:\d{2}$/.test(raw)) return;
    const [h, m] = raw.split(':');
    const norm = `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
    setPortalReminderTimes((prev) =>
      prev.includes(norm) ? prev : [...prev, norm].sort().slice(0, 6)
    );
  };

  const handleInstantPushSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSendPortalPush || !pushMessage.trim() || pushSending) return;
    setPushSending(true);
    try {
      await onSendPortalPush({
        title: pushTitle.trim() || '📢 ম্যানেজার নোটিফিকেশন',
        message: pushMessage.trim(),
        playSound: pushSound,
      });
    } finally {
      setPushSending(false);
    }
  };

  const handleStartEditPush = (p: PortalPushNotification) => {
    setEditingPushId(p.id);
    setEditPushTitle(p.title);
    setEditPushMessage(p.message);
    setEditPushSound(p.playSound !== false);
  };

  const handleSaveEditPush = async (pushId: string) => {
    if (!onUpdatePortalPush || !editPushMessage.trim() || editPushSaving) return;
    setEditPushSaving(true);
    try {
      const ok = await onUpdatePortalPush(pushId, {
        title: editPushTitle.trim() || '📢 ম্যানেজার নোটিফিকেশন',
        message: editPushMessage.trim(),
        playSound: editPushSound,
      });
      if (ok !== false) {
        setEditingPushId(null);
      }
    } finally {
      setEditPushSaving(false);
    }
  };

  const handleAddTemplateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTplName.trim()) return;
    onAddExpenseTemplate(newTplName.trim(), newTplMode);
    setNewTplName('');
    setNewTplMode('equal');
  };

  const startEditingTemplate = (tpl: DefaultExpenseTemplate) => {
    setEditingTplId(tpl.id);
    setEditTplName(tpl.name);
    setEditTplMode(tpl.splitMode);
    setConfirmDeleteTplId(null);
  };

  const saveEditTemplate = (id: string) => {
    if (!editTplName.trim()) return;
    onUpdateExpenseTemplate(id, editTplName.trim(), editTplMode);
    setEditingTplId(null);
  };

  const handleUploadNewMemberPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressMemberAvatar(file);
      setNewMemberPhoto(dataUrl);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ছবি আপলোড করা যায়নি।', 'error');
    }
  };

  const handleUploadMemberRowPhoto = async (
    member: Member,
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    try {
      const dataUrl = await compressMemberAvatar(file);
      if (editingMemberId === member.id) {
        setEditPhoto(dataUrl);
      } else {
        onUpdateMember(member.id, member.name, member.phone || '', dataUrl);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'ছবি আপলোড করা যায়নি।', 'error');
    }
  };

  const handleToggleShowMemberPhotos = () => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    const nextVal = !(settings.showMemberPhotos !== false);
    onUpdateSettings({
      ...settings,
      showMemberPhotos: nextVal,
    });
  };

  const handleAddCatalogItem = () => {
    const cleanName = newItemName.trim().slice(0, 40);
    if (!cleanName) return;
    if (catalogItems.length >= 60) {
      onToast('সর্বোচ্চ ৬০টি পণ্য তালিকাভুক্ত করা যাবে।', 'error');
      return;
    }
    const nextItem: BazaarCatalogItem = {
      id: `item_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      icon: newItemIcon.trim().slice(0, 12) || '🛍️',
    };
    setCatalogItems((prev) => [...prev, nextItem]);
    setNewItemName('');
    setShowNewIconPicker(false);
  };

  const startEditCatalogItem = (item: BazaarCatalogItem) => {
    setEditingItemId(item.id);
    setEditItemName(item.name);
    setEditItemIcon(item.icon);
    setShowEditIconPicker(false);
  };

  const saveEditCatalogItem = (id: string) => {
    const cleanName = editItemName.trim().slice(0, 40);
    if (!cleanName) return;
    setCatalogItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? { ...it, name: cleanName, icon: editItemIcon.trim().slice(0, 12) || '🛍️' }
          : it
      )
    );
    setEditingItemId(null);
    setShowEditIconPicker(false);
  };

  const handleAddMemberSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberName.trim()) return;
    const parsedFee = parseBnOrEnNumber(newMemberFeeInput);
    const feeToCollect =
      collectAdmissionFee && !Number.isNaN(parsedFee) && parsedFee > 0
        ? Math.round(parsedFee * 100) / 100
        : 0;
    onAddMember(
      newMemberName.trim(),
      newMemberPhone.trim(),
      feeToCollect,
      newMemberPhoto || undefined,
      newMemberJoinedDate || getDhakaDateString()
    );
    setNewMemberName('');
    setNewMemberPhone('');
    setNewMemberJoinedDate(getDhakaDateString());
    setNewMemberPhoto('');
    setNewMemberFeeInput(String(settings.newMemberAdmissionFee ?? 500));
  };

  const startEditing = (m: Member) => {
    setEditingMemberId(m.id);
    setEditName(m.name);
    setEditPhone(m.phone || '');
    setEditJoinedDate(m.joinedDate || '');
    setEditPhoto(m.photoUrl || '');
    setConfirmDeleteId(null);
  };

  const saveEdit = (id: string) => {
    if (!editName.trim()) return;
    onUpdateMember(id, editName.trim(), editPhone.trim(), editPhoto, editJoinedDate);
    setEditingMemberId(null);
  };

  const moveRosterMember = (id: string, direction: -1 | 1) => {
    const list = [...effectiveRosterOrder];
    const idx = list.indexOf(id);
    if (idx < 0) return;
    const nextIdx = idx + direction;
    if (nextIdx < 0 || nextIdx >= list.length) return;
    [list[idx], list[nextIdx]] = [list[nextIdx], list[idx]];
    setRosterOrder(list);
  };

  const toggleRosterMember = (id: string) => {
    const list = [...effectiveRosterOrder];
    if (list.includes(id)) {
      setRosterOrder(list.filter((item) => item !== id));
    } else {
      setRosterOrder([...list, id]);
    }
  };

  const handleToggleManagerLock = () => {
    const nextLocked = !Boolean(settings.managerLockEnabled);
    if (nextLocked && !isAuthenticatedAdmin) {
      onToast(
        `ম্যানেজার লক চালু করতে আগে অনুমোদিত Google অ্যাকাউন্ট (${BOOTSTRAPPED_ADMIN_EMAIL}) দিয়ে সাইন ইন করুন।`,
        'info'
      );
      onSignInWithGoogle?.();
      return;
    }
    if (!nextLocked && isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    onUpdateSettings({
      ...settings,
      managerLockEnabled: nextLocked,
    });
  };

  const handleToggleBorderPortal = () => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    const nextEnabled = settings.borderPortalEnabled === false;
    onUpdateSettings({
      ...settings,
      borderPortalEnabled: nextEnabled,
    });
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      const status = await getCurrentWebPushStatus('manager');
      setMgrWebPushStatus(status);
      onToast(
        status === 'ios-needs-homescreen'
          ? 'iPhone/iPad-এ ব্যাকগ্রাউন্ড পুশ পেতে আগে Share -> Add to Home Screen করে অ্যাপ ওপেন করুন।'
          : 'এই ব্রাউজারে নেটিভ নোটিফিকেশন সাপোর্ট করে না; ইন-অ্যাপ অ্যালার্ম কাজ করবে।',
        'info'
      );
      return;
    }
    setMgrSubscribingPush(true);
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        const pushRes = await subscribeToRealWebPush('manager', DEFAULT_OWNER_ID, undefined, false);
        setMgrWebPushStatus(pushRes.status);
        onToast(
          pushRes.status === 'subscribed'
            ? '🔔 রিয়েল-টাইম ব্যাকগ্রাউন্ড পুশ চালু হয়েছে (অ্যাপ বন্ধ থাকলেও নোটিফিকেশন আসবে)!'
            : '🔔 ব্রাউজার নোটিফিকেশন চালু হয়েছে!',
          'success'
        );
      } else {
        setMgrWebPushStatus('denied');
        onToast('নোটিফিকেশন অনুমতি দেওয়া হয়নি; ইন-অ্যাপ অ্যালার্ম সক্রিয় থাকবে।', 'info');
      }
    } catch {
      onToast('নোটিফিকেশন সেট করা যায়নি।', 'error');
    } finally {
      setMgrSubscribingPush(false);
    }
  };

  const handleConfirmMonthReset = () => {
    if (downloadBeforeReset) {
      exportMonthlyExcel(monthlyCalc, activeMonth, members, settings.messName);
    }
    const cleanNext = /^\d{4}-\d{2}$/.test(nextMonthInput)
      ? nextMonthInput
      : getNextMonthKey(activeMonth.monthKey);
    onResetAndArchiveMonth(cleanNext);
    setShowResetModal(false);
  };

  const handleExportJsonBackup = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `meal-app-backup-${activeMonth.monthKey}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast('ডাটা ব্যাকআপ ফাইল (.json) ডাউনলোড হয়েছে।', 'success');
  };

  const handleImportJsonBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AppState;
        if (parsed && Array.isArray(parsed.members) && parsed.activeMonth) {
          onImportFullState(parsed);
        } else {
          onToast('সঠিক ব্যাকআপ ফাইল নয়।', 'error');
        }
      } catch {
        onToast('JSON ফাইল পড়তে সমস্যা হয়েছে।', 'error');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const CATEGORIES: Array<{
    id: SettingsCategory;
    label: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      id: 'general',
      label: 'মেস ও হিসাব',
      subtitle: 'পরিচিতি, সময়, সংস্থাপন ফি ও পেমেন্ট',
      icon: SlidersHorizontal,
    },
    {
      id: 'notifications',
      label: 'নোটিফিকেশন ও পুশ',
      subtitle: 'তাৎক্ষণিক পুশ ও অটো রিমাইন্ডার',
      icon: BellRing,
    },
    {
      id: 'members',
      label: 'বর্ডার',
      subtitle: `${toBnDigits(members.filter((m) => m.enabled).length)} জন সক্রিয়`,
      icon: Users,
    },
    {
      id: 'expenses',
      label: 'খরচের খাত',
      subtitle: `${toBnDigits(expenseTemplates.filter((t) => t.enabled).length)} টি খাত চালু`,
      icon: Receipt,
    },
    {
      id: 'roster',
      label: 'বাজার ও পণ্যের তালিকা',
      subtitle: `${toBnDigits(catalogItems.length)} টি পণ্য · রোস্টার ${rosterEnabled ? 'চালু' : 'বন্ধ'}`,
      icon: ShoppingBasket,
    },
    {
      id: 'system',
      label: 'পোর্টাল, লক ও ব্যাকআপ',
      subtitle: 'অ্যাপ লিংক, লগইন ও মাস রিসেট',
      icon: ShieldCheck,
    },
  ];

  const activeMemberCount = members.filter((m) => m.enabled).length;
  const activeTemplateCount = expenseTemplates.filter((t) => t.enabled).length;

  return (
    <div className="space-y-5">
      {/* Clean Page Header */}
      <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 sm:gap-3 pb-0.5 sm:pb-1">
        <div>
          <h2 className="text-lg sm:text-2xl font-bold tracking-tight text-slate-900">
            সেটিংস ও সিস্টেম নিয়ন্ত্রণ
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            মেস পরিচিতি, নোটিফিকেশন, বর্ডার, খরচের খাত, রোস্টার এবং নিরাপত্তা এক জায়গা থেকে পরিচালনা করুন
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 font-medium tabular-nums shrink-0">
          <span>
            সক্রিয় বর্ডার: <strong className="text-slate-900">{toBnDigits(activeMemberCount)}</strong>
          </span>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <span>
            খরচের খাত: <strong className="text-slate-900">{toBnDigits(activeTemplateCount)}</strong>
          </span>
          <span className="text-slate-300 hidden sm:inline">|</span>
          <span>
            মাস: <strong className="text-slate-900">{formatBengaliMonth(activeMonth.monthKey)}</strong>
          </span>
        </div>
      </header>

      {/* Mobile Category Tabs (Edge-to-edge swipeable) */}
      <nav
        aria-label="সেটিংস ক্যাটাগরি"
        className="lg:hidden flex gap-1.5 overflow-x-auto no-scrollbar scroll-touch snap-x snap-mandatory -mx-2.5 px-2.5 pb-1"
      >
        {CATEGORIES.map((cat) => {
          const Icon = cat.icon;
          const isActive = activeCategory === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => setActiveCategory(cat.id)}
              className={`snap-start min-h-[42px] px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer ${
                isActive
                  ? 'bg-teal-700 text-white shadow-xs'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main 2-Column Settings Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Desktop Sidebar Navigation */}
        <aside className="hidden lg:block lg:col-span-3 sticky top-20">
          <nav aria-label="সেটিংস মেনু" className="space-y-1">
            {CATEGORIES.map((cat) => {
              const Icon = cat.icon;
              const isActive = activeCategory === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setActiveCategory(cat.id)}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl transition flex items-start gap-3 cursor-pointer ${
                    isActive
                      ? 'bg-teal-50/90 text-teal-900'
                      : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      isActive ? 'text-teal-700' : 'text-slate-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <div
                      className={`text-sm leading-tight ${
                        isActive ? 'font-bold text-teal-900' : 'font-semibold text-slate-800'
                      }`}
                    >
                      {cat.label}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">{cat.subtitle}</div>
                  </div>
                </button>
              );
            })}
          </nav>

          {hasUnsavedChanges && (
            <div className="mt-4 p-3.5 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="text-xs font-bold text-amber-900">অসংরক্ষিত পরিবর্তন রয়েছে</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleSaveAllSettings}
                  className="flex-1 min-h-[38px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  সেভ করুন
                </button>
                <button
                  type="button"
                  onClick={syncDraftsFromSettings}
                  className="min-h-[38px] px-2.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100/50 text-xs font-semibold text-slate-700 transition cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
            </div>
          )}
        </aside>

        {/* Right Content Canvas */}
        <div className="lg:col-span-9 space-y-4">
          {/* CATEGORY 1: GENERAL (Mess Profile, Meal Deadlines, Fees, Payment Info) */}
          {activeCategory === 'general' && (
            <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
              {/* Mess & Manager Profile */}
              <section className="p-4 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">মেস ও ম্যানেজার পরিচিতি</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    হিসাবের শিট, WhatsApp রিপোর্ট এবং বর্ডার পোর্টালে এই তথ্য প্রদর্শিত হবে
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      মেস / হলের নাম
                    </label>
                    <input
                      type="text"
                      value={messName}
                      onChange={(e) => setMessName(e.target.value)}
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-slate-400" /> ম্যানেজার ইমেইল
                    </label>
                    <input
                      type="text"
                      value={managerEmails}
                      onChange={(e) => setManagerEmails(e.target.value)}
                      placeholder="manager@example.com"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1">
                      <MessageCircle className="w-3.5 h-3.5 text-slate-400" /> ম্যানেজার WhatsApp নম্বর
                    </label>
                    <input
                      type="text"
                      value={managerWhatsApp}
                      onChange={(e) => setManagerWhatsApp(e.target.value)}
                      placeholder="8801XXXXXXXXX"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5 flex items-center gap-1">
                      <Link2 className="w-3.5 h-3.5 text-slate-400" /> WhatsApp গ্রুপ URL (ঐচ্ছিক)
                    </label>
                    <input
                      type="url"
                      value={managerWhatsAppGroupUrl}
                      onChange={(e) => setManagerWhatsAppGroupUrl(e.target.value)}
                      placeholder="https://chat.whatsapp.com/..."
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      গ্রুপ লিংক যুক্ত থাকলে পোর্টালে &ldquo;গ্রুপে টেক্সটসহ পাঠান&rdquo; বাটন দেখাবে — চাপলে পুরো মেসেজসহ WhatsApp খুলবে, শুধু গ্রুপ বেছে Send চাপুন।
                    </p>
                  </div>
                </div>
              </section>

              {/* Meal Deadlines & Portal Entry Rules */}
              <section className="p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    মিল সময়সূচি ও এন্ট্রি নিয়মাবলী
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    সকালের মিল এন্ট্রির শেষ সময়, ৩ বেলার কাট-অফ এবং পোর্টাল তারিখের নিয়ন্ত্রণ
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      সকাল মিল এন্ট্রির শেষ সময়
                    </label>
                    <input
                      type="time"
                      value={morningDeadline}
                      onChange={(e) => setMorningDeadline(e.target.value)}
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-semibold tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      এর পরে পরিবর্তনে &ldquo;দেরি&rdquo; মার্ক হবে
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      ৩ বেলার কাট-অফ (২৪ ঘন্টা)
                    </label>
                    <input
                      type="text"
                      value={cutoffStr}
                      onChange={(e) => setCutoffStr(e.target.value)}
                      placeholder="08:30, 10:00, 17:00"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      অটো রিপোর্ট সময়
                    </label>
                    <input
                      type="text"
                      value={scheduledStr}
                      onChange={(e) => setScheduledStr(e.target.value)}
                      placeholder="09:30, 10:00, 17:00"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                </div>

                {/* Border Portal Date Mode */}
                <div className="pt-1 space-y-2">
                  <label className="block text-xs font-semibold text-slate-700">
                    বর্ডার পোর্টালে কোন তারিখের মিল এন্ট্রি দেওয়া যাবে?
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'today_tomorrow' as const,
                          title: 'শুধু আজ ও আগামীকাল',
                          desc: 'সুপারিশকৃত: ভুল তারিখ রোধ করে',
                        },
                        {
                          id: 'today_only' as const,
                          title: 'শুধুমাত্র আজকের তারিখ',
                          desc: 'কেবল আজকের মিল এন্ট্রি সীমাবদ্ধ',
                        },
                        {
                          id: 'any' as const,
                          title: 'যেকোনো তারিখ উন্মুক্ত',
                          desc: 'সব তারিখ থেকে নির্বাচন করা যাবে',
                        },
                      ] as const
                    ).map((opt) => {
                      const active = borderPortalDateMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setBorderPortalDateMode(opt.id)}
                          className={`text-left p-3 rounded-xl border transition cursor-pointer ${
                            active
                              ? 'border-teal-600 bg-teal-50/70'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div
                            className={`text-xs font-bold ${
                              active ? 'text-teal-900' : 'text-slate-800'
                            }`}
                          >
                            {opt.title}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={warnFutureDateEntry}
                      onChange={(e) => setWarnFutureDateEntry(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-slate-800">
                        ভবিষ্যতের তারিখে এন্ট্রি সতর্কতা
                      </span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        ভুলবশত পরের দিন বা দূরের তারিখে মিল/বাজার এন্ট্রি রোধ করে
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={emailOnLateUpdate}
                      onChange={(e) => setEmailOnLateUpdate(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-slate-800">
                        দেরি মিল পরিবর্তনে সতর্কবার্তা
                      </span>
                      <span className="block text-[11px] text-slate-500 mt-0.5">
                        নির্ধারিত সময়ের পরে মিল বদলালে ম্যানেজারকে অ্যালার্ট দেয়
                      </span>
                    </span>
                  </label>
                </div>
              </section>

              {/* Establishment & Admission Fees */}
              <section className="p-5 sm:p-6 space-y-4">
                <div className="flex items-start gap-2.5">
                  <Coins className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      সংস্থাপন ফি ও নতুন বর্ডার ভর্তি ফি
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      প্রতি মাসের নির্ধারিত সংস্থাপন ফি &ldquo;মোট খরচের হিসাব&rdquo; তালিকায় স্বয়ংক্রিয়ভাবে যুক্ত ও আপডেট হয়
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      প্রতি মাসে সংস্থাপন ফি (প্রতি বর্ডার, ৳)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={establishmentMonthlyFee}
                      onChange={(e) =>
                        setEstablishmentMonthlyFee(sanitizeBnNumberInput(e.target.value, true))
                      }
                      placeholder="100"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-bold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      মোট খরচের হিসাবের &ldquo;সংস্থাপন ফি&rdquo; খাতে ও রিজার্ভ ফান্ডে ব্যবহার হয়
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      নতুন বর্ডার ভর্তি ফি (৳)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={newMemberAdmissionFee}
                      onChange={(e) =>
                        setNewMemberAdmissionFee(sanitizeBnNumberInput(e.target.value, true))
                      }
                      placeholder="500"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-bold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                    <p className="text-[11px] text-slate-500 mt-1">
                      নতুন বর্ডার যুক্ত করার সময় এই ফি ডিফল্ট থাকবে ও সংস্থাপন তহবিলে জমা হবে
                    </p>
                  </div>
                </div>
              </section>

              {/* Payment Accounts */}
              <section className="p-5 sm:p-6 space-y-4">
                <div className="flex items-start gap-2.5">
                  <CreditCard className="w-5 h-5 text-teal-700 mt-0.5 shrink-0" />
                  <div>
                    <h3 className="text-base font-bold text-slate-900">
                      মাসিক টাকা পাঠানোর মাধ্যম
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      ২নং পাতার বকেয়া তাগাদা মেসেজে বর্ডারদের জন্য স্বয়ংক্রিয়ভাবে যুক্ত হয়
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      বিকাশ (bKash)
                    </label>
                    <input
                      type="text"
                      value={bkash}
                      onChange={(e) => setBkash(e.target.value)}
                      placeholder="017XXXXXXXX (Personal)"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-xs font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      নগদ (Nagad)
                    </label>
                    <input
                      type="text"
                      value={nagad}
                      onChange={(e) => setNagad(e.target.value)}
                      placeholder="017XXXXXXXX (Personal)"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-xs font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      রকেট / ব্যাংক
                    </label>
                    <input
                      type="text"
                      value={rocket}
                      onChange={(e) => setRocket(e.target.value)}
                      placeholder="ঐচ্ছিক"
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-xs font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                    টাকা পাঠানোর নির্দেশনা
                  </label>
                  <input
                    type="text"
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    placeholder="যেমন: টাকা পাঠিয়ে রেফারেন্সে নিজের নাম লিখুন।"
                    className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                  />
                </div>
              </section>
            </div>
          )}

          {/* CATEGORY 2: NOTIFICATIONS & PORTAL PUSH */}
          {activeCategory === 'notifications' && (
            <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
              {/* Instant Portal Push Section */}
              {onSendPortalPush && (
                <section className="p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-bold text-slate-900">
                        বর্ডার পোর্টালে তাৎক্ষণিক পুশ পাঠান
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        এখান থেকে পাঠানো মেসেজ সাথে সাথে সব বর্ডার পোর্টালে পপ-আপ ও সাউন্ডসহ ভেসে উঠবে (অ্যাপ বন্ধ থাকলেও)
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        ensureNotificationAudioUnlocked();
                        playReminderChime();
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-teal-700" />
                      সাউন্ড টেস্ট
                    </button>
                  </div>

                  {/* Quick Presets */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {QUICK_PUSH_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          setPushTitle(preset.title);
                          setPushMessage(preset.message);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-teal-50 hover:border-teal-300 text-xs font-semibold text-slate-700 transition cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <form onSubmit={handleInstantPushSubmit} className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <div className="sm:col-span-7">
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          শিরোনাম
                        </label>
                        <input
                          type="text"
                          value={pushTitle}
                          onChange={(e) => setPushTitle(e.target.value)}
                          placeholder="📢 ম্যানেজার নোটিফিকেশন"
                          className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                        />
                      </div>
                      <div className="sm:col-span-5 flex items-end">
                        <button
                          type="button"
                          onClick={() => {
                            const next = !pushSound;
                            setPushSound(next);
                            if (next) {
                              ensureNotificationAudioUnlocked();
                              playReminderChime();
                            }
                          }}
                          className={`w-full min-h-[42px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 transition cursor-pointer ${
                            pushSound
                              ? 'border-teal-600 bg-teal-50 text-teal-900'
                              : 'border-slate-300 bg-white text-slate-600'
                          }`}
                        >
                          {pushSound ? (
                            <>
                              <Volume2 className="w-4 h-4 text-teal-700" />
                              নোটিফিকেশন সাউন্ড চালু
                            </>
                          ) : (
                            <>
                              <VolumeX className="w-4 h-4" />
                              সাউন্ড বন্ধ (সাইলেন্ট)
                            </>
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        মেসেজ
                      </label>
                      <textarea
                        rows={2}
                        required
                        value={pushMessage}
                        onChange={(e) => setPushMessage(e.target.value)}
                        placeholder="বর্ডারদের জন্য বার্তা লিখুন..."
                        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                      />
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={pushSending || !pushMessage.trim()}
                        className="min-h-[42px] px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition cursor-pointer"
                      >
                        {pushSending ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Send className="w-4 h-4" />
                        )}
                        সব বর্ডারকে পুশ পাঠান
                      </button>
                    </div>
                  </form>

                  {/* Sent Push History */}
                  {portalPushes.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <div className="text-xs font-semibold text-slate-500">
                        সাম্প্রতিক পাঠানো পুশ ({toBnDigits(Math.min(portalPushes.length, 5))} টি)
                      </div>
                      <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                        {portalPushes.slice(0, 5).map((p) => {
                          const isEditing = editingPushId === p.id;
                          return (
                            <div key={p.id} className="p-3 space-y-2">
                              {isEditing ? (
                                <div className="space-y-2">
                                  <input
                                    type="text"
                                    value={editPushTitle}
                                    onChange={(e) => setEditPushTitle(e.target.value)}
                                    className="w-full min-h-[38px] px-3 rounded-lg border border-teal-400 text-xs font-semibold"
                                  />
                                  <textarea
                                    rows={2}
                                    value={editPushMessage}
                                    onChange={(e) => setEditPushMessage(e.target.value)}
                                    className="w-full px-3 py-2 rounded-lg border border-teal-400 text-xs"
                                  />
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={editPushSound}
                                        onChange={(e) => setEditPushSound(e.target.checked)}
                                        className="h-3.5 w-3.5 rounded text-teal-700"
                                      />
                                      <span>সাউন্ড বাজবে</span>
                                    </label>
                                    <div className="flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={editPushSaving}
                                        onClick={() => void handleSaveEditPush(p.id)}
                                        className="min-h-[34px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                                      >
                                        <Check className="w-3.5 h-3.5" />
                                        সেভ
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingPushId(null)}
                                        className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 text-xs text-slate-600"
                                      >
                                        বাতিল
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                      <span>{p.title}</span>
                                      <span className="text-[10px] font-medium text-slate-400">
                                        · {p.playSound !== false ? 'সাউন্ডসহ' : 'সাইলেন্ট'}
                                      </span>
                                    </div>
                                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                                      {p.message}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    {onUpdatePortalPush && (
                                      <button
                                        type="button"
                                        onClick={() => handleStartEditPush(p)}
                                        title="সম্পাদনা করুন"
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition"
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    {onDeletePortalPush && (
                                      <button
                                        type="button"
                                        onClick={() => onDeletePortalPush(p.id)}
                                        title="মুছে ফেলুন"
                                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </section>
              )}

              {/* Automatic Scheduled Reminders (Manager App vs Border Portal App side by side) */}
              <section className="p-5 sm:p-6 space-y-5">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    স্বয়ংক্রিয় রিমাইন্ডার সময়সূচি (অটো টাইম)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    প্রতিদিন নির্ধারিত সময়ে অ্যাপ বন্ধ থাকলেও রিয়েল-টাইম ব্যাকগ্রাউন্ড পুশ ও সাউন্ড যাবে
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                  {/* Column A: Manager App */}
                  <div className="border border-slate-200 rounded-xl p-4 space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <Bell className="w-4 h-4 text-teal-700" />
                        <span className="text-sm font-bold text-slate-900">ম্যানেজার অ্যাপ</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReminderEnabled((prev) => !prev)}
                        aria-label="ম্যানেজার রিমাইন্ডার চালু/বন্ধ"
                        className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                          reminderEnabled
                            ? 'bg-teal-600 justify-end'
                            : 'bg-slate-300 justify-start'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                      </button>
                    </div>

                    {/* Web Push & Test Alarm */}
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={mgrSubscribingPush}
                        onClick={() => void handleRequestBrowserNotifications()}
                        className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer ${
                          mgrWebPushStatus === 'subscribed'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <BellRing className="w-3.5 h-3.5" />
                        {mgrSubscribingPush
                          ? 'চালু হচ্ছে...'
                          : mgrWebPushStatus === 'subscribed'
                          ? 'ব্যাকগ্রাউন্ড পুশ সক্রিয়'
                          : 'ব্যাকগ্রাউন্ড পুশ চালু করুন'}
                      </button>
                      <button
                        type="button"
                        onClick={onTriggerTestReminder}
                        className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        টেস্ট অ্যালার্ম
                      </button>
                    </div>

                    {/* Times */}
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        নির্ধারিত সময়সমূহ
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {reminderTimesList.map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-800 tabular-nums"
                          >
                            {formatTime12Bn(t)}
                            <button
                              type="button"
                              onClick={() =>
                                setReminderTimesList((prev) => prev.filter((item) => item !== t))
                              }
                              aria-label={`${t} মুছুন`}
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {QUICK_MANAGER_TIMES.filter((q) => !reminderTimesList.includes(q)).map(
                          (q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => handleAddManagerTime(q)}
                              className="px-2 py-1 rounded-md border border-dashed border-slate-300 text-[11px] font-semibold text-slate-600 hover:border-teal-500 hover:text-teal-800 tabular-nums"
                            >
                              + {formatTime12Bn(q)}
                            </button>
                          )
                        )}
                      </div>
                      <div className="flex items-center gap-2 pt-0.5">
                        <input
                          type="time"
                          value={newManagerTime}
                          onChange={(e) => setNewManagerTime(e.target.value)}
                          className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddManagerTime()}
                          className="min-h-[38px] px-3 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> যুক্ত
                        </button>
                      </div>
                    </div>

                    {/* Sound & Text */}
                    <div className="space-y-2.5 pt-1">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={reminderSound}
                          onChange={(e) => setReminderSound(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-teal-700"
                        />
                        <span>রিমাইন্ডার সাউন্ড বাজবে</span>
                      </label>
                      <input
                        type="text"
                        value={reminderTitle}
                        onChange={(e) => setReminderTitle(e.target.value)}
                        placeholder="ম্যানেজার রিমাইন্ডার শিরোনাম"
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-semibold"
                      />
                      <textarea
                        rows={2}
                        value={reminderMessage}
                        onChange={(e) => setReminderMessage(e.target.value)}
                        placeholder="ম্যানেজার রিমাইন্ডার মেসেজ..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                  </div>

                  {/* Column B: Border Portal App */}
                  <div className="border border-slate-200 rounded-xl p-4 space-y-4">
                    <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                      <div className="flex items-center gap-2">
                        <Smartphone className="w-4 h-4 text-teal-700" />
                        <span className="text-sm font-bold text-slate-900">
                          বর্ডার পোর্টাল অ্যাপ
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPortalReminderEnabled((prev) => !prev)}
                        aria-label="পোর্টাল রিমাইন্ডার চালু/বন্ধ"
                        className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                          portalReminderEnabled
                            ? 'bg-teal-600 justify-end'
                            : 'bg-slate-300 justify-start'
                        }`}
                      >
                        <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-500 leading-relaxed">
                      পোর্টাল অ্যাপ (<span className="font-mono-num">/border/</span>) বন্ধ থাকলেও নির্ধারিত সময়ে সব বর্ডারের ফোনে অটো পুশ ও সাউন্ড পৌঁছাবে।
                    </p>

                    {/* Times */}
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-slate-700">
                        নির্ধারিত সময়সমূহ
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {portalReminderTimes.map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-xs font-bold text-slate-800 tabular-nums"
                          >
                            {formatTime12Bn(t)}
                            <button
                              type="button"
                              onClick={() =>
                                setPortalReminderTimes((prev) => prev.filter((item) => item !== t))
                              }
                              aria-label={`${t} মুছুন`}
                              className="text-slate-400 hover:text-rose-600"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {QUICK_PORTAL_TIMES.filter((q) => !portalReminderTimes.includes(q)).map(
                          (q) => (
                            <button
                              key={q}
                              type="button"
                              onClick={() => handleAddPortalTime(q)}
                              className="px-2 py-1 rounded-md border border-dashed border-slate-300 text-[11px] font-semibold text-slate-600 hover:border-teal-500 hover:text-teal-800 tabular-nums"
                            >
                              + {formatTime12Bn(q)}
                            </button>
                          )
                        )}
                      </div>
                      <div className="flex items-center gap-2 pt-0.5">
                        <input
                          type="time"
                          value={newPortalTime}
                          onChange={(e) => setNewPortalTime(e.target.value)}
                          className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs font-semibold tabular-nums"
                        />
                        <button
                          type="button"
                          onClick={() => handleAddPortalTime()}
                          className="min-h-[38px] px-3 rounded-lg bg-slate-800 hover:bg-slate-900 text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> যুক্ত
                        </button>
                      </div>
                    </div>

                    {/* Sound & Text */}
                    <div className="space-y-2.5 pt-1">
                      <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={portalReminderSound}
                          onChange={(e) => setPortalReminderSound(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 text-teal-700"
                        />
                        <span>পোর্টাল রিমাইন্ডারে সাউন্ড বাজবে</span>
                      </label>
                      <input
                        type="text"
                        value={portalReminderTitle}
                        onChange={(e) => setPortalReminderTitle(e.target.value)}
                        placeholder="পোর্টাল রিমাইন্ডার শিরোনাম"
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 text-xs font-semibold"
                      />
                      <textarea
                        rows={2}
                        value={portalReminderMessage}
                        onChange={(e) => setPortalReminderMessage(e.target.value)}
                        placeholder="পোর্টাল রিমাইন্ডার মেসেজ..."
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs"
                      />
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* CATEGORY 3: MEMBERS */}
          {activeCategory === 'members' && (
            <div className="bg-white border border-slate-200 rounded-2xl">
              {/* Members Management */}
              <section className="p-4 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <UserPlus className="w-4 h-4 text-teal-700" />
                      বর্ডার / মেম্বার ম্যানেজমেন্ট
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      সক্রিয়: {toBnDigits(activeMemberCount)} জন · মোট:{' '}
                      {toBnDigits(members.length)} জন (পরিবর্তনগুলো সাথে সাথে সেভ হয়)
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                      সর্বত্র ছবি দেখান
                    </span>
                    <button
                      type="button"
                      onClick={handleToggleShowMemberPhotos}
                      aria-label="সর্বত্র নামের পাশে বর্ডারের ছবি দেখান"
                      aria-pressed={settings.showMemberPhotos !== false}
                      className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                        settings.showMemberPhotos !== false
                          ? 'bg-teal-600 justify-end'
                          : 'bg-slate-300 justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                    </button>
                  </div>
                </div>

                {/* Add Member Form */}
                <form onSubmit={handleAddMemberSubmit} className="space-y-2.5">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                    <div className="flex items-center gap-2 sm:shrink-0">
                      <label className="relative w-10 h-10 rounded-full border border-dashed border-slate-300 bg-slate-50 hover:border-teal-500 hover:bg-teal-50/40 flex items-center justify-center overflow-hidden cursor-pointer shrink-0 transition">
                        {newMemberPhoto ? (
                          <img
                            src={newMemberPhoto}
                            alt="নতুন বর্ডার"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Camera className="w-4 h-4 text-slate-500" />
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleUploadNewMemberPhoto}
                          className="sr-only"
                          aria-label="নতুন বর্ডারের ছবি নির্বাচন"
                        />
                      </label>
                      {newMemberPhoto && (
                        <button
                          type="button"
                          onClick={() => setNewMemberPhoto('')}
                          aria-label="ছবি বাদ দিন"
                          className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      required
                      placeholder="নতুন মেম্বারের নাম..."
                      value={newMemberName}
                      onChange={(e) => setNewMemberName(e.target.value)}
                      className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                    />
                    <input
                      type="text"
                      placeholder="মোবাইল নম্বর (ঐচ্ছিক)"
                      value={newMemberPhone}
                      onChange={(e) => setNewMemberPhone(e.target.value)}
                      className="sm:w-40 min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                    />
                    <input
                      type="date"
                      aria-label="মেসে যোগদানের তারিখ"
                      title="মেসে যোগদানের তারিখ"
                      value={newMemberJoinedDate}
                      onChange={(e) => setNewMemberJoinedDate(e.target.value)}
                      className="sm:w-40 min-h-[44px] px-3 rounded-xl border border-slate-300 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                    />
                    <button
                      type="submit"
                      className="sm:w-auto min-h-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      যুক্ত করুন
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-500 px-1">
                    তারিখ ঘরে বর্ডার কোন তারিখ হতে মেসে যুক্ত হয়েছেন তা নির্বাচন করুন।
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2.5 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-slate-800 font-semibold">
                      <input
                        type="checkbox"
                        checked={collectAdmissionFee}
                        onChange={(e) => setCollectAdmissionFee(e.target.checked)}
                        className="h-4 w-4 rounded border-slate-400 text-teal-700"
                      />
                      <span>নতুন বর্ডার ভর্তি ফি সংস্থাপন তহবিলে যুক্ত করুন</span>
                    </label>
                    {collectAdmissionFee && (
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-600 font-medium">ভর্তি ফি (৳):</span>
                        <input
                          type="text"
                          inputMode="decimal"
                          aria-label="নতুন বর্ডার ভর্তি ফি"
                          value={newMemberFeeInput}
                          onChange={(e) =>
                            setNewMemberFeeInput(sanitizeBnNumberInput(e.target.value, true))
                          }
                          className="w-24 min-h-[34px] px-2.5 rounded-lg border border-slate-300 bg-white text-sm font-bold font-mono-num text-slate-900 text-right focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                        />
                      </div>
                    )}
                  </div>
                </form>

                {/* Members List */}
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {sortedMembers.map((member, idx) => {
                    const isEditing = editingMemberId === member.id;
                    const isConfirmDelete = confirmDeleteId === member.id;

                    return (
                      <div
                        key={member.id}
                        className={`px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                          member.enabled ? 'bg-white' : 'bg-slate-50'
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex-1 flex flex-wrap items-center gap-2">
                            <label
                              title="ছবি পরিবর্তন করুন"
                              className="relative w-10 h-10 rounded-full border border-teal-400 bg-slate-50 flex items-center justify-center overflow-hidden cursor-pointer shrink-0"
                            >
                              {editPhoto ? (
                                <img
                                  src={editPhoto}
                                  alt={editName}
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <Camera className="w-4 h-4 text-slate-500" />
                              )}
                              <input
                                type="file"
                                accept="image/*"
                                onChange={(e) => handleUploadMemberRowPhoto(member, e)}
                                className="sr-only"
                              />
                            </label>
                            {editPhoto && (
                              <button
                                type="button"
                                onClick={() => setEditPhoto('')}
                                title="ছবি মুছুন"
                                className="px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer"
                              >
                                ছবি মুছুন
                              </button>
                            )}
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full sm:flex-1 sm:min-w-[140px] min-h-[42px] px-2.5 rounded-lg border border-teal-500 text-sm"
                            />
                            <input
                              type="text"
                              value={editPhone}
                              placeholder="ফোন"
                              onChange={(e) => setEditPhone(e.target.value)}
                              className="flex-1 sm:flex-none sm:w-32 min-w-0 min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-sm font-mono-num"
                            />
                            <input
                              type="date"
                              aria-label="যোগদানের তারিখ"
                              title="মেসে যোগদানের তারিখ"
                              value={editJoinedDate}
                              onChange={(e) => setEditJoinedDate(e.target.value)}
                              className="flex-1 sm:flex-none sm:w-36 min-w-0 min-h-[42px] px-2.5 rounded-lg border border-slate-300 text-xs text-slate-800"
                            />
                            <button
                              type="button"
                              onClick={() => saveEdit(member.id)}
                              className="min-h-[38px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              সেভ
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingMemberId(null)}
                              className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-slate-600 text-xs cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="min-w-0 flex items-center gap-2.5">
                              <span className="text-xs font-mono-num text-slate-400 shrink-0">
                                {toBnDigits(idx + 1)}.
                              </span>
                              <label
                                title="ছবি যুক্ত / পরিবর্তন করুন"
                                className="relative group cursor-pointer shrink-0"
                              >
                                <MemberAvatar member={member} show size="md" />
                                <span className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-white border border-slate-300 text-slate-600 group-hover:text-teal-700 flex items-center justify-center shadow-xs">
                                  <Camera className="w-2.5 h-2.5" />
                                </span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  onChange={(e) => handleUploadMemberRowPhoto(member, e)}
                                  className="sr-only"
                                  aria-label={`${member.name} ছবি পরিবর্তন`}
                                />
                              </label>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className={`text-sm font-semibold truncate ${
                                      member.enabled
                                        ? 'text-slate-900'
                                        : 'text-slate-400 line-through'
                                    }`}
                                  >
                                    {member.name}
                                  </span>
                                  {member.isManager && (
                                    <span className="text-xs font-semibold text-amber-700 inline-flex items-center gap-1">
                                      <Crown className="w-3.5 h-3.5" />
                                      ম্যানেজার
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                                  <span>
                                    {member.enabled ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                                    {member.phone ? ` · ${member.phone}` : ''}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1 ${
                                      member.joinedDate
                                        ? 'text-teal-700 font-medium'
                                        : 'text-slate-400'
                                    }`}
                                  >
                                    <Calendar className="w-3 h-3 shrink-0" />
                                    {member.joinedDate
                                      ? `যোগদান: ${formatBengaliDate(member.joinedDate).split(',')[0]}`
                                      : 'যোগদানের তারিখ সেট করা নেই'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => onToggleMemberEnabled(member.id)}
                                title={member.enabled ? 'নিষ্ক্রিয় করুন' : 'সক্রিয় করুন'}
                                aria-label={`${member.name} সক্রিয়/নিষ্ক্রিয় টগল`}
                                className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                                  member.enabled
                                    ? 'bg-teal-600 justify-end'
                                    : 'bg-slate-300 justify-start'
                                }`}
                              >
                                <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                              </button>

                              {!member.isManager && member.enabled && (
                                <button
                                  type="button"
                                  onClick={() => onSetManager(member.id)}
                                  title="ম্যানেজার নির্ধারণ করুন"
                                  className="p-2 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition"
                                >
                                  <Crown className="w-4 h-4" />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => startEditing(member)}
                                title="সম্পাদনা করুন"
                                aria-label={`${member.name} এডিট`}
                                className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>

                              {isConfirmDelete ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onDeleteMember(member.id);
                                      setConfirmDeleteId(null);
                                    }}
                                    className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                                  >
                                    নিশ্চিত?
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(member.id)}
                                  title="ডিলিট করুন"
                                  aria-label={`${member.name} ডিলিট`}
                                  className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* CATEGORY 4: RECURRING MONTHLY EXPENSE HEADS */}
          {activeCategory === 'expenses' && (
            <div className="bg-white border border-slate-200 rounded-2xl">
              <section className="p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-teal-700" />
                    প্রতি মাসের ডিফল্ট খরচের খাত
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    চালু খাতগুলো ২নং পাতার &ldquo;মোট খরচের হিসাব&rdquo; তালিকায় ও প্রতি নতুন মাসে স্বয়ংক্রিয়ভাবে যুক্ত থাকে
                  </p>
                </div>

                <form
                  onSubmit={handleAddTemplateSubmit}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2"
                >
                  <input
                    type="text"
                    required
                    placeholder="নতুন খাত (যেমন: হুজুরের খাবার, চুলা, পানি...)"
                    value={newTplName}
                    onChange={(e) => setNewTplName(e.target.value)}
                    className="sm:col-span-6 min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                  />
                  <select
                    aria-label="ডিফল্ট বণ্টন ধরন"
                    value={newTplMode}
                    onChange={(e) =>
                      setNewTplMode(e.target.value as 'equal' | 'meal_eaters' | 'custom')
                    }
                    className="sm:col-span-3 min-h-[42px] px-2.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                  >
                    <option value="meal_eaters">যারা খেয়েছে</option>
                    <option value="equal">সক্রিয় বর্ডার</option>
                    <option value="custom">কাস্টম</option>
                  </select>
                  <button
                    type="submit"
                    className="sm:col-span-3 min-h-[42px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    যুক্ত করুন
                  </button>
                </form>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {sortedTemplates.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">
                      কোনো ডিফল্ট খরচের খাত নেই। উপরের ফর্ম থেকে যুক্ত করুন।
                    </div>
                  ) : (
                    sortedTemplates.map((tpl) => {
                      const isEditing = editingTplId === tpl.id;
                      const isConfirmDelete = confirmDeleteTplId === tpl.id;

                      return (
                        <div
                          key={tpl.id}
                          className={`px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                            tpl.enabled ? 'bg-white' : 'bg-slate-50'
                          }`}
                        >
                          {isEditing ? (
                            <div className="flex-1 flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={editTplName}
                                onChange={(e) => setEditTplName(e.target.value)}
                                className="flex-1 min-w-[140px] min-h-[38px] px-2.5 rounded-lg border border-teal-500 text-sm"
                              />
                              <select
                                aria-label="বণ্টন ধরন সম্পাদনা"
                                value={editTplMode}
                                onChange={(e) =>
                                  setEditTplMode(
                                    e.target.value as 'equal' | 'meal_eaters' | 'custom'
                                  )
                                }
                                className="min-h-[38px] px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                              >
                                <option value="meal_eaters">যারা খেয়েছে</option>
                                <option value="equal">সক্রিয় বর্ডার</option>
                                <option value="custom">কাস্টম</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => saveEditTemplate(tpl.id)}
                                className="min-h-[38px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" />
                                সেভ
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTplId(null)}
                                className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-slate-600 text-xs"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="min-w-0">
                                <div
                                  className={`text-sm font-semibold truncate ${
                                    tpl.enabled
                                      ? 'text-slate-900'
                                      : 'text-slate-400 line-through'
                                  }`}
                                >
                                  {tpl.name}
                                </div>
                                <div className="text-xs text-slate-500">
                                  বণ্টন: {SPLIT_MODE_LABELS[tpl.splitMode] || 'সক্রিয় বর্ডার'} ·{' '}
                                  {tpl.enabled ? 'চালু' : 'বন্ধ'}
                                  {tpl.id === 'exp_establishment' &&
                                  (settings.establishmentMonthlyFee ?? 0) > 0
                                    ? ` · প্রতি জন ৳${toBnDigits(
                                        settings.establishmentMonthlyFee ?? 0
                                      )}`
                                    : ''}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => onToggleExpenseTemplate(tpl.id)}
                                  title={tpl.enabled ? 'বন্ধ করুন' : 'চালু করুন'}
                                  aria-label={`${tpl.name} চালু/বন্ধ টগল`}
                                  className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                                    tpl.enabled
                                      ? 'bg-teal-600 justify-end'
                                      : 'bg-slate-300 justify-start'
                                  }`}
                                >
                                  <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => startEditingTemplate(tpl)}
                                  title="সম্পাদনা করুন"
                                  aria-label={`${tpl.name} এডিট`}
                                  className="p-2 rounded-lg text-slate-400 hover:text-teal-700 hover:bg-teal-50 transition"
                                >
                                  <Edit3 className="w-4 h-4" />
                                </button>

                                {isConfirmDelete ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteExpenseTemplate(tpl.id);
                                        setConfirmDeleteTplId(null);
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-semibold"
                                    >
                                      নিশ্চিত?
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteTplId(null)}
                                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                                    >
                                      <X className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteTplId(tpl.id)}
                                    title="ডিলিট করুন"
                                    aria-label={`${tpl.name} ডিলিট`}
                                    className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </section>
            </div>
          )}

          {/* CATEGORY 4: BAZAAR DUTY ROSTER */}
          {activeCategory === 'roster' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <ShoppingBasket className="w-4 h-4 text-teal-700" />
                    দৈনিক বাজার ডিউটি রোস্টার
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    প্রতিদিন পালাক্রমে কার বাজার ডিউটি থাকবে তা পোর্টালে ও ড্যাশবোর্ডে দেখানো হয়
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRosterEnabled((prev) => !prev)}
                  aria-label="বাজার রোস্টার চালু বা বন্ধ"
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                    rosterEnabled ? 'bg-teal-600 justify-end' : 'bg-slate-300 justify-start'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                </button>
              </div>

              {rosterEnabled ? (
                <div className="space-y-5">
                  <div className="max-w-xs">
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      রোটেশন শুরু তারিখ
                    </label>
                    <input
                      type="date"
                      value={rosterStartDate}
                      onChange={(e) => setRosterStartDate(e.target.value)}
                      className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm font-semibold tabular-nums text-slate-900"
                    />
                  </div>

                  {/* Rotation Order List */}
                  <div className="space-y-2">
                    <div className="text-xs font-semibold text-slate-700">
                      রোস্টারের ক্রম ({toBnDigits(effectiveRosterOrder.length)} জন)
                    </div>
                    <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
                      {effectiveRosterOrder.map((id, idx) => {
                        const mem = members.find((m) => m.id === id);
                        if (!mem) return null;
                        return (
                          <div
                            key={id}
                            className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-2 text-xs sm:text-sm"
                          >
                            <span className="font-medium text-slate-900 truncate">
                              <span className="text-slate-400 font-mono-num mr-2">
                                {toBnDigits(idx + 1)}.
                              </span>
                              {mem.name}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => moveRosterMember(id, -1)}
                                aria-label="উপরে নিন"
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                              >
                                <ArrowUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === effectiveRosterOrder.length - 1}
                                onClick={() => moveRosterMember(id, 1)}
                                aria-label="নিচে নিন"
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                              >
                                <ArrowDown className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleRosterMember(id)}
                                aria-label="রোস্টার থেকে বাদ দিন"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {sortedMembers.some(
                      (m) => m.enabled && !effectiveRosterOrder.includes(m.id)
                    ) && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {sortedMembers
                          .filter((m) => m.enabled && !effectiveRosterOrder.includes(m.id))
                          .map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => toggleRosterMember(m.id)}
                              className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-teal-50 hover:border-teal-400 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                            >
                              <Plus className="w-3.5 h-3.5" /> {m.name}
                            </button>
                          ))}
                      </div>
                    )}
                  </div>

                  {/* Single-Date Custom Override */}
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="text-xs font-semibold text-slate-700">
                      নির্দিষ্ট তারিখের পালা বদল (ঐচ্ছিক)
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        type="date"
                        value={overrideDate}
                        onChange={(e) => setOverrideDate(e.target.value)}
                        className="sm:col-span-5 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold tabular-nums"
                      />
                      <select
                        value={overrideMemberId}
                        onChange={(e) => setOverrideMemberId(e.target.value)}
                        className="sm:col-span-5 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                      >
                        <option value="">সদস্য নির্বাচন...</option>
                        {sortedMembers
                          .filter((m) => m.enabled)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          if (!overrideDate || !overrideMemberId) return;
                          setRosterCustom((prev) => ({
                            ...prev,
                            [overrideDate]: overrideMemberId,
                          }));
                          setOverrideMemberId('');
                        }}
                        className="sm:col-span-2 min-h-[40px] px-3 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        যোগ
                      </button>
                    </div>
                    {Object.keys(rosterCustom).length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {Object.entries(rosterCustom)
                          .sort(([a], [b]) => a.localeCompare(b))
                          .map(([d, mid]) => (
                            <span
                              key={d}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-800"
                            >
                              {formatBengaliDate(d).split(',')[0]}:{' '}
                              <strong>{members.find((m) => m.id === mid)?.name || mid}</strong>
                              <button
                                type="button"
                                onClick={() =>
                                  setRosterCustom((prev) => {
                                    const next = { ...prev };
                                    delete next[d];
                                    return next;
                                  })
                                }
                                className="text-slate-400 hover:text-rose-600"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </span>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  বাজার ডিউটি রোস্টার বর্তমানে বন্ধ রয়েছে। চালু করতে উপরের সুইচটি অন করুন।
                </div>
              )}

              {/* Daily Essentials Item Catalog Editor */}
              <div className="pt-5 border-t border-slate-200 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <List className="w-4 h-4 text-teal-700" />
                      নিত্য পণ্যের তালিকা ও দেখানোর ধরন
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      বাজারের বিবরণ বক্সের পাশে “তালিকা” বাটনে ক্লিক করলে এই পণ্যগুলো পপআপে দেখাবে
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCatalogItems(DEFAULT_BAZAAR_CATALOG)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    ডিফল্ট তালিকা
                  </button>
                </div>

                {/* Display Mode Selector */}
                <div className="space-y-1.5">
                  <span className="block text-xs font-semibold text-slate-700">
                    পপআপে পণ্য কীভাবে দেখাবে?
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'both', label: 'আইকন ও নাম', sample: '🍚 চাল' },
                        { id: 'icon', label: 'শুধু আইকন', sample: '🍚' },
                        { id: 'name', label: 'শুধু নাম', sample: 'চাল' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setItemPickerMode(opt.id)}
                        className={`min-h-[50px] px-1.5 sm:px-2.5 py-2 rounded-xl border text-center transition cursor-pointer ${
                          itemPickerMode === opt.id
                            ? 'bg-teal-50 border-teal-600 text-teal-900 ring-1 ring-teal-600'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="text-sm font-bold leading-none mb-1">{opt.sample}</div>
                        <div className="text-[11px] font-semibold leading-tight">{opt.label}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Add New Catalog Item */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-stretch gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewIconPicker((prev) => !prev)}
                      title="আইকন নির্বাচন করুন"
                      className="min-w-[46px] min-h-[44px] px-2 rounded-lg border border-slate-300 bg-white hover:border-teal-500 text-lg flex items-center justify-center cursor-pointer shrink-0"
                    >
                      {newItemIcon || '🛍️'}
                    </button>
                    <input
                      type="text"
                      placeholder="নতুন পণ্যের নাম (যেমন: জিরা, সয়াবিন)..."
                      value={newItemName}
                      onChange={(e) => setNewItemName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddCatalogItem();
                        }
                      }}
                      className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/25"
                    />
                    <button
                      type="button"
                      onClick={handleAddCatalogItem}
                      className="min-h-[44px] px-3.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Plus className="w-4 h-4" />
                      যোগ
                    </button>
                  </div>
                  {showNewIconPicker && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {PRESET_BAZAAR_ICONS.map((icon) => (
                        <button
                          key={icon}
                          type="button"
                          onClick={() => {
                            setNewItemIcon(icon);
                            setShowNewIconPicker(false);
                          }}
                          className={`w-8 h-8 rounded-lg border text-base flex items-center justify-center cursor-pointer ${
                            newItemIcon === icon
                              ? 'bg-teal-100 border-teal-600'
                              : 'bg-white border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {icon}
                        </button>
                      ))}
                      <input
                        type="text"
                        value={newItemIcon}
                        onChange={(e) => setNewItemIcon(e.target.value.slice(0, 12))}
                        placeholder="ইমোজি"
                        className="w-16 h-8 px-1.5 rounded-lg border border-slate-300 bg-white text-center text-sm"
                      />
                    </div>
                  )}
                </div>

                {/* Existing Catalog Items List */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {catalogItems.map((item) => {
                    const isEditingItem = editingItemId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="p-2 rounded-xl border border-slate-200 bg-white space-y-2"
                      >
                        {isEditingItem ? (
                          <>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setShowEditIconPicker((prev) => !prev)}
                                className="w-9 h-9 rounded-lg border border-teal-400 bg-teal-50/40 text-base flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                {editItemIcon || '🛍️'}
                              </button>
                              <input
                                type="text"
                                value={editItemName}
                                onChange={(e) => setEditItemName(e.target.value)}
                                className="flex-1 min-w-0 min-h-[36px] px-2 rounded-lg border border-teal-500 text-xs sm:text-sm"
                              />
                              <button
                                type="button"
                                onClick={() => saveEditCatalogItem(item.id)}
                                className="p-2 rounded-lg bg-teal-700 text-white cursor-pointer"
                                aria-label="সেভ"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingItemId(null);
                                  setShowEditIconPicker(false);
                                }}
                                className="p-2 rounded-lg border border-slate-200 text-slate-500 cursor-pointer"
                                aria-label="বাতিল"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            {showEditIconPicker && (
                              <div className="flex flex-wrap gap-1 pt-1">
                                {PRESET_BAZAAR_ICONS.map((icon) => (
                                  <button
                                    key={icon}
                                    type="button"
                                    onClick={() => {
                                      setEditItemIcon(icon);
                                      setShowEditIconPicker(false);
                                    }}
                                    className="w-7 h-7 rounded border border-slate-200 bg-slate-50 hover:bg-teal-50 text-sm flex items-center justify-center cursor-pointer"
                                  >
                                    {icon}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-lg leading-none shrink-0">{item.icon}</span>
                              <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                                {item.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => startEditCatalogItem(item)}
                                title="এডিট"
                                aria-label={`${item.name} এডিট`}
                                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-teal-700 hover:bg-teal-50 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setCatalogItems((prev) => prev.filter((it) => it.id !== item.id))
                                }
                                title="মুছুন"
                                aria-label={`${item.name} মুছুন`}
                                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* CATEGORY 5: PORTAL APP, SECURITY LOCK & BACKUP (Consolidated, zero redundancy) */}
          {activeCategory === 'system' && (
            <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
              {/* Border Portal Link & Mobile Apps */}
              <section className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      <Link2 className="w-4 h-4 text-teal-700" />
                      বর্ডার পোর্টাল লিংক ও আলাদা মোবাইল অ্যাপ
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      বর্ডাররা পোর্টাল লিংক (<span className="font-mono-num">/border/</span>) থেকে শুধু মিল ও বাজার এন্ট্রি দেবেন — মূল অ্যাপের মেনু বা সেটিংস দেখা যাবে না
                    </p>
                  </div>
                  <a
                    href="/border/?from=manager"
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    পোর্টাল দেখুন
                  </a>
                </div>

                {/* Master Border Portal ON/OFF Switch */}
                <div
                  className={`p-4 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                    settings.borderPortalEnabled === false
                      ? 'bg-rose-50 border-rose-200'
                      : 'bg-emerald-50/70 border-emerald-200'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        settings.borderPortalEnabled === false
                          ? 'bg-rose-100 text-rose-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      <Power className="w-4.5 h-4.5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-slate-900">
                        বর্ডার পোর্টাল এন্ট্রি মডিউল:{' '}
                        <span
                          className={
                            settings.borderPortalEnabled === false
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                          }
                        >
                          {settings.borderPortalEnabled === false ? 'বন্ধ আছে' : 'চালু আছে'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                        {settings.borderPortalEnabled === false
                          ? 'পোর্টাল বন্ধ রয়েছে — এখন নতুন করে কেউ মিল, বাজার বা জমা এন্ট্রি দিতে পারবে না। শুধু পূর্বের হিসাব ও রিপোর্ট দেখা যাবে।'
                          : 'বন্ধ করলে বর্ডার পোর্টাল থেকে নতুন করে কেউ মিল, বাজার বা জমা এন্ট্রি দিতে পারবে না (সার্ভার লেভেলেও ব্লক থাকবে)।'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={settings.borderPortalEnabled !== false}
                    onClick={handleToggleBorderPortal}
                    className={`min-h-[40px] px-4 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer shadow-xs ${
                      settings.borderPortalEnabled === false
                        ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                        : 'bg-rose-600 hover:bg-rose-700 text-white'
                    }`}
                  >
                    <Power className="w-4 h-4" />
                    {settings.borderPortalEnabled === false
                      ? 'পোর্টাল চালু করুন'
                      : 'পোর্টাল বন্ধ করুন'}
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                  <input
                    type="text"
                    readOnly
                    value={borderPortalUrl}
                    aria-label="বর্ডার এন্ট্রি লিংক"
                    onFocus={(e) => e.target.select()}
                    className="flex-1 min-h-[42px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm font-mono-num text-slate-700"
                  />
                  <button
                    type="button"
                    onClick={handleCopyBorderLink}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
                  >
                    {linkCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    {linkCopied ? 'কপি হয়েছে' : 'লিংক কপি'}
                  </button>
                  <a
                    href={borderWhatsAppShareUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
                  >
                    <MessageCircle className="w-4 h-4" />
                    WhatsApp-এ শেয়ার
                  </a>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        ১) মেসখাতা — ম্যানেজার অ্যাপ
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        ম্যানেজমেন্ট, হিসাব, সামারি ও সেটিংসসহ মূল অ্যাপ।
                      </div>
                    </div>
                    <PWAInstallButton showFallbackAlways onToast={onToast} />
                  </div>
                  <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5">
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        ২) বর্ডার এন্ট্রি পোর্টাল অ্যাপ
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        আলাদা আইকন ও এন্ট্রি-অনলি স্কোপ (<span className="font-mono-num">/border/</span>)।
                      </div>
                    </div>
                    <a
                      href={borderPortalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-2 text-xs font-semibold transition"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      পোর্টাল খুলে ইনস্টল করুন
                    </a>
                  </div>
                </div>
              </section>

              {/* Manager Security & Google Auth (Single Consolidated Place) */}
              <section className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      {settings.managerLockEnabled ? (
                        <Lock className="w-4 h-4 text-emerald-700" />
                      ) : (
                        <Unlock className="w-4 h-4 text-slate-500" />
                      )}
                      ম্যানেজার Google লগইন ও সিকিউরিটি লক
                    </h3>
                    <p className="text-xs text-slate-500 leading-relaxed max-w-xl">
                      লক চালু থাকলে বর্ডাররা মিল ও বাজার এন্ট্রি দিতে পারবেন, তবে এডিট, ডিলিট ও মাস রিসেটের জন্য{' '}
                      <span className="font-mono-num text-slate-700">{BOOTSTRAPPED_ADMIN_EMAIL}</span> দিয়ে লগইন লাগবে।
                    </p>
                    {userEmail && (
                      <div className="flex items-center gap-2 pt-1 text-xs text-slate-700">
                        {userPhotoUrl && (
                          <img
                            src={userPhotoUrl}
                            alt=""
                            className="w-5 h-5 rounded-full border border-slate-200"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <span>
                          সাইন ইন: <strong className="text-slate-900">{userEmail}</strong>
                        </span>
                        {isAuthenticatedAdmin ? (
                          <span className="text-[11px] font-semibold text-emerald-700 inline-flex items-center gap-0.5">
                            <ShieldCheck className="w-3.5 h-3.5" /> অনুমোদিত
                          </span>
                        ) : (
                          <span className="text-[11px] font-semibold text-amber-700">
                            (ম্যানেজার ইমেইল নয়)
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {userEmail ? (
                      onSignOut && (
                        <button
                          type="button"
                          onClick={onSignOut}
                          className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition cursor-pointer"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          সাইন আউট
                        </button>
                      )
                    ) : (
                      onSignInWithGoogle && (
                        <button
                          type="button"
                          disabled={authLoading}
                          onClick={onSignInWithGoogle}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                        >
                          {authLoading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <LogIn className="w-3.5 h-3.5" />
                          )}
                          Google সাইন ইন
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      onClick={handleToggleManagerLock}
                      className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition cursor-pointer ${
                        settings.managerLockEnabled
                          ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                          : 'bg-slate-50 border-slate-300 text-slate-800 hover:bg-slate-100'
                      }`}
                    >
                      {settings.managerLockEnabled ? (
                        <>
                          <Lock className="w-3.5 h-3.5" /> লক বন্ধ করুন
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3.5 h-3.5" /> লক চালু করুন
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </section>

              {/* JSON Backup, Restore & Month-End Archive Reset */}
              <section className="p-5 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    ডাটা ব্যাকআপ, রিস্টোর ও নতুন মাসের রিসেট
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    সব তথ্য ক্লাউডে সংরক্ষিত থাকে। অফলাইন কপি সংরক্ষণ বা মাস শেষে আর্কাইভ করতে নিচের অপশনগুলো ব্যবহার করুন।
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={handleExportJsonBackup}
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    ব্যাকআপ ডাউনলোড (.json)
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    ব্যাকআপ রিস্টোর
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json"
                    onChange={handleImportJsonBackup}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setNextMonthInput(getNextMonthKey(activeMonth.monthKey));
                      setShowResetModal(true);
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition sm:ml-auto cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    নতুন মাসের জন্য রিসেট
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* Unified Sticky Save Action Bar for Form-Backed Categories */}
          {(activeCategory === 'general' ||
            activeCategory === 'notifications' ||
            activeCategory === 'roster') && (
            <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs font-medium text-slate-600">
                {hasUnsavedChanges
                  ? 'পরিবর্তনগুলো কার্যকর করতে সেভ বাটনে ক্লিক করুন।'
                  : 'সব সেটিংস ক্লাউডে সংরক্ষিত রয়েছে।'}
              </div>
              <div className="flex items-center gap-2 ml-auto">
                {hasUnsavedChanges && (
                  <button
                    type="button"
                    onClick={syncDraftsFromSettings}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition cursor-pointer"
                  >
                    পরিবর্তন বাতিল
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleSaveAllSettings}
                  className={`min-h-[40px] px-5 py-2 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition cursor-pointer ${
                    hasUnsavedChanges
                      ? 'bg-teal-700 hover:bg-teal-800 text-white'
                      : 'bg-slate-900 hover:bg-slate-800 text-white'
                  }`}
                >
                  <Save className="w-4 h-4" />
                  সেটিংস সেভ করুন
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Month-End Archive & Reset Confirmation Modal */}
      {showResetModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-modal-title"
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 id="reset-modal-title" className="text-lg font-bold text-slate-900">
                  নতুন মাসের জন্য রিসেট নিশ্চিত করুন
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  চলতি মাসের ({formatBengaliMonth(activeMonth.monthKey)}) ডাটা আর্কাইভ হয়ে যাবে — কোনো হিসাব হারাবে না।
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1 text-slate-700">
              <div className="flex justify-between">
                <span>আর্কাইভ লেবেল:</span>
                <strong className="font-mono-num">{activeMonth.monthKey}</strong>
              </div>
              <div className="flex justify-between">
                <span>মোট মিল:</span>
                <strong className="font-mono-num">{formatMealCount(monthlyCalc.grandMeals)}</strong>
              </div>
              <div className="flex justify-between">
                <span>মোট বাজার খরচ:</span>
                <strong className="font-mono-num">{formatTaka(monthlyCalc.totalBazaarCost)}</strong>
              </div>
              <div className="flex justify-between">
                <span>মোট টাকা জমা:</span>
                <strong className="font-mono-num">
                  {formatTaka(monthlyCalc.grandTotalDeposits)}
                </strong>
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                কোন মাস থেকে নতুন হিসাব শুরু করবেন?
              </label>
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="মাস নির্বাচন"
                  value={nextMonthInput.split('-')[1] || '01'}
                  onChange={(e) => {
                    const yr = nextMonthInput.split('-')[0] || getDhakaMonthKey().slice(0, 4);
                    setNextMonthInput(`${yr}-${e.target.value}`);
                  }}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                >
                  {BN_MONTHS.map((mName, idx) => {
                    const mm = String(idx + 1).padStart(2, '0');
                    return (
                      <option key={mm} value={mm}>
                        {mName}
                      </option>
                    );
                  })}
                </select>
                <select
                  aria-label="বছর নির্বাচন"
                  value={nextMonthInput.split('-')[0] || getDhakaMonthKey().slice(0, 4)}
                  onChange={(e) => {
                    const mm = nextMonthInput.split('-')[1] || '01';
                    setNextMonthInput(`${e.target.value}-${mm}`);
                  }}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                >
                  {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map((yr) => (
                    <option key={yr} value={String(yr)}>
                      {toBnDigits(yr)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setNextMonthInput(getDhakaMonthKey())}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition"
                >
                  চলতি মাস ({formatBengaliMonth(getDhakaMonthKey())})
                </button>
                <button
                  type="button"
                  onClick={() => setNextMonthInput(getNextMonthKey(activeMonth.monthKey))}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition"
                >
                  পরবর্তী মাস ({formatBengaliMonth(getNextMonthKey(activeMonth.monthKey))})
                </button>
              </div>
              <div className="text-xs font-semibold text-teal-800">
                নির্বাচিত শুরু মাস: {formatBengaliMonth(nextMonthInput)}
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-teal-50 border border-teal-200 cursor-pointer">
              <input
                type="checkbox"
                checked={downloadBeforeReset}
                onChange={(e) => setDownloadBeforeReset(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-teal-400 text-teal-700"
              />
              <span className="text-xs text-teal-900 leading-relaxed flex items-center gap-1.5">
                <FileSpreadsheet className="w-4 h-4 shrink-0 text-teal-700" />
                <span>রিসেট করার আগে চলতি মাসের Excel রিপোর্ট (.xlsx) ডাউনলোড করুন</span>
              </span>
            </label>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmMonthReset}
                className="flex-1 min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition"
              >
                আর্কাইভ ও রিসেট করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Sticky Unsaved Changes Bar (sits cleanly above bottom nav) */}
      {hasUnsavedChanges && (
        <div className="no-print lg:hidden fixed bottom-[calc(4.15rem+env(safe-area-inset-bottom))] left-2.5 right-2.5 z-30">
          <div className="bg-amber-50/98 backdrop-blur-md border border-amber-300 rounded-2xl px-3.5 py-2.5 shadow-lg flex items-center justify-between gap-2.5">
            <span className="text-xs font-bold text-amber-950 truncate">
              অসংরক্ষিত পরিবর্তন রয়েছে
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={syncDraftsFromSettings}
                className="min-h-[38px] px-3 rounded-xl border border-amber-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleSaveAllSettings}
                className="min-h-[38px] px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                সেভ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
