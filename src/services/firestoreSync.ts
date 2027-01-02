import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  Unsubscribe,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  MESS_ID,
  OperationType,
} from '../firebase';
import {
  AppSettings,
  AppState,
  BazaarEntry,
  BazaarRosterConfig,
  DailyMealEntry,
  DefaultExpenseTemplate,
  DepositEntry,
  ExpenseHead,
  FundTransaction,
  FundTransactionType,
  HouseRentPayment,
  ManagerNotification,
  MealLeave,
  MealUpdateLog,
  Member,
  MonthData,
  MonthlyArchive,
  PaymentInfo,
  PortalPushNotification,
  PushSubscriptionTarget,
} from '../types';
import {
  DEFAULT_BAZAAR_CATALOG,
  getEffectiveBazaarPickerMode,
  sanitizeBazaarCatalog,
} from '../utils/bazaarCatalog';
import {
  createDefaultExpenseTemplates,
  createExpenseHeadsFromTemplates,
  createInitialState,
} from '../data/initialState';
import { sanitizeWhatsAppGroupUrl } from '../utils/exports';

// ---------------------------------------------------------------------------
// Schema-Synchronized Payload Sanitizers (matching firebase-blueprint.json)
// ---------------------------------------------------------------------------
function clipStr(val: string | undefined | null, maxLen: number, fallback = ''): string {
  const s = (val ?? '').trim();
  const out = s.length > 0 ? s : fallback;
  return out.slice(0, maxLen);
}

export function safeDocId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 128);
  return cleaned.length > 0 ? cleaned : `id_${Date.now()}`;
}

function clampNum(val: number, min: number, max: number): number {
  if (Number.isNaN(val)) return min;
  return Math.min(max, Math.max(min, Math.round(val * 100) / 100));
}

function sanitizeOptionalMeal(val: number | null | undefined): number | null {
  if (val === null || val === undefined || Number.isNaN(val) || val <= 0) return null;
  return clampNum(val, 0.01, 50);
}

function sanitizeStringList(list: string[] | undefined, maxItems: number): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((s) => String(s).trim().slice(0, 128))
    .filter((s) => s.length > 0)
    .slice(0, maxItems);
}

function tsToIso(ts: unknown): string {
  if (ts instanceof Timestamp) return ts.toDate().toISOString();
  if (typeof ts === 'string' && ts.length > 0) return ts;
  return new Date().toISOString();
}

export const DEFAULT_OWNER_ID = 'mess-workspace-owner';
export const DEFAULT_ACTOR_ID = 'mess-direct-user';

export interface WorkspaceMeta {
  ownerId: string;
  activeMonthKey: string;
  exists: boolean;
}

/**
 * Checks `/messes/main-mess`. If it doesn't exist yet, seeds Firestore
 * with the current local state so no existing data is lost.
 */
export async function ensureMessWorkspaceInitialized(
  localSeedState: AppState
): Promise<WorkspaceMeta> {
  const messPath = `messes/${MESS_ID}`;
  const messRef = doc(db, 'messes', MESS_ID);

  try {
    const snap = await getDoc(messRef);
    if (snap.exists()) {
      const data = snap.data();
      return {
        ownerId: String(data.ownerId || DEFAULT_OWNER_ID),
        activeMonthKey: String(data.activeMonthKey || localSeedState.activeMonth.monthKey),
        exists: true,
      };
    }

    // First-time setup: create workspace and migrate local data to Firestore
    const ownerId = DEFAULT_OWNER_ID;
    const activeMonthKey = /^\d{4}-\d{2}$/.test(localSeedState.activeMonth.monthKey)
      ? localSeedState.activeMonth.monthKey
      : createInitialState().activeMonth.monthKey;

    await setDoc(messRef, {
      messName: clipStr(localSeedState.settings.messName, 80, 'মেসখাতা'),
      activeMonthKey,
      cutoffTimes: sanitizeStringList(localSeedState.settings.cutoffTimes, 5),
      morningDeadline: clipStr(localSeedState.settings.morningDeadline, 10, '10:00'),
      emailOnLateUpdate: Boolean(localSeedState.settings.emailOnLateUpdate),
      scheduledReportTimes: sanitizeStringList(localSeedState.settings.scheduledReportTimes, 6),
      reminderEnabled: Boolean(localSeedState.settings.reminderEnabled),
      reminderTimes: sanitizeStringList(localSeedState.settings.reminderTimes, 6),
      reminderSound: Boolean(localSeedState.settings.reminderSound),
      reminderTitle: clipStr(
        localSeedState.settings.reminderTitle,
        120,
        '⏰ ম্যানেজার মিল রিমাইন্ডার'
      ),
      reminderMessage: clipStr(
        localSeedState.settings.reminderMessage,
        300,
        'আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।'
      ),
      autoPngOnScheduledReport: Boolean(localSeedState.settings.autoPngOnScheduledReport),
      portalReminderEnabled:
        localSeedState.settings.portalReminderEnabled !== undefined
          ? Boolean(localSeedState.settings.portalReminderEnabled)
          : true,
      portalReminderTimes: sanitizeStringList(
        localSeedState.settings.portalReminderTimes || ['09:00'],
        6
      ),
      portalReminderTitle: clipStr(
        localSeedState.settings.portalReminderTitle,
        120,
        '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার'
      ),
      portalReminderMessage: clipStr(
        localSeedState.settings.portalReminderMessage,
        300,
        'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।'
      ),
      portalReminderSound:
        localSeedState.settings.portalReminderSound !== undefined
          ? Boolean(localSeedState.settings.portalReminderSound)
          : true,
      establishmentMonthlyFee: clampNum(
        localSeedState.settings.establishmentMonthlyFee ?? 100,
        0,
        1000000
      ),
      newMemberAdmissionFee: clampNum(
        localSeedState.settings.newMemberAdmissionFee ?? 500,
        0,
        1000000
      ),
      borderPortalEnabled:
        localSeedState.settings.borderPortalEnabled !== undefined
          ? Boolean(localSeedState.settings.borderPortalEnabled)
          : true,
      ownerId,
      updatedAt: serverTimestamp(),
    });

    // Migrate local collections in safe batches
    await migrateStateToCloud(localSeedState, ownerId, DEFAULT_ACTOR_ID);

    return {
      ownerId,
      activeMonthKey,
      exists: true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, messPath);
  }
}

interface BatchWriteOp {
  ref: ReturnType<typeof doc>;
  data: Record<string, unknown>;
}

async function commitBatchedSets(ops: BatchWriteOp[], pathLabel: string): Promise<void> {
  const CHUNK_SIZE = 380;
  try {
    for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
      const batch = writeBatch(db);
      const slice = ops.slice(i, i + CHUNK_SIZE);
      for (const op of slice) {
        batch.set(op.ref, op.data);
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, pathLabel);
  }
}

