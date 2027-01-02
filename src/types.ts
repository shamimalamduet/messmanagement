export interface Member {
  id: string;
  name: string;
  phone?: string;
  photoUrl?: string;
  /** YYYY-MM-DD date when the border joined the mess */
  joinedDate?: string;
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
  category?: 'bazaar' | 'gas';
  description: string;
  amount: number;
  /** Portion paid from the shopper's advance deposit balance */
  advanceAmount?: number;
  /** Portion paid out of shopper's own pocket (credited via linkedDepositId) */
  cashAmount?: number;
  linkedDepositId?: string;
  receiptImage?: string; // Compressed JPEG/WebP data URL (<= 160KB)
  /** Manager approval workflow: 'pending' entries are excluded from final totals until approved. */
  approvalStatus?: 'pending' | 'approved';
  createdAt: string;
}

export interface MealLeave {
  id: string;
  memberId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  reason?: string;
  createdAt: string;
}

export interface BazaarRosterConfig {
  enabled: boolean;
  startDate: string; // YYYY-MM-DD anchor date
  memberOrder: string[]; // Ordered member IDs in rotation
  /** 'all_days' = every day except offDates; 'selected_days' = only scheduledDates */
  scheduleMode?: 'all_days' | 'selected_days';
  /** Explicit YYYY-MM-DD bazaar dates when scheduleMode is 'selected_days' */
  scheduledDates?: string[];
  /** Explicit YYYY-MM-DD dates deleted/marked no-bazaar when scheduleMode is 'all_days' */
  offDates?: string[];
  /** Optional single-date primary shopper overrides: YYYY-MM-DD -> memberId */
  customAssignments?: Record<string, string>;
  /** Optional single-date alternate shopper overrides: YYYY-MM-DD -> memberId */
  alternateAssignments?: Record<string, string>;
}

export interface PaymentInfo {
  bkash?: string;
  nagad?: string;
  rocket?: string;
  note?: string;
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
  /** Manager approval workflow: 'pending' entries are excluded from final totals until approved. */
  approvalStatus?: 'pending' | 'approved';
  createdAt: string;
}

export interface BazaarCatalogItem {
  id: string;
  name: string;
  icon: string;
}

export type BazaarItemPickerMode = 'both' | 'icon' | 'name';

export interface AppSettings {
  messName: string;
  managerEmails: string; // comma-separated
  managerWhatsApp: string;
  managerWhatsAppGroupUrl?: string;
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
  /** Custom title for Manager automatic scheduled notifications */
  reminderTitle?: string;
  /** Custom message for Manager automatic scheduled notifications */
  reminderMessage?: string;
  /** Auto-download PNG report when a scheduled report time triggers */
  autoPngOnScheduledReport?: boolean;
  /** Warn and require confirmation before saving meals on a future date */
  warnFutureDateEntry?: boolean;
  /** Restrict allowed dates in Border Self-Entry portal */
  borderPortalDateMode?: 'today_tomorrow' | 'today_only' | 'any';
  /** Master ON/OFF switch for Border Portal meal entry module (default true) */
  borderPortalEnabled?: boolean;
  /** When true, destructive/manager actions require Google Sign-In with an authorized manager email */
  managerLockEnabled?: boolean;
  /** Optional mobile banking numbers shown in WhatsApp due reminders */
  paymentInfo?: PaymentInfo;
  /** Rotating daily bazaar duty schedule */
  bazaarRoster?: BazaarRosterConfig;
  /** Scheduled notification settings for the Border Entry Portal app */
  portalReminderEnabled?: boolean;
  /** Scheduled 24h HH:mm times when Border Portal fires daily reminder (default ["09:00"]) */
  portalReminderTimes?: string[];
  /** Custom daily reminder title shown on Border Portal at scheduled times */
  portalReminderTitle?: string;
  /** Custom daily reminder message shown on Border Portal at scheduled times */
  portalReminderMessage?: string;
  /** Whether Border Portal scheduled notifications play chime sound (default true) */
  portalReminderSound?: boolean;
  /** Fixed monthly establishment/maintenance fee collected per active border (BDT) */
  establishmentMonthlyFee?: number;
  /** Fixed one-time admission fee collected when a new border joins (BDT) */
  newMemberAdmissionFee?: number;
  /** Customizable daily essentials catalog for the bazaar description picker modal */
  bazaarItemCatalog?: BazaarCatalogItem[];
  /** Display mode inside the bazaar item picker modal ('both' | 'icon' | 'name') */
  bazaarItemPickerMode?: BazaarItemPickerMode;
  /** Whether to show border profile photos beside member names across the app */
  showMemberPhotos?: boolean;
}

export interface PortalPushNotification {
  id: string;
  title: string;
  message: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  playSound: boolean;
  createdAt: string; // ISO string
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
  /** Carry-forward balance from previous month (+ = পাবে/credit, - = দিবে/due) */
  openingBalances?: Record<string, number>;
  /** Member IDs whose monthly balance has been settled (পরিশোধিত) */
  settledMemberIds?: string[];
}

export interface MonthlyArchive extends MonthData {
  archivedAt: string;
  membersSnapshot: Member[];
  backupType?: 'month_close' | 'current_reset' | 'manual_backup';
  fundTransactionsSnapshot?: FundTransaction[];
  houseRentPaymentsSnapshot?: HouseRentPayment[];
}

export type FundTransactionType = 'monthly_fee' | 'admission_fee' | 'deposit' | 'expense';

export interface FundTransaction {
  id: string;
  type: FundTransactionType;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  amount: number;
  memberId?: string;
  memberName: string;
  description: string;
  receiptImage?: string;
  createdAt: string; // ISO string
}

export interface HouseRentPayment {
  id: string;
  date: string; // YYYY-MM-DD (payment date)
  monthKey: string; // YYYY-MM (rent month being paid for)
  memberId: string;
  memberName: string;
  amount: number;
  note?: string;
  createdAt: string; // ISO string
}

export type PushSubscriptionTarget = 'portal' | 'manager';

export interface AppState {
  schemaVersion: number;
  members: Member[];
  expenseTemplates: DefaultExpenseTemplate[];
  activeMonth: MonthData;
  archives: Record<string, MonthlyArchive>;
  settings: AppSettings;
  notifications: ManagerNotification[];
  portalPushes?: PortalPushNotification[];
  mealLeaves: MealLeave[];
  fundTransactions: FundTransaction[];
  houseRentPayments: HouseRentPayment[];
}

export type ActiveTab =
  | 'dashboard'
  | 'entry'
  | 'bazaar'
  | 'summary'
  | 'balances'
  | 'rent'
  | 'fund'
  | 'settings';
