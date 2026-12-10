import React, { useState } from 'react';
import { Bell, CheckCheck, Clock, FileText, Mail, Send, Settings, Trash2, Volume2, X } from 'lucide-react';
import { AppSettings, ManagerNotification, PortalPushNotification } from '../types';
import { formatBengaliDate, formatTime12Bn } from '../utils/dateAndFormat';
import { buildMailtoUrl } from '../utils/exports';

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
  onOpenPortalScheduleSettings,
}) => {
  const [composerOpen, setComposerOpen] = useState(false);
  const [pushTitle, setPushTitle] = useState('📢 ম্যানেজার নোটিফিকেশন');
  const [pushMessage, setPushMessage] = useState(
    'সবাই অনুগ্রহ করে পোর্টালে আজকের মিল এন্ট্রি নিশ্চিত করুন।'
  );
  const [pushSound, setPushSound] = useState(true);
  const [sending, setSending] = useState(false);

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
      }
    } finally {
      setSending(false);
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
                <span>পোর্টালে পুশ</span>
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
                বর্ডার পোর্টালে সরাসরি নোটিফিকেশন পাঠান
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
                  <Settings className="w-3 h-3" /> সময় সেট করুন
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

            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={pushSound}
                  onChange={(e) => setPushSound(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-sky-700"
                />
                <Volume2 className="w-3.5 h-3.5 text-slate-500" />
                <span>অ্যালার্ট শব্দ</span>
              </label>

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

        {/* Portal Schedule Status Strip */}
        <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-[11px] text-slate-600">
          <span className="inline-flex items-center gap-1.5 truncate">
            <Clock className="w-3.5 h-3.5 text-teal-700 shrink-0" />
            <span>
              পোর্টাল রিমাইন্ডার:{' '}
              <strong className="text-slate-900">
                {settings.portalReminderEnabled === false
                  ? 'বন্ধ'
                  : portalTimes.map((t) => formatTime12Bn(t)).join(', ')}
              </strong>
            </span>
          </span>
          {portalPushes.length > 0 && (
            <span className="shrink-0 font-semibold text-sky-700">
              সর্বশেষ পুশ: {formatTime12Bn(portalPushes[0].time)}
            </span>
          )}
        </div>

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
      </div>
    </div>
  );
};