/** Migrates an entire local AppState (activeMonth + archives + members + templates) to Firestore */
export async function migrateStateToCloud(
  seed: AppState,
  ownerId: string,
  submittedByUid: string
): Promise<void> {
  const ops: BatchWriteOp[] = [];

  // 1. Private manager PII config
  ops.push({
    ref: doc(db, 'messes', MESS_ID, 'private', 'managerConfig'),
    data: {
      messId: MESS_ID,
      ownerId,
      managerEmails: clipStr(seed.settings.managerEmails, 300),
      managerWhatsApp: clipStr(seed.settings.managerWhatsApp, 40),
      managerWhatsAppGroupUrl: sanitizeWhatsAppGroupUrl(seed.settings.managerWhatsAppGroupUrl),
      updatedAt: serverTimestamp(),
    },
  });

  // 2. Members + isolated phone PII
  for (const m of seed.members) {
    const mid = safeDocId(m.id);
    ops.push({
      ref: doc(db, 'messes', MESS_ID, 'members', mid),
      data: {
        messId: MESS_ID,
        ownerId,
        name: clipStr(m.name, 100, 'সদস্য'),
        enabled: Boolean(m.enabled),
        isManager: Boolean(m.isManager),
        order: clampNum(m.order, 0, 1000),
        updatedAt: serverTimestamp(),
      },
    });
    ops.push({
      ref: doc(db, 'messes', MESS_ID, 'memberPrivate', mid),
      data: {
        messId: MESS_ID,
        ownerId,
        phone: clipStr(m.phone, 40),
        updatedAt: serverTimestamp(),
      },
    });
  }

  // 3. Default Recurring Expense Templates
  const templates =
    Array.isArray(seed.expenseTemplates) && seed.expenseTemplates.length > 0
      ? seed.expenseTemplates
      : createDefaultExpenseTemplates();
  templates.forEach((tpl, idx) => {
    const tid = safeDocId(tpl.id);
    ops.push({
      ref: doc(db, 'messes', MESS_ID, 'expenseTemplates', tid),
      data: {
        messId: MESS_ID,
        ownerId,
        name: clipStr(tpl.name, 100, 'খরচের খাত'),
        enabled: Boolean(tpl.enabled),
        isDefault: Boolean(tpl.isDefault),
        splitMode:
          tpl.splitMode === 'meal_eaters' || tpl.splitMode === 'custom'
            ? tpl.splitMode
            : 'equal',
        excludedMemberIds: sanitizeStringList(tpl.excludedMemberIds, 50),
        order: clampNum(tpl.order ?? idx + 1, 0, 500),
        updatedAt: serverTimestamp(),
      },
    });
  });

  // Helper to stage one MonthData into subcollections
  const stageMonth = (monthData: MonthData) => {
    const mk = /^\d{4}-\d{2}$/.test(monthData.monthKey)
      ? monthData.monthKey
      : createInitialState().activeMonth.monthKey;

    for (const [dateStr, dayMap] of Object.entries(monthData.mealsByDate || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      for (const [memberId, entry] of Object.entries(dayMap || {})) {
        const mid = safeDocId(memberId);
        const mealDocId = safeDocId(`${mk}__${dateStr}__${mid}`);
        ops.push({
          ref: doc(db, 'messes', MESS_ID, 'meals', mealDocId),
          data: {
            messId: MESS_ID,
            ownerId,
            monthKey: mk,
            date: dateStr,
            memberId: mid,
            morning: sanitizeOptionalMeal(entry.morning),
            noon: sanitizeOptionalMeal(entry.noon),
            night: sanitizeOptionalMeal(entry.night),
            isLate: Boolean(entry.isLate),
            submittedByUid,
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    for (const baz of monthData.bazaarEntries || []) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(baz.date) || !(baz.amount > 0)) continue;
      const bid = safeDocId(baz.id);
      const bazData: Record<string, unknown> = {
        messId: MESS_ID,
        ownerId,
        monthKey: mk,
        date: baz.date,
        memberId: safeDocId(baz.memberId),
        category: baz.category === 'gas' ? 'gas' : 'bazaar',
        description: clipStr(baz.description, 200, 'বাজার'),
        amount: clampNum(baz.amount, 0.01, 10000000),
        linkedDepositId: clipStr(baz.linkedDepositId, 128),
        submittedByUid,
        createdAt: serverTimestamp(),
      };
      if (typeof baz.advanceAmount === 'number' && !Number.isNaN(baz.advanceAmount)) {
        bazData.advanceAmount = clampNum(baz.advanceAmount, 0, 10000000);
      }
      if (typeof baz.cashAmount === 'number' && !Number.isNaN(baz.cashAmount)) {
        bazData.cashAmount = clampNum(baz.cashAmount, 0, 10000000);
      }
      ops.push({
        ref: doc(db, 'messes', MESS_ID, 'bazaar', bid),
        data: bazData,
      });
    }

    for (const dep of monthData.deposits || []) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dep.date) || !(dep.amount > 0)) continue;
      const did = safeDocId(dep.id);
      const src =
        dep.source === 'bazaar' || dep.source === 'home_entry' ? dep.source : 'manual';
      ops.push({
        ref: doc(db, 'messes', MESS_ID, 'deposits', did),
        data: {
          messId: MESS_ID,
          ownerId,
          monthKey: mk,
          date: dep.date,
          memberId: safeDocId(dep.memberId),
          amount: clampNum(dep.amount, 0.01, 10000000),
          note: clipStr(dep.note, 200),
          source: src,
          submittedByUid,
          createdAt: serverTimestamp(),
        },
      });
    }

    (monthData.expenseHeads || []).forEach((head, idx) => {
      const hid = safeDocId(head.id);
      const docId = safeDocId(`${mk}__${hid}`);
      const cleanCustom: Record<string, number> = {};
      for (const [k, v] of Object.entries(head.customMemberAmounts || {}).slice(0, 50)) {
        if (typeof v === 'number' && !Number.isNaN(v) && v >= 0) {
          cleanCustom[safeDocId(k)] = clampNum(v, 0, 10000000);
        }
      }
      ops.push({
        ref: doc(db, 'messes', MESS_ID, 'expenseHeads', docId),
        data: {
          messId: MESS_ID,
          ownerId,
          monthKey: mk,
          headId: hid,
          name: clipStr(head.name, 100, 'খরচ'),
          amount: clampNum(head.amount || 0, 0, 10000000),
          isDefault: Boolean(head.isDefault),
          splitMode:
            head.splitMode === 'meal_eaters' || head.splitMode === 'custom'
              ? head.splitMode
              : 'equal',
          excludedMemberIds: sanitizeStringList(head.excludedMemberIds, 50),
          includedMemberIds: sanitizeStringList(head.includedMemberIds, 50),
          customMemberAmounts: cleanCustom,
          order: clampNum(idx + 1, 0, 500),
          updatedAt: serverTimestamp(),
        },
      });
    });

    for (const [dateStr, logs] of Object.entries(monthData.updateLogsByDate || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      for (const log of logs || []) {
        if (!Array.isArray(log.changes) || log.changes.length === 0) continue;
        const lid = safeDocId(log.id);
        ops.push({
          ref: doc(db, 'messes', MESS_ID, 'updateLogs', lid),
          data: {
            messId: MESS_ID,
            ownerId,
            monthKey: mk,
            date: dateStr,
            memberId: safeDocId(log.memberId),
            memberName: clipStr(log.memberName, 100, 'সদস্য'),
            type:
              log.type === 'late' || log.type === 'late_update' ? log.type : 'update',
            changes: log.changes.slice(0, 3),
            dhakaTime: clipStr(log.dhakaTime, 10, '10:00'),
            emailPrompted: Boolean(log.emailPrompted),
            submittedByUid,
            createdAt: serverTimestamp(),
          },
        });
      }
    }
  };

  stageMonth(seed.activeMonth);

  for (const [archKey, arch] of Object.entries(seed.archives || {})) {
    if (!/^\d{4}-\d{2}$/.test(archKey)) continue;
    stageMonth(arch);
    ops.push({
      ref: doc(db, 'messes', MESS_ID, 'archives', archKey),
      data: {
        messId: MESS_ID,
        ownerId,
        monthKey: archKey,
        archivedAt: serverTimestamp(),
        archivedByUid: submittedByUid,
      },
    });
  }

  for (const n of (seed.notifications || []).slice(0, 40)) {
    const nid = safeDocId(n.id);
    ops.push({
      ref: doc(db, 'messes', MESS_ID, 'notifications', nid),
      data: {
        messId: MESS_ID,
        ownerId,
        title: clipStr(n.title, 120, 'নোটিফিকেশন'),
        message: clipStr(n.message, 500, 'নতুন আপডেট'),
        date: clipStr(n.date, 20),
        time: clipStr(n.time, 20),
        type:
          n.type === 'meal_update' ||
          n.type === 'late_entry' ||
          n.type === 'reminder' ||
          n.type === 'bazaar'
            ? n.type
            : 'system',
        read: Boolean(n.read),
        shouldOfferEmail: Boolean(n.shouldOfferEmail),
        relatedDate: clipStr(n.relatedDate, 20),
        submittedByUid,
        createdAt: serverTimestamp(),
      },
    });
  }

  await commitBatchedSets(ops, `messes/${MESS_ID}`);
}

// ---------------------------------------------------------------------------
// Real-Time Firestore Subscription -> Assembles Live AppState
// ---------------------------------------------------------------------------
export interface SubscribeMessCallbacks {
  onState: (nextState: AppState, ownerId: string) => void;
  onError: (err: Error) => void;
}

export function subscribeToMessData(
  isManager: boolean,
  ownerId: string,
  callbacks: SubscribeMessCallbacks
): Unsubscribe {
  const fallback = createInitialState();

  let currentOwnerId = ownerId;
  let workspaceSettings: Partial<AppSettings> & { activeMonthKey?: string } = {
    ...fallback.settings,
    activeMonthKey: fallback.activeMonth.monthKey,
  };
  let privateConfig = { managerEmails: '', managerWhatsApp: '', managerWhatsAppGroupUrl: '' };
  let publicMembers: Member[] = [];
  let phoneByMemberId: Record<string, string> = {};
  let expenseTemplates: DefaultExpenseTemplate[] = createDefaultExpenseTemplates();
  let hasLoadedTemplates = false;

  interface MealDocRow {
    monthKey: string;
    date: string;
    memberId: string;
    entry: DailyMealEntry;
  }
  interface BazaarDocRow {
    monthKey: string;
    entry: BazaarEntry;
  }
  interface DepositDocRow {
    monthKey: string;
    entry: DepositEntry;
  }
  interface ExpenseHeadDocRow {
    monthKey: string;
    order: number;
    head: ExpenseHead;
  }
  interface UpdateLogDocRow {
    monthKey: string;
    log: MealUpdateLog;
  }

  let allMeals: MealDocRow[] = [];
  let allBazaar: BazaarDocRow[] = [];
  let allDeposits: DepositDocRow[] = [];
  let allExpenseHeads: ExpenseHeadDocRow[] = [];
  let allUpdateLogs: UpdateLogDocRow[] = [];
  let allNotifications: ManagerNotification[] = [];
  let allPortalPushes: PortalPushNotification[] = [];
  let allMealLeaves: MealLeave[] = [];
  let allFundTransactions: FundTransaction[] = [];
  let allHouseRentPayments: HouseRentPayment[] = [];
  let monthMetaByKey: Record<
    string,
    { openingBalances: Record<string, number>; settledMemberIds: string[] }
  > = {};
  let archiveMetaMap: Record<
    string,
    {
      monthKey: string;
      archivedAt: string;
      backupType?: 'month_close' | 'current_reset' | 'manual_backup';
      snapshot?: MonthlyArchive | null;
    }
  > = {};

  const emitState = () => {
    const activeMonthKey = workspaceSettings.activeMonthKey || fallback.activeMonth.monthKey;

    const mergedMembers: Member[] = [...publicMembers]
      .sort((a, b) => a.order - b.order)
      .map((m) => ({
        ...m,
        phone: phoneByMemberId[m.id] || '',
      }));

    const buildMonthData = (mk: string): MonthData => {
      const mealsByDate: Record<string, Record<string, DailyMealEntry>> = {};
      for (const item of allMeals) {
        if (item.monthKey !== mk) continue;
        if (!mealsByDate[item.date]) mealsByDate[item.date] = {};
        mealsByDate[item.date][item.memberId] = item.entry;
      }

      const updateLogsByDate: Record<string, MealUpdateLog[]> = {};
      for (const item of allUpdateLogs) {
        if (item.monthKey !== mk) continue;
        if (!updateLogsByDate[item.log.date]) updateLogsByDate[item.log.date] = [];
        updateLogsByDate[item.log.date].push(item.log);
      }
      for (const d of Object.keys(updateLogsByDate)) {
        updateLogsByDate[d].sort((a, b) => a.timestamp.localeCompare(b.timestamp));
      }

      const bazaarEntries = allBazaar
        .filter((b) => b.monthKey === mk)
        .map((b) => b.entry)
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

      const deposits = allDeposits
        .filter((d) => d.monthKey === mk)
        .map((d) => d.entry)
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

      const disabledTemplateIds = new Set(
        hasLoadedTemplates
          ? expenseTemplates.filter((t) => !t.enabled).map((t) => t.id)
          : []
      );
      const dedupedHeadsMap = new Map<string, { order: number; head: ExpenseHead }>();
      for (const h of allExpenseHeads) {
        if (h.monthKey !== mk) continue;
        if (mk === activeMonthKey && disabledTemplateIds.has(h.head.id)) continue;
        dedupedHeadsMap.set(h.head.id, { order: h.order, head: h.head });
      }
      const monthHeads = Array.from(dedupedHeadsMap.values())
        .sort((a, b) => a.order - b.order)
        .map((h) => h.head);

      const metaForMonth = monthMetaByKey[mk];
      return {
        monthKey: mk,
        mealsByDate,
        updateLogsByDate,
        bazaarEntries,
        expenseHeads:
          monthHeads.length > 0
            ? monthHeads
            : createExpenseHeadsFromTemplates(
                expenseTemplates,
                mergedMembers,
                workspaceSettings.establishmentMonthlyFee ?? 100
              ),
        deposits,
        openingBalances: metaForMonth?.openingBalances || {},
        settledMemberIds: metaForMonth?.settledMemberIds || [],
      };
    };

    const archives: Record<string, MonthlyArchive> = {};
    for (const [archKey, meta] of Object.entries(archiveMetaMap)) {
      if (meta.snapshot) {
        const snapMk = meta.snapshot.monthKey || meta.monthKey;
        const metaForSnap = monthMetaByKey[snapMk];
        archives[archKey] = {
          ...meta.snapshot,
          monthKey: snapMk,
          archivedAt: meta.archivedAt || meta.snapshot.archivedAt,
          backupType: meta.backupType || meta.snapshot.backupType,
          settledMemberIds: metaForSnap
            ? metaForSnap.settledMemberIds
            : meta.snapshot.settledMemberIds || [],
          membersSnapshot:
            Array.isArray(meta.snapshot.membersSnapshot) &&
            meta.snapshot.membersSnapshot.length > 0
              ? meta.snapshot.membersSnapshot
              : mergedMembers.map((m) => ({ ...m })),
        };
        continue;
      }
      const targetMk = meta.monthKey || archKey;
      if (archKey === activeMonthKey || targetMk === activeMonthKey) continue;
      archives[archKey] = {
        ...buildMonthData(targetMk),
        archivedAt: meta.archivedAt,
        backupType: meta.backupType,
        membersSnapshot: mergedMembers.map((m) => ({ ...m })),
      };
    }

    const nextState: AppState = {
      schemaVersion: 1,
      members: mergedMembers.length > 0 ? mergedMembers : fallback.members,
      expenseTemplates:
        hasLoadedTemplates && expenseTemplates.length > 0
          ? [...expenseTemplates].sort((a, b) => a.order - b.order)
          : createDefaultExpenseTemplates(),
      activeMonth: buildMonthData(activeMonthKey),
      archives,
      settings: {
        ...fallback.settings,
        ...workspaceSettings,
        managerEmails: privateConfig.managerEmails,
        managerWhatsApp: privateConfig.managerWhatsApp,
        managerWhatsAppGroupUrl: privateConfig.managerWhatsAppGroupUrl,
      },
      notifications: allNotifications.slice(0, 60),
      portalPushes: allPortalPushes.slice(0, 30),
      mealLeaves: [...allMealLeaves].sort(
        (a, b) => a.startDate.localeCompare(b.startDate) || a.createdAt.localeCompare(b.createdAt)
      ),
      fundTransactions: [...allFundTransactions].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      ),
      houseRentPayments: [...allHouseRentPayments].sort(
        (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)
      ),
    };

    callbacks.onState(nextState, currentOwnerId);
  };

  const unsubs: Unsubscribe[] = [];
  const onSubErr = (path: string) => (err: unknown) => {
    try {
      handleFirestoreError(err, OperationType.LIST, path);
    } catch (wrapped) {
      callbacks.onError(wrapped as Error);
    }
  };

  // 1. Workspace doc (both Manager & Borders read)
  unsubs.push(
    onSnapshot(
      doc(db, 'messes', MESS_ID),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          currentOwnerId = String(d.ownerId || currentOwnerId);
          const rawPay =
            d.paymentInfo && typeof d.paymentInfo === 'object'
              ? (d.paymentInfo as PaymentInfo)
              : undefined;
          const rawRoster =
            d.bazaarRoster && typeof d.bazaarRoster === 'object'
              ? (d.bazaarRoster as BazaarRosterConfig)
              : undefined;
          workspaceSettings = {
            messName: String(d.messName || 'মেসখাতা'),
            activeMonthKey: String(d.activeMonthKey || fallback.activeMonth.monthKey),
            cutoffTimes: Array.isArray(d.cutoffTimes)
              ? d.cutoffTimes
              : fallback.settings.cutoffTimes,
            morningDeadline: String(d.morningDeadline || '10:00'),
            emailOnLateUpdate: Boolean(d.emailOnLateUpdate),
            scheduledReportTimes: Array.isArray(d.scheduledReportTimes)
              ? d.scheduledReportTimes
              : fallback.settings.scheduledReportTimes,
            reminderEnabled: Boolean(d.reminderEnabled),
            reminderTimes: Array.isArray(d.reminderTimes)
              ? d.reminderTimes
              : fallback.settings.reminderTimes,
            reminderSound: Boolean(d.reminderSound),
            reminderTitle:
              typeof d.reminderTitle === 'string' && d.reminderTitle.trim().length > 0
                ? String(d.reminderTitle)
                : fallback.settings.reminderTitle,
            reminderMessage:
              typeof d.reminderMessage === 'string' && d.reminderMessage.trim().length > 0
                ? String(d.reminderMessage)
                : fallback.settings.reminderMessage,
            autoPngOnScheduledReport: Boolean(d.autoPngOnScheduledReport),
            warnFutureDateEntry:
              d.warnFutureDateEntry !== undefined ? Boolean(d.warnFutureDateEntry) : true,
            borderPortalDateMode:
              d.borderPortalDateMode === 'today_only' || d.borderPortalDateMode === 'any'
                ? d.borderPortalDateMode
                : 'today_tomorrow',
            borderPortalEnabled:
              d.borderPortalEnabled !== undefined ? Boolean(d.borderPortalEnabled) : true,
            managerLockEnabled: Boolean(d.managerLockEnabled),
            paymentInfo: rawPay
              ? {
                  bkash: String(rawPay.bkash || ''),
                  nagad: String(rawPay.nagad || ''),
                  rocket: String(rawPay.rocket || ''),
                  note: String(rawPay.note || ''),
                }
              : fallback.settings.paymentInfo,
            bazaarRoster: rawRoster
              ? {
                  enabled: Boolean(rawRoster.enabled),
                  startDate: String(
                    rawRoster.startDate || fallback.settings.bazaarRoster?.startDate || ''
                  ),
                  memberOrder: Array.isArray(rawRoster.memberOrder)
                    ? rawRoster.memberOrder.map(String)
                    : [],
                  scheduleMode:
                    rawRoster.scheduleMode === 'selected_days' ? 'selected_days' : 'all_days',
                  scheduledDates: Array.isArray(rawRoster.scheduledDates)
                    ? rawRoster.scheduledDates.map(String)
                    : [],
                  offDates: Array.isArray(rawRoster.offDates)
                    ? rawRoster.offDates.map(String)
                    : [],
                  customAssignments:
                    rawRoster.customAssignments && typeof rawRoster.customAssignments === 'object'
                      ? (rawRoster.customAssignments as Record<string, string>)
                      : {},
                  alternateAssignments:
                    rawRoster.alternateAssignments &&
                    typeof rawRoster.alternateAssignments === 'object'
                      ? (rawRoster.alternateAssignments as Record<string, string>)
                      : {},
                }
              : fallback.settings.bazaarRoster,
            portalReminderEnabled:
              d.portalReminderEnabled !== undefined ? Boolean(d.portalReminderEnabled) : true,
            portalReminderTimes:
              Array.isArray(d.portalReminderTimes) && d.portalReminderTimes.length > 0
                ? d.portalReminderTimes.map(String)
                : fallback.settings.portalReminderTimes,
            portalReminderTitle:
              typeof d.portalReminderTitle === 'string' && d.portalReminderTitle.trim().length > 0
                ? String(d.portalReminderTitle)
                : fallback.settings.portalReminderTitle,
            portalReminderMessage:
              typeof d.portalReminderMessage === 'string' &&
              d.portalReminderMessage.trim().length > 0
                ? String(d.portalReminderMessage)
                : fallback.settings.portalReminderMessage,
            portalReminderSound:
              d.portalReminderSound !== undefined ? Boolean(d.portalReminderSound) : true,
            establishmentMonthlyFee:
              typeof d.establishmentMonthlyFee === 'number' &&
              !Number.isNaN(d.establishmentMonthlyFee)
                ? Number(d.establishmentMonthlyFee)
                : fallback.settings.establishmentMonthlyFee,
            newMemberAdmissionFee:
              typeof d.newMemberAdmissionFee === 'number' &&
              !Number.isNaN(d.newMemberAdmissionFee)
                ? Number(d.newMemberAdmissionFee)
                : fallback.settings.newMemberAdmissionFee,
            bazaarItemCatalog: Array.isArray(d.bazaarItemCatalog)
              ? sanitizeBazaarCatalog(d.bazaarItemCatalog)
              : fallback.settings.bazaarItemCatalog || DEFAULT_BAZAAR_CATALOG,
            bazaarItemPickerMode:
              d.bazaarItemPickerMode === 'icon' ||
              d.bazaarItemPickerMode === 'name' ||
              d.bazaarItemPickerMode === 'both'
                ? d.bazaarItemPickerMode
                : fallback.settings.bazaarItemPickerMode || 'both',
            showMemberPhotos:
              d.showMemberPhotos !== undefined ? Boolean(d.showMemberPhotos) : true,
          };
          emitState();
        }
      },
      onSubErr(`messes/${MESS_ID}`)
    )
  );

  // 2. Non-PII Members (both Manager & Borders read)
  unsubs.push(
    onSnapshot(
      query(collection(db, 'messes', MESS_ID, 'members'), where('messId', '==', MESS_ID)),
      (snap) => {
        publicMembers = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            name: String(d.name || 'সদস্য'),
            photoUrl: typeof d.photoUrl === 'string' && d.photoUrl ? d.photoUrl : undefined,
            joinedDate:
              typeof d.joinedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.joinedDate)
                ? d.joinedDate
                : undefined,
            enabled: Boolean(d.enabled),
            isManager: Boolean(d.isManager),
            order: Number(d.order ?? 1),
          };
        });
        emitState();
      },
      onSubErr(`messes/${MESS_ID}/members`)
    )
  );

  // 3. Meals (both Manager & Borders read)
  unsubs.push(
    onSnapshot(
      query(collection(db, 'messes', MESS_ID, 'meals'), where('messId', '==', MESS_ID)),
      (snap) => {
        allMeals = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            monthKey: String(d.monthKey || ''),
            date: String(d.date || ''),
            memberId: String(d.memberId || ''),
            entry: {
              memberId: String(d.memberId || ''),
              morning:
                d.morning === null || d.morning === undefined || Number(d.morning) <= 0
                  ? null
                  : Number(d.morning),
              noon:
                d.noon === null || d.noon === undefined || Number(d.noon) <= 0
                  ? null
                  : Number(d.noon),
              night:
                d.night === null || d.night === undefined || Number(d.night) <= 0
                  ? null
                  : Number(d.night),
              isLate: Boolean(d.isLate),
              updatedAt: tsToIso(d.updatedAt),
            },
          };
        });
        emitState();
      },
      onSubErr(`messes/${MESS_ID}/meals`)
    )
  );

  // 4. Bazaar (both Manager & Borders read)
  unsubs.push(
    onSnapshot(
      query(collection(db, 'messes', MESS_ID, 'bazaar'), where('messId', '==', MESS_ID)),
      (snap) => {
        allBazaar = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            monthKey: String(d.monthKey || ''),
            entry: {
              id: docSnap.id,
              date: String(d.date || ''),
              memberId: String(d.memberId || ''),
              category: d.category === 'gas' ? 'gas' : 'bazaar',
              description: String(d.description || ''),
              amount: Number(d.amount || 0),
              advanceAmount:
                typeof d.advanceAmount === 'number' && !Number.isNaN(d.advanceAmount)
                  ? Number(d.advanceAmount)
                  : undefined,
              cashAmount:
                typeof d.cashAmount === 'number' && !Number.isNaN(d.cashAmount)
                  ? Number(d.cashAmount)
                  : undefined,
              linkedDepositId: d.linkedDepositId ? String(d.linkedDepositId) : undefined,
              receiptImage:
                typeof d.receiptImage === 'string' && d.receiptImage.length > 0
                  ? d.receiptImage
                  : undefined,
              approvalStatus: d.approvalStatus === 'pending' ? 'pending' : 'approved',
              createdAt: tsToIso(d.createdAt),
            },
          };
        });
        emitState();
      },
      onSubErr(`messes/${MESS_ID}/bazaar`)
    )
  );

  // 4B. Update Logs (both Manager & Border Portal daily report)
  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'messes', MESS_ID, 'updateLogs'),
        where('messId', '==', MESS_ID)
      ),
      (snap) => {
        allUpdateLogs = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            monthKey: String(d.monthKey || ''),
            log: {
              id: docSnap.id,
              date: String(d.date || ''),
              memberId: String(d.memberId || ''),
              memberName: String(d.memberName || ''),
              type:
                d.type === 'late' || d.type === 'late_update' ? d.type : 'update',
              changes: Array.isArray(d.changes) ? d.changes : [],
              timestamp: tsToIso(d.createdAt),
              dhakaTime: String(d.dhakaTime || ''),
              emailPrompted: Boolean(d.emailPrompted),
            },
          };
        });
        emitState();
      },
      onSubErr(`messes/${MESS_ID}/updateLogs`)
    )
  );

  // 4C. Manager Config (for manager WhatsApp & email share links in both views)
  unsubs.push(
    onSnapshot(
      doc(db, 'messes', MESS_ID, 'private', 'managerConfig'),
      (snap) => {
        if (snap.exists()) {
          const d = snap.data();
          privateConfig = {
            managerEmails: String(d.managerEmails || ''),
            managerWhatsApp: String(d.managerWhatsApp || ''),
            managerWhatsAppGroupUrl: sanitizeWhatsAppGroupUrl(
              String(d.managerWhatsAppGroupUrl || '')
            ),
          };
          emitState();
        }
      },
      onSubErr(`messes/${MESS_ID}/private/managerConfig`)
    )
  );

  // 4D. Meal Leaves (both Manager & Border Portal read so leave badges appear)
  unsubs.push(
    onSnapshot(
      query(collection(db, 'messes', MESS_ID, 'mealLeaves'), where('messId', '==', MESS_ID)),
      (snap) => {
        allMealLeaves = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            id: docSnap.id,
            memberId: String(d.memberId || ''),
            startDate: String(d.startDate || ''),
            endDate: String(d.endDate || ''),
            reason: d.reason ? String(d.reason) : undefined,
            createdAt: tsToIso(d.createdAt),
          };
        });
        emitState();
      },
      onSubErr(`messes/${MESS_ID}/mealLeaves`)
    )
  );

  // 4E. Deposits (both Manager & Border Portal read so live per-member advance balances work accurately)
  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'messes', MESS_ID, 'deposits'),
        where('messId', '==', MESS_ID)
      ),
      (snap) => {
        allDeposits = snap.docs.map((docSnap) => {
          const d = docSnap.data();
          return {
            monthKey: String(d.monthKey || ''),
            entry: {
              id: docSnap.id,
              date: String(d.date || ''),
              memberId: String(d.memberId || ''),
              amount: Number(d.amount || 0),
              note: d.note ? String(d.note) : undefined,
              source:
                d.source === 'bazaar' || d.source === 'home_entry' ? d.source : 'manual',
              approvalStatus: d.approvalStatus === 'pending' ? 'pending' : 'approved',
              createdAt: tsToIso(d.createdAt),
            },
          };
        });
        emitState();
      },
      onSubErr(`messes/${MESS_ID}/deposits`)
    )
  );

  // 4F. Portal Push Notifications (both Manager & Border Portal read so live pushes arrive instantly)
  unsubs.push(
    onSnapshot(
      query(
        collection(db, 'messes', MESS_ID, 'portalPushes'),
        where('messId', '==', MESS_ID)
      ),
      (snap) => {
        allPortalPushes = snap.docs
          .map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              title: String(d.title || 'ম্যানেজার বার্তা'),
              message: String(d.message || ''),
              date: String(d.date || ''),
              time: String(d.time || ''),
              playSound: Boolean(d.playSound),
              createdAt: tsToIso(d.createdAt),
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        emitState();
      },
      onSubErr(`messes/${MESS_ID}/portalPushes`)
    )
  );

  // Full workspace collections (loaded in Manager panel; skipped in lightweight Border Portal)
  if (isManager) {
    // 6. Member Phones
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', MESS_ID, 'memberPrivate'),
          where('messId', '==', MESS_ID)
        ),
        (snap) => {
          const map: Record<string, string> = {};
          snap.docs.forEach((docSnap) => {
            map[docSnap.id] = String(docSnap.data().phone || '');
          });
          phoneByMemberId = map;
          emitState();
        },
        onSubErr(`messes/${MESS_ID}/memberPrivate`)
      )
    );

    // 8. Expense Heads
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', MESS_ID, 'expenseHeads'),
          where('messId', '==', MESS_ID)
        ),
        (snap) => {
          allExpenseHeads = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              monthKey: String(d.monthKey || ''),
              order: Number(d.order ?? 1),
              head: {
                id: String(d.headId || docSnap.id),
                name: String(d.name || ''),
                amount: Number(d.amount || 0),
                isDefault: Boolean(d.isDefault),
                splitMode:
                  d.splitMode === 'meal_eaters' || d.splitMode === 'custom'
                    ? d.splitMode
                    : 'equal',
                excludedMemberIds: Array.isArray(d.excludedMemberIds)
                  ? d.excludedMemberIds
                  : [],
                includedMemberIds: Array.isArray(d.includedMemberIds)
                  ? d.includedMemberIds
                  : [],
                customMemberAmounts:
                  d.customMemberAmounts && typeof d.customMemberAmounts === 'object'
                    ? (d.customMemberAmounts as Record<string, number>)
                    : {},
              },
            };
          });
          emitState();
        },
        onSubErr(`messes/${MESS_ID}/expenseHeads`)
      )
    );

    // 9. Expense Templates
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', MESS_ID, 'expenseTemplates'),
          where('messId', '==', MESS_ID)
        ),
        (snap) => {
          hasLoadedTemplates = true;
          expenseTemplates = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              name: String(d.name || ''),
              enabled: Boolean(d.enabled),
              isDefault: Boolean(d.isDefault),
              splitMode:
                d.splitMode === 'meal_eaters' || d.splitMode === 'custom'
                  ? d.splitMode
                  : 'equal',
              excludedMemberIds: Array.isArray(d.excludedMemberIds)
                ? d.excludedMemberIds
                : [],
              order: Number(d.order ?? 1),
            };
          });
          emitState();
        },
        onSubErr(`messes/${MESS_ID}/expenseTemplates`)
      )
    );

    // 11. Notifications
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', MESS_ID, 'notifications'),
          where('messId', '==', MESS_ID)
        ),
        (snap) => {
          allNotifications = snap.docs
            .map((docSnap) => {
              const d = docSnap.data();
              return {
                id: docSnap.id,
                title: String(d.title || ''),
                message: String(d.message || ''),
                date: String(d.date || ''),
                time: String(d.time || ''),
                type:
                  d.type === 'meal_update' ||
                  d.type === 'late_entry' ||
                  d.type === 'reminder' ||
                  d.type === 'bazaar'
                    ? (d.type as ManagerNotification['type'])
                    : 'system',
                read: Boolean(d.read),
                shouldOfferEmail: Boolean(d.shouldOfferEmail),
                relatedDate: d.relatedDate ? String(d.relatedDate) : undefined,
                _sortTs: tsToIso(d.createdAt),
              };
            })
            .sort((a, b) => b._sortTs.localeCompare(a._sortTs))
            .map(({ _sortTs: _, ...rest }) => rest);
          emitState();
        },
        onSubErr(`messes/${MESS_ID}/notifications`)
      )
    );

    // 12. Archives
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', MESS_ID, 'archives'),
          where('messId', '==', MESS_ID)
        ),
        (snap) => {
          const map: Record<
            string,
            {
              monthKey: string;
              archivedAt: string;
              backupType?: 'month_close' | 'current_reset' | 'manual_backup';
              snapshot?: MonthlyArchive | null;
            }
          > = {};
          snap.docs.forEach((docSnap) => {
            const d = docSnap.data();
            const mk = String(d.monthKey || docSnap.id.slice(0, 7));
            let parsedSnapshot: MonthlyArchive | null = null;
            if (typeof d.snapshotJson === 'string' && d.snapshotJson.length > 0) {
              try {
                const raw = JSON.parse(d.snapshotJson) as MonthlyArchive;
                if (raw && typeof raw === 'object') {
                  parsedSnapshot = raw;
                }
              } catch {
                parsedSnapshot = null;
              }
            }
            const bType =
              d.backupType === 'current_reset' ||
              d.backupType === 'month_close' ||
              d.backupType === 'manual_backup'
                ? d.backupType
                : undefined;
            map[docSnap.id] = {
              monthKey: mk,
              archivedAt: tsToIso(d.archivedAt),
              backupType: bType,
              snapshot: parsedSnapshot,
            };
          });
          archiveMetaMap = map;
          emitState();
        },
        onSubErr(`messes/${MESS_ID}/archives`)
      )
    );

    // 13. Month Meta (carry-forward opening balances & settled member statuses)
    unsubs.push(
      onSnapshot(
        query(collection(db, 'messes', MESS_ID, 'monthMeta'), where('messId', '==', MESS_ID)),
        (snap) => {
          const map: Record<
            string,
            { openingBalances: Record<string, number>; settledMemberIds: string[] }
          > = {};
          snap.docs.forEach((docSnap) => {
            const d = docSnap.data();
            const mk = String(d.monthKey || docSnap.id);
            const rawOpen =
              d.openingBalances && typeof d.openingBalances === 'object'
                ? (d.openingBalances as Record<string, number>)
                : {};
            const cleanOpen: Record<string, number> = {};
            for (const [k, v] of Object.entries(rawOpen)) {
              const num = Number(v);
              if (!Number.isNaN(num) && Math.abs(num) > 0.001) {
                cleanOpen[k] = num;
              }
            }
            map[mk] = {
              openingBalances: cleanOpen,
              settledMemberIds: Array.isArray(d.settledMemberIds)
                ? d.settledMemberIds.map(String)
                : [],
            };
          });
          monthMetaByKey = map;
          emitState();
        },
        onSubErr(`messes/${MESS_ID}/monthMeta`)
      )
    );

    // 14. Continuous Establishment & Admission Fund Ledger
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', MESS_ID, 'fundTransactions'),
          where('messId', '==', MESS_ID)
        ),
        (snap) => {
          allFundTransactions = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            const rawType = String(d.type || 'deposit');
            const type: FundTransactionType =
              rawType === 'monthly_fee' ||
              rawType === 'admission_fee' ||
              rawType === 'expense'
                ? rawType
                : 'deposit';
            return {
              id: docSnap.id,
              type,
              date: String(d.date || ''),
              monthKey: String(d.monthKey || ''),
              amount: Number(d.amount || 0),
              memberId: d.memberId ? String(d.memberId) : undefined,
              memberName: String(d.memberName || 'মেস সাধারণ'),
              description: String(d.description || ''),
              receiptImage:
                typeof d.receiptImage === 'string' && d.receiptImage.length > 0
                  ? d.receiptImage
                  : undefined,
              createdAt: tsToIso(d.createdAt),
            };
          });
          emitState();
        },
        onSubErr(`messes/${MESS_ID}/fundTransactions`)
      )
    );

    // 15. Member-wise House Rent Payments Ledger
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'messes', MESS_ID, 'houseRentPayments'),
          where('messId', '==', MESS_ID)
        ),
        (snap) => {
          allHouseRentPayments = snap.docs.map((docSnap) => {
            const d = docSnap.data();
            return {
              id: docSnap.id,
              date: String(d.date || ''),
              monthKey: String(d.monthKey || ''),
              memberId: String(d.memberId || ''),
              memberName: String(d.memberName || 'বর্ডার'),
              amount: Number(d.amount || 0),
              note: typeof d.note === 'string' && d.note.length > 0 ? d.note : undefined,
              createdAt: tsToIso(d.createdAt),
            };
          });
          emitState();
        },
        onSubErr(`messes/${MESS_ID}/houseRentPayments`)
      )
    );
  }

  return () => {
    unsubs.forEach((u) => u());
  };
}

