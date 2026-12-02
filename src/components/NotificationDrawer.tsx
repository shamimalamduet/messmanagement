import React from 'react';
import { Bell, CheckCheck, FileText, Mail, Trash2, X } from 'lucide-react';
import { AppSettings, ManagerNotification } from '../types';
import { formatBengaliDate, formatTime12Bn } from '../utils/dateAndFormat';
import { buildMailtoUrl } from '../utils/exports';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: ManagerNotification[];
  settings: AppSettings;
  onMarkAllRead: () => void;
  onClearAll: () => void;
  onOpenReportForDate: (date: string) => void;
}

export const NotificationDrawer: React.FC<NotificationDrawerProps> = ({
  open,
  onClose,
  notifications,
  settings,
  onMarkAllRead,
  onClearAll,
  onOpenReportForDate,
}) => {
  if (!open) return null;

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
          <div className="flex items-center gap-2">
            <Bell className="w-5 h-5 text-teal-700" />
            <h3 className="text-base font-bold text-slate-900">ম্যানেজার নোটিফিকেশন</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="বন্ধ করুন"
            className="min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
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
