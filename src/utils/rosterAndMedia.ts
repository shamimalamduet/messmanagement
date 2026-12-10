import { BazaarEntry, BazaarRosterConfig, MealLeave, Member, PaymentInfo } from '../types';
import { formatBengaliMonth, formatTaka, toBnDigits } from './dateAndFormat';
import {
  formatAlignedKeyValueBlock,
  formatAlignedTextTable,
  normalizeCellText,
  stripMemberSerial,
  wrapCodeBlock,
} from './textTable';

/** Checks if a member has an active leave covering `dateStr` (YYYY-MM-DD) */
export function getActiveLeaveForMember(
  leaves: MealLeave[] | undefined,
  memberId: string,
  dateStr: string
): MealLeave | undefined {
  if (!leaves || leaves.length === 0 || !dateStr) return undefined;
  return leaves.find(
    (l) => l.memberId === memberId && l.startDate <= dateStr && dateStr <= l.endDate
  );
}

/** Returns all active leaves covering `dateStr` */
export function getLeavesOnDate(
  leaves: MealLeave[] | undefined,
  dateStr: string
): MealLeave[] {
  if (!leaves || leaves.length === 0 || !dateStr) return [];
  return leaves.filter((l) => l.startDate <= dateStr && dateStr <= l.endDate);
}

function diffDaysUtc(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = fromYmd.split('-').map(Number);
  const [ty, tm, td] = toYmd.split('-').map(Number);
  if ([fy, fm, fd, ty, tm, td].some((n) => Number.isNaN(n))) return 0;
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86400000);
}

export interface BazaarDutyResolution {
  /** Whether a bazaar is scheduled on this date */
  isScheduled: boolean;
  /** Effective responsible shopper (alternate takes over automatically if primary is away/on leave) */
  member: Member | null;
  /** Primary assigned shopper from roster or custom override */
  primaryMember: Member | null;
  /** Alternate (backup) assigned shopper from roster or custom override */
  alternateMember: Member | null;
  /** True if primary shopper has an active leave / is not in mess on this date */
  primaryOnLeave: boolean;
  /** True if alternate shopper also has an active leave on this date */
  alternateOnLeave: boolean;
  /** True when alternate is actively responsible because primary is away */
  isAlternateActing: boolean;
  isCustomOverride: boolean;
  isAlternateCustomOverride: boolean;
}

/** Returns ordered enabled member IDs forming the rotation pool */
export function getRosterRotationPool(
  members: Member[],
  roster?: BazaarRosterConfig
): string[] {
  const memberById = new Map(members.map((m) => [m.id, m]));
  const validOrder = (roster?.memberOrder || []).filter((id) => {
    const m = memberById.get(id);
    return Boolean(m && m.enabled);
  });
  if (validOrder.length > 0) return validOrder;
  return members
    .filter((m) => m.enabled && !m.name.includes('গেস্ট'))
    .sort((a, b) => a.order - b.order)
    .map((m) => m.id);
}