// ---------------------------------------------------------------------------
// Cloud Mutation Operations (All Validated Against Blueprint & Rules)
// ---------------------------------------------------------------------------

export async function saveMealAndDepositToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  monthKey: string;
  date: string;
  memberId: string;
  morning: number | null;
  noon: number | null;
  night: number | null;
  isLate: boolean;
  hasMealSubmission: boolean;
  deposit?: {
    id: string;
    amount: number;
    note: string;
    approvalStatus?: 'pending' | 'approved';
  };
  updateLog?: MealUpdateLog;
  notification?: {
    id: string;
    title: string;
    message: string;
    date: string;
    time: string;
    type: ManagerNotification['type'];
    shouldOfferEmail: boolean;
    relatedDate: string;
  };
}): Promise<void> {
  const path = `messes/${MESS_ID}/meals`;
  try {
    const batch = writeBatch(db);
    const mid = safeDocId(params.memberId);

    if (params.hasMealSubmission) {
      const sMorning = sanitizeOptionalMeal(params.morning);
      const sNoon = sanitizeOptionalMeal(params.noon);
      const sNight = sanitizeOptionalMeal(params.night);
      const mealDocId = safeDocId(`${params.monthKey}__${params.date}__${mid}`);
      const mealRef = doc(db, 'messes', MESS_ID, 'meals', mealDocId);
      if (sMorning === null && sNoon === null && sNight === null) {
        batch.delete(mealRef);
      } else {
        batch.set(mealRef, {
          messId: MESS_ID,
          ownerId: params.ownerId,
          monthKey: params.monthKey,
          date: params.date,
          memberId: mid,
          morning: sMorning,
          noon: sNoon,
          night: sNight,
          isLate: Boolean(params.isLate),
          submittedByUid: params.submittedByUid,
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (params.deposit && params.deposit.amount > 0) {
      const depId = safeDocId(params.deposit.id);
      batch.set(doc(db, 'messes', MESS_ID, 'deposits', depId), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        monthKey: params.monthKey,
        date: params.date,
        memberId: mid,
        amount: clampNum(params.deposit.amount, 0.01, 10000000),
        note: clipStr(params.deposit.note, 200),
        source: 'home_entry',
        approvalStatus: params.deposit.approvalStatus === 'pending' ? 'pending' : 'approved',
        submittedByUid: params.submittedByUid,
        createdAt: serverTimestamp(),
      });
    }

    if (params.updateLog && params.updateLog.changes.length > 0) {
      const logId = safeDocId(params.updateLog.id);
      batch.set(doc(db, 'messes', MESS_ID, 'updateLogs', logId), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        monthKey: params.monthKey,
        date: params.date,
        memberId: mid,
        memberName: clipStr(params.updateLog.memberName, 100, 'সদস্য'),
        type: params.updateLog.type,
        changes: params.updateLog.changes.slice(0, 3),
        dhakaTime: clipStr(params.updateLog.dhakaTime, 10, '10:00'),
        emailPrompted: Boolean(params.updateLog.emailPrompted),
        submittedByUid: params.submittedByUid,
        createdAt: serverTimestamp(),
      });
    }

    if (params.notification) {
      const nid = safeDocId(params.notification.id);
      batch.set(doc(db, 'messes', MESS_ID, 'notifications', nid), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        title: clipStr(params.notification.title, 120, 'নোটিফিকেশন'),
        message: clipStr(params.notification.message, 500, 'মিল আপডেট'),
        date: clipStr(params.notification.date, 20),
        time: clipStr(params.notification.time, 20),
        type: params.notification.type,
        read: false,
        shouldOfferEmail: Boolean(params.notification.shouldOfferEmail),
        relatedDate: clipStr(params.notification.relatedDate, 20),
        submittedByUid: params.submittedByUid,
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteMemberMealFromCloud(params: {
  monthKey: string;
  date: string;
  memberId: string;
}): Promise<void> {
  const path = `messes/${MESS_ID}/meals`;
  try {
    const mid = safeDocId(params.memberId);
    const snap = await getDocs(
      query(collection(db, 'messes', MESS_ID, 'meals'), where('messId', '==', MESS_ID))
    );
    const refsToDelete = snap.docs
      .filter((docSnap) => {
        const d = docSnap.data();
        const docDate = typeof d.date === 'string' ? d.date : '';
        const docMemberId = typeof d.memberId === 'string' ? d.memberId : '';
        return (
          (docDate === params.date && docMemberId === mid) ||
          docSnap.id === safeDocId(`${params.monthKey}__${params.date}__${mid}`)
        );
      })
      .map((docSnap) => docSnap.ref);

    if (refsToDelete.length === 0) {
      await deleteDoc(
        doc(db, 'messes', MESS_ID, 'meals', safeDocId(`${params.monthKey}__${params.date}__${mid}`))
      );
      return;
    }

    const batch = writeBatch(db);
    refsToDelete.forEach((r) => batch.delete(r));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteDayMealsFromCloud(params: {
  monthKey: string;
  date: string;
}): Promise<void> {
  const path = `messes/${MESS_ID}/meals`;
  try {
    const [mealsSnap, logsSnap] = await Promise.all([
      getDocs(query(collection(db, 'messes', MESS_ID, 'meals'), where('messId', '==', MESS_ID))),
      getDocs(
        query(collection(db, 'messes', MESS_ID, 'updateLogs'), where('messId', '==', MESS_ID))
      ),
    ]);

    const refsToDelete = [
      ...mealsSnap.docs
        .filter((docSnap) => {
          const d = docSnap.data();
          const docDate = typeof d.date === 'string' ? d.date : '';
          return docDate === params.date || docSnap.id.includes(`__${params.date}__`);
        })
        .map((docSnap) => docSnap.ref),
      ...logsSnap.docs
        .filter((docSnap) => {
          const d = docSnap.data();
          return typeof d.date === 'string' && d.date === params.date;
        })
        .map((docSnap) => docSnap.ref),
    ];

    for (let i = 0; i < refsToDelete.length; i += 400) {
      const batch = writeBatch(db);
      refsToDelete.slice(i, i + 400).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function addBazaarToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  monthKey: string;
  bazaarId: string;
  date: string;
  memberId: string;
  memberName: string;
  category?: 'bazaar' | 'gas';
  description: string;
  amount: number;
  advanceAmount?: number;
  cashAmount?: number;
  linkedDepositId?: string;
  linkedDepositAmount?: number;
  linkedDepositNote?: string;
  receiptImage?: string;
  approvalStatus?: 'pending' | 'approved';
  dhakaTime: string;
}): Promise<void> {
  const path = `messes/${MESS_ID}/bazaar/${params.bazaarId}`;
  try {
    const batch = writeBatch(db);
    const bid = safeDocId(params.bazaarId);
    const mid = safeDocId(params.memberId);
    const category: 'bazaar' | 'gas' = params.category === 'gas' ? 'gas' : 'bazaar';
    const cleanDesc =
      category === 'gas'
        ? clipStr(params.description || 'গ্যাস সিলিন্ডার', 200, 'গ্যাস সিলিন্ডার')
        : clipStr(params.description, 200, 'বাজার');
    const cleanAmt = clampNum(params.amount, 0.01, 10000000);
    const depId = params.linkedDepositId ? safeDocId(params.linkedDepositId) : '';
    const cleanDepAmt = depId
      ? clampNum(params.linkedDepositAmount ?? cleanAmt, 0.01, 10000000)
      : 0;
    const cleanAdvAmt = clampNum(
      params.advanceAmount ?? (depId ? Math.max(0, cleanAmt - cleanDepAmt) : cleanAmt),
      0,
      10000000
    );
    const cleanCashAmt = clampNum(
      params.cashAmount ?? (depId ? cleanDepAmt : 0),
      0,
      10000000
    );

    const approvalStatus: 'pending' | 'approved' =
      params.approvalStatus === 'pending' ? 'pending' : 'approved';
    const bazaarDocPayload: Record<string, unknown> = {
      messId: MESS_ID,
      ownerId: params.ownerId,
      monthKey: params.monthKey,
      date: params.date,
      memberId: mid,
      category,
      description: cleanDesc,
      amount: cleanAmt,
      advanceAmount: cleanAdvAmt,
      cashAmount: cleanCashAmt,
      linkedDepositId: depId,
      approvalStatus,
      submittedByUid: params.submittedByUid,
      createdAt: serverTimestamp(),
    };
    if (params.receiptImage && params.receiptImage.length <= 178000) {
      bazaarDocPayload.receiptImage = params.receiptImage;
    }
    batch.set(doc(db, 'messes', MESS_ID, 'bazaar', bid), bazaarDocPayload);

    if (depId && cleanDepAmt > 0) {
      const defaultNote =
        category === 'gas' ? 'গ্যাস সিলিন্ডার বাবদ' : `বাজার বাবদ (${cleanDesc})`;
      batch.set(doc(db, 'messes', MESS_ID, 'deposits', depId), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        monthKey: params.monthKey,
        date: params.date,
        memberId: mid,
        amount: cleanDepAmt,
        note: clipStr(params.linkedDepositNote || defaultNote, 200),
        source: 'bazaar',
        approvalStatus,
        submittedByUid: params.submittedByUid,
        createdAt: serverTimestamp(),
      });
    }

    const notifId = safeDocId(`notif_baz_${Date.now()}`);
    const pendingSuffix = approvalStatus === 'pending' ? ' (এপ্রুভালের অপেক্ষায়)' : '';
    batch.set(doc(db, 'messes', MESS_ID, 'notifications', notifId), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      title:
        category === 'gas'
          ? `🔥 নতুন গ্যাস সিলিন্ডার এন্ট্রি${pendingSuffix}`
          : `🛒 নতুন বাজার এন্ট্রি${pendingSuffix}`,
      message: clipStr(`${params.memberName} — ${cleanDesc} (৳${cleanAmt})${pendingSuffix}`, 500),
      date: clipStr(params.date, 20),
      time: clipStr(params.dhakaTime, 20),
      type: 'bazaar',
      read: false,
      shouldOfferEmail: false,
      relatedDate: clipStr(params.date, 20),
      submittedByUid: params.submittedByUid,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateBazaarInCloud(params: {
  ownerId: string;
  submittedByUid: string;
  monthKey: string;
  bazaarId: string;
  date: string;
  memberId: string;
  category: 'bazaar' | 'gas';
  description: string;
  amount: number;
  advanceAmount?: number;
  cashAmount?: number;
  prevLinkedDepositId?: string;
  nextLinkedDepositId?: string;
  nextLinkedDepositAmount?: number;
  nextLinkedDepositNote?: string;
  receiptImage?: string; // undefined = remove/empty
  approvalStatus?: 'pending' | 'approved';
}): Promise<void> {
  const bid = safeDocId(params.bazaarId);
  const path = `messes/${MESS_ID}/bazaar/${bid}`;
  try {
    const batch = writeBatch(db);
    const mid = safeDocId(params.memberId);
    const cleanDesc =
      params.category === 'gas'
        ? 'গ্যাস সিলিন্ডার'
        : clipStr(params.description, 200, 'বাজার');
    const cleanAmt = clampNum(params.amount, 0.01, 10000000);
    const nextDepId = params.nextLinkedDepositId ? safeDocId(params.nextLinkedDepositId) : '';
    const prevDepId = params.prevLinkedDepositId ? safeDocId(params.prevLinkedDepositId) : '';
    const cleanDepAmt = nextDepId
      ? clampNum(params.nextLinkedDepositAmount ?? cleanAmt, 0.01, 10000000)
      : 0;
    const cleanAdvAmt = clampNum(
      params.advanceAmount ?? (nextDepId ? Math.max(0, cleanAmt - cleanDepAmt) : cleanAmt),
      0,
      10000000
    );
    const cleanCashAmt = clampNum(
      params.cashAmount ?? (nextDepId ? cleanDepAmt : 0),
      0,
      10000000
    );

    const updatePayload: Record<string, unknown> = {
      date: params.date,
      memberId: mid,
      category: params.category,
      description: cleanDesc,
      amount: cleanAmt,
      advanceAmount: cleanAdvAmt,
      cashAmount: cleanCashAmt,
      linkedDepositId: nextDepId,
      receiptImage:
        params.receiptImage && params.receiptImage.length <= 178000 ? params.receiptImage : '',
      ...(params.approvalStatus ? { approvalStatus: params.approvalStatus } : {}),
      submittedByUid: params.submittedByUid,
    };

    batch.update(doc(db, 'messes', MESS_ID, 'bazaar', bid), updatePayload);

    const defaultNote =
      params.category === 'gas' ? 'গ্যাস সিলিন্ডার বাবদ' : `বাজার বাবদ (${cleanDesc})`;
    const depNote = clipStr(params.nextLinkedDepositNote || defaultNote, 200);

    if (prevDepId && nextDepId && prevDepId === nextDepId) {
      const existingDep = await getDoc(doc(db, 'messes', MESS_ID, 'deposits', prevDepId));
      if (existingDep.exists()) {
        batch.update(doc(db, 'messes', MESS_ID, 'deposits', prevDepId), {
          date: params.date,
          memberId: mid,
          amount: cleanDepAmt,
          note: depNote,
          source: 'bazaar',
          ...(params.approvalStatus ? { approvalStatus: params.approvalStatus } : {}),
          submittedByUid: params.submittedByUid,
        });
      } else {
        batch.set(doc(db, 'messes', MESS_ID, 'deposits', nextDepId), {
          messId: MESS_ID,
          ownerId: params.ownerId,
          monthKey: params.monthKey,
          date: params.date,
          memberId: mid,
          amount: cleanDepAmt,
          note: depNote,
          source: 'bazaar',
          approvalStatus: params.approvalStatus === 'pending' ? 'pending' : 'approved',
          submittedByUid: params.submittedByUid,
          createdAt: serverTimestamp(),
        });
      }
    } else {
      if (prevDepId) {
        batch.delete(doc(db, 'messes', MESS_ID, 'deposits', prevDepId));
      }
      if (nextDepId && cleanDepAmt > 0) {
        batch.set(doc(db, 'messes', MESS_ID, 'deposits', nextDepId), {
          messId: MESS_ID,
          ownerId: params.ownerId,
          monthKey: params.monthKey,
          date: params.date,
          memberId: mid,
          amount: cleanDepAmt,
          note: depNote,
          source: 'bazaar',
          approvalStatus: params.approvalStatus === 'pending' ? 'pending' : 'approved',
          submittedByUid: params.submittedByUid,
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBazaarFromCloud(
  bazaarId: string,
  linkedDepositId?: string
): Promise<void> {
  const path = `messes/${MESS_ID}/bazaar/${bazaarId}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'messes', MESS_ID, 'bazaar', safeDocId(bazaarId)));
    if (linkedDepositId) {
      batch.delete(doc(db, 'messes', MESS_ID, 'deposits', safeDocId(linkedDepositId)));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function approveBazaarInCloud(
  bazaarId: string,
  linkedDepositId?: string
): Promise<void> {
  const bid = safeDocId(bazaarId);
  const path = `messes/${MESS_ID}/bazaar/${bid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'messes', MESS_ID, 'bazaar', bid), {
      approvalStatus: 'approved',
    });
    if (linkedDepositId) {
      const depRef = doc(db, 'messes', MESS_ID, 'deposits', safeDocId(linkedDepositId));
      const depSnap = await getDoc(depRef);
      if (depSnap.exists()) {
        batch.update(depRef, { approvalStatus: 'approved' });
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveDepositInCloud(depositId: string): Promise<void> {
  const did = safeDocId(depositId);
  const path = `messes/${MESS_ID}/deposits/${did}`;
  try {
    await updateDoc(doc(db, 'messes', MESS_ID, 'deposits', did), {
      approvalStatus: 'approved',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addDepositToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  monthKey: string;
  depositId: string;
  date: string;
  memberId: string;
  amount: number;
  note?: string;
  approvalStatus?: 'pending' | 'approved';
}): Promise<void> {
  const did = safeDocId(params.depositId);
  const path = `messes/${MESS_ID}/deposits/${did}`;
  try {
    await setDoc(doc(db, 'messes', MESS_ID, 'deposits', did), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      monthKey: params.monthKey,
      date: params.date,
      memberId: safeDocId(params.memberId),
      amount: clampNum(params.amount, 0.01, 10000000),
      note: clipStr(params.note, 200),
      source: 'manual',
      approvalStatus: params.approvalStatus === 'pending' ? 'pending' : 'approved',
      submittedByUid: params.submittedByUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDepositInCloud(params: {
  submittedByUid: string;
  depositId: string;
  date: string;
  memberId: string;
  amount: number;
  note?: string;
  source?: 'manual' | 'home_entry' | 'bazaar';
  approvalStatus?: 'pending' | 'approved';
}): Promise<void> {
  const did = safeDocId(params.depositId);
  const path = `messes/${MESS_ID}/deposits/${did}`;
  try {
    await updateDoc(doc(db, 'messes', MESS_ID, 'deposits', did), {
      date: params.date,
      memberId: safeDocId(params.memberId),
      amount: clampNum(params.amount, 0.01, 10000000),
      note: clipStr(params.note, 200),
      source:
        params.source === 'bazaar' || params.source === 'home_entry' ? params.source : 'manual',
      ...(params.approvalStatus ? { approvalStatus: params.approvalStatus } : {}),
      submittedByUid: params.submittedByUid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDepositFromCloud(depositId: string): Promise<void> {
  const did = safeDocId(depositId);
  const path = `messes/${MESS_ID}/deposits/${did}`;
  try {
    await deleteDoc(doc(db, 'messes', MESS_ID, 'deposits', did));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertExpenseHeadToCloud(params: {
  ownerId: string;
  monthKey: string;
  head: ExpenseHead;
  order: number;
}): Promise<void> {
  const hid = safeDocId(params.head.id);
  const docId = safeDocId(`${params.monthKey}__${hid}`);
  const path = `messes/${MESS_ID}/expenseHeads/${docId}`;
  try {
    const cleanCustom: Record<string, number> = {};
    for (const [k, v] of Object.entries(params.head.customMemberAmounts || {}).slice(0, 50)) {
      if (typeof v === 'number' && !Number.isNaN(v) && v >= 0) {
        cleanCustom[safeDocId(k)] = clampNum(v, 0, 10000000);
      }
    }
    await setDoc(doc(db, 'messes', MESS_ID, 'expenseHeads', docId), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      monthKey: params.monthKey,
      headId: hid,
      name: clipStr(params.head.name, 100, 'খরচ'),
      amount: clampNum(params.head.amount || 0, 0, 10000000),
      isDefault: Boolean(params.head.isDefault),
      splitMode:
        params.head.splitMode === 'meal_eaters' || params.head.splitMode === 'custom'
          ? params.head.splitMode
          : 'equal',
      excludedMemberIds: sanitizeStringList(params.head.excludedMemberIds, 50),
      includedMemberIds: sanitizeStringList(params.head.includedMemberIds, 50),
      customMemberAmounts: cleanCustom,
      order: clampNum(params.order, 0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteExpenseHeadFromCloud(
  monthKey: string,
  headId: string
): Promise<void> {
  const docId = safeDocId(`${monthKey}__${safeDocId(headId)}`);
  const path = `messes/${MESS_ID}/expenseHeads/${docId}`;
  try {
    await deleteDoc(doc(db, 'messes', MESS_ID, 'expenseHeads', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertExpenseTemplateToCloud(params: {
  ownerId: string;
  template: DefaultExpenseTemplate;
}): Promise<void> {
  const tid = safeDocId(params.template.id);
  const path = `messes/${MESS_ID}/expenseTemplates/${tid}`;
  try {
    await setDoc(doc(db, 'messes', MESS_ID, 'expenseTemplates', tid), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      name: clipStr(params.template.name, 100, 'খরচের খাত'),
      enabled: Boolean(params.template.enabled),
      isDefault: Boolean(params.template.isDefault),
      splitMode:
        params.template.splitMode === 'meal_eaters' || params.template.splitMode === 'custom'
          ? params.template.splitMode
          : 'equal',
      excludedMemberIds: sanitizeStringList(params.template.excludedMemberIds, 50),
      order: clampNum(params.template.order, 0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteExpenseTemplateFromCloud(templateId: string): Promise<void> {
  const tid = safeDocId(templateId);
  const path = `messes/${MESS_ID}/expenseTemplates/${tid}`;
  try {
    await deleteDoc(doc(db, 'messes', MESS_ID, 'expenseTemplates', tid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function buildWorkspaceDocPayload(
  ownerId: string,
  activeMonthKey: string,
  settings: AppSettings
): Record<string, unknown> {
  const cleanPayment: Record<string, string> = {
    bkash: clipStr(settings.paymentInfo?.bkash, 32),
    nagad: clipStr(settings.paymentInfo?.nagad, 32),
    rocket: clipStr(settings.paymentInfo?.rocket, 32),
    note: clipStr(settings.paymentInfo?.note, 140),
  };
  const cleanCustomAssignments: Record<string, string> = {};
  for (const [k, v] of Object.entries(settings.bazaarRoster?.customAssignments || {}).slice(0, 93)) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v) {
      cleanCustomAssignments[k] = safeDocId(v);
    }
  }
  const cleanAlternateAssignments: Record<string, string> = {};
  for (const [k, v] of Object.entries(settings.bazaarRoster?.alternateAssignments || {}).slice(
    0,
    93
  )) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(k) && v) {
      cleanAlternateAssignments[k] = safeDocId(v);
    }
  }
  const cleanScheduledDates = [...new Set(settings.bazaarRoster?.scheduledDates || [])]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 120);
  const cleanOffDates = [...new Set(settings.bazaarRoster?.offDates || [])]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 120);

  const cleanRoster: Record<string, unknown> = {
    enabled: Boolean(settings.bazaarRoster?.enabled ?? true),
    startDate: clipStr(settings.bazaarRoster?.startDate, 10, `${activeMonthKey}-01`),
    memberOrder: sanitizeStringList(settings.bazaarRoster?.memberOrder || [], 50),
    scheduleMode:
      settings.bazaarRoster?.scheduleMode === 'selected_days' ? 'selected_days' : 'all_days',
    scheduledDates: cleanScheduledDates,
    offDates: cleanOffDates,
    customAssignments: cleanCustomAssignments,
    alternateAssignments: cleanAlternateAssignments,
  };
  return {
    messName: clipStr(settings.messName, 80, 'মেসখাতা'),
    activeMonthKey,
    cutoffTimes: sanitizeStringList(settings.cutoffTimes, 5),
    morningDeadline: clipStr(settings.morningDeadline, 10, '10:00'),
    emailOnLateUpdate: Boolean(settings.emailOnLateUpdate),
    scheduledReportTimes: sanitizeStringList(settings.scheduledReportTimes, 6),
    reminderEnabled: Boolean(settings.reminderEnabled),
    reminderTimes: sanitizeStringList(settings.reminderTimes, 6),
    reminderSound: Boolean(settings.reminderSound),
    reminderTitle: clipStr(
      settings.reminderTitle,
      120,
      '⏰ ম্যানেজার মিল রিমাইন্ডার'
    ),
    reminderMessage: clipStr(
      settings.reminderMessage,
      300,
      'আজকের মিল এন্ট্রি ও দৈনিক হিসাব যাচাই করার সময় হয়েছে।'
    ),
    autoPngOnScheduledReport: Boolean(settings.autoPngOnScheduledReport),
    warnFutureDateEntry:
      settings.warnFutureDateEntry !== undefined ? Boolean(settings.warnFutureDateEntry) : true,
    borderPortalDateMode:
      settings.borderPortalDateMode === 'today_only' || settings.borderPortalDateMode === 'any'
        ? settings.borderPortalDateMode
        : 'today_tomorrow',
    borderPortalEnabled:
      settings.borderPortalEnabled !== undefined ? Boolean(settings.borderPortalEnabled) : true,
    managerLockEnabled: Boolean(settings.managerLockEnabled),
    paymentInfo: cleanPayment,
    bazaarRoster: cleanRoster,
    portalReminderEnabled:
      settings.portalReminderEnabled !== undefined ? Boolean(settings.portalReminderEnabled) : true,
    portalReminderTimes: sanitizeStringList(
      settings.portalReminderTimes && settings.portalReminderTimes.length > 0
        ? settings.portalReminderTimes
        : ['09:00'],
      6
    ),
    portalReminderTitle: clipStr(
      settings.portalReminderTitle,
      120,
      '⏰ সকালের মিল এন্ট্রি রিমাইন্ডার'
    ),
    portalReminderMessage: clipStr(
      settings.portalReminderMessage,
      300,
      'সকালের নির্ধারিত সময়ের মধ্যে আজকের মিল এন্ট্রি দিন।'
    ),
    portalReminderSound:
      settings.portalReminderSound !== undefined ? Boolean(settings.portalReminderSound) : true,
    establishmentMonthlyFee: clampNum(settings.establishmentMonthlyFee ?? 100, 0, 1000000),
    newMemberAdmissionFee: clampNum(settings.newMemberAdmissionFee ?? 500, 0, 1000000),
    bazaarItemCatalog: sanitizeBazaarCatalog(
      settings.bazaarItemCatalog && settings.bazaarItemCatalog.length > 0
        ? settings.bazaarItemCatalog
        : DEFAULT_BAZAAR_CATALOG
    ),
    bazaarItemPickerMode: getEffectiveBazaarPickerMode(settings),
    showMemberPhotos:
      settings.showMemberPhotos !== undefined ? Boolean(settings.showMemberPhotos) : true,
    ownerId,
    updatedAt: serverTimestamp(),
  };
}

export async function saveWorkspaceSettingsToCloud(params: {
  ownerId: string;
  activeMonthKey: string;
  settings: AppSettings;
}): Promise<void> {
  const path = `messes/${MESS_ID}`;
  try {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'messes', MESS_ID),
      buildWorkspaceDocPayload(params.ownerId, params.activeMonthKey, params.settings)
    );
    batch.set(doc(db, 'messes', MESS_ID, 'private', 'managerConfig'), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      managerEmails: clipStr(params.settings.managerEmails, 300),
      managerWhatsApp: clipStr(params.settings.managerWhatsApp, 40),
      managerWhatsAppGroupUrl: sanitizeWhatsAppGroupUrl(params.settings.managerWhatsAppGroupUrl),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveMonthMetaToCloud(params: {
  ownerId: string;
  monthKey: string;
  openingBalances: Record<string, number>;
  settledMemberIds: string[];
}): Promise<void> {
  const path = `messes/${MESS_ID}/monthMeta/${params.monthKey}`;
  try {
    const cleanOpen: Record<string, number> = {};
    for (const [k, v] of Object.entries(params.openingBalances || {}).slice(0, 50)) {
      const num = Math.round(Number(v) * 100) / 100;
      if (!Number.isNaN(num) && Math.abs(num) > 0.001) {
        cleanOpen[safeDocId(k)] = Math.max(-10000000, Math.min(10000000, num));
      }
    }
    await setDoc(doc(db, 'messes', MESS_ID, 'monthMeta', params.monthKey), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      monthKey: params.monthKey,
      openingBalances: cleanOpen,
      settledMemberIds: sanitizeStringList(params.settledMemberIds || [], 50),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addMealLeaveToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  leave: MealLeave;
}): Promise<void> {
  const lid = safeDocId(params.leave.id);
  const path = `messes/${MESS_ID}/mealLeaves/${lid}`;
  try {
    await setDoc(doc(db, 'messes', MESS_ID, 'mealLeaves', lid), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      memberId: safeDocId(params.leave.memberId),
      startDate: params.leave.startDate,
      endDate: params.leave.endDate,
      reason: clipStr(params.leave.reason, 120),
      submittedByUid: params.submittedByUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteMealLeaveFromCloud(leaveId: string): Promise<void> {
  const lid = safeDocId(leaveId);
  const path = `messes/${MESS_ID}/mealLeaves/${lid}`;
  try {
    await deleteDoc(doc(db, 'messes', MESS_ID, 'mealLeaves', lid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function copyMealsBatchToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  monthKey: string;
  targetDate: string;
  entries: Array<{
    memberId: string;
    morning: number | null;
    noon: number | null;
    night: number | null;
    isLate: boolean;
  }>;
}): Promise<void> {
  const path = `messes/${MESS_ID}/meals`;
  try {
    const batch = writeBatch(db);
    for (const e of params.entries.slice(0, 60)) {
      const mVal = e.morning !== null && e.morning > 0 ? clampNum(e.morning, 0, 50) : null;
      const nVal = e.noon !== null && e.noon > 0 ? clampNum(e.noon, 0, 50) : null;
      const niVal = e.night !== null && e.night > 0 ? clampNum(e.night, 0, 50) : null;
      if (mVal === null && nVal === null && niVal === null) continue;
      const mid = safeDocId(e.memberId);
      const docId = safeDocId(`${params.monthKey}__${params.targetDate}__${mid}`);
      batch.set(doc(db, 'messes', MESS_ID, 'meals', docId), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        monthKey: params.monthKey,
        date: params.targetDate,
        memberId: mid,
        morning: mVal,
        noon: nVal,
        night: niVal,
        isLate: Boolean(e.isLate),
        submittedByUid: params.submittedByUid,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertMemberToCloud(params: {
  ownerId: string;
  member: Member;
}): Promise<void> {
  const mid = safeDocId(params.member.id);
  const path = `messes/${MESS_ID}/members/${mid}`;
  try {
    const cleanPhoto =
      typeof params.member.photoUrl === 'string' &&
      params.member.photoUrl.length <= 60000 &&
      /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(params.member.photoUrl)
        ? params.member.photoUrl
        : '';
    const cleanJoinedDate =
      typeof params.member.joinedDate === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test(params.member.joinedDate)
        ? params.member.joinedDate
        : '';
    const batch = writeBatch(db);
    batch.set(doc(db, 'messes', MESS_ID, 'members', mid), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      name: clipStr(params.member.name, 100, 'সদস্য'),
      photoUrl: cleanPhoto,
      joinedDate: cleanJoinedDate,
      enabled: Boolean(params.member.enabled),
      isManager: Boolean(params.member.isManager),
      order: clampNum(params.member.order, 0, 1000),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'messes', MESS_ID, 'memberPrivate', mid), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      phone: clipStr(params.member.phone, 40),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function setManagerMemberInCloud(params: {
  ownerId: string;
  members: Member[];
  managerId: string;
}): Promise<void> {
  const path = `messes/${MESS_ID}/members`;
  try {
    const batch = writeBatch(db);
    for (const m of params.members) {
      const mid = safeDocId(m.id);
      const cleanPhoto =
        typeof m.photoUrl === 'string' &&
        m.photoUrl.length <= 60000 &&
        /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(m.photoUrl)
          ? m.photoUrl
          : '';
      const cleanJoinedDate =
        typeof m.joinedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.joinedDate)
          ? m.joinedDate
          : '';
      batch.set(doc(db, 'messes', MESS_ID, 'members', mid), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        name: clipStr(m.name, 100, 'সদস্য'),
        photoUrl: cleanPhoto,
        joinedDate: cleanJoinedDate,
        enabled: Boolean(m.enabled),
        isManager: m.id === params.managerId,
        order: clampNum(m.order, 0, 1000),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMemberFromCloud(memberId: string): Promise<void> {
  const mid = safeDocId(memberId);
  const path = `messes/${MESS_ID}/members/${mid}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'messes', MESS_ID, 'members', mid));
    batch.delete(doc(db, 'messes', MESS_ID, 'memberPrivate', mid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushNotificationToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  notification: ManagerNotification;
}): Promise<void> {
  const nid = safeDocId(params.notification.id);
  const path = `messes/${MESS_ID}/notifications/${nid}`;
  try {
    await setDoc(doc(db, 'messes', MESS_ID, 'notifications', nid), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      title: clipStr(params.notification.title, 120, 'নোটিফিকেশন'),
      message: clipStr(params.notification.message, 500, 'আপডেট'),
      date: clipStr(params.notification.date, 20),
      time: clipStr(params.notification.time, 20),
      type: params.notification.type,
      read: Boolean(params.notification.read),
      shouldOfferEmail: Boolean(params.notification.shouldOfferEmail),
      relatedDate: clipStr(params.notification.relatedDate, 20),
      submittedByUid: params.submittedByUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function markAllNotificationsReadInCloud(ids: string[]): Promise<void> {
  const path = `messes/${MESS_ID}/notifications`;
  try {
    const batch = writeBatch(db);
    for (const id of ids.slice(0, 100)) {
      batch.update(doc(db, 'messes', MESS_ID, 'notifications', safeDocId(id)), {
        read: true,
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function clearAllNotificationsInCloud(ids: string[]): Promise<void> {
  const path = `messes/${MESS_ID}/notifications`;
  try {
    const batch = writeBatch(db);
    for (const id of ids.slice(0, 200)) {
      batch.delete(doc(db, 'messes', MESS_ID, 'notifications', safeDocId(id)));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function sendPortalPushToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  push: PortalPushNotification;
}): Promise<void> {
  const pid = safeDocId(params.push.id);
  const path = `messes/${MESS_ID}/portalPushes/${pid}`;
  try {
    await setDoc(doc(db, 'messes', MESS_ID, 'portalPushes', pid), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      title: clipStr(params.push.title, 120, 'ম্যানেজার নোটিফিকেশন'),
      message: clipStr(params.push.message, 500, 'দয়া করে আজকের মিল এন্ট্রি দিন।'),
      date: clipStr(params.push.date, 10),
      time: clipStr(params.push.time, 20),
      playSound: Boolean(params.push.playSound),
      submittedByUid: params.submittedByUid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePortalPushInCloud(params: {
  pushId: string;
  title: string;
  message: string;
  playSound: boolean;
  date: string;
  time: string;
}): Promise<void> {
  const pid = safeDocId(params.pushId);
  const path = `messes/${MESS_ID}/portalPushes/${pid}`;
  try {
    await updateDoc(doc(db, 'messes', MESS_ID, 'portalPushes', pid), {
      title: clipStr(params.title, 120, '📢 ম্যানেজার নোটিফিকেশন'),
      message: clipStr(params.message, 500, 'দয়া করে আজকের মিল এন্ট্রি দিন।'),
      playSound: Boolean(params.playSound),
      date: clipStr(params.date, 10),
      time: clipStr(params.time, 20),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePortalPushFromCloud(pushId: string): Promise<void> {
  const pid = safeDocId(pushId);
  const path = `messes/${MESS_ID}/portalPushes/${pid}`;
  try {
    await deleteDoc(doc(db, 'messes', MESS_ID, 'portalPushes', pid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

const MAX_ARCHIVE_SNAPSHOT_BYTES = 850000;
const utf8Encoder = new TextEncoder();

function fitsArchiveSnapshotLimit(json: string): boolean {
  return json.length <= MAX_ARCHIVE_SNAPSHOT_BYTES && utf8Encoder.encode(json).length <= MAX_ARCHIVE_SNAPSHOT_BYTES;
}

/**
 * Serializes a MonthlyArchive snapshot within Firestore's 1 MiB document / 900KB rule limit
 * without silently dropping accounting records. Progressively strips heavy base64 media first,
 * then scopes fund/rent snapshots to the archive's monthKey if needed.
 */
function serializeArchiveSnapshotSafely(snapshot: MonthlyArchive): {
  snapshotJson: string | null;
  strippedMedia: boolean;
} {
  const fullJson = JSON.stringify(snapshot);
  if (fitsArchiveSnapshotLimit(fullJson)) {
    return { snapshotJson: fullJson, strippedMedia: false };
  }

  // Stage 1: Strip member profile photos (often large base64 strings)
  const noMemberPhotos: MonthlyArchive = {
    ...snapshot,
    membersSnapshot: (snapshot.membersSnapshot || []).map((m) =>
      m.photoUrl ? { ...m, photoUrl: undefined } : m
    ),
  };
  const stage1Json = JSON.stringify(noMemberPhotos);
  if (fitsArchiveSnapshotLimit(stage1Json)) {
    return { snapshotJson: stage1Json, strippedMedia: true };
  }

  // Stage 2: Also strip receipt base64 images from bazaar & fund transactions
  const noMedia: MonthlyArchive = {
    ...noMemberPhotos,
    bazaarEntries: (snapshot.bazaarEntries || []).map((b) =>
      b.receiptImage ? { ...b, receiptImage: undefined } : b
    ),
    fundTransactionsSnapshot: snapshot.fundTransactionsSnapshot
      ? snapshot.fundTransactionsSnapshot.map((t) =>
          t.receiptImage ? { ...t, receiptImage: undefined } : t
        )
      : undefined,
  };
  const stage2Json = JSON.stringify(noMedia);
  if (fitsArchiveSnapshotLimit(stage2Json)) {
    return { snapshotJson: stage2Json, strippedMedia: true };
  }

  // Stage 3: Scope fund & rent snapshots strictly to this monthKey (without media)
  const scopedNoMedia: MonthlyArchive = {
    ...noMedia,
    fundTransactionsSnapshot: noMedia.fundTransactionsSnapshot?.filter(
      (t) => t.monthKey === snapshot.monthKey
    ),
    houseRentPaymentsSnapshot: noMedia.houseRentPaymentsSnapshot?.filter(
      (p) => p.monthKey === snapshot.monthKey
    ),
  };
  const stage3Json = JSON.stringify(scopedNoMedia);
  if (fitsArchiveSnapshotLimit(stage3Json)) {
    return { snapshotJson: stage3Json, strippedMedia: true };
  }

  // Stage 4 (extreme edge case): omit updateLogsByDate to guarantee core numeric ledger stays intact
  const coreOnly: MonthlyArchive = {
    ...scopedNoMedia,
    updateLogsByDate: {},
  };
  const stage4Json = JSON.stringify(coreOnly);
  if (fitsArchiveSnapshotLimit(stage4Json)) {
    return { snapshotJson: stage4Json, strippedMedia: true };
  }

  return { snapshotJson: null, strippedMedia: true };
}

export interface ArchiveWriteResult {
  strippedMedia: boolean;
  savedSnapshotJson: boolean;
}

export async function saveCurrentMonthBackupToCloud(params: {
  ownerId: string;
  archivedByUid: string;
  monthKey: string;
  archiveId: string;
  archiveSnapshot: MonthlyArchive;
}): Promise<ArchiveWriteResult> {
  let targetArchiveId = safeDocId(params.archiveId || `${params.monthKey}__backup_${Date.now()}`);
  const path = `messes/${MESS_ID}/archives/${targetArchiveId}`;
  try {
    const existingArch = await getDoc(
      doc(db, 'messes', MESS_ID, 'archives', targetArchiveId)
    );
    if (existingArch.exists()) {
      targetArchiveId = safeDocId(`${params.monthKey}__backup_${Date.now()}`);
    }

    const { snapshotJson, strippedMedia } = serializeArchiveSnapshotSafely({
      ...params.archiveSnapshot,
      backupType: 'manual_backup',
    });
    const archivePayload: Record<string, unknown> = {
      messId: MESS_ID,
      ownerId: params.ownerId,
      monthKey: params.monthKey,
      archivedAt: serverTimestamp(),
      archivedByUid: params.archivedByUid,
      backupType: 'manual_backup',
    };
    if (snapshotJson) {
      archivePayload.snapshotJson = snapshotJson;
    }
    await setDoc(doc(db, 'messes', MESS_ID, 'archives', targetArchiveId), archivePayload);
    return { strippedMedia, savedSnapshotJson: Boolean(snapshotJson) };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return { strippedMedia: false, savedSnapshotJson: false };
  }
}

export async function archiveAndResetMonthInCloud(params: {
  ownerId: string;
  archivedByUid: string;
  oldMonthKey: string;
  nextMonthKey: string;
  archiveId: string;
  archiveSnapshot: MonthlyArchive;
  settings: AppSettings;
  expenseTemplates: DefaultExpenseTemplate[];
  members?: Member[];
  nextOpeningBalances?: Record<string, number>;
}): Promise<ArchiveWriteResult> {
  const isSameMonthReset = params.oldMonthKey === params.nextMonthKey;
  let targetArchiveId = safeDocId(params.archiveId || params.oldMonthKey);
  const path = `messes/${MESS_ID}/archives/${targetArchiveId}`;
  try {
    const existingArch = await getDoc(
      doc(db, 'messes', MESS_ID, 'archives', targetArchiveId)
    );
    if (existingArch.exists()) {
      targetArchiveId = safeDocId(`${params.oldMonthKey}__reset_${Date.now()}`);
    }

    const { snapshotJson, strippedMedia } = serializeArchiveSnapshotSafely(params.archiveSnapshot);
    const archivePayload: Record<string, unknown> = {
      messId: MESS_ID,
      ownerId: params.ownerId,
      monthKey: params.oldMonthKey,
      archivedAt: serverTimestamp(),
      archivedByUid: params.archivedByUid,
      backupType: isSameMonthReset ? 'current_reset' : 'month_close',
    };
    if (snapshotJson) {
      archivePayload.snapshotJson = snapshotJson;
    }
    await setDoc(doc(db, 'messes', MESS_ID, 'archives', targetArchiveId), archivePayload);

    // Always clean any stale/leftover docs under the TARGET month (nextMonthKey) so the new/reset month starts 100% clean.
    // On a normal month rollover (!isSameMonthReset), oldMonthKey docs stay untouched in Firestore for history alongside the archive snapshot.
    const targetMonthToClean = params.nextMonthKey;
    const refsToDelete: ReturnType<typeof doc>[] = [];
    const cols = ['meals', 'bazaar', 'deposits', 'expenseHeads', 'updateLogs'] as const;
    const monthDatePrefix = `${targetMonthToClean}-`;
    const monthIdPrefix = `${targetMonthToClean}__`;

    for (const colName of cols) {
      const snap = await getDocs(
        query(collection(db, 'messes', MESS_ID, colName), where('messId', '==', MESS_ID))
      );
      snap.docs.forEach((d) => {
        const data = d.data();
        const matchesMonthKey = data.monthKey === targetMonthToClean;
        const matchesDate =
          typeof data.date === 'string' && data.date.startsWith(monthDatePrefix);
        const matchesId = d.id.startsWith(monthIdPrefix);
        if (matchesMonthKey || matchesDate || matchesId) {
          refsToDelete.push(d.ref);
        }
      });
    }

    if (isSameMonthReset) {
      const legacyArchRef = doc(db, 'messes', MESS_ID, 'archives', safeDocId(params.oldMonthKey));
      if (legacyArchRef.id !== targetArchiveId) {
        const legacyArchSnap = await getDoc(legacyArchRef);
        if (legacyArchSnap.exists() && !legacyArchSnap.data()?.snapshotJson) {
          refsToDelete.push(legacyArchRef);
        }
      }
    }

    const CHUNK = 380;
    for (let i = 0; i < refsToDelete.length; i += CHUNK) {
      const delBatch = writeBatch(db);
      refsToDelete.slice(i, i + CHUNK).forEach((r) => delBatch.delete(r));
      await delBatch.commit();
    }

    const batch = writeBatch(db);
    batch.set(
      doc(db, 'messes', MESS_ID),
      buildWorkspaceDocPayload(params.ownerId, params.nextMonthKey, params.settings)
    );

    const freshHeads = createExpenseHeadsFromTemplates(
      params.expenseTemplates,
      params.members,
      params.settings.establishmentMonthlyFee ?? 100,
      isSameMonthReset ? undefined : params.archiveSnapshot.expenseHeads
    );
    freshHeads.forEach((h, idx) => {
      const hid = safeDocId(h.id);
      const docId = safeDocId(`${params.nextMonthKey}__${hid}`);
      const cleanCustom: Record<string, number> = {};
      for (const [k, v] of Object.entries(h.customMemberAmounts || {}).slice(0, 50)) {
        if (typeof v === 'number' && !Number.isNaN(v) && v >= 0) {
          cleanCustom[safeDocId(k)] = clampNum(v, 0, 10000000);
        }
      }
      batch.set(doc(db, 'messes', MESS_ID, 'expenseHeads', docId), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        monthKey: params.nextMonthKey,
        headId: hid,
        name: clipStr(h.name, 100, 'খরচ'),
        amount: clampNum(h.amount || 0, 0, 10000000),
        isDefault: Boolean(h.isDefault),
        splitMode:
          h.splitMode === 'meal_eaters' || h.splitMode === 'custom'
            ? h.splitMode
            : 'equal',
        excludedMemberIds: sanitizeStringList(h.excludedMemberIds, 50),
        includedMemberIds: sanitizeStringList(h.includedMemberIds || [], 50),
        customMemberAmounts: cleanCustom,
        order: clampNum(idx + 1, 0, 500),
        updatedAt: serverTimestamp(),
      });
    });

    const cleanOpen: Record<string, number> = {};
    for (const [k, v] of Object.entries(params.nextOpeningBalances || {}).slice(0, 50)) {
      const num = Math.round(Number(v) * 100) / 100;
      if (!Number.isNaN(num) && Math.abs(num) > 0.001) {
        cleanOpen[safeDocId(k)] = Math.max(-10000000, Math.min(10000000, num));
      }
    }
    batch.set(doc(db, 'messes', MESS_ID, 'monthMeta', params.nextMonthKey), {
      messId: MESS_ID,
      ownerId: params.ownerId,
      monthKey: params.nextMonthKey,
      openingBalances: cleanOpen,
      settledMemberIds: [],
      updatedAt: serverTimestamp(),
    });

    await batch.commit();
    return { strippedMedia, savedSnapshotJson: Boolean(snapshotJson) };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return { strippedMedia: false, savedSnapshotJson: false };
  }
}

export async function restoreArchiveToActiveMonthInCloud(params: {
  ownerId: string;
  submittedByUid: string;
  archive: MonthlyArchive;
  settings: AppSettings;
  autoBackupBeforeRestore?: { archiveId: string; snapshot: MonthlyArchive };
}): Promise<ArchiveWriteResult> {
  const targetMk = params.archive.monthKey;
  const path = `messes/${MESS_ID}`;
  let backupResult: ArchiveWriteResult = { strippedMedia: false, savedSnapshotJson: true };
  try {
    if (params.autoBackupBeforeRestore) {
      backupResult = await saveCurrentMonthBackupToCloud({
        ownerId: params.ownerId,
        archivedByUid: params.submittedByUid,
        monthKey: params.autoBackupBeforeRestore.snapshot.monthKey,
        archiveId: params.autoBackupBeforeRestore.archiveId,
        archiveSnapshot: params.autoBackupBeforeRestore.snapshot,
      });
    }

    // Remove existing subcollection docs for targetMk so restore is exact and clean
    const refsToDelete: ReturnType<typeof doc>[] = [];
    const cols = ['meals', 'bazaar', 'deposits', 'expenseHeads', 'updateLogs'] as const;
    for (const colName of cols) {
      const snap = await getDocs(
        query(collection(db, 'messes', MESS_ID, colName), where('messId', '==', MESS_ID))
      );
      snap.docs.forEach((d) => {
        const data = d.data();
        if (
          data.monthKey === targetMk ||
          (typeof data.date === 'string' && data.date.startsWith(`${targetMk}-`)) ||
          d.id.startsWith(`${targetMk}__`)
        ) {
          refsToDelete.push(d.ref);
        }
      });
    }
    for (let i = 0; i < refsToDelete.length; i += 380) {
      const delBatch = writeBatch(db);
      refsToDelete.slice(i, i + 380).forEach((r) => delBatch.delete(r));
      await delBatch.commit();
    }

    // Collect writes to commit in chunks
    const writes: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
    writes.push({
      ref: doc(db, 'messes', MESS_ID),
      data: buildWorkspaceDocPayload(params.ownerId, targetMk, params.settings),
    });

    for (const [dateStr, dayMap] of Object.entries(params.archive.mealsByDate || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
      for (const [memberId, entry] of Object.entries(dayMap || {})) {
        const mVal = entry.morning !== null && entry.morning > 0 ? clampNum(entry.morning, 0, 50) : null;
        const nVal = entry.noon !== null && entry.noon > 0 ? clampNum(entry.noon, 0, 50) : null;
        const niVal = entry.night !== null && entry.night > 0 ? clampNum(entry.night, 0, 50) : null;
        if (mVal === null && nVal === null && niVal === null) continue;
        const mid = safeDocId(memberId);
        writes.push({
          ref: doc(db, 'messes', MESS_ID, 'meals', safeDocId(`${targetMk}__${dateStr}__${mid}`)),
          data: {
            messId: MESS_ID,
            ownerId: params.ownerId,
            monthKey: targetMk,
            date: dateStr,
            memberId: mid,
            morning: mVal,
            noon: nVal,
            night: niVal,
            isLate: Boolean(entry.isLate),
            submittedByUid: params.submittedByUid,
            updatedAt: serverTimestamp(),
          },
        });
      }
    }

    for (const b of params.archive.bazaarEntries || []) {
      const bid = safeDocId(b.id);
      const bData: Record<string, unknown> = {
        messId: MESS_ID,
        ownerId: params.ownerId,
        monthKey: targetMk,
        date: b.date,
        memberId: safeDocId(b.memberId),
        category: b.category === 'gas' ? 'gas' : 'bazaar',
        description: clipStr(b.description, 200, 'বাজার'),
        amount: clampNum(b.amount, 0.01, 10000000),
        linkedDepositId: b.linkedDepositId ? safeDocId(b.linkedDepositId) : '',
        approvalStatus: b.approvalStatus === 'pending' ? 'pending' : 'approved',
        submittedByUid: params.submittedByUid,
        createdAt: serverTimestamp(),
      };
      if (typeof b.advanceAmount === 'number' && !Number.isNaN(b.advanceAmount)) {
        bData.advanceAmount = clampNum(b.advanceAmount, 0, 10000000);
      }
      if (typeof b.cashAmount === 'number' && !Number.isNaN(b.cashAmount)) {
        bData.cashAmount = clampNum(b.cashAmount, 0, 10000000);
      }
      if (b.receiptImage && b.receiptImage.length <= 178000) {
        bData.receiptImage = b.receiptImage;
      }
      writes.push({ ref: doc(db, 'messes', MESS_ID, 'bazaar', bid), data: bData });
    }

    for (const dep of params.archive.deposits || []) {
      const did = safeDocId(dep.id);
      writes.push({
        ref: doc(db, 'messes', MESS_ID, 'deposits', did),
        data: {
          messId: MESS_ID,
          ownerId: params.ownerId,
          monthKey: targetMk,
          date: dep.date,
          memberId: safeDocId(dep.memberId),
          amount: clampNum(dep.amount, 0.01, 10000000),
          note: clipStr(dep.note, 200),
          source: dep.source === 'bazaar' || dep.source === 'home_entry' ? dep.source : 'manual',
          approvalStatus: dep.approvalStatus === 'pending' ? 'pending' : 'approved',
          submittedByUid: params.submittedByUid,
          createdAt: serverTimestamp(),
        },
      });
    }

    // Restore meal update/late logs matching isValidUpdateLog rules
    for (const [dateStr, logs] of Object.entries(params.archive.updateLogsByDate || {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !Array.isArray(logs)) continue;
      for (const log of logs) {
        if (!log || !Array.isArray(log.changes) || log.changes.length === 0) continue;
        const logId = safeDocId(log.id);
        const safeChanges = log.changes.slice(0, 3).map((c) => ({
          slot: c.slot === 'noon' || c.slot === 'night' ? c.slot : 'morning',
          from: c.from === null || c.from === undefined ? null : clampNum(c.from, 0, 50),
          to: c.to === null || c.to === undefined ? null : clampNum(c.to, 0, 50),
        }));
        writes.push({
          ref: doc(db, 'messes', MESS_ID, 'updateLogs', logId),
          data: {
            messId: MESS_ID,
            ownerId: params.ownerId,
            monthKey: targetMk,
            date: /^\d{4}-\d{2}-\d{2}$/.test(log.date) ? log.date : dateStr,
            memberId: safeDocId(log.memberId),
            memberName: clipStr(log.memberName, 100, 'সদস্য'),
            type:
              log.type === 'late' || log.type === 'late_update' ? log.type : 'update',
            changes: safeChanges,
            dhakaTime: clipStr(log.dhakaTime, 10, '00:00'),
            emailPrompted: Boolean(log.emailPrompted),
            submittedByUid: params.submittedByUid,
            createdAt: serverTimestamp(),
          },
        });
      }
    }

    // Safely restore missing fund transactions belonging to targetMk only (never touches other months or duplicates)
    const archFunds = (params.archive.fundTransactionsSnapshot || []).filter(
      (t) => t && t.monthKey === targetMk && /^\d{4}-\d{2}-\d{2}$/.test(t.date)
    );
    if (archFunds.length > 0) {
      const existingFundSnap = await getDocs(
        query(collection(db, 'messes', MESS_ID, 'fundTransactions'), where('messId', '==', MESS_ID))
      );
      const existingFundIds = new Set(existingFundSnap.docs.map((d) => d.id));
      for (const tx of archFunds) {
        const fid = safeDocId(tx.id);
        if (existingFundIds.has(fid)) continue;
        const safeType: FundTransactionType =
          tx.type === 'monthly_fee' ||
          tx.type === 'admission_fee' ||
          tx.type === 'deposit' ||
          tx.type === 'expense'
            ? tx.type
            : 'deposit';
        const txData: Record<string, unknown> = {
          messId: MESS_ID,
          ownerId: params.ownerId,
          type: safeType,
          date: tx.date,
          monthKey: targetMk,
          amount: clampNum(tx.amount, 0.01, 10000000),
          memberName: clipStr(tx.memberName, 100, 'মেস'),
          description: clipStr(tx.description, 200, 'সংস্থাপন ফান্ড'),
          submittedByUid: params.submittedByUid,
          createdAt: serverTimestamp(),
        };
        if (tx.memberId) {
          txData.memberId = safeDocId(tx.memberId);
        }
        if (tx.receiptImage && tx.receiptImage.length <= 178000) {
          txData.receiptImage = tx.receiptImage;
        }
        writes.push({ ref: doc(db, 'messes', MESS_ID, 'fundTransactions', fid), data: txData });
      }
    }

    // Safely restore missing house rent payments belonging to targetMk only (never touches other months or duplicates)
    const archRents = (params.archive.houseRentPaymentsSnapshot || []).filter(
      (p) => p && p.monthKey === targetMk && /^\d{4}-\d{2}-\d{2}$/.test(p.date)
    );
    if (archRents.length > 0) {
      const existingRentSnap = await getDocs(
        query(collection(db, 'messes', MESS_ID, 'houseRentPayments'), where('messId', '==', MESS_ID))
      );
      const existingRentIds = new Set(existingRentSnap.docs.map((d) => d.id));
      for (const pay of archRents) {
        const pid = safeDocId(pay.id);
        if (existingRentIds.has(pid)) continue;
        const payData: Record<string, unknown> = {
          messId: MESS_ID,
          ownerId: params.ownerId,
          date: pay.date,
          monthKey: targetMk,
          memberId: safeDocId(pay.memberId),
          memberName: clipStr(pay.memberName, 100, 'সদস্য'),
          amount: clampNum(pay.amount, 0.01, 10000000),
          submittedByUid: params.submittedByUid,
          createdAt: serverTimestamp(),
        };
        if (pay.note) {
          payData.note = clipStr(pay.note, 200);
        }
        writes.push({ ref: doc(db, 'messes', MESS_ID, 'houseRentPayments', pid), data: payData });
      }
    }

    (params.archive.expenseHeads || []).forEach((h, idx) => {
      const hid = safeDocId(h.id);
      const cleanCustom: Record<string, number> = {};
      for (const [k, v] of Object.entries(h.customMemberAmounts || {}).slice(0, 50)) {
        if (typeof v === 'number' && !Number.isNaN(v) && v >= 0) {
          cleanCustom[safeDocId(k)] = clampNum(v, 0, 10000000);
        }
      }
      writes.push({
        ref: doc(db, 'messes', MESS_ID, 'expenseHeads', safeDocId(`${targetMk}__${hid}`)),
        data: {
          messId: MESS_ID,
          ownerId: params.ownerId,
          monthKey: targetMk,
          headId: hid,
          name: clipStr(h.name, 100, 'খরচ'),
          amount: clampNum(h.amount || 0, 0, 10000000),
          isDefault: Boolean(h.isDefault),
          splitMode:
            h.splitMode === 'meal_eaters' || h.splitMode === 'custom' ? h.splitMode : 'equal',
          excludedMemberIds: sanitizeStringList(h.excludedMemberIds, 50),
          includedMemberIds: sanitizeStringList(h.includedMemberIds, 50),
          customMemberAmounts: cleanCustom,
          order: clampNum(idx + 1, 0, 500),
          updatedAt: serverTimestamp(),
        },
      });
    });

    const cleanOpen: Record<string, number> = {};
    for (const [k, v] of Object.entries(params.archive.openingBalances || {}).slice(0, 50)) {
      const num = Math.round(Number(v) * 100) / 100;
      if (!Number.isNaN(num) && Math.abs(num) > 0.001) {
        cleanOpen[safeDocId(k)] = Math.max(-10000000, Math.min(10000000, num));
      }
    }
    writes.push({
      ref: doc(db, 'messes', MESS_ID, 'monthMeta', targetMk),
      data: {
        messId: MESS_ID,
        ownerId: params.ownerId,
        monthKey: targetMk,
        openingBalances: cleanOpen,
        settledMemberIds: sanitizeStringList(params.archive.settledMemberIds || [], 50),
        updatedAt: serverTimestamp(),
      },
    });

    for (let i = 0; i < writes.length; i += 350) {
      const b = writeBatch(db);
      writes.slice(i, i + 350).forEach((w) => b.set(w.ref, w.data));
      await b.commit();
    }
    return backupResult;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return backupResult;
  }
}

export async function deleteArchiveFromCloud(
  archiveKey: string
): Promise<void> {
  const path = `messes/${MESS_ID}/archives/${archiveKey}`;
  try {
    const refsToDelete: ReturnType<typeof doc>[] = [
      doc(db, 'messes', MESS_ID, 'archives', archiveKey),
    ];

    // Only clean up legacy subcollection docs if archiveKey is a pure YYYY-MM month key
    // AND is NOT the currently active month (snapshot reset backups never touch active docs)
    if (/^\d{4}-\d{2}$/.test(archiveKey)) {
      const wsSnap = await getDoc(doc(db, 'messes', MESS_ID));
      const activeKey = wsSnap.exists() ? String(wsSnap.data().activeMonthKey || '') : '';
      if (archiveKey !== activeKey) {
        const cols = ['meals', 'bazaar', 'deposits', 'expenseHeads', 'updateLogs'] as const;
        for (const colName of cols) {
          const snap = await getDocs(
            query(
              collection(db, 'messes', MESS_ID, colName),
              where('messId', '==', MESS_ID)
            )
          );
          snap.docs.forEach((d) => {
            if (d.data().monthKey === archiveKey) {
              refsToDelete.push(d.ref);
            }
          });
        }
      }
    }

    const CHUNK = 380;
    for (let i = 0; i < refsToDelete.length; i += CHUNK) {
      const batch = writeBatch(db);
      refsToDelete.slice(i, i + CHUNK).forEach((r) => batch.delete(r));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateActiveMonthKeyInCloud(
  nextMonthKey: string
): Promise<void> {
  const path = `messes/${MESS_ID}`;
  try {
    await updateDoc(doc(db, 'messes', MESS_ID), {
      activeMonthKey: nextMonthKey,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function addFundTransactionToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  tx: FundTransaction;
}): Promise<void> {
  const txId = safeDocId(params.tx.id);
  const path = `messes/${MESS_ID}/fundTransactions/${txId}`;
  try {
    const payload: Record<string, unknown> = {
      messId: MESS_ID,
      ownerId: params.ownerId,
      type: params.tx.type,
      date: params.tx.date,
      monthKey: params.tx.monthKey,
      amount: clampNum(params.tx.amount, 0.01, 10000000),
      memberId: params.tx.memberId ? safeDocId(params.tx.memberId) : '',
      memberName: clipStr(params.tx.memberName, 100, 'মেস সাধারণ'),
      description: clipStr(params.tx.description, 200, 'সংস্থাপন লেনদেন'),
      submittedByUid: params.submittedByUid,
      createdAt: serverTimestamp(),
    };
    if (params.tx.receiptImage && params.tx.receiptImage.length <= 178000) {
      payload.receiptImage = params.tx.receiptImage;
    }
    await setDoc(doc(db, 'messes', MESS_ID, 'fundTransactions', txId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFundTransactionInCloud(params: {
  submittedByUid: string;
  tx: FundTransaction;
}): Promise<void> {
  const txId = safeDocId(params.tx.id);
  const path = `messes/${MESS_ID}/fundTransactions/${txId}`;
  try {
    const payload: Record<string, unknown> = {
      type: params.tx.type,
      date: params.tx.date,
      monthKey: params.tx.monthKey,
      amount: clampNum(params.tx.amount, 0.01, 10000000),
      memberId: params.tx.memberId ? safeDocId(params.tx.memberId) : '',
      memberName: clipStr(params.tx.memberName, 100, 'মেস সাধারণ'),
      description: clipStr(params.tx.description, 200, 'সংস্থাপন লেনদেন'),
      receiptImage:
        params.tx.receiptImage && params.tx.receiptImage.length <= 178000
          ? params.tx.receiptImage
          : '',
      submittedByUid: params.submittedByUid,
    };
    await updateDoc(doc(db, 'messes', MESS_ID, 'fundTransactions', txId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFundTransactionFromCloud(txId: string): Promise<void> {
  const cleanId = safeDocId(txId);
  const path = `messes/${MESS_ID}/fundTransactions/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'messes', MESS_ID, 'fundTransactions', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function collectMonthlyEstablishmentBatchToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  items: FundTransaction[];
}): Promise<void> {
  const path = `messes/${MESS_ID}/fundTransactions`;
  try {
    const batch = writeBatch(db);
    for (const tx of params.items.slice(0, 60)) {
      const txId = safeDocId(tx.id);
      batch.set(doc(db, 'messes', MESS_ID, 'fundTransactions', txId), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        type: tx.type,
        date: tx.date,
        monthKey: tx.monthKey,
        amount: clampNum(tx.amount, 0.01, 10000000),
        memberId: tx.memberId ? safeDocId(tx.memberId) : '',
        memberName: clipStr(tx.memberName, 100, 'বর্ডার'),
        description: clipStr(tx.description, 200, 'মাসিক সংস্থাপন ফি'),
        submittedByUid: params.submittedByUid,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function addHouseRentPaymentToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  payment: HouseRentPayment;
}): Promise<void> {
  const paymentId = safeDocId(params.payment.id);
  const path = `messes/${MESS_ID}/houseRentPayments/${paymentId}`;
  try {
    const payload: Record<string, unknown> = {
      messId: MESS_ID,
      ownerId: params.ownerId,
      date: params.payment.date,
      monthKey: params.payment.monthKey,
      memberId: safeDocId(params.payment.memberId),
      memberName: clipStr(params.payment.memberName, 100, 'বর্ডার'),
      amount: clampNum(params.payment.amount, 0.01, 10000000),
      note: clipStr(params.payment.note || '', 200, ''),
      submittedByUid: params.submittedByUid,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'messes', MESS_ID, 'houseRentPayments', paymentId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateHouseRentPaymentInCloud(params: {
  submittedByUid: string;
  payment: HouseRentPayment;
}): Promise<void> {
  const paymentId = safeDocId(params.payment.id);
  const path = `messes/${MESS_ID}/houseRentPayments/${paymentId}`;
  try {
    await updateDoc(doc(db, 'messes', MESS_ID, 'houseRentPayments', paymentId), {
      date: params.payment.date,
      monthKey: params.payment.monthKey,
      memberId: safeDocId(params.payment.memberId),
      memberName: clipStr(params.payment.memberName, 100, 'বর্ডার'),
      amount: clampNum(params.payment.amount, 0.01, 10000000),
      note: clipStr(params.payment.note || '', 200, ''),
      submittedByUid: params.submittedByUid,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteHouseRentPaymentFromCloud(paymentId: string): Promise<void> {
  const cleanId = safeDocId(paymentId);
  const path = `messes/${MESS_ID}/houseRentPayments/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'messes', MESS_ID, 'houseRentPayments', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function collectMonthlyHouseRentBatchToCloud(params: {
  ownerId: string;
  submittedByUid: string;
  items: HouseRentPayment[];
}): Promise<void> {
  const path = `messes/${MESS_ID}/houseRentPayments`;
  try {
    const batch = writeBatch(db);
    for (const p of params.items.slice(0, 60)) {
      const paymentId = safeDocId(p.id);
      batch.set(doc(db, 'messes', MESS_ID, 'houseRentPayments', paymentId), {
        messId: MESS_ID,
        ownerId: params.ownerId,
        date: p.date,
        monthKey: p.monthKey,
        memberId: safeDocId(p.memberId),
        memberName: clipStr(p.memberName, 100, 'বর্ডার'),
        amount: clampNum(p.amount, 0.01, 10000000),
        note: clipStr(p.note || '', 200, ''),
        submittedByUid: params.submittedByUid,
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePushSubscriptionToCloud(
  ownerId: string,
  subId: string,
  data: {
    target: PushSubscriptionTarget;
    endpoint: string;
    p256dh: string;
    auth: string;
    memberId?: string;
  }
): Promise<void> {
  const cleanId = safeDocId(subId);
  const path = `messes/${MESS_ID}/pushSubscriptions/${cleanId}`;
  try {
    await setDoc(doc(db, 'messes', MESS_ID, 'pushSubscriptions', cleanId), {
      messId: MESS_ID,
      ownerId,
      target: data.target,
      endpoint: clipStr(data.endpoint, 1000),
      p256dh: clipStr(data.p256dh, 300),
      auth: clipStr(data.auth, 150),
      memberId: data.memberId ? safeDocId(data.memberId) : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePushSubscriptionFromCloud(subId: string): Promise<void> {
  const cleanId = safeDocId(subId);
  const path = `messes/${MESS_ID}/pushSubscriptions/${cleanId}`;
  try {
    await deleteDoc(doc(db, 'messes', MESS_ID, 'pushSubscriptions', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
