import { AppState, DefaultExpenseTemplate, ExpenseHead, Member, MonthData } from '../types';
import { getDhakaDateString, getDhakaMonthKey } from '../utils/dateAndFormat';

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

export function createDefaultExpenseTemplates(): DefaultExpenseTemplate[] {
  return [
    {
      id: 'exp_gas',
      name: 'গ্যাস সিলিন্ডার',
      enabled: true,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: [],
      order: 1,
    },
    {
      id: 'exp_khala',
      name: 'খালাদের বেতন',
      enabled: true,
      isDefault: true,
      splitMode: 'meal_eaters',
      excludedMemberIds: [],
      order: 2,
    },
    {
      id: 'exp_electric',
      name: 'ইলেকট্রিক বিল',
      enabled: true,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: ['m10'],
      order: 3,
    },
    {
      id: 'exp_internet',
      name: 'ইন্টারনেট বিল',
      enabled: true,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: ['m10'],
      order: 4,
    },
    {
      id: 'exp_rent',
      name: 'বাসা ভাড়া',
      enabled: true,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: ['m10'],
      order: 5,
    },
    {
      id: 'exp_establishment',
      name: 'সংস্থাপন ফি',
      enabled: true,
      isDefault: true,
      splitMode: 'equal',
      excludedMemberIds: ['m10'],
      order: 6,
    },
  ];
}

export function createExpenseHeadsFromTemplates(
  templates: DefaultExpenseTemplate[],
  members: Member[] = DEFAULT_MEMBERS,
  establishmentMonthlyFee: number = 0,
  previousMonthHeads?: ExpenseHead[]
): ExpenseHead[] {
  const isRentHead = (h: { id: string; name: string }) => {
    const n = h.name.trim();
    return h.id === 'exp_rent' || n.includes('বাসা') || n.includes('ভাড়া') || n.includes('ভাড়া');
  };
  const isEstHead = (h: { id: string; name: string }) =>
    h.id === 'exp_establishment' || h.name.trim().includes('সংস্থাপন');

  return [...templates]
    .filter((t) => t.enabled)
    .sort((a, b) => a.order - b.order)
    .map((t) => {
      const prevHead = previousMonthHeads?.find(
        (ph) =>
          ph.id === t.id ||
          (isRentHead(t) && isRentHead(ph)) ||
          (isEstHead(t) && isEstHead(ph))
      );

      // Carry forward House Rent & Establishment Fund configuration from previous month
      // so starting a new month never wipes out per-member rent/fund targets to 0.
      if (prevHead && (isRentHead(t) || isEstHead(t))) {
        const hasPrevValues =
          (Number(prevHead.amount) || 0) > 0 ||
          Object.keys(prevHead.customMemberAmounts || {}).length > 0;
        if (hasPrevValues) {
          return {
            id: t.id,
            name: t.name,
            amount: Math.max(0, Number(prevHead.amount) || 0),
            isDefault: t.isDefault,
            splitMode: prevHead.splitMode || t.splitMode,
            excludedMemberIds: [...(prevHead.excludedMemberIds || [])],
            includedMemberIds: [...(prevHead.includedMemberIds || [])],
            customMemberAmounts: { ...(prevHead.customMemberAmounts || {}) },
          };
        }
      }

      const excluded = [...(t.excludedMemberIds || [])];
      let initialAmount = 0;
      if (isEstHead(t) && establishmentMonthlyFee > 0 && t.splitMode !== 'custom') {
        const excludedSet = new Set(excluded);
        const eligibleCount = members.filter(
          (m) => m.enabled && !excludedSet.has(m.id)
        ).length;
        initialAmount = Math.round(establishmentMonthlyFee * eligibleCount * 100) / 100;
      }
      return {
        id: t.id,
        name: t.name,
        amount: initialAmount,
        isDefault: t.isDefault,
        splitMode: t.splitMode,
        excludedMemberIds: excluded,
        includedMemberIds: [],
        customMemberAmounts: {},
      };
    });
}

export function createDefaultExpenseHeads(
  members: Member[] = DEFAULT_MEMBERS,
  establishmentMonthlyFee: number = 100
): ExpenseHead[] {
  return createExpenseHeadsFromTemplates(
    createDefaultExpenseTemplates(),
    members,
    establishmentMonthlyFee
  );
}

export function createEmptyMonthData(
  monthKey: string,
  templates?: DefaultExpenseTemplate[],
  openingBalances?: Record<string, number>,
  members: Member[] = DEFAULT_MEMBERS,
  establishmentMonthlyFee: number = 100
): MonthData {
  return {
    monthKey,
    mealsByDate: {},
    updateLogsByDate: {},
    bazaarEntries: [],
    expenseHeads: templates
      ? createExpenseHeadsFromTemplates(templates, members, establishmentMonthlyFee)
      : createDefaultExpenseHeads(members, establishmentMonthlyFee),
    deposits: [],
    openingBalances: openingBalances ? { ...openingBalances } : {},
    settledMemberIds: [],
  };
}

