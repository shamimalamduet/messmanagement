import { AppState, ExpenseHead, Member, MonthData } from '../types';
import { getDhakaMonthKey } from '../utils/dateAndFormat';

export const STORAGE_KEY = 'daily_meal_management_bn_v1';

export const DEFAULT_MEMBERS: Member[] = [
  { id: 'm1', name: '১. মো. শামিম আলম', enabled: true, isManager: true, order: 1 },
  { id: 'm2', name: '২. জহিরুল ইসলাম ভূঞা', enabled: true, order: 2 },
  { id: 'm3', name: '৩. আশ্রাফুল হোসাইন', enabled: true, order: 3 },
  { id: 'm4', name: '৪. মোহাম্মদ শাহিনুজ্জামান', enabled: true, order: 4 },
  { id: 'm5', name: '৫. ড. দৌলৎ', enabled: true, order: 5 },
  { id: 'm6', name: '৬. কফিল উদ্দিন মাহমুদ', enabled: true, order: 6 },
  { id: 'm7', name: '৭. নুরুল ইসলাম', enabled: true, order: 7 },
  { id: 'm8', name: '৮. জাকির', enabled: true, order: 8 },
  { id: 'm9', name: '৯. নুরুল ইসলাম (আনসার)', enabled: true, order: 9 },
  { id: 'm10', name: '১০. গেস্ট', enabled: true, order: 10 },
];

export function createDefaultExpenseHeads(): ExpenseHead[] {
  return [
    {
      id: 'exp_gas',
      name: 'গ্যাস সিলিন্ডার',
      amount: 0,
      isDefault: true,
      splitMode: 'meal_eaters',
      excludedMemberIds: [],
      includedMemberIds: [],
    },
    {
      id: 'exp_khala',
      name: 'খালাদের বেতন',
      amount: 0,
      isDefault: true,
      splitMode: 'meal_eaters',
      excludedMemberIds: [],
      includedMemberIds: [],
    },
    {
      id: 'exp_electric',
      name: 'ইলেকট্রিক বিল',
      amount: 0,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: ['m10'],
      includedMemberIds: [],
    },
    {
      id: 'exp_internet',
      name: 'ইন্টারনেট বিল',
      amount: 0,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: ['m10'],
      includedMemberIds: [],
    },
    {
      id: 'exp_rent',
      name: 'বাসা ভাড়া',
      amount: 0,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: ['m10'],
      includedMemberIds: [],
    },
  ];
}

export function createEmptyMonthData(monthKey: string): MonthData {
  return {
    monthKey,
    mealsByDate: {},
    updateLogsByDate: {},
    bazaarEntries: [],
    expenseHeads: createDefaultExpenseHeads(),
    deposits: [],
  };
}

export function createInitialState(): AppState {
  const currentMonthKey = getDhakaMonthKey();
  return {
    schemaVersion: 1,
    members: DEFAULT_MEMBERS.map((m) => ({ ...m })),
    activeMonth: createEmptyMonthData(currentMonthKey),
    archives: {},
    settings: {
      messName: 'মেসখাতা',
      managerEmails: '',
      managerWhatsApp: '',
      cutoffTimes: ['08:30', '10:00', '17:00'],
      morningDeadline: '10:00',
      emailOnLateUpdate: true,
      scheduledReportTimes: ['09:30', '10:00', '17:00'],
      reminderEnabled: true,
      reminderTimes: ['09:30', '09:50'],
      reminderSound: true,
      autoPngOnScheduledReport: true,
    },
    notifications: [],
  };
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const fallback = createInitialState();

    return {
      schemaVersion: parsed.schemaVersion ?? 1,
      members:
        Array.isArray(parsed.members) && parsed.members.length > 0
          ? parsed.members.map((m, idx) => ({
              id: m.id || `m_${idx + 1}`,
              name: m.name || `সদস্য ${idx + 1}`,
              phone: m.phone || '',
              enabled: m.enabled !== undefined ? Boolean(m.enabled) : true,
              isManager: Boolean(m.isManager),
              order: m.order ?? idx + 1,
            }))
          : fallback.members,
      activeMonth: (() => {
        const mealsByDate = parsed.activeMonth?.mealsByDate || {};
        const bazaarEntries = Array.isArray(parsed.activeMonth?.bazaarEntries)
          ? parsed.activeMonth.bazaarEntries
          : [];
        const deposits = Array.isArray(parsed.activeMonth?.deposits)
          ? parsed.activeMonth.deposits
          : [];

        let resolvedMonthKey = parsed.activeMonth?.monthKey || fallback.activeMonth.monthKey;

        const entryMonthKeys = [
          ...Object.entries(mealsByDate)
            .filter(([dateStr, dayMap]) => {
              if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !dayMap) return false;
              return Object.values(dayMap).some(
                (e) => e.morning !== null || e.noon !== null || e.night !== null
              );
            })
            .map(([dateStr]) => dateStr.slice(0, 7)),
          ...bazaarEntries
            .filter((b) => /^\d{4}-\d{2}-\d{2}$/.test(b.date))
            .map((b) => b.date.slice(0, 7)),
        ];

        if (entryMonthKeys.length > 0 && !entryMonthKeys.includes(resolvedMonthKey)) {
          entryMonthKeys.sort();
          resolvedMonthKey = entryMonthKeys[entryMonthKeys.length - 1];
        }

        const savedHeads = parsed.activeMonth?.expenseHeads;
        let expenseHeads = createDefaultExpenseHeads();
        if (Array.isArray(savedHeads) && savedHeads.length > 0) {
          const hasGas = savedHeads.some(
            (h) => h.id === 'exp_gas' || h.name.includes('গ্যাস')
          );
          expenseHeads = hasGas ? savedHeads : [createDefaultExpenseHeads()[0], ...savedHeads];
        }

        return {
          monthKey: resolvedMonthKey,
          mealsByDate,
          updateLogsByDate: parsed.activeMonth?.updateLogsByDate || {},
          bazaarEntries,
          expenseHeads,
          deposits,
        };
      })(),
      archives: parsed.archives || {},
      settings: {
        ...fallback.settings,
        ...(parsed.settings || {}),
        messName:
          !parsed.settings?.messName ||
          parsed.settings.messName.trim() === 'দৈনিক মিল ম্যানেজমেন্ট'
            ? 'মেসখাতা'
            : parsed.settings.messName,
        cutoffTimes:
          Array.isArray(parsed.settings?.cutoffTimes) && parsed.settings.cutoffTimes.length > 0
            ? parsed.settings.cutoffTimes
            : fallback.settings.cutoffTimes,
        scheduledReportTimes:
          Array.isArray(parsed.settings?.scheduledReportTimes)
            ? parsed.settings.scheduledReportTimes
            : fallback.settings.scheduledReportTimes,
        reminderTimes:
          Array.isArray(parsed.settings?.reminderTimes)
            ? parsed.settings.reminderTimes
            : fallback.settings.reminderTimes,
      },
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
    };
  } catch {
    return createInitialState();
  }
}

export function saveAppState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Failed to persist state to localStorage:', err);
  }
}