/** Resolves primary, alternate, and effective responsible bazaar duty member for a date */
export function getBazaarDutyMember(
  dateStr: string,
  members: Member[],
  roster?: BazaarRosterConfig,
  mealLeaves?: MealLeave[]
): BazaarDutyResolution {
  const empty: BazaarDutyResolution = {
    isScheduled: false,
    member: null,
    primaryMember: null,
    alternateMember: null,
    primaryOnLeave: false,
    alternateOnLeave: false,
    isAlternateActing: false,
    isCustomOverride: false,
    isAlternateCustomOverride: false,
  };
  if (!roster || !roster.enabled || !dateStr) return empty;

  const scheduleMode = roster.scheduleMode === 'selected_days' ? 'selected_days' : 'all_days';
  const offSet = new Set(roster.offDates || []);
  const sortedScheduled = [...new Set(roster.scheduledDates || [])]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort((a, b) => a.localeCompare(b));

  const isScheduled =
    scheduleMode === 'selected_days'
      ? sortedScheduled.includes(dateStr)
      : !offSet.has(dateStr);

  if (!isScheduled) return empty;

  const memberById = new Map(members.map((m) => [m.id, m]));
  const pool = getRosterRotationPool(members, roster);
  if (pool.length === 0) return { ...empty, isScheduled: true };

  // Compute rotation index
  let rotIdx = 0;
  if (scheduleMode === 'selected_days') {
    const pos = sortedScheduled.indexOf(dateStr);
    rotIdx = pos >= 0 ? pos % pool.length : 0;
  } else {
    const anchor = /^\d{4}-\d{2}-\d{2}$/.test(roster.startDate)
      ? roster.startDate
      : `${dateStr.slice(0, 7)}-01`;
    const delta = diffDaysUtc(anchor, dateStr);
    rotIdx = ((delta % pool.length) + pool.length) % pool.length;
  }

  const customPrimaryId = roster.customAssignments?.[dateStr];
  const isCustomOverride = Boolean(customPrimaryId && memberById.has(customPrimaryId));
  const primaryId = isCustomOverride ? customPrimaryId! : pool[rotIdx];
  const primaryMember = memberById.get(primaryId) || null;

  // Alternate member: custom override if valid and distinct, else next available member in rotation (preferring not on leave)
  const customAltId = roster.alternateAssignments?.[dateStr];
  const isAlternateCustomOverride = Boolean(
    customAltId && customAltId !== primaryId && memberById.has(customAltId)
  );
  let alternateMember: Member | null = null;
  if (isAlternateCustomOverride) {
    alternateMember = memberById.get(customAltId!) || null;
  } else if (pool.length > 1) {
    const primaryPoolIdx = pool.indexOf(primaryId);
    const startIdx = primaryPoolIdx >= 0 ? primaryPoolIdx : rotIdx;
    // Prefer first subsequent member NOT on leave on this date
    for (let step = 1; step < pool.length; step++) {
      const candId = pool[(startIdx + step) % pool.length];
      if (candId === primaryId) continue;
      if (!getActiveLeaveForMember(mealLeaves, candId, dateStr)) {
        alternateMember = memberById.get(candId) || null;
        break;
      }
    }
    // Fallback to immediate next member if everyone else is on leave
    if (!alternateMember) {
      const fallbackId = pool[(startIdx + 1) % pool.length];
      if (fallbackId !== primaryId) {
        alternateMember = memberById.get(fallbackId) || null;
      }
    }
  }

  const primaryOnLeave = Boolean(
    primaryMember && getActiveLeaveForMember(mealLeaves, primaryMember.id, dateStr)
  );
  const alternateOnLeave = Boolean(
    alternateMember && getActiveLeaveForMember(mealLeaves, alternateMember.id, dateStr)
  );
  const isAlternateActing = Boolean(primaryOnLeave && alternateMember);
  const effectiveMember = isAlternateActing ? alternateMember : primaryMember;

  return {
    isScheduled: true,
    member: effectiveMember,
    primaryMember,
    alternateMember,
    primaryOnLeave,
    alternateOnLeave,
    isAlternateActing,
    isCustomOverride,
    isAlternateCustomOverride,
  };
}

export interface ActualBazaarShopper {
  memberId: string;
  member: Member | null;
  amount: number;
  count: number;
}

export type RosterCompletionStatus =
  | 'pending'
  | 'matched'
  | 'alternate_done'
  | 'unscheduled_done';

export interface RosterRebalanceReason {
  /** Member whose original upcoming slot was given to the debtor */
  swappedFromMember: Member | null;
  /** The member who owed a turn and took this slot */
  assignedToMember: Member | null;
  /** Earlier date when swappedFromMember covered for assignedToMember */
  coveredDate: string;
}

export interface SmartRosterDayPlan extends BazaarDutyResolution {
  dateStr: string;
  /** Original primary shopper before any automatic alternate-shopping swap */
  originalPrimaryMember: Member | null;
  /** Non-gas bazaar shoppers recorded on this date (grouped by member, highest spend first) */
  actualShoppers: ActualBazaarShopper[];
  /** Total pure bazaar spend (excluding gas cylinder) on this date */
  actualBazaarTotal: number;
  /** Total gas cylinder spend on this date (for reference) */
  gasTotal: number;
  /** Roster completion status */
  completionStatus: RosterCompletionStatus;
  /** True when someone other than the planned primary actually shopped on this scheduled date */
  didAlternateShop: boolean;
  /** Non-null when this upcoming day's primary shopper was shifted because an alternate shopped earlier */
  rebalanceReason: RosterRebalanceReason | null;
}

export interface RosterSwapEvent {
  coveredDate: string;
  plannedMember: Member | null;
  actualMember: Member | null;
  adjustedFutureDate: string | null;
}

export interface SmartMonthlyRosterPlan {
  byDate: Record<string, SmartRosterDayPlan>;
  swapEvents: RosterSwapEvent[];
  scheduledCount: number;
  completedCount: number;
  matchedCount: number;
  alternateDoneCount: number;
  alternateActingCount: number;
  rebalancedCount: number;
}

/**
 * Computes the complete month's bazaar roster plan incorporating:
 * 1. Actual non-gas bazaar entries (who shopped & total amount per day)
 * 2. Checkmark matching when the rostered shopper actually completed their turn
 * 3. Automatic subsequent-plan adjustment when an alternate/another member shops instead
 */