export function createInitialState(): AppState {
  const currentMonthKey = getDhakaMonthKey();
  const todayDhaka = getDhakaDateString();
  const defaultTemplates = createDefaultExpenseTemplates();
  const defaultMembers = DEFAULT_MEMBERS.map((m) => ({ ...m }));
  return {
    schemaVersion: 3,
    members: defaultMembers,
    expenseTemplates: defaultTemplates,
    activeMonth: createEmptyMonthData(currentMonthKey, defaultTemplates, undefined, defaultMembers, 100),
    archives: {},
    settings: {
      messName: 'মেসখাতা',
      managerEmails: '',
      managerWhatsApp: '',
      managerWhatsAppGroupUrl: '',
      cutoffTimes: ['08:30', '10:00', '17:00'],
      morningDeadline: '10:00',
      emailOnLateUpdate: true,
      scheduledReportTimes: ['09:30', '10:00', '17:00'],
      reminderEnabled: true,
      reminderTimes: ['09:30', '09:50'],
      reminderSound: true,
      reminderTitle: '⏰ ম্যানেজার মিল রিমাইন্ডার',
      reminderMessage: 'আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।',
      autoPngOnScheduledReport: true,
      warnFutureDateEntry: true,
      borderPortalDateMode: 'today_tomorrow',
      borderPortalEnabled: true,
      managerLockEnabled: false,
      paymentInfo: {
        bkash: '',
        nagad: '',
        rocket: '',
        note: '',
      },
      bazaarRoster: {
        enabled: true,
        startDate: `${currentMonthKey}-01` || todayDhaka,
        memberOrder: DEFAULT_MEMBERS.filter((m) => m.id !== 'm10').map((m) => m.id),
        customAssignments: {},
      },
      portalReminderEnabled: true,
      portalReminderTimes: ['09:00'],
      portalReminderTitle: '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার',
      portalReminderMessage: 'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।',
      portalReminderSound: true,
      establishmentMonthlyFee: 100,
      newMemberAdmissionFee: 500,
    },
    notifications: [],
    portalPushes: [],
    mealLeaves: [],
    fundTransactions: [],
    houseRentPayments: [],
  };
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const fallback = createInitialState();

    const resolvedMembers: Member[] =
      Array.isArray(parsed.members) && parsed.members.length > 0
        ? parsed.members.map((m, idx) => ({
            id: m.id || `m_${idx + 1}`,
            name: m.name || `সদস্য ${idx + 1}`,
            phone: m.phone || '',
            enabled: m.enabled !== undefined ? Boolean(m.enabled) : true,
            isManager: Boolean(m.isManager),
            order: m.order ?? idx + 1,
          }))
        : fallback.members;

    const resolvedEstFee =
      typeof parsed.settings?.establishmentMonthlyFee === 'number' &&
      !Number.isNaN(parsed.settings.establishmentMonthlyFee)
        ? Math.max(0, parsed.settings.establishmentMonthlyFee)
        : fallback.settings.establishmentMonthlyFee ?? 100;

    const needsEstMigration = (parsed.schemaVersion ?? 1) < 3;

    const baseTemplates: DefaultExpenseTemplate[] =
      Array.isArray(parsed.expenseTemplates) && parsed.expenseTemplates.length > 0
        ? parsed.expenseTemplates.map((t, idx) => ({
            id: t.id || `exp_tpl_${idx + 1}`,
            name: t.name || `খরচের খাত ${idx + 1}`,
            enabled: t.enabled !== undefined ? Boolean(t.enabled) : true,
            isDefault: Boolean(t.isDefault),
            splitMode:
              t.splitMode === 'meal_eaters' || t.splitMode === 'custom'
                ? t.splitMode
                : 'equal',
            excludedMemberIds: Array.isArray(t.excludedMemberIds)
              ? t.excludedMemberIds
              : [],
            order: t.order ?? idx + 1,
          }))
        : fallback.expenseTemplates;

    const hasEstTemplate = baseTemplates.some(
      (t) => t.id === 'exp_establishment' || t.name.includes('সংস্থাপন')
    );
    const estDefaultTpl = createDefaultExpenseTemplates().find(
      (t) => t.id === 'exp_establishment'
    );
    const resolvedTemplates =
      needsEstMigration && !hasEstTemplate && estDefaultTpl
        ? [...baseTemplates, { ...estDefaultTpl, order: baseTemplates.length + 1 }]
        : baseTemplates;

    return {
      schemaVersion: Math.max(3, parsed.schemaVersion ?? 3),
      members: resolvedMembers,
      expenseTemplates: resolvedTemplates,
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
        let expenseHeads = createExpenseHeadsFromTemplates(
          resolvedTemplates,
          resolvedMembers,
          resolvedEstFee
        );
        if (Array.isArray(savedHeads) && savedHeads.length > 0) {
          const hasGas = savedHeads.some(
            (h) => h.id === 'exp_gas' || h.name.includes('গ্যাস')
          );
          expenseHeads = hasGas ? [...savedHeads] : [createDefaultExpenseHeads(resolvedMembers, resolvedEstFee)[0], ...savedHeads];
          const hasEstHead = expenseHeads.some(
            (h) => h.id === 'exp_establishment' || h.name.includes('সংস্থাপন')
          );
          const estTplInUse = resolvedTemplates.find((t) => t.id === 'exp_establishment');
          if (needsEstMigration && !hasEstHead && estTplInUse?.enabled) {
            const [estHead] = createExpenseHeadsFromTemplates(
              [estTplInUse],
              resolvedMembers,
              resolvedEstFee
            );
            if (estHead) {
              expenseHeads.push(estHead);
            }
          }
        }

        return {
          monthKey: resolvedMonthKey,
          mealsByDate,
          updateLogsByDate: parsed.activeMonth?.updateLogsByDate || {},
          bazaarEntries,
          expenseHeads,
          deposits,
          openingBalances: parsed.activeMonth?.openingBalances || {},
          settledMemberIds: Array.isArray(parsed.activeMonth?.settledMemberIds)
            ? parsed.activeMonth.settledMemberIds
            : [],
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
        reminderTitle:
          typeof parsed.settings?.reminderTitle === 'string' &&
          parsed.settings.reminderTitle.trim().length > 0
            ? parsed.settings.reminderTitle
            : fallback.settings.reminderTitle,
        reminderMessage:
          typeof parsed.settings?.reminderMessage === 'string' &&
          parsed.settings.reminderMessage.trim().length > 0
            ? parsed.settings.reminderMessage
            : fallback.settings.reminderMessage,
        warnFutureDateEntry:
          parsed.settings?.warnFutureDateEntry !== undefined
            ? Boolean(parsed.settings.warnFutureDateEntry)
            : true,
        borderPortalDateMode:
          parsed.settings?.borderPortalDateMode === 'today_only' ||
          parsed.settings?.borderPortalDateMode === 'any'
            ? parsed.settings.borderPortalDateMode
            : 'today_tomorrow',
        borderPortalEnabled:
          parsed.settings?.borderPortalEnabled !== undefined
            ? Boolean(parsed.settings.borderPortalEnabled)
            : true,
        managerLockEnabled: Boolean(parsed.settings?.managerLockEnabled),
        paymentInfo: {
          bkash: parsed.settings?.paymentInfo?.bkash || '',
          nagad: parsed.settings?.paymentInfo?.nagad || '',
          rocket: parsed.settings?.paymentInfo?.rocket || '',
          note: parsed.settings?.paymentInfo?.note || '',
        },
        bazaarRoster: parsed.settings?.bazaarRoster || fallback.settings.bazaarRoster,
        portalReminderEnabled:
          parsed.settings?.portalReminderEnabled !== undefined
            ? Boolean(parsed.settings.portalReminderEnabled)
            : true,
        portalReminderTimes:
          Array.isArray(parsed.settings?.portalReminderTimes) &&
          parsed.settings.portalReminderTimes.length > 0
            ? parsed.settings.portalReminderTimes
            : fallback.settings.portalReminderTimes,
        portalReminderMessage:
          typeof parsed.settings?.portalReminderMessage === 'string' &&
          parsed.settings.portalReminderMessage.trim().length > 0
            ? parsed.settings.portalReminderMessage
            : fallback.settings.portalReminderMessage,
        portalReminderTitle:
          typeof parsed.settings?.portalReminderTitle === 'string' &&
          parsed.settings.portalReminderTitle.trim().length > 0
            ? parsed.settings.portalReminderTitle
            : fallback.settings.portalReminderTitle,
        portalReminderSound:
          parsed.settings?.portalReminderSound !== undefined
            ? Boolean(parsed.settings.portalReminderSound)
            : true,
        establishmentMonthlyFee:
          typeof parsed.settings?.establishmentMonthlyFee === 'number' &&
          !Number.isNaN(parsed.settings.establishmentMonthlyFee)
            ? Math.max(0, parsed.settings.establishmentMonthlyFee)
            : fallback.settings.establishmentMonthlyFee,
        newMemberAdmissionFee:
          typeof parsed.settings?.newMemberAdmissionFee === 'number' &&
          !Number.isNaN(parsed.settings.newMemberAdmissionFee)
            ? Math.max(0, parsed.settings.newMemberAdmissionFee)
            : fallback.settings.newMemberAdmissionFee,
      },
      notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
      portalPushes: Array.isArray(parsed.portalPushes) ? parsed.portalPushes : [],
      mealLeaves: Array.isArray(parsed.mealLeaves) ? parsed.mealLeaves : [],
      fundTransactions: Array.isArray(parsed.fundTransactions) ? parsed.fundTransactions : [],
      houseRentPayments: Array.isArray(parsed.houseRentPayments) ? parsed.houseRentPayments : [],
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
