import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  BellRing,
  Calendar,
  Check,
  Clock,
  Copy,
  CreditCard,
  Crown,
  Download,
  Edit3,
  ExternalLink,
  FileSpreadsheet,
  Link2,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MessageCircle,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  ShoppingBasket,
  Smartphone,
  Trash2,
  Unlock,
  Upload,
  UserPlus,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../firebase';
import {
  AppSettings,
  AppState,
  DefaultExpenseTemplate,
  Member,
  MonthData,
  PortalPushNotification,
} from '../types';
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
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildWhatsAppShareUrl,
  copyTextToClipboard,
  ensureNotificationAudioUnlocked,
  exportMonthlyExcel,
  getBorderPortalUrl,
  playReminderChime,
} from '../utils/exports';
import { formatAlignedKeyValueBlock, wrapCodeBlock } from '../utils/textTable';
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
  onAddMember: (name: string, phone?: string) => void;
  onUpdateMember: (id: string, name: string, phone?: string) => void;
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

const SPLIT_MODE_LABELS: Record<'equal' | 'meal_eaters' | 'custom', string> = {
  meal_eaters: 'যারা খেয়েছে',
  equal: 'সক্রিয় বর্ডার',
  custom: 'কাস্টম',
};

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
  // Local settings form draft
  const [messName, setMessName] = useState(settings.messName);
  const [managerEmails, setManagerEmails] = useState(settings.managerEmails);
  const [managerWhatsApp, setManagerWhatsApp] = useState(settings.managerWhatsApp);
  const [cutoffStr, setCutoffStr] = useState(settings.cutoffTimes.join(', '));
  const [morningDeadline, setMorningDeadline] = useState(settings.morningDeadline || '10:00');
  const [scheduledStr, setScheduledStr] = useState(settings.scheduledReportTimes.join(', '));
  const [emailOnLateUpdate, setEmailOnLateUpdate] = useState(settings.emailOnLateUpdate);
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
  const [warnFutureDateEntry, setWarnFutureDateEntry] = useState(
    settings.warnFutureDateEntry !== false
  );
  const [borderPortalDateMode, setBorderPortalDateMode] = useState<
    'today_tomorrow' | 'today_only' | 'any'
  >(settings.borderPortalDateMode || 'today_tomorrow');
  const [bkash, setBkash] = useState(settings.paymentInfo?.bkash || '');
  const [nagad, setNagad] = useState(settings.paymentInfo?.nagad || '');
  const [rocket, setRocket] = useState(settings.paymentInfo?.rocket || '');
  const [paymentNote, setPaymentNote] = useState(settings.paymentInfo?.note || '');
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

  // Portal App scheduled notification & instant push state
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

  // Keep draft inputs aligned when cloud settings sync
  useEffect(() => {
    setMessName(settings.messName);
    setManagerEmails(settings.managerEmails);
    setManagerWhatsApp(settings.managerWhatsApp);
    setCutoffStr(settings.cutoffTimes.join(', '));
    setMorningDeadline(settings.morningDeadline || '10:00');
    setScheduledStr(settings.scheduledReportTimes.join(', '));
    setEmailOnLateUpdate(settings.emailOnLateUpdate);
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
    setWarnFutureDateEntry(settings.warnFutureDateEntry !== false);
    setBorderPortalDateMode(settings.borderPortalDateMode || 'today_tomorrow');
    setBkash(settings.paymentInfo?.bkash || '');
    setNagad(settings.paymentInfo?.nagad || '');
    setRocket(settings.paymentInfo?.rocket || '');
    setPaymentNote(settings.paymentInfo?.note || '');
    setRosterEnabled(settings.bazaarRoster?.enabled ?? true);
    setRosterStartDate(settings.bazaarRoster?.startDate || `${activeMonth.monthKey}-01`);
    setRosterOrder(settings.bazaarRoster?.memberOrder || []);
    setRosterCustom(settings.bazaarRoster?.customAssignments || {});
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
  }, [settings, activeMonth.monthKey]);

  // Recurring monthly default expense template add/edit state
  const [newTplName, setNewTplName] = useState('');
  const [newTplMode, setNewTplMode] = useState<'equal' | 'meal_eaters' | 'custom'>('equal');
  const [editingTplId, setEditingTplId] = useState<string | null>(null);
  const [editTplName, setEditTplName] = useState('');
  const [editTplMode, setEditTplMode] = useState<'equal' | 'meal_eaters' | 'custom'>('equal');
  const [confirmDeleteTplId, setConfirmDeleteTplId] = useState<string | null>(null);

  // Member add/edit state
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberPhone, setNewMemberPhone] = useState('');
  const [editingMemberId, setEditingMemberId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Month-end reset confirmation modal
  const [showResetModal, setShowResetModal] = useState(false);
  const [downloadBeforeReset, setDownloadBeforeReset] = useState(true);
  const [nextMonthInput, setNextMonthInput] = useState(() =>
    getNextMonthKey(activeMonth.monthKey)
  );

  // Notification permission state
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const [linkCopied, setLinkCopied] = useState(false);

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

  const fileInputRef = useRef<HTMLInputElement>(null);

  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => a.order - b.order),
    [members]
  );

  const sortedTemplates = useMemo(
    () => [...expenseTemplates].sort((a, b) => a.order - b.order),
    [expenseTemplates]
  );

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

  const handleSaveSettings = (e: React.FormEvent) => {
    e.preventDefault();
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    onUpdateSettings({
      messName: messName.trim() || 'মেসখাতা',
      managerEmails: managerEmails.trim(),
      managerWhatsApp: managerWhatsApp.trim(),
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
    });
  };

  const handleAddManagerTime = () => {
    if (!/^\d{1,2}:\d{2}$/.test(newManagerTime)) return;
    const [h, m] = newManagerTime.split(':');
    const norm = `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
    setReminderTimesList((prev) => {
      if (prev.includes(norm)) return prev;
      return [...prev, norm].sort().slice(0, 6);
    });
  };

  const handleSaveManagerReminderOnly = () => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    onUpdateSettings({
      ...settings,
      reminderEnabled,
      reminderTimes:
        reminderTimesList.length > 0 ? reminderTimesList.slice(0, 6) : ['09:30', '09:50'],
      reminderTitle: reminderTitle.trim() || '⏰ ম্যানেজার মিল রিমাইন্ডার',
      reminderMessage:
        reminderMessage.trim() || 'আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।',
      reminderSound,
    });
  };

  const handleSavePortalScheduleOnly = () => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    onUpdateSettings({
      ...settings,
      portalReminderEnabled,
      portalReminderTimes:
        portalReminderTimes.length > 0 ? portalReminderTimes.slice(0, 6) : ['09:00'],
      portalReminderTitle:
        portalReminderTitle.trim() || '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার',
      portalReminderMessage:
        portalReminderMessage.trim() || 'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।',
      portalReminderSound,
    });
  };

  const handleAddPortalTime = () => {
    if (!/^\d{1,2}:\d{2}$/.test(newPortalTime)) return;
    const [h, m] = newPortalTime.split(':');
    const norm = `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
    setPortalReminderTimes((prev) => {
      if (prev.includes(norm)) return prev;
      return [...prev, norm].sort().slice(0, 6);
    });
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

  const handleAddMemberSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMemberName.trim()) return;
    onAddMember(newMemberName.trim(), newMemberPhone.trim());
    setNewMemberName('');
    setNewMemberPhone('');
  };

  const startEditing = (m: Member) => {
    setEditingMemberId(m.id);
    setEditName(m.name);
    setEditPhone(m.phone || '');
    setConfirmDeleteId(null);
  };

  const saveEdit = (id: string) => {
    if (!editName.trim()) return;
    onUpdateMember(id, editName.trim(), editPhone.trim());
    setEditingMemberId(null);
  };

  const handleRequestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      onToast('এই ব্রাউজারে নেটিভ নোটিফিকেশন সাপোর্ট করে না; ইন-অ্যাপ অ্যালার্ম কাজ করবে।', 'info');
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        onToast('🔔 ব্রাউজার নোটিফিকেশন চালু হয়েছে!', 'success');
      } else {
        onToast('নোটিফিকেশন অনুমতি দেওয়া হয়নি; ইন-অ্যাপ অ্যালার্ম সক্রিয় থাকবে।', 'info');
      }
    } catch {
      onToast('নোটিফিকেশন সেট করা যায়নি।', 'error');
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

  return (
    <div className="space-y-6">
      {/* Dedicated Shareable Border Entry Link Banner */}
      <section className="bg-white border border-teal-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Link2 className="w-5 h-5 text-teal-700" />
              বর্ডারদের জন্য আলাদা মিল ও বাজার এন্ট্রি লিংক
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              এই লিংকে প্রবেশ করলে অন্য কোনো মেনু থাকবে না — বর্ডাররা কেবল পরিষ্কার ফর্মে তাদের দৈনিক মিল ও বাজার এন্ট্রি দিতে পারবেন।
            </p>
          </div>
          <a
            href="/border/?from=manager"
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-800 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            বর্ডার ইন্টারফেস দেখুন
          </a>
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
            className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            {linkCopied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            {linkCopied ? 'কপি হয়েছে' : 'লিংক কপি করুন'}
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
      </section>

      {/* Manager Google Sign-In & Optional Security Lock Card */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div
            className={`p-2.5 rounded-xl shrink-0 ${
              settings.managerLockEnabled
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            {settings.managerLockEnabled ? (
              <Lock className="w-5 h-5" />
            ) : (
              <Unlock className="w-5 h-5" />
            )}
          </div>
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 flex flex-wrap items-center gap-2">
              <span>ম্যানেজার Google লগইন ও সিকিউরিটি লক</span>
              {settings.managerLockEnabled && (
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800">
                  লক চালু
                </span>
              )}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed max-w-2xl">
              চালু থাকলে বর্ডাররা স্বাভাবিকভাবে মিল ও বাজার এন্ট্রি দিতে পারবেন, কিন্তু এডিট, ডিলিট,
              মাস রিসেট, ব্যাকআপ রিস্টোর ও সেটিংস পরিবর্তনে ম্যানেজার Google লগইন (
              <span className="font-mono-num">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) লাগবে।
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
                    <ShieldCheck className="w-3.5 h-3.5" /> অনুমোদিত ম্যানেজার
                  </span>
                ) : (
                  <span className="text-[11px] font-semibold text-amber-700">
                    (ম্যানেজার ইমেইল নয়)
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {userEmail ? (
            onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition"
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
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                {authLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogIn className="w-3.5 h-3.5" />
                )}
                Google দিয়ে সাইন ইন
              </button>
            )
          )}

          <button
            type="button"
            onClick={handleToggleManagerLock}
            className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 transition ${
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
                <Unlock className="w-3.5 h-3.5" /> ম্যানেজার লক চালু করুন
              </>
            )}
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Instant Portal Push + Settings Form */}
        <div className="lg:col-span-6 space-y-6">
          {/* Card: Instant Push Notification from Main App -> Border Portal App */}
          {onSendPortalPush && (
            <section className="bg-white border border-sky-200 rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="pb-3 border-b border-slate-100">
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Send className="w-5 h-5 text-sky-700" />
                  পোর্টাল অ্যাপে তাৎক্ষণিক নোটিফিকেশন পাঠান
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  মূল অ্যাপ থেকে যেকোনো সময় সরাসরি বর্ডার এন্ট্রি পোর্টাল অ্যাপে লাইভ নোটিফিকেশন পুশ করুন
                </p>
              </div>

              <form onSubmit={(e) => void handleInstantPushSubmit(e)} className="space-y-3">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    {
                      label: 'সকালের মিল এন্ট্রি',
                      title: '⏰ মিল এন্ট্রি রিমাইন্ডার',
                      msg: 'সবাই অনুগ্রহ করে দ্রুত পোর্টাল অ্যাপে আজকের মিল এন্ট্রি দিন।',
                    },
                    {
                      label: 'আজকের বাজার হিসাব',
                      title: '🛒 বাজার এন্ট্রি রিমাইন্ডার',
                      msg: 'আজকের বাজারকারী অনুগ্রহ করে বাজার খরচ ও রসিদ পোর্টালে জমা দিন।',
                    },
                    {
                      label: 'মিল অফ আপডেট',
                      title: '🏖️ মিল অফ / ছুটি জানান',
                      msg: 'যাদের মিল বন্ধ থাকবে, তারা পোর্টাল থেকে মিল-অফ সেট করে দিন।',
                    },
                  ].map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setPushTitle(p.title);
                        setPushMessage(p.msg);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-[11px] font-semibold text-sky-900 transition"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    নোটিফিকেশন শিরোনাম
                  </label>
                  <input
                    type="text"
                    value={pushTitle}
                    onChange={(e) => setPushTitle(e.target.value)}
                    maxLength={120}
                    placeholder="📢 ম্যানেজার নোটিফিকেশন"
                    className="w-full min-h-[40px] px-3.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    বার্তা (বর্ডার পোর্টাল অ্যাপে যা দেখাবে)
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={pushMessage}
                    onChange={(e) => setPushMessage(e.target.value)}
                    maxLength={500}
                    placeholder="যেমন: সকাল ৯টার মধ্যে সবাই মিল এন্ট্রি দিন..."
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 resize-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setPushSound((v) => !v)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                        pushSound
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {pushSound ? (
                        <Volume2 className="w-4 h-4 text-emerald-700" />
                      ) : (
                        <VolumeX className="w-4 h-4 text-slate-500" />
                      )}
                      <span>{pushSound ? 'সাউন্ড: অন' : 'সাউন্ড: অফ'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        ensureNotificationAudioUnlocked();
                        playReminderChime();
                      }}
                      title="সাউন্ড টেস্ট করুন"
                      className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1 transition"
                    >
                      <BellRing className="w-3.5 h-3.5 text-sky-700" />
                      <span>টেস্ট</span>
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={pushSending || !pushMessage.trim()}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition"
                  >
                    <Send className="w-4 h-4" />
                    {pushSending ? 'পাঠানো হচ্ছে...' : 'এখনই পোর্টালে পুশ করুন'}
                  </button>
                </div>
              </form>

              {portalPushes.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                    <span>
                      সাম্প্রতিক পাঠানো পুশ ({toBnDigits(portalPushes.slice(0, 6).length)})
                    </span>
                    <span className="text-[11px] font-normal text-slate-400">
                      এডিট বা সাউন্ড অন/অফ করুন
                    </span>
                  </div>
                  <div className="space-y-2 max-h-72 overflow-y-auto">
                    {portalPushes.slice(0, 6).map((p) => {
                      const isEditing = editingPushId === p.id;
                      const isSoundOn = p.playSound !== false;
                      if (isEditing) {
                        return (
                          <div
                            key={p.id}
                            className="p-3 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2 text-xs"
                          >
                            <input
                              type="text"
                              value={editPushTitle}
                              onChange={(e) => setEditPushTitle(e.target.value)}
                              maxLength={120}
                              placeholder="নোটিফিকেশন শিরোনাম"
                              className="w-full min-h-[36px] px-2.5 rounded-lg border border-sky-200 bg-white font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                            />
                            <textarea
                              rows={2}
                              value={editPushMessage}
                              onChange={(e) => setEditPushMessage(e.target.value)}
                              maxLength={500}
                              placeholder="নোটিফিকেশন মেসেজ..."
                              className="w-full px-2.5 py-1.5 rounded-lg border border-sky-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 resize-none"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => setEditPushSound((v) => !v)}
                                className={`min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 ${
                                  editPushSound
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : 'bg-slate-100 border-slate-300 text-slate-600'
                                }`}
                              >
                                {editPushSound ? (
                                  <Volume2 className="w-3.5 h-3.5" />
                                ) : (
                                  <VolumeX className="w-3.5 h-3.5" />
                                )}
                                {editPushSound ? 'সাউন্ড: অন' : 'সাউন্ড: অফ'}
                              </button>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setEditingPushId(null)}
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 font-semibold"
                                >
                                  বাতিল
                                </button>
                                <button
                                  type="button"
                                  disabled={editPushSaving || !editPushMessage.trim()}
                                  onClick={() => void handleSaveEditPush(p.id)}
                                  className="min-h-[32px] px-3 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white font-semibold inline-flex items-center gap-1"
                                >
                                  <Save className="w-3.5 h-3.5" />
                                  {editPushSaving ? 'সেভ হচ্ছে...' : 'সেভ'}
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      }

                      return (
                        <div
                          key={p.id}
                          className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-900 truncate">{p.title}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold inline-flex items-center gap-0.5 ${
                                  isSoundOn
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-slate-200 text-slate-600'
                                }`}
                              >
                                {isSoundOn ? (
                                  <Volume2 className="w-2.5 h-2.5" />
                                ) : (
                                  <VolumeX className="w-2.5 h-2.5" />
                                )}
                                {isSoundOn ? 'সাউন্ড অন' : 'সাইলেন্ট'}
                              </span>
                            </div>
                            <div className="text-slate-600 line-clamp-2 mt-0.5">{p.message}</div>
                            <div className="text-[11px] text-slate-400 mt-1">
                              {formatBengaliDate(p.date).split(',')[0]} · {formatTime12Bn(p.time)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            {onUpdatePortalPush && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void onUpdatePortalPush(p.id, {
                                      title: p.title,
                                      message: p.message,
                                      playSound: !isSoundOn,
                                    })
                                  }
                                  title={isSoundOn ? 'সাউন্ড অফ করুন' : 'সাউন্ড অন করুন'}
                                  aria-label={isSoundOn ? 'সাউন্ড অফ করুন' : 'সাউন্ড অন করুন'}
                                  className={`p-1.5 rounded-lg transition ${
                                    isSoundOn
                                      ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                                      : 'text-slate-400 bg-white hover:bg-slate-100'
                                  }`}
                                >
                                  {isSoundOn ? (
                                    <Volume2 className="w-3.5 h-3.5" />
                                  ) : (
                                    <VolumeX className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleStartEditPush(p)}
                                  title="মেসেজ এডিট করুন"
                                  aria-label="মেসেজ এডিট করুন"
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-sky-700 hover:bg-sky-50"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                            {onDeletePortalPush && (
                              <button
                                type="button"
                                onClick={() => onDeletePortalPush(p.id)}
                                aria-label="মুছুন"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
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

          <form onSubmit={handleSaveSettings} className="space-y-6">
          {/* Card 1: Manager & Email Trigger Settings */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Mail className="w-5 h-5 text-teal-700" />
                ম্যানেজার ও ইমেইল ট্রিগার সেটিংস
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                রিপোর্ট পাঠানো, একাধিক ম্যানেজার ইমেইল এবং সময়সীমা (Cut-off Time) নিয়ন্ত্রণ করুন
              </p>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                মেস / অ্যাপের নাম
              </label>
              <input
                type="text"
                value={messName}
                onChange={(e) => setMessName(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                ম্যানেজার ইমেইল (একাধিক হলে কমা দিয়ে লিখুন)
              </label>
              <input
                type="text"
                placeholder="manager1@gmail.com, manager2@gmail.com"
                value={managerEmails}
                onChange={(e) => setManagerEmails(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                ম্যানেজার WhatsApp নম্বর (ঐচ্ছিক, দেশ কোডসহ)
              </label>
              <input
                type="text"
                placeholder="যেমন: 88017XXXXXXXX"
                value={managerWhatsApp}
                onChange={(e) => setManagerWhatsApp(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  সকালের মূল সময়সীমা
                </label>
                <input
                  type="time"
                  value={morningDeadline}
                  onChange={(e) => setMorningDeadline(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
                <p className="text-xs text-slate-500 mt-1">
                  প্রতিদিন সকালে মিল এন্ট্রি দেওয়ার শেষ সময় (এর পরে দিলে লেট এন্ট্রি দেখায়)।
                </p>
              </div>

              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                  দৈনিক Cut-off সময় (২৪ ঘণ্টা)
                </label>
                <input
                  type="text"
                  placeholder="08:30, 10:00, 17:00"
                  value={cutoffStr}
                  onChange={(e) => setCutoffStr(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
                <p className="text-xs text-slate-500 mt-1">
                  সকাল, দুপুর ও রাতের মিলের আলাদা শেষ সময় (যেমন: 08:30, 10:00, 17:00)। এর পর বদলালে আপডেট রিপোর্ট চালু হয়।
                </p>
              </div>
            </div>

            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                নির্ধারিত ইমেইল / রিপোর্ট পাঠানোর সময়সমূহ (একাধিক সময়)
              </label>
              <input
                type="text"
                placeholder="09:30, 10:00, 17:00"
                value={scheduledStr}
                onChange={(e) => setScheduledStr(e.target.value)}
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
              <p className="text-xs text-slate-500 mt-1">
                দিনের এই সময়গুলোতে রিপোর্ট পাঠানোর রিমাইন্ডার অ্যালার্ম বাজবে — এরপর ১-ক্লিকে PNG রিপোর্ট WhatsApp বা ইমেইলে শেয়ার করতে পারবেন।
              </p>
            </div>

            {/* Required Late Entry Email Trigger Checkbox */}
            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={emailOnLateUpdate}
                onChange={(e) => setEmailOnLateUpdate(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-amber-400 text-teal-700 focus:ring-teal-600"
              />
              <div className="text-xs sm:text-sm text-slate-800 leading-relaxed">
                <strong className="block text-slate-900">
                  সময়সীমা পার হওয়ার পর নতুন এন্ট্রি বা আপডেট হলে ইমেইল অ্যালার্ট চালু রাখুন
                </strong>
                <span className="text-slate-600 text-xs">
                  টিক দেওয়া থাকলে Cut-off সময়ের পরে কেউ মিল দিলে বা পরিবর্তন করলে ম্যানেজারকে ইমেইল পাঠানোর অ্যালার্ট ও নোটিফিকেশন দেখাবে।
                </span>
              </div>
            </label>
          </section>

          {/* Card 2: Automatic Reminder & Alarm for Manager App */}
          <section className="bg-white border border-teal-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <BellRing className="w-5 h-5 text-teal-700" />
                  ম্যানেজার নোটিফিকেশন অটো টাইম ও অ্যালার্ম
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  ম্যানেজার অ্যাপে প্রতিদিন নির্ধারিত অটো টাইমে অ্যালার্ম, ভাসমান নোটিফিকেশন ও মেসেজ সেট করুন
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReminderEnabled((prev) => !prev)}
                aria-label="ম্যানেজার অটো নোটিফিকেশন টগল"
                className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  reminderEnabled ? 'bg-teal-600 justify-end' : 'bg-slate-300 justify-start'
                }`}
              >
                <span className="w-6 h-6 rounded-full bg-white shadow-xs block" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {reminderTimesList.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 text-xs font-bold text-teal-900"
                  >
                    <Clock className="w-3.5 h-3.5 text-teal-700" />
                    <span>{formatTime12Bn(t)}</span>
                    <span className="text-[10px] font-mono-num text-teal-700">({t})</span>
                    {reminderTimesList.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setReminderTimesList((prev) => prev.filter((item) => item !== t))
                        }
                        aria-label="সময় সরান"
                        className="ml-0.5 text-teal-600 hover:text-rose-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  value={newManagerTime}
                  onChange={(e) => setNewManagerTime(e.target.value)}
                  aria-label="নতুন ম্যানেজার নোটিফিকেশনের অটো টাইম"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900"
                />
                <button
                  type="button"
                  onClick={handleAddManagerTime}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-900 inline-flex items-center gap-1 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> অটো টাইম যোগ করুন
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setReminderTimesList(['09:30', '09:50'])}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  ডিফল্ট: ০৯:৩০ ও ০৯:৫০
                </button>
                <button
                  type="button"
                  onClick={() => setReminderTimesList(['09:00', '10:00'])}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  ০৯:০০ ও ১০:০০
                </button>
                <button
                  type="button"
                  onClick={() => setReminderTimesList(['09:30', '13:30', '20:30'])}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  ০৯:৩০, ০১:৩০ ও রাত ০৮:৩০
                </button>
              </div>

              {/* Manager Sound ON/OFF + Test */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-teal-50/60 border border-teal-100">
                <div className="flex items-center gap-2 min-w-0">
                  {reminderSound ? (
                    <Volume2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">
                      ম্যানেজার অ্যালার্ম সাউন্ড: {reminderSound ? 'অন' : 'অফ (সাইলেন্ট)'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      অটো টাইমে নোটিফিকেশনের সাথে রিং সাউন্ড বাজবে কিনা
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      ensureNotificationAudioUnlocked();
                      playReminderChime();
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-teal-200 bg-white hover:bg-teal-50 text-xs font-semibold text-teal-800 inline-flex items-center gap-1"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    সাউন্ড টেস্ট
                  </button>
                  <button
                    type="button"
                    onClick={() => setReminderSound((v) => !v)}
                    aria-label="ম্যানেজার সাউন্ড অন/অফ"
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                      reminderSound ? 'bg-emerald-600 justify-end' : 'bg-slate-300 justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ম্যানেজার নোটিফিকেশন শিরোনাম (Title)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={reminderTitle}
                  onChange={(e) => setReminderTitle(e.target.value)}
                  placeholder="⏰ ম্যানেজার মিল রিমাইন্ডার"
                  className="w-full min-h-[40px] px-3.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ম্যানেজার অটো নোটিফিকেশন মেসেজ
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={reminderMessage}
                  onChange={(e) => setReminderMessage(e.target.value)}
                  placeholder="আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 resize-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleRequestBrowserNotifications}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition"
                  >
                    <Bell className="w-3.5 h-3.5" />
                    {notifPermission === 'granted'
                      ? 'ব্রাউজার নোটিফিকেশন চালু আছে ✓'
                      : 'ব্রাউজার নোটিফিকেশন চালু করুন'}
                  </button>

                  <button
                    type="button"
                    onClick={onTriggerTestReminder}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 text-xs font-semibold text-teal-800 inline-flex items-center gap-1.5 transition"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    টেস্ট অ্যালার্ম বাজান
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSaveManagerReminderOnly}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  ম্যানেজার নোটিফিকেশন সেভ করুন
                </button>
              </div>
            </div>
          </section>

          {/* Card 2A: Border Portal Scheduled Notification Control (configured from Main App) */}
          <section className="bg-white border border-sky-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Clock className="w-5 h-5 text-sky-700" />
                  পোর্টাল অ্যাপে নোটিফিকেশনের সময়, মেসেজ ও সাউন্ড
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  কখন পোর্টাল অ্যাপ থেকে নোটিফিকেশন যাবে, কী মেসেজ দেখাবে এবং সাউন্ড বাজবে কিনা তা এখান থেকে লিখুন ও এডিট করুন
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPortalReminderEnabled((prev) => !prev)}
                aria-label="পোর্টাল নোটিফিকেশন টগল"
                className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  portalReminderEnabled ? 'bg-sky-600 justify-end' : 'bg-slate-300 justify-start'
                }`}
              >
                <span className="w-6 h-6 rounded-full bg-white shadow-xs block" />
              </button>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {portalReminderTimes.map((t) => (
                  <span
                    key={t}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 border border-sky-200 text-xs font-bold text-sky-900"
                  >
                    <Clock className="w-3.5 h-3.5 text-sky-700" />
                    <span>{formatTime12Bn(t)}</span>
                    <span className="text-[10px] font-mono-num text-sky-600">({t})</span>
                    {portalReminderTimes.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPortalReminderTimes((prev) => prev.filter((item) => item !== t))
                        }
                        aria-label="সময় সরান"
                        className="ml-0.5 text-sky-600 hover:text-rose-600"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="time"
                  value={newPortalTime}
                  onChange={(e) => setNewPortalTime(e.target.value)}
                  aria-label="নতুন পোর্টাল নোটিফিকেশনের সময়"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num text-slate-900"
                />
                <button
                  type="button"
                  onClick={handleAddPortalTime}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-xs font-semibold text-sky-900 inline-flex items-center gap-1 transition"
                >
                  <Plus className="w-3.5 h-3.5" /> সময় যোগ করুন
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setPortalReminderTimes(['09:00'])}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  ডিফল্ট: সকাল ০৯:০০
                </button>
                <button
                  type="button"
                  onClick={() => setPortalReminderTimes(['08:30', '09:00'])}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  ০৮:৩০ ও ০৯:০০
                </button>
                <button
                  type="button"
                  onClick={() => setPortalReminderTimes(['09:00', '17:00'])}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  ০৯:০০ ও বিকাল ০৫:০০
                </button>
              </div>

              {/* Scheduled Notification Sound ON/OFF + Test */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 rounded-xl bg-sky-50/60 border border-sky-100">
                <div className="flex items-center gap-2 min-w-0">
                  {portalReminderSound ? (
                    <Volume2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-slate-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900">
                      পোর্টাল নোটিফিকেশন সাউন্ড: {portalReminderSound ? 'অন' : 'অফ (সাইলেন্ট)'}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      নির্ধারিত সময়ে নোটিফিকেশনের সাথে রিং সাউন্ড বাজবে কিনা
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      ensureNotificationAudioUnlocked();
                      playReminderChime();
                    }}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-sky-200 bg-white hover:bg-sky-50 text-xs font-semibold text-sky-800 inline-flex items-center gap-1"
                  >
                    <BellRing className="w-3.5 h-3.5" />
                    সাউন্ড টেস্ট
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortalReminderSound((v) => !v)}
                    aria-label="পোর্টাল সাউন্ড অন/অফ"
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                      portalReminderSound ? 'bg-emerald-600 justify-end' : 'bg-slate-300 justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  নোটিফিকেশন শিরোনাম (Title)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={portalReminderTitle}
                  onChange={(e) => setPortalReminderTitle(e.target.value)}
                  placeholder="⏰ সকালের মিল এন্ট্রি রিমাইন্ডার"
                  className="w-full min-h-[40px] px-3.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  নির্ধারিত সময়ের নোটিফিকেশন মেসেজ
                </label>
                <textarea
                  rows={2}
                  maxLength={300}
                  value={portalReminderMessage}
                  onChange={(e) => setPortalReminderMessage(e.target.value)}
                  placeholder="সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 resize-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleSavePortalScheduleOnly}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                >
                  <Save className="w-3.5 h-3.5" />
                  পোর্টাল মেসেজ ও সময় সেভ করুন
                </button>
              </div>
            </div>
          </section>

          {/* Card 2C: Date Entry Guard */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Calendar className="w-5 h-5 text-teal-700" />
                তারিখ এন্ট্রি সুরক্ষা (ভুল তারিখ রোধ)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                ভবিষ্যতের তারিখে ভুল করে মিল এন্ট্রি দেওয়া ঠেকাতে নিয়ম নির্ধারণ করুন
              </p>
            </div>

            <label className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={warnFutureDateEntry}
                onChange={(e) => setWarnFutureDateEntry(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-amber-400 text-teal-700"
              />
              <span className="text-xs sm:text-sm text-slate-800 leading-relaxed">
                <strong className="block text-slate-900">
                  ভবিষ্যতের তারিখে মিল সেভ করার আগে সতর্কতা দেখান
                </strong>
                <span className="text-xs text-slate-600">
                  আগামী কোনো তারিখে মিল দিতে গেলে কনফার্মেশন পপআপ দেখাবে।
                </span>
              </span>
            </label>

            <div>
              <label className="block text-sm font-semibold text-slate-800 mb-1.5">
                বর্ডার পোর্টালে অনুমোদিত তারিখ
              </label>
              <select
                value={borderPortalDateMode}
                onChange={(e) =>
                  setBorderPortalDateMode(
                    e.target.value as 'today_tomorrow' | 'today_only' | 'any'
                  )
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900"
              >
                <option value="today_tomorrow">শুধুমাত্র আজ ও আগামীকাল (প্রস্তাবিত)</option>
                <option value="today_only">শুধুমাত্র আজকের তারিখ</option>
                <option value="any">যেকোনো তারিখ (সীমাহীন)</option>
              </select>
            </div>
          </section>

          {/* Card 2D: Mobile Banking Payment Info (for WhatsApp Due Reminders) */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <CreditCard className="w-5 h-5 text-teal-700" />
                মোবাইল ব্যাংকিং নম্বর (বকেয়া রিমাইন্ডার)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                মাসিক সামারি থেকে WhatsApp বকেয়া রিমাইন্ডার পাঠালে এই নম্বরগুলো স্বয়ংক্রিয়ভাবে যুক্ত হবে
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">bKash</label>
                <input
                  type="text"
                  placeholder="01XXXXXXXXX"
                  value={bkash}
                  onChange={(e) => setBkash(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nagad</label>
                <input
                  type="text"
                  placeholder="01XXXXXXXXX"
                  value={nagad}
                  onChange={(e) => setNagad(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Rocket</label>
                <input
                  type="text"
                  placeholder="01XXXXXXXXX"
                  value={rocket}
                  onChange={(e) => setRocket(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                অতিরিক্ত নোট (ঐচ্ছিক)
              </label>
              <input
                type="text"
                placeholder="যেমন: পার্সোনাল নম্বর, Send Money করবেন"
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </section>

          {/* Card 2E: Rotating Daily Bazaar Duty Roster */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <ShoppingBasket className="w-5 h-5 text-teal-700" />
                  বাজার ডিউটি রোস্টার (আজ কার বাজার)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  নির্ধারিত ক্রম অনুযায়ী প্রতিদিন কার বাজারের পালা তা হোম ও বাজার ট্যাবে দেখাবে
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRosterEnabled((v) => !v)}
                aria-label="বাজার রোস্টার টগল"
                className={`w-12 h-7 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  rosterEnabled ? 'bg-teal-600 justify-end' : 'bg-slate-300 justify-start'
                }`}
              >
                <span className="w-6 h-6 rounded-full bg-white shadow-xs block" />
              </button>
            </div>

            {rosterEnabled && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    রোস্টার শুরুর তারিখ (প্রথম সদস্যের পালা)
                  </label>
                  <input
                    type="date"
                    value={rosterStartDate}
                    onChange={(e) => setRosterStartDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm font-semibold tabular-nums"
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700">
                    রোস্টারের ক্রম (উপর/নিচ করে সাজান)
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                    {effectiveRosterOrder.map((id, idx) => {
                      const mem = members.find((m) => m.id === id);
                      if (!mem) return null;
                      return (
                        <div
                          key={id}
                          className="px-3 py-2 bg-white flex items-center justify-between gap-2 text-xs sm:text-sm"
                        >
                          <span className="font-medium text-slate-900 truncate">
                            <span className="text-slate-400 font-mono-num mr-1.5">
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
                            className="px-2.5 py-1 rounded-lg border border-dashed border-slate-300 bg-slate-50 hover:bg-teal-50 hover:border-teal-400 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                          >
                            <Plus className="w-3 h-3" /> {m.name}
                          </button>
                        ))}
                    </div>
                  )}
                </div>

                {/* Single-date custom override */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="text-xs font-semibold text-slate-700">
                    নির্দিষ্ট তারিখের পালা বদল (ঐচ্ছিক)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <input
                      type="date"
                      value={overrideDate}
                      onChange={(e) => setOverrideDate(e.target.value)}
                      className="sm:col-span-5 min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold tabular-nums"
                    />
                    <select
                      value={overrideMemberId}
                      onChange={(e) => setOverrideMemberId(e.target.value)}
                      className="sm:col-span-5 min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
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
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold"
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
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-teal-200 text-[11px] font-medium text-slate-800"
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
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>

          <button
            type="submit"
            className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-sm transition"
          >
            <Save className="w-4 h-4" />
            সব সেটিংস সেভ করুন
          </button>
          </form>
        </div>

        {/* Right Column: Recurring Expense Heads + Member Management + Month-End Reset + Backup */}
        <div className="lg:col-span-6 space-y-6">
          {/* Card 2B: Recurring Default Monthly Expense Heads Control */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100">
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Receipt className="w-5 h-5 text-teal-700" />
                প্রতি মাসের ডিফল্ট খরচের খাত (নিয়ন্ত্রণ)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                চালু: {toBnDigits(sortedTemplates.filter((t) => t.enabled).length)} টি · মোট:{' '}
                {toBnDigits(sortedTemplates.length)} টি (চালু থাকা খাতগুলো চলতি মাস ও প্রতি নতুন মাসে স্বয়ংক্রিয়ভাবে যুক্ত থাকবে)
              </p>
            </div>

            {/* Add New Default Expense Head Form */}
            <form onSubmit={handleAddTemplateSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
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
                className="sm:col-span-3 min-h-[42px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition"
              >
                <Plus className="w-4 h-4" />
                যুক্ত করুন
              </button>
            </form>

            {/* Templates List */}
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
                      className={`p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                        tpl.enabled ? 'bg-white' : 'bg-slate-50/90'
                      }`}
                    >
                      {isEditing ? (
                        <div className="flex-1 flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={editTplName}
                            onChange={(e) => setEditTplName(e.target.value)}
                            className="flex-1 min-w-[140px] min-h-[36px] px-2.5 rounded-lg border border-teal-400 text-sm"
                          />
                          <select
                            aria-label="বণ্টন ধরন সম্পাদনা"
                            value={editTplMode}
                            onChange={(e) =>
                              setEditTplMode(
                                e.target.value as 'equal' | 'meal_eaters' | 'custom'
                              )
                            }
                            className="min-h-[36px] px-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800"
                          >
                            <option value="meal_eaters">যারা খেয়েছে</option>
                            <option value="equal">সক্রিয় বর্ডার</option>
                            <option value="custom">কাস্টম</option>
                          </select>
                          <button
                            type="button"
                            onClick={() => saveEditTemplate(tpl.id)}
                            className="min-h-[36px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" />
                            সেভ
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTplId(null)}
                            className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-slate-600 text-xs"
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
                              {tpl.enabled ? 'প্রতি মাসে চালু' : 'বন্ধ (শিট থেকে বাদ)'}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleExpenseTemplate(tpl.id)}
                              title={tpl.enabled ? 'বন্ধ করুন' : 'চালু করুন'}
                              aria-label={`${tpl.name} চালু/বন্ধ টগল`}
                              className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center ${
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

          {/* Card 3: Dynamic Border / Member Manager */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="pb-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                  <UserPlus className="w-5 h-5 text-teal-700" />
                  বর্ডার / মেম্বার ম্যানেজমেন্ট
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  সক্রিয়: {toBnDigits(members.filter((m) => m.enabled).length)} জন · মোট:{' '}
                  {toBnDigits(members.length)} জন (ডিজেবল করলে এন্ট্রি শিট থেকে বাদ থাকবে)
                </p>
              </div>
            </div>

            {/* Add New Member Form */}
            <form onSubmit={handleAddMemberSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                required
                placeholder="নতুন মেম্বারের নাম লিখুন..."
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                className="sm:col-span-6 min-h-[42px] px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
              <input
                type="text"
                placeholder="মোবাইল (ঐচ্ছিক)"
                value={newMemberPhone}
                onChange={(e) => setNewMemberPhone(e.target.value)}
                className="sm:col-span-3 min-h-[42px] px-3 rounded-xl border border-slate-300 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
              <button
                type="submit"
                className="sm:col-span-3 min-h-[42px] px-3 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap transition"
              >
                <Plus className="w-4 h-4" />
                যুক্ত করুন
              </button>
            </form>

            {/* Members List */}
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {sortedMembers.map((member) => {
                const isEditing = editingMemberId === member.id;
                const isConfirmDelete = confirmDeleteId === member.id;

                return (
                  <div
                    key={member.id}
                    className={`p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                      member.enabled ? 'bg-white' : 'bg-slate-50/90'
                    }`}
                  >
                    {isEditing ? (
                      <div className="flex-1 flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          className="flex-1 min-w-[150px] min-h-[36px] px-2.5 rounded-lg border border-teal-400 text-sm"
                        />
                        <input
                          type="text"
                          value={editPhone}
                          placeholder="ফোন"
                          onChange={(e) => setEditPhone(e.target.value)}
                          className="w-32 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs font-mono-num"
                        />
                        <button
                          type="button"
                          onClick={() => saveEdit(member.id)}
                          className="min-h-[36px] px-3 rounded-lg bg-teal-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          সেভ
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMemberId(null)}
                          className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-slate-600 text-xs"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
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
                              <span className="text-xs font-semibold text-amber-700 inline-flex items-center gap-0.5">
                                <Crown className="w-3.5 h-3.5" />
                                ম্যানেজার
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">
                            {member.enabled ? 'সক্রিয় বর্ডার' : 'নিষ্ক্রিয় (এন্ট্রি শিট থেকে বাদ)'}
                            {member.phone ? ` · ${member.phone}` : ''}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {/* Enable/Disable Switch */}
                          <button
                            type="button"
                            onClick={() => onToggleMemberEnabled(member.id)}
                            title={member.enabled ? 'নিষ্ক্রিয় করুন' : 'সক্রিয় করুন'}
                            aria-label={`${member.name} সক্রিয়/নিষ্ক্রিয় টগল`}
                            className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center ${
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

          {/* Card 4: Month-End Archive & Reset */}
          <section className="bg-white border border-rose-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                <RefreshCw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  মাস শেষে আর্কাইভ ও নতুন মাসের রিসেট
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  চলতি মাস ({formatBengaliMonth(activeMonth.monthKey)}) এর সকল মিল, বাজার ও জমার হিসাব{' '}
                  <strong>{activeMonth.monthKey}</strong> আর্কাইভে সংরক্ষিত থাকবে এবং নতুন মাসের জন্য পরিষ্কার শিট চালু হবে।
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setNextMonthInput(getNextMonthKey(activeMonth.monthKey));
                setShowResetModal(true);
              }}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm flex items-center justify-center gap-2 transition"
            >
              <RefreshCw className="w-4 h-4" />
              🔄 নতুন মাসের জন্য রিসেট
            </button>
          </section>

          {/* Card 5: JSON Backup, Restore & Account */}
          <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <h4 className="text-sm font-bold text-slate-900">ডাটা ব্যাকআপ ও অ্যাকাউন্ট</h4>
            <p className="text-xs text-slate-500">
              সব ডাটা ক্লাউডে স্বয়ংক্রিয়ভাবে সিঙ্ক ও সংরক্ষিত থাকে। চাইলে নিরাপদ ব্যাকআপ ডাউনলোড বা অন্য ডিভাইসে রিস্টোর করতে পারেন।
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleExportJsonBackup}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                ব্যাকআপ ডাউনলোড (.json)
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 transition"
              >
                <Upload className="w-3.5 h-3.5" />
                ব্যাকআপ রিস্টোর করুন
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportJsonBackup}
                className="hidden"
              />
            </div>

            {onSignOut && (
              <div className="pt-3 mt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-slate-600 truncate">
                  লগইন অ্যাকাউন্ট: <strong className="text-slate-900">{userEmail || '—'}</strong>
                </div>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-semibold text-rose-700 inline-flex items-center gap-1.5 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  সাইন আউট
                </button>
              </div>
            )}
          </section>

          {/* Card 6: Two Separate Installable Apps / APKs (Manager vs Border Portal) */}
          <section className="bg-white border border-teal-200 rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-teal-50 text-teal-700 shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div className="space-y-1 min-w-0">
                <h4 className="text-sm font-bold text-slate-900">
                  দুটো আলাদা মোবাইল অ্যাপ / APK (ম্যানেজার ও বর্ডার পোর্টাল)
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  ম্যানেজার অ্যাপ ও বর্ডার এন্ট্রি পোর্টালের ম্যানিফেস্ট, আইকন ও স্কোপ সম্পূর্ণ আলাদা — তাই পোর্টাল অ্যাপে শুধু এন্ট্রি অপশনই থাকবে এবং আলাদা APK তৈরি করা যাবে।
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-teal-200/80 bg-teal-50/40 p-3.5 space-y-2.5">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-teal-900">১) মেসখাতা — ম্যানেজার অ্যাপ</div>
                  <div className="text-[11px] text-slate-600">
                    সব হিসাব, বাজার, সামারি ও সেটিংসসহ পূর্ণ ম্যানেজমেন্ট অ্যাপ।
                  </div>
                </div>
                <PWAInstallButton showFallbackAlways onToast={onToast} />
              </div>

              <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5 space-y-2.5">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-sky-900">২) বর্ডার এন্ট্রি পোর্টাল অ্যাপ</div>
                  <div className="text-[11px] text-slate-600">
                    বর্ডারদের জন্য আলাদা শর্ট-আইকন ও লকড এন্ট্রি-অনলি অ্যাপ (<span className="font-mono-num">/border/</span>)।
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={borderPortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white px-3.5 py-2 text-xs font-semibold transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    পোর্টাল খুলে ইনস্টল করুন
                  </a>
                  <button
                    type="button"
                    onClick={handleCopyBorderLink}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-300 bg-white hover:bg-sky-50 text-sky-800 px-3 py-2 text-xs font-semibold transition cursor-pointer"
                  >
                    {linkCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    লিংক কপি
                  </button>
                </div>
              </div>
            </div>
          </section>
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
    </div>
  );
};
