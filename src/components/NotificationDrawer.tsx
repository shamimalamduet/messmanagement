import React, { useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCheck,
  Clock,
  Edit3,
  FileText,
  Mail,
  Save,
  Send,
  Settings,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AppSettings, ManagerNotification, PortalPushNotification } from '../types';
import { formatBengaliDate, formatTime12Bn, toBnDigits } from '../utils/dateAndFormat';
import {
  buildMailtoUrl,
  ensureNotificationAudioUnlocked,
  playReminderChime,
} from '../utils/exports';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: ManagerNotification[];
  portalPushes?: PortalPushNotification[];
  settings: AppSettings;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onOpenReportForDate: (date: string) => void;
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
  onOpenPortalScheduleSettings?: () => void;
}

const QUICK_PUSH_PRESETS = [
  {
    label: 'সকাল ৯টার মিল এন্ট্রি',
    title: '⏰ মিল এন্ট্রি রিমাইন্ডার',
    message: 'সবাই অনুগ্রহ করে দ্রুত পোর্টাল অ্যাপে আজকের মিল এন্ট্রি দিন।',
  },
  {
    label: 'আজকের বাজার হিসাব',
    title: '🛒 বাজার এন্ট্রি রিমাইন্ডার',
    message: 'আজকের বাজারকারী অনুগ্রহ করে বাজার খরচ ও রসিদ পোর্টালে জমা দিন।',
  },
  {
    label: 'মিল অফ / ছুটি জানান',
    title: '🏖️ মিল অফ আপডেট',
    message: 'যাদের মিল বন্ধ থাকবে, তারা পোর্টাল থেকে মিল-অফ সেট করে দিন।',
  },
];

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  open,
  onClose,
  notifications,
  portalPushes = [],
  settings,
  onMarkAllRead,
  onClearAll,
  onOpenReportForDate,
  onSendPortalPush,
  onUpdatePortalPush,
  onDeletePortalPush,
  onOpenPortalScheduleSettings,
}) => {
  const [drawerTab, setDrawerTab] = useState<'alerts' | 'pushes'>('alerts');
  const [composerOpen, setComposerOpen] = useState(false);
  const [pushTitle, setPushTitle] = useState('📢 ম্যানেজার নোটিফিকেশন');
  const [pushMessage, setPushMessage] = useState(
    'সবাই অনুগ্রহ করে পোর্টালে আজকের মিল এন্ট্রি নিশ্চিত করুন।'
  );
  const [pushSound, setPushSound] = useState(true);
  const [sending, setSending] = useState(false);

  const [editingPushId, setEditingPushId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editMessage, setEditMessage] = useState('');
  const [editSound, setEditSound] = useState(true);
  const [editSaving, setEditSaving] = useState(false);

  if (!open) return null;

  const portalTimes =
    settings.portalReminderTimes && settings.portalReminderTimes.length > 0
      ? settings.portalReminderTimes
      : ['09:00'];

  const handleSendSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSendPortalPush || !pushMessage.trim() || sending) return;
    setSending(true);
    try {
      const ok = await onSendPortalPush({
        title: pushTitle.trim() || '📢 ম্যানেজার নোটিফিকেশন',
        message: pushMessage.trim(),
        playSound: pushSound,
      });
      if (ok !== false) {
        setComposerOpen(false);
        setDrawerTab('pushes');
      }
    } finally {
      setSending(false);
    }
  };

  const handleStartEdit = (p: PortalPushNotification) => {
    setEditingPushId(p.id);
    setEditTitle(p.title);
    setEditMessage(p.message);
    setEditSound(p.playSound !== false);
  };

  const handleSaveEdit = async (pushId: string) => {
    if (!onUpdatePortalPush || !editMessage.trim() || editSaving) return;
    setEditSaving(true);
    try {
      const ok = await onUpdatePortalPush(pushId, {
        title: editTitle.trim() || '📢 ম্যানেজার নোটিফিকেশন',
        message: editMessage.trim(),
        playSound: editSound,
      });
      if (ok !== false) {
        setEditingPushId(null);
      }
    } finally {
      setEditSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="ম্যানেজার নোটিফিকেশন"
    >
      <div
        className="bg-white w-full max-w-md h-full flex flex-col border-l border-slate-200 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="p-4 sm:p-5 border-b border-slate-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Bell className="w-5 h-5 text-teal-700 shrink-0" />
            <h3 className="text-base font-bold text-slate-900 truncate">নোটিফিকেশন সেন্টার</h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onSendPortalPush && (
              <button
                type="button"
                onClick={() => setComposerOpen((v) => !v)}
                className={`min-h-[36px] px-2.5 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                  composerOpen
                    ? 'bg-sky-700 text-white'
                    : 'bg-sky-50 border border-sky-200 text-sky-800 hover:bg-sky-100'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>নতুন পুশ</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Instant Portal Push Composer inside Drawer */}
        {onSendPortalPush && composerOpen && (
          <form
            onSubmit={(e) => void handleSendSubmit(e)}
            className="p-4 bg-sky-50/70 border-b border-sky-200 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-sky-950 flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-sky-700" />
                বর্ডার পোর্টালে মেসেজ লিখুন ও পুশ করুন
              </div>
              {onOpenPortalScheduleSettings && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenPortalScheduleSettings();
                    onClose();
                  }}
                  className="text-[11px] font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
                >
                  <Settings className="w-3 h-3" /> সময় ও সাউন্ড
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_PUSH_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setPushTitle(preset.title);
                    setPushMessage(preset.message);
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white border border-sky-200 hover:bg-sky-100 text-[11px] font-semibold text-sky-900 transition"
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <input
              type="text"
              value={pushTitle}
              onChange={(e) => setPushTitle(e.target.value)}
              maxLength={120}
              placeholder="শিরোনাম"
              className="w-full min-h-[38px] px-3 rounded-xl border border-sky-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
            />
            <textarea
              rows={2}
              value={pushMessage}
              onChange={(e) => setPushMessage(e.target.value)}
              maxLength={500}
              required
              placeholder="পোর্টালে যা দেখাতে চান তা লিখুন..."
              className="w-full px-3 py-2 rounded-xl border border-sky-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 resize-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPushSound((v) => !v)}
                  className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                    pushSound
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-slate-100 border-slate-300 text-slate-600'
                  }`}
                >
                  {pushSound ? (
                    <Volume2 className="w-3.5 h-3.5 text-emerald-700" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  <span>{pushSound ? 'সাউন্ড: অন' : 'সাউন্ড: অফ'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    ensureNotificationAudioUnlocked();
                    playReminderChime();
                  }}
                  title="সাউন্ড টেস্ট"
                  className="min-h-[34px] px-2 py-1 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 inline-flex items-center gap-1"
                >
                  <BellRing className="w-3.5 h-3.5 text-sky-700" />
                </button>
              </div>

              <button
                type="submit"
                disabled={sending || !pushMessage.trim()}
                className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <Send className="w-3.5 h-3.5" />
                {sending ? 'পাঠানো হচ্ছে...' : 'এখনই পুশ করুন'}
              </button>
            </div>
          </form>
        )}

        {/* Schedule Status Strip (Manager Auto-Time & Portal Reminder) */}
        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-600">
          <div className="min-w-0 space-y-0.5">
            <div className="inline-flex items-center gap-1.5 truncate max-w-full">
              <BellRing className="w-3.5 h-3.5 text-teal-700 shrink-0" />
              <span className="truncate">
                ম্যানেজার অটো:{' '}
                <strong className="text-slate-900">
                  {settings.reminderEnabled === false
                    ? 'বন্ধ'
                    : (settings.reminderTimes?.length ? settings.reminderTimes : ['09:30', '09:50'])
                        .map((t) => formatTime12Bn(t))
                        .join(', ')}
                </strong>
                {' · '}
                <span
                  className={
                    settings.reminderSound !== false
                      ? 'text-emerald-700 font-semibold'
                      : 'text-slate-500 font-semibold'
                  }
                >
                  {settings.reminderSound !== false ? 'সাউন্ড অন' : 'সাইলেন্ট'}
                </span>
              </span>
            </div>
            <div className="inline-flex items-center gap-1.5 truncate max-w-full">
              <Clock className="w-3.5 h-3.5 text-sky-700 shrink-0" />
              <span className="truncate">
                পোর্টাল রিমাইন্ডার:{' '}
                <strong className="text-slate-900">
                  {settings.portalReminderEnabled === false
                    ? 'বন্ধ'
                    : portalTimes.map((t) => formatTime12Bn(t)).join(', ')}
                </strong>
                {' · '}
                <span
                  className={
                    settings.portalReminderSound !== false
                      ? 'text-emerald-700 font-semibold'
                      : 'text-slate-500 font-semibold'
                  }
                >
                  {settings.portalReminderSound !== false ? 'সাউন্ড অন' : 'সাইলেন্ট'}
                </span>
              </span>
            </div>
          </div>
          {onOpenPortalScheduleSettings && (
            <button
              type="button"
              onClick={() => {
                onOpenPortalScheduleSettings();
                onClose();
              }}
              className="shrink-0 font-semibold text-sky-700 hover:underline"
            >
              এডিট
            </button>
          )}
        </div>

        {/* Drawer Segmented Switch: Manager Alerts vs Portal Pushes */}
        <div className="p-2 bg-slate-50 border-b border-slate-200 grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setDrawerTab('alerts')}
            className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold transition ${
              drawerTab === 'alerts'
                ? 'bg-white text-slate-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            ম্যানেজার অ্যালার্ট ({toBnDigits(notifications.length)})
          </button>
          <button
            type="button"
            onClick={() => setDrawerTab('pushes')}
            className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold transition ${
              drawerTab === 'pushes'
                ? 'bg-white text-sky-900 shadow-xs border border-sky-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            পোর্টাল পুশ ({toBnDigits(portalPushes.length)})
          </button>
        </div>

        {drawerTab === 'alerts' ? (
          <>
            {notifications.length > 0 && (
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="inline-flex items-center gap-1 font-semibold text-teal-700 hover:text-teal-900"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  সব পঠিত চিহ্নিত করুন
                </button>
                <button
                  type="button"
                  onClick={onClearAll}
                  className="inline-flex items-center gap-1 font-medium text-slate-500 hover:text-rose-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  সব মুছুন
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {notifications.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <Bell className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-sm font-medium text-slate-600">কোনো নোটিফিকেশন নেই</p>
                  <p className="text-xs text-slate-400">
                    কেউ মিল আপডেট করলে, লেট এন্ট্রি দিলে বা রিমাইন্ডার অ্যালার্ম বাজলে এখানে দেখতে পাবেন।
                  </p>
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 space-y-2 ${n.read ? 'bg-white' : 'bg-teal-50/40'}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-bold text-slate-900">{n.title}</span>
                      <span className="text-[11px] text-slate-400 whitespace-nowrap shrink-0">
                        {formatTime12Bn(n.time)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{n.message}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {n.relatedDate && (
                        <button
                          type="button"
                          onClick={() => {
                            onOpenReportForDate(n.relatedDate!);
                            onClose();
                          }}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          রিপোর্ট দেখুন
                        </button>
                      )}
                      {n.shouldOfferEmail && (
                        <a
                          href={buildMailtoUrl(
                            settings.managerEmails,
                            `${n.title} (${formatBengaliDate(n.date)})`,
                            `${n.message}\n\n— ${settings.messName}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Mail className="w-3.5 h-3.5" />
                          Gmail-এ পাঠান
                        </a>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {portalPushes.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <Send className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-600">কোনো পুশ পাঠানো হয়নি</p>
                <p className="text-xs text-slate-400">
                  উপরের &ldquo;নতুন পুশ&rdquo; বোতামে চাপ দিয়ে পোর্টাল অ্যাপে সরাসরি মেসেজ পাঠান।
                </p>
              </div>
            ) : (
              portalPushes.map((p) => {
                const isSoundOn = p.playSound !== false;
                if (editingPushId === p.id) {
                  return (
                    <div key={p.id} className="p-4 bg-sky-50/60 space-y-2.5 text-xs">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        maxLength={120}
                        placeholder="শিরোনাম"
                        className="w-full min-h-[36px] px-3 rounded-xl border border-sky-200 bg-white font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30"
                      />
                      <textarea
                        rows={2}
                        value={editMessage}
                        onChange={(e) => setEditMessage(e.target.value)}
                        maxLength={500}
                        placeholder="নোটিফিকেশন মেসেজ..."
                        className="w-full px-3 py-2 rounded-xl border border-sky-200 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-500/30 resize-none"
                      />
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setEditSound((v) => !v)}
                          className={`min-h-[32px] px-2.5 py-1 rounded-lg border font-semibold inline-flex items-center gap-1 ${
                            editSound
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-slate-100 border-slate-300 text-slate-600'
                          }`}
                        >
                          {editSound ? (
                            <Volume2 className="w-3.5 h-3.5" />
                          ) : (
                            <VolumeX className="w-3.5 h-3.5" />
                          )}
                          {editSound ? 'সাউন্ড: অন' : 'সাউন্ড: অফ'}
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
                            disabled={editSaving || !editMessage.trim()}
                            onClick={() => void handleSaveEdit(p.id)}
                            className="min-h-[32px] px-3 py-1 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-60 text-white font-semibold inline-flex items-center gap-1"
                          >
                            <Save className="w-3.5 h-3.5" />
                            {editSaving ? 'সেভ হচ্ছে...' : 'সেভ'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={p.id} className="p-4 space-y-2 bg-white">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900">{p.title}</div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {formatBengaliDate(p.date).split(',')[0]} · {formatTime12Bn(p.time)}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 ${
                          isSoundOn
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {isSoundOn ? (
                          <Volume2 className="w-3 h-3" />
                        ) : (
                          <VolumeX className="w-3 h-3" />
                        )}
                        {isSoundOn ? 'সাউন্ড অন' : 'সাইলেন্ট'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{p.message}</p>
                    <div className="flex items-center justify-end gap-1.5 pt-1">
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
                            className="min-h-[30px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-semibold text-slate-700 inline-flex items-center gap-1"
                          >
                            {isSoundOn ? (
                              <VolumeX className="w-3 h-3" />
                            ) : (
                              <Volume2 className="w-3 h-3 text-emerald-700" />
                            )}
                            {isSoundOn ? 'সাউন্ড অফ' : 'সাউন্ড অন'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleStartEdit(p)}
                            className="min-h-[30px] px-2.5 py-1 rounded-lg border border-sky-200 bg-sky-50 hover:bg-sky-100 text-[11px] font-semibold text-sky-800 inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" />
                            এডিট
                          </button>
                        </>
                      )}
                      {onDeletePortalPush && (
                        <button
                          type="button"
                          onClick={() => onDeletePortalPush(p.id)}
                          aria-label="মুছুন"
                          className="min-h-[30px] px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 inline-flex items-center"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