export function buildSmartMonthlyRosterPlan(params: {
  monthKey: string;
  members: Member[];
  roster: BazaarRosterConfig;
  mealLeaves?: MealLeave[];
  bazaarEntries?: BazaarEntry[];
  /** When true, allows rebalancing onto custom-assigned future slots too (used for explicit rebalance action) */
  includeCustomFutureSlots?: boolean;
}): SmartMonthlyRosterPlan {
  const { monthKey, members, roster, mealLeaves, bazaarEntries = [], includeCustomFutureSlots = false } =
    params;
  const [yStr, mStr] = monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const daysInMonth = new Date(y, m, 0).getDate();
  const monthDates: string[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    monthDates.push(`${yStr}-${mStr}-${String(d).padStart(2, '0')}`);
  }

  const memberById = new Map(members.map((mm) => [mm.id, mm]));
  const pool = getRosterRotationPool(members, roster);
  const enabledRoster: BazaarRosterConfig = { ...roster, enabled: true };

  // Group bazaar entries by date (separate pure bazaar vs gas cylinder)
  const shoppersByDate: Record<string, ActualBazaarShopper[]> = {};
  const bazaarTotalByDate: Record<string, number> = {};
  const gasTotalByDate: Record<string, number> = {};

  for (const entry of bazaarEntries) {
    if (!entry.date) continue;
    const amt = Math.max(0, Number(entry.amount) || 0);
    if (entry.category === 'gas') {
      gasTotalByDate[entry.date] = (gasTotalByDate[entry.date] || 0) + amt;
      continue;
    }
    if (!shoppersByDate[entry.date]) shoppersByDate[entry.date] = [];
    const existing = shoppersByDate[entry.date].find((s) => s.memberId === entry.memberId);
    if (existing) {
      existing.amount += amt;
      existing.count += 1;
    } else {
      shoppersByDate[entry.date].push({
        memberId: entry.memberId,
        member: memberById.get(entry.memberId) || null,
        amount: amt,
        count: 1,
      });
    }
    bazaarTotalByDate[entry.date] = (bazaarTotalByDate[entry.date] || 0) + amt;
  }

  for (const dateKey of Object.keys(shoppersByDate)) {
    shoppersByDate[dateKey].sort((a, b) => b.amount - a.amount);
  }

  // Baseline resolutions
  const baseByDate: Record<string, BazaarDutyResolution> = {};
  const scheduledDates: string[] = [];
  for (const dateStr of monthDates) {
    const base = getBazaarDutyMember(dateStr, members, enabledRoster, mealLeaves);
    baseByDate[dateStr] = base;
    if (base.isScheduled) scheduledDates.push(dateStr);
  }

  // Mutable working primary IDs for scheduled dates in chronological order
  const plannedPrimaryIds: Array<string | null> = scheduledDates.map(
    (d) => baseByDate[d].primaryMember?.id || null
  );
  const rebalanceReasonByIdx: Array<RosterRebalanceReason | null> = scheduledDates.map(() => null);
  const swapEvents: RosterSwapEvent[] = [];

  for (let i = 0; i < scheduledDates.length; i++) {
    const d = scheduledDates[i];
    const actuals = shoppersByDate[d] || [];
    if (actuals.length === 0) continue;

    const expectedId = plannedPrimaryIds[i];
    if (!expectedId) continue;

    // Did the planned primary fulfill their duty?
    if (actuals.some((s) => s.memberId === expectedId)) continue;

    // Otherwise an alternate / another member shopped instead!
    const actualId = actuals[0].memberId;
    if (!actualId || actualId === expectedId) continue;

    const canSwapSlot = (j: number) => {
      const fd = scheduledDates[j];
      if ((shoppersByDate[fd] || []).length > 0) return false;
      if (plannedPrimaryIds[j] !== actualId) return false;
      if (!includeCustomFutureSlots && Boolean(roster.customAssignments?.[fd])) return false;
      return true;
    };

    // Prefer a future uncompleted slot belonging to `actualId` where `expectedId` is NOT on leave
    let targetIdx = -1;
    for (let j = i + 1; j < scheduledDates.length; j++) {
      if (canSwapSlot(j) && !getActiveLeaveForMember(mealLeaves, expectedId, scheduledDates[j])) {
        targetIdx = j;
        break;
      }
    }
    // Fallback to any future uncompleted slot belonging to `actualId`
    if (targetIdx === -1) {
      for (let j = i + 1; j < scheduledDates.length; j++) {
        if (canSwapSlot(j)) {
          targetIdx = j;
          break;
        }
      }
    }

    if (targetIdx !== -1) {
      plannedPrimaryIds[targetIdx] = expectedId;
      rebalanceReasonByIdx[targetIdx] = {
        swappedFromMember: memberById.get(actualId) || null,
        assignedToMember: memberById.get(expectedId) || null,
        coveredDate: d,
      };
      swapEvents.push({
        coveredDate: d,
        plannedMember: memberById.get(expectedId) || null,
        actualMember: memberById.get(actualId) || null,
        adjustedFutureDate: scheduledDates[targetIdx],
      });
    } else {
      swapEvents.push({
        coveredDate: d,
        plannedMember: memberById.get(expectedId) || null,
        actualMember: memberById.get(actualId) || null,
        adjustedFutureDate: null,
      });
    }
  }

  // Build lookup from scheduled date -> index
  const schedIdxMap = new Map<string, number>();
  scheduledDates.forEach((d, idx) => schedIdxMap.set(d, idx));

  const pickAutoAlternate = (dateStr: string, primaryId: string): Member | null => {
    if (pool.length <= 1) return null;
    const pIdx = pool.indexOf(primaryId);
    const start = pIdx >= 0 ? pIdx : 0;
    for (let step = 1; step < pool.length; step++) {
      const candId = pool[(start + step) % pool.length];
      if (candId === primaryId) continue;
      if (!getActiveLeaveForMember(mealLeaves, candId, dateStr)) {
        return memberById.get(candId) || null;
      }
    }
    const fallbackId = pool[(start + 1) % pool.length];
    return fallbackId !== primaryId ? memberById.get(fallbackId) || null : null;
  };

  const byDate: Record<string, SmartRosterDayPlan> = {};
  let completedCount = 0;
  let matchedCount = 0;
  let alternateDoneCount = 0;
  let alternateActingCount = 0;
  let rebalancedCount = 0;

  for (const dateStr of monthDates) {
    const base = baseByDate[dateStr];
    const actualShoppers = shoppersByDate[dateStr] || [];
    const actualBazaarTotal = bazaarTotalByDate[dateStr] || 0;
    const gasTotal = gasTotalByDate[dateStr] || 0;
    const sIdx = schedIdxMap.get(dateStr);

    if (!base.isScheduled || sIdx === undefined) {
      const isDone = actualShoppers.length > 0;
      if (isDone) completedCount += 1;
      byDate[dateStr] = {
        ...base,
        dateStr,
        originalPrimaryMember: null,
        actualShoppers,
        actualBazaarTotal,
        gasTotal,
        completionStatus: isDone ? 'unscheduled_done' : 'pending',
        didAlternateShop: false,
        rebalanceReason: null,
      };
      continue;
    }

    const reason = rebalanceReasonByIdx[sIdx];
    const effectivePrimaryId = plannedPrimaryIds[sIdx];
    const primaryMember = effectivePrimaryId ? memberById.get(effectivePrimaryId) || null : null;

    // Recompute alternate if primary changed due to swap
    let alternateMember = base.alternateMember;
    let isAlternateCustomOverride = base.isAlternateCustomOverride;
    if (reason && primaryMember) {
      rebalancedCount += 1;
      const customAltId = roster.alternateAssignments?.[dateStr];
      if (customAltId && customAltId !== primaryMember.id && memberById.has(customAltId)) {
        alternateMember = memberById.get(customAltId) || null;
        isAlternateCustomOverride = true;
      } else {
        alternateMember = pickAutoAlternate(dateStr, primaryMember.id);
        isAlternateCustomOverride = false;
      }
    }

    const primaryOnLeave = Boolean(
      primaryMember && getActiveLeaveForMember(mealLeaves, primaryMember.id, dateStr)
    );
    const alternateOnLeave = Boolean(
      alternateMember && getActiveLeaveForMember(mealLeaves, alternateMember.id, dateStr)
    );
    const isAlternateActing = Boolean(primaryOnLeave && alternateMember);
    const effectiveMember = isAlternateActing ? alternateMember : primaryMember;

    let completionStatus: RosterCompletionStatus = 'pending';
    let didAlternateShop = false;
    if (actualShoppers.length > 0) {
      completedCount += 1;
      if (primaryMember && actualShoppers.some((s) => s.memberId === primaryMember.id)) {
        completionStatus = 'matched';
        matchedCount += 1;
      } else {
        completionStatus = 'alternate_done';
        didAlternateShop = true;
        alternateDoneCount += 1;
      }
    } else if (isAlternateActing) {
      alternateActingCount += 1;
    }

    byDate[dateStr] = {
      isScheduled: true,
      member: effectiveMember,
      primaryMember,
      alternateMember,
      primaryOnLeave,
      alternateOnLeave,
      isAlternateActing,
      isCustomOverride: base.isCustomOverride,
      isAlternateCustomOverride,
      dateStr,
      originalPrimaryMember: base.primaryMember,
      actualShoppers,
      actualBazaarTotal,
      gasTotal,
      completionStatus,
      didAlternateShop,
      rebalanceReason: reason,
    };
  }

  return {
    byDate,
    swapEvents,
    scheduledCount: scheduledDates.length,
    completedCount,
    matchedCount,
    alternateDoneCount,
    alternateActingCount,
    rebalancedCount,
  };
}

