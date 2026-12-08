import { BazaarRosterConfig, MealLeave, Member, PaymentInfo } from '../types';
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

/** Builds a fixed-width column-aligned Bengali WhatsApp schedule for a month's bazaar duty roster */
export function buildMonthlyRosterWhatsAppText(params: {
  messName: string;
  monthKey: string;
  members: Member[];
  roster: BazaarRosterConfig;
  mealLeaves?: MealLeave[];
}): string {
  const [yStr, mStr] = params.monthKey.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const daysInMonth = new Date(y, m, 0).getDate();
  const bnDays = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

  const lines: string[] = [
    `📅 *${params.messName} — বাজার ডিউটি রোস্টার*`,
    `মাস: *${formatBengaliMonth(params.monthKey)}*`,
  ];

  const rows: string[][] = [];
  let hasAlternateActing = false;
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${yStr}-${mStr}-${String(d).padStart(2, '0')}`;
    const duty = getBazaarDutyMember(dateStr, params.members, params.roster, params.mealLeaves);
    if (!duty.isScheduled || !duty.primaryMember) continue;
    const dayName = bnDays[new Date(y, m - 1, d).getDay()];
    const dateCol = `${toBnDigits(String(d).padStart(2, '0'))} (${dayName})`;
    const pName = stripMemberSerial(duty.primaryMember.name);
    const aName = duty.alternateMember ? stripMemberSerial(duty.alternateMember.name) : '-';
    if (duty.isAlternateActing && duty.alternateMember) {
      hasAlternateActing = true;
      rows.push([dateCol, `${aName}*`, `${pName} (ছুটি)`]);
    } else {
      rows.push([dateCol, pName, aName]);
    }
  }

  if (rows.length === 0) {
    lines.push('এই মাসে কোনো বাজার তারিখ নির্ধারিত নেই।');
  } else {
    const tableLines = formatAlignedTextTable({
      headers: ['তারিখ', 'দায়িত্বে', 'বিকল্প'],
      rows,
      footerRow: ['মোট দিন', `${toBnDigits(rows.length)} দিন`, ''],
      columns: [
        { align: 'left', minWidth: 9 },
        { align: 'left', minWidth: 11, maxWidth: 16, equalGroup: 'person' },
        { align: 'left', minWidth: 11, maxWidth: 16, equalGroup: 'person' },
      ],
      colGap: 2,
    });
    lines.push(...wrapCodeBlock(tableLines));
  }

  if (hasAlternateActing) {
    lines.push('_(*) মূল বাজারকারী মেসে না থাকায় বিকল্প সদস্য দায়িত্বে আছেন।_');
  }
  lines.push(
    `_বিঃদ্রঃ মূল বাজারকারী মেসে না থাকলে স্বয়ংক্রিয়ভাবে বিকল্প (অলটারনেট) সদস্যের দায়িত্ব হবে।_`
  );
  return lines.join('\n');
}

function compressReceiptSource(
  source: HTMLImageElement | HTMLVideoElement,
  sourceWidth: number,
  sourceHeight: number
): string {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ক্যানভাস তৈরি করা যায়নি।');

  const maxSideAttempts = [820, 640, 480];
  const qualityAttempts = [0.68, 0.54, 0.42];
  const MAX_CHARS = 150000;

  const w = Math.max(1, sourceWidth);
  const h = Math.max(1, sourceHeight);

  for (const maxSide of maxSideAttempts) {
    const scale = Math.min(1, maxSide / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

    for (const q of qualityAttempts) {
      const out = canvas.toDataURL('image/jpeg', q);
      if (out.length <= MAX_CHARS) {
        return out;
      }
    }
  }

  throw new Error('ছবিটি অনেক বড় — অনুগ্রহ করে ছোট বা কম রেজোলিউশনের ছবি দিন।');
}

/** Compresses a receipt/memo image File client-side into a compact JPEG data URL (<= 140KB) */
export async function compressReceiptImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('শুধুমাত্র ছবির ফাইল (JPG, PNG, WebP) আপলোড করা যাবে।');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ছবি পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ছবিটি সঠিক নয়।'));
    el.src = dataUrl;
  });

  return compressReceiptSource(img, img.width || 1, img.height || 1);
}

/** Captures and compresses the current frame from a live camera HTMLVideoElement into a compact JPEG data URL (<= 140KB) */
export function compressReceiptVideoFrame(video: HTMLVideoElement): string {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) {
    throw new Error('ক্যামেরা এখনো প্রস্তুত হয়নি। এক মুহূর্ত পর আবার চেষ্টা করুন।');
  }
  return compressReceiptSource(video, vw, vh);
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
