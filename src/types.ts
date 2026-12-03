export interface Member {
  id: string;
  name: string;
  phone?: string;
  enabled: boolean;
  isManager?: boolean;
  order: number;
}

export interface DailyMealEntry {
  memberId: string;
  morning: number | null;
  noon: number | null;
  night: number | null;
  updatedAt: string; // ISO string
  isLate?: boolean;
}

export interface MealChangeItem {
  slot: 'morning' | 'noon' | 'night';
  slotLabel: string;
  from: number | null;
  to: number | null;
}

export interface MealUpdateLog {
  id: string;
  date: string; // YYYY-MM-DD
  memberId: string;
  memberName: string;
  type: 'update' | 'late' | 'late_update';
  changes: MealChangeItem[];
  timestamp: string; // ISO string
  dhakaTime: string; // HH:mm
  emailPrompted?: boolean;
}

export interface BazaarEntry {
  id: string;
  date: string; // YYYY-MM-DD
  memberId: string;
  description: string;
  amount: number;
  linkedDepositId?: string;
  createdAt: string;
}

export interface ExpenseHead {
  id: string;
  name: string;
  amount: number;
  isDefault: boolean;
  /** 'equal' = active borders; 'meal_eaters' = borders who ate meals; 'custom' = manual per-border inputs */
  splitMode?: 'equal' | 'meal_eaters' | 'custom';
  /** Member IDs explicitly excluded from sharing this expense */
  excludedMemberIds: string[];
  /** Member IDs manually toggled ON (especially useful in meal_eaters mode when a member has 0 meals) */
  includedMemberIds?: string[];
  /** Optional custom per-member amount overrides (e.g. different house rent shares) */
  customMemberAmounts?: Record<string, number>;
}

export interface DefaultExpenseTemplate {
  id: string;
  name: string;
  enabled: boolean;
  isDefault: boolean;
  splitMode: 'equal' | 'meal_eaters' | 'custom';
  excludedMemberIds: string[];
  order: number;
}

export interface DepositEntry {
  id: string;
  date: string; // YYYY-MM-DD
  memberId: string;
  amount: number;
  note?: string;
  source?: 'manual' | 'home_entry' | 'bazaar';
  createdAt: string;
}

export interface AppSettings {
  messName: string;
  managerEmails: string; // comma-separated
  managerWhatsApp: string;
  /** Cut-off times in 24h HH:mm format, e.g. ["08:30", "10:00", "17:00"] */
  cutoffTimes: string[];
  /** Primary daily meal submission deadline (default "10:00") */
  morningDeadline: string;
  /** Whether to trigger manager email alert if someone adds/updates after cut-off */
  emailOnLateUpdate: boolean;
  /** Scheduled report/email reminder times e.g. ["09:30", "10:00", "17:00"] */
  scheduledReportTimes: string[];
  /** Automatic in-app + browser alarm reminder settings */
  reminderEnabled: boolean;
  reminderTimes: string[]; // e.g. ["09:30", "09:50"]
  reminderSound: boolean;
  /** Auto-download PNG report when a scheduled report time triggers */
  autoPngOnScheduledReport?: boolean;
}

export interface ManagerNotification {
  id: string;
  title: string;
  message: string;
  date: string;
  time: string;
  type: 'late_entry' | 'meal_update' | 'reminder' | 'bazaar' | 'system';
  read: boolean;
  shouldOfferEmail?: boolean;
  relatedDate?: string;
}

export interface MonthData {
  monthKey: string; // YYYY-MM
  /** date (YYYY-MM-DD) -> memberId -> DailyMealEntry */
  mealsByDate: Record<string, Record<string, DailyMealEntry>>;
  /** date (YYYY-MM-DD) -> MealUpdateLog[] */
  updateLogsByDate: Record<string, MealUpdateLog[]>;
  bazaarEntries: BazaarEntry[];
  expenseHeads: ExpenseHead[];
  deposits: DepositEntry[];
}

export interface MonthlyArchive extends MonthData {
  archivedAt: string;
  membersSnapshot: Member[];
  backupType?: 'month_close' | 'current_reset' | 'manual_backup';
}

export interface AppState {
  schemaVersion: number;
  members: Member[];
  expenseTemplates: DefaultExpenseTemplate[];
  activeMonth: MonthData;
  archives: Record<string, MonthlyArchive>;
  settings: AppSettings;
  notifications: ManagerNotification[];
}

export type ActiveTab = 'entry' | 'bazaar' | 'summary' | 'settings';