/** Builds a fixed-width column-aligned Bengali WhatsApp schedule for a month's bazaar duty roster */
export function buildMonthlyRosterWhatsAppText(params: {
  messName: string;
  monthKey: string;
  members: Member[];
  roster: BazaarRosterConfig;
  mealLeaves?: MealLeave[];
  bazaarEntries?: BazaarEntry[];
}): string {
  const [yStr, mStr] = params.monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const daysInMonth = new Date(y, m, 0).getDate();
  const bnDays = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

  const plan = buildSmartMonthlyRosterPlan({
    monthKey: params.monthKey,
    members: params.members,
    roster: params.roster,
    mealLeaves: params.mealLeaves,
    bazaarEntries: params.bazaarEntries,
  });

  const lines: string[] = [
    `📅 *${params.messName} — বাজার ডিউটি রোস্টার*`,
    `মাস: *${formatBengaliMonth(params.monthKey)}*`,
  ];

  const rows: string[][] = [];
  let hasAlternateActing = false;
  let hasRebalanced = false;
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${yStr}-${mStr}-${String(d).padStart(2, '0')}`;
    const duty = plan.byDate[dateStr];
    if (!duty || (!duty.isScheduled && duty.actualShoppers.length === 0)) continue;
    const dayName = bnDays[new Date(y, m - 1, d).getDay()];
    const dateCol = `${toBnDigits(String(d).padStart(2, '0'))} (${dayName})`;

    if (duty.completionStatus === 'matched' && duty.primaryMember) {
      const pName = stripMemberSerial(duty.primaryMember.name);
      rows.push([dateCol, `✓ ${pName}`, formatTaka(Math.round(duty.actualBazaarTotal))]);
    } else if (
      (duty.completionStatus === 'alternate_done' ||
        duty.completionStatus === 'unscheduled_done') &&
      duty.actualShoppers.length > 0
    ) {
      const aNames = duty.actualShoppers
        .map((s) => stripMemberSerial(s.member?.name || s.memberId))
        .join('/');
      const suffix = duty.completionStatus === 'alternate_done' ? '*' : '';
      if (suffix) hasAlternateActing = true;
      rows.push([dateCol, `✓ ${aNames}${suffix}`, formatTaka(Math.round(duty.actualBazaarTotal))]);
    } else if (duty.primaryMember) {
      const pName = stripMemberSerial(duty.primaryMember.name);
      const aName = duty.alternateMember ? stripMemberSerial(duty.alternateMember.name) : '-';
      if (duty.rebalanceReason) hasRebalanced = true;
      if (duty.isAlternateActing && duty.alternateMember) {
        hasAlternateActing = true;
        rows.push([dateCol, `${aName}*`, `${pName} (ছুটি)`]);
      } else {
        rows.push([dateCol, duty.rebalanceReason ? `${pName}↺` : pName, aName]);
      }
    }
  }

  if (rows.length === 0) {
    lines.push('এই মাসে কোনো বাজার তারিখ নির্ধারিত নেই।');
  } else {
    const hasCompleted = plan.completedCount > 0;
    const tableLines = formatAlignedTextTable({
      headers: ['তারিখ', 'দায়িত্বে / করেছেন', hasCompleted ? 'বিকল্প / টাকা' : 'বিকল্প'],
      rows,
      footerRow: [
        'মোট দিন',
        `${toBnDigits(plan.scheduledCount)} দিন`,
        hasCompleted ? `সম্পন্ন ${toBnDigits(plan.completedCount)}` : '',
      ],
      columns: [
        { align: 'left', minWidth: 9 },
        { align: 'left', minWidth: 12, maxWidth: 17, equalGroup: 'person' },
        { align: 'left', minWidth: 11, maxWidth: 16, equalGroup: 'person' },
      ],
      colGap: 2,
    });
    lines.push(...wrapCodeBlock(tableLines));
  }

  if (hasAlternateActing) {
    lines.push('_(*) মূল বাজারকারীর পরিবর্তে বিকল্প সদস্য বাজার করেছেন বা দায়িত্বে আছেন।_');
  }
  if (hasRebalanced) {
    lines.push('_(↺) বিকল্প বাজারের কারণে পরবর্তী পালা স্বয়ংক্রিয়ভাবে সমন্বয় করা হয়েছে।_');
  }
  lines.push(
    `_বিঃদ্রঃ মূল বাজারকারী মেসে না থাকলে স্বয়ংক্রিয়ভাবে বিকল্প (অলটারনেট) সদস্যের দায়িত্ব হবে।_`
  );
  return lines.join('\n');
}

export interface NormalizedCropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function normalizeCropRect(rect: NormalizedCropRect): NormalizedCropRect {
  const minSize = 0.12;
  const x = clamp01(rect.x);
  const y = clamp01(rect.y);
  const w = Math.max(minSize, Math.min(1 - x, rect.w));
  const h = Math.max(minSize, Math.min(1 - y, rect.h));
  return { x, y, w, h };
}

function compressReceiptCanvasRegion(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number
): string {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ক্যানভাস তৈরি করা যায়নি।');

  const maxSideAttempts = [820, 640, 480];
  const qualityAttempts = [0.7, 0.56, 0.44];
  const MAX_CHARS = 150000;

  const w = Math.max(1, Math.round(sw));
  const h = Math.max(1, Math.round(sh));

  for (const maxSide of maxSideAttempts) {
    const scale = Math.min(1, maxSide / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, sx, sy, w, h, 0, 0, canvas.width, canvas.height);

    for (const q of qualityAttempts) {
      const out = canvas.toDataURL('image/jpeg', q);
      if (out.length <= MAX_CHARS) {
        return out;
      }
    }
  }

  throw new Error('ছবিটি অনেক বড় — অনুগ্রহ করে ছোট বা কম রেজোলিউশনের ছবি দিন।');
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ছবিটি পড়া যায়নি।'));
    el.src = src;
  });
}

function renderSourceToRawDataUrl(
  source: HTMLImageElement | HTMLVideoElement,
  sourceWidth: number,
  sourceHeight: number
): string {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ক্যানভাস তৈরি করা যায়নি।');
  const w = Math.max(1, sourceWidth);
  const h = Math.max(1, sourceHeight);
  const scale = Math.min(1, 1400 / Math.max(w, h));
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/** Reads an uploaded or camera-picked image File into a crisp intermediate JPEG data URL ready for cropping */
export async function readReceiptFileForCrop(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('শুধুমাত্র ছবির ফাইল (JPG, PNG, WebP) আপলোড করা যাবে।');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
  const img = await loadImageElement(dataUrl);
  return renderSourceToRawDataUrl(img, img.width || 1, img.height || 1);
}

/** Captures the current live video frame into a crisp intermediate JPEG data URL ready for auto-crop */
export function captureVideoFrameForCrop(video: HTMLVideoElement): string {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('ক্যামেরা এখনো প্রস্তুত হয়নি। এক মুহূর্ত পর আবার চেষ্টা করুন।');
  }
  return renderSourceToRawDataUrl(video, vw, vh);
}

/** Rotates an intermediate receipt image 90 degrees clockwise */
export async function rotateReceiptImage90(dataUrl: string): Promise<string> {
  const img = await loadImageElement(dataUrl);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ক্যানভাস তৈরি করা যায়নি।');
  canvas.width = Math.max(1, img.height);
  canvas.height = Math.max(1, img.width);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  return canvas.toDataURL('image/jpeg', 0.88);
}

/**
 * Automatically detects the likely receipt / paper voucher bounding rectangle [0..1]
 * by comparing outer-border background color/luminance and local printed-text edge energy.
 */
export async function detectReceiptCropRect(dataUrl: string): Promise<NormalizedCropRect> {
  const fallbackRect: NormalizedCropRect = { x: 0.08, y: 0.06, w: 0.84, h: 0.88 };
  try {
    const img = await loadImageElement(dataUrl);
    const maxAnalysis = 220;
    const scale = Math.min(1, maxAnalysis / Math.max(img.width || 1, img.height || 1));
    const aw = Math.max(32, Math.round((img.width || 1) * scale));
    const ah = Math.max(32, Math.round((img.height || 1) * scale));

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallbackRect;
    canvas.width = aw;
    canvas.height = ah;
    ctx.drawImage(img, 0, 0, aw, ah);
    const { data } = ctx.getImageData(0, 0, aw, ah);

    // 1. Estimate background RGB/luminance from outer 6% border ring
    const ringX = Math.max(2, Math.round(aw * 0.06));
    const ringY = Math.max(2, Math.round(ah * 0.06));
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;
    let bgCount = 0;

    const luma = new Float32Array(aw * ah);
    for (let y = 0; y < ah; y++) {
      for (let x = 0; x < aw; x++) {
        const idx = (y * aw + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        luma[y * aw + x] = lum;
        if (x < ringX || x >= aw - ringX || y < ringY || y >= ah - ringY) {
          bgR += r;
          bgG += g;
          bgB += b;
          bgCount++;
        }
      }
    }

    if (bgCount === 0) return fallbackRect;
    bgR /= bgCount;
    bgG /= bgCount;
    bgB /= bgCount;
    const bgLum = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;

    // 2. Score every pixel by foreground contrast + local text/edge gradient
    const rowScores = new Float32Array(ah);
    const colScores = new Float32Array(aw);

    for (let y = 1; y < ah - 1; y++) {
      for (let x = 1; x < aw - 1; x++) {
        const p = y * aw + x;
        const idx = p * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = luma[p];

        const grad =
          Math.abs(lum - luma[p - 1]) +
          Math.abs(lum - luma[p + 1]) +
          Math.abs(lum - luma[p - aw]) +
          Math.abs(lum - luma[p + aw]);

        const bgDist =
          (Math.abs(r - bgR) + Math.abs(g - bgG) + Math.abs(b - bgB)) / 3;

        // Reward paper brightness vs darker background, color separation, and ink/line edges
        const paperBoost = lum > bgLum + 18 ? (lum - bgLum) * 0.75 : 0;
        const maxCh = Math.max(r, g, b);
        const minCh = Math.min(r, g, b);
        const lowSatPaper = maxCh > 155 && maxCh - minCh < 48 ? 14 : 0;

        const score =
          (bgDist > 18 ? bgDist : 0) +
          (grad > 28 ? grad * 0.65 : 0) +
          paperBoost +
          lowSatPaper;

        rowScores[y] += score / aw;
        colScores[x] += score / ah;
      }
    }

    const findSpan = (scores: Float32Array): [number, number] | null => {
      const len = scores.length;
      if (len < 10) return null;
      // Smooth with 3-tap window
      const smoothed = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        const prev = scores[Math.max(0, i - 1)];
        const curr = scores[i];
        const next = scores[Math.min(len - 1, i + 1)];
        smoothed[i] = (prev + curr * 2 + next) / 4;
      }
      const sorted = Array.from(smoothed).sort((a, b) => a - b);
      const lowNoise = sorted[Math.floor(len * 0.12)] || 0;
      const peak = sorted[Math.floor(len * 0.9)] || 0;
      const range = peak - lowNoise;
      if (range < 5) return null;

      const thresh = lowNoise + range * 0.24;
      let start = -1;
      let end = -1;
      for (let i = 1; i < len - 1; i++) {
        if (smoothed[i] >= thresh) {
          start = i;
          break;
        }
      }
      for (let i = len - 2; i >= 1; i--) {
        if (smoothed[i] >= thresh) {
          end = i;
          break;
        }
      }
      if (start < 0 || end <= start) return null;
      return [start / len, end / len];
    };

    const ySpan = findSpan(rowScores);
    const xSpan = findSpan(colScores);
    if (!xSpan || !ySpan) return fallbackRect;

    const padX = 0.028;
    const padY = 0.028;
    let x1 = clamp01(xSpan[0] - padX);
    let x2 = clamp01(xSpan[1] + padX);
    let y1 = clamp01(ySpan[0] - padY);
    let y2 = clamp01(ySpan[1] + padY);

    let w = x2 - x1;
    let h = y2 - y1;

    // Guard against implausibly tiny crop or no-op full frame
    if (w < 0.22 || h < 0.22) {
      return fallbackRect;
    }
    if (w > 0.96 && h > 0.96) {
      // Gently trim tiny outer viewfinder border so user still gets a clean crop box they can tweak
      x1 = 0.04;
      y1 = 0.04;
      w = 0.92;
      h = 0.92;
    }

    return normalizeCropRect({ x: x1, y: y1, w, h });
  } catch {
    return fallbackRect;
  }
}

/** Crops the selected rectangle from a data URL and compresses into a compact JPEG (<= 150KB) */
export async function cropAndCompressReceiptDataUrl(
  dataUrl: string,
  cropRect: NormalizedCropRect
): Promise<string> {
  const img = await loadImageElement(dataUrl);
  const iw = img.width || 1;
  const ih = img.height || 1;
  const norm = normalizeCropRect(cropRect);
  const sx = Math.max(0, Math.round(norm.x * iw));
  const sy = Math.max(0, Math.round(norm.y * ih));
  const sw = Math.max(16, Math.round(norm.w * iw));
  const sh = Math.max(16, Math.round(norm.h * ih));
  return compressReceiptCanvasRegion(
    img,
    sx,
    sy,
    Math.min(iw - sx, sw),
    Math.min(ih - sy, sh)
  );
}

/** Compresses a receipt/memo image File client-side into a compact JPEG data URL (<= 140KB) */
export async function compressReceiptImageFile(file: File): Promise<string> {
  const raw = await readReceiptFileForCrop(file);
  const img = await loadImageElement(raw);
  return compressReceiptCanvasRegion(img, 0, 0, img.width || 1, img.height || 1);
}

/** Captures and compresses the current frame from a live camera HTMLVideoElement into a compact JPEG data URL (<= 140KB) */
export function compressReceiptVideoFrame(video: HTMLVideoElement): string {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('ক্যামেরা এখনো প্রস্তুত হয়নি। এক মুহূর্ত পর আবার চেষ্টা করুন।');
  }
  return compressReceiptCanvasRegion(video, 0, 0, vw, vh);
}

/** Normalizes a Bangladeshi phone number for wa.me links */
export function normalizeBdWhatsAppNumber(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, '');
  if (digits.length < 10) return null;
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('01') && digits.length === 11) return `88${digits}`;
  if (digits.startsWith('1') && digits.length === 10) return `880${digits}`;
  return digits;
}

/** Builds a polite Bengali WhatsApp payment reminder for a single member with negative balance */
export function buildMemberDueReminderText(params: {
  messName: string;
  monthKey: string;
  memberName: string;
  dueAmount: number;
  totalPayable: number;
  totalCredit: number;
  openingBalance?: number;
  paymentInfo?: PaymentInfo;
}): string {
  const rows: Array<[string, string]> = [
    ['মোট খরচ (মিল + বিল)', formatTaka(Math.round(params.totalPayable))],
    ['চলতি জমা/বাজার', formatTaka(Math.round(params.totalCredit))],
  ];
  if (params.openingBalance && Math.abs(params.openingBalance) >= 1) {
    rows.push([
      'পূর্বের মাসের জের',
      `${params.openingBalance > 0 ? '+' : '-'}${formatTaka(
        Math.round(Math.abs(params.openingBalance))
      )}`,
    ]);
  }

  const lines: string[] = [
    `আসসালামু আলাইকুম ${params.memberName},`,
    `*${params.messName}* — *${formatBengaliMonth(params.monthKey)}* মাসের মেস হিসাব:`,
    ...wrapCodeBlock(
      formatAlignedTextTable({
        headers: ['বিবরণ', 'টাকা'],
        rows,
        footerRow: ['বর্তমান বকেয়া (দিবে)', formatTaka(Math.round(Math.abs(params.dueAmount)))],
        columns: [
          { align: 'left', minWidth: 18 },
          { align: 'right', minWidth: 8 },
        ],
        colGap: 2,
      })
    ),
  ];

  const payPairs = collectPaymentInfoPairs(params.paymentInfo);
  if (payPairs.length > 0) {
    lines.push(
      '',
      '💳 *টাকা পাঠানোর মাধ্যম:*',
      ...wrapCodeBlock(formatAlignedKeyValueBlock(payPairs, { style: 'colon', minLabelWidth: 6 }))
    );
  }

  lines.push('', 'অনুগ্রহ করে সুবিধামতো সময়ে বকেয়া পরিশোধ করে জানাবেন। ধন্যবাদ! 🙏');
  return lines.join('\n');
}

/** Builds a group WhatsApp reminder listing all unsettled members who owe money */
export function buildBulkDueReminderText(params: {
  messName: string;
  monthKey: string;
  dueMembers: Array<{ name: string; dueAmount: number }>;
  paymentInfo?: PaymentInfo;
}): string {
  const totalDue = params.dueMembers.reduce((s, m) => s + Math.abs(m.dueAmount), 0);
  const rows = params.dueMembers.map((m, i) => [
    `${toBnDigits(i + 1)}.`,
    normalizeCellText(stripMemberSerial(m.name)),
    formatTaka(Math.round(Math.abs(m.dueAmount))),
  ]);

  const lines: string[] = [
    `📢 *${params.messName} — বকেয়া পরিশোধ রিমাইন্ডার*`,
    `📅 মাস: *${formatBengaliMonth(params.monthKey)}*`,
    ...wrapCodeBlock(
      formatAlignedTextTable({
        headers: ['ক্রম', 'মেম্বারের নাম', 'বকেয়া'],
        rows,
        footerRow: ['', 'মোট বকেয়া', formatTaka(Math.round(totalDue))],
        columns: [
          { align: 'right', minWidth: 3 },
          { align: 'left', minWidth: 15, maxWidth: 22 },
          { align: 'right', minWidth: 8 },
        ],
        colGap: 2,
      })
    ),
  ];

  const payPairs = collectPaymentInfoPairs(params.paymentInfo);
  if (payPairs.length > 0) {
    lines.push(
      '',
      '💳 *টাকা পাঠানোর নম্বর:*',
      ...wrapCodeBlock(formatAlignedKeyValueBlock(payPairs, { style: 'colon', minLabelWidth: 6 }))
    );
  }

  lines.push('', 'পরিশোধ করার পর ম্যানেজারকে জানালে “পরিশোধিত” হিসেবে আপডেট করা হবে। ধন্যবাদ!');
  return lines.join('\n');
}

function collectPaymentInfoPairs(paymentInfo?: PaymentInfo): Array<[string, string]> {
  if (!paymentInfo) return [];
  const out: Array<[string, string]> = [];
  if (paymentInfo.bkash?.trim()) out.push(['bKash', paymentInfo.bkash.trim()]);
  if (paymentInfo.nagad?.trim()) out.push(['Nagad', paymentInfo.nagad.trim()]);
  if (paymentInfo.rocket?.trim()) out.push(['Rocket', paymentInfo.rocket.trim()]);
  if (paymentInfo.note?.trim()) out.push(['নোট', paymentInfo.note.trim()]);
  return out;
}
