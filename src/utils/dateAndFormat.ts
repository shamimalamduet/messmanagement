const DHAKA_TZ = 'Asia/Dhaka';

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export const BN_MONTHS = [
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
];

const BN_DAYS = [
  'রবিবার',
  'সোমবার',
  'মঙ্গলবার',
  'বুধবার',
  'বৃহস্পতিবার',
  'শুক্রবার',
  'শনিবার',
];

export function toBnDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => BN_DIGITS[Number(d)]);
}

const BN_TO_EN_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

/** Converts Bengali digits (০-৯) to English digits (0-9) for reliable math parsing */
export function toEnDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BN_TO_EN_MAP[ch] ?? ch);
}

/**
 * Accepts BOTH Bengali (০-৯) and English (0-9) numeric input, strips invalid chars,
 * and immediately normalizes displayed/stored digits into Bengali (০-৯).
 */
export function sanitizeBnNumberInput(raw: string, allowDecimal = true): string {
  const en = toEnDigits(raw);
  let cleaned = '';
  let hasDot = false;
  for (const ch of en) {
    if (ch >= '0' && ch <= '9') {
      cleaned += ch;
    } else if (allowDecimal && ch === '.' && !hasDot) {
      hasDot = true;
      cleaned += '.';
    }
  }
  return toBnDigits(cleaned);
}

/** Parses a string containing Bengali or English digits into a JS number (NaN if empty/invalid) */
export function parseBnOrEnNumber(raw: string): number {
  const en = toEnDigits(raw).trim();
  if (en === '' || en === '.') return Number.NaN;
  return Number(en);
}

export function formatMealNum(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val) || val <= 0) return '-';
  const rounded = Math.round(val * 100) / 100;
  const plain = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(1).replace(/\.0$/, '');
  return toBnDigits(plain);
}

/** Formats aggregate meal totals (shows ০ when total is 0) */
export function formatMealCount(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val) || val <= 0) return '০';
  const rounded = Math.round(val * 100) / 100;
  const plain = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(1).replace(/\.0$/, '');
  return toBnDigits(plain);
}

export function formatTaka(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  const formatted = rounded.toLocaleString('en-IN', {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `৳${toBnDigits(formatted)}`;
}

export function formatTakaPlain(val: number): string {
  const rounded = Math.round(val * 100) / 100;
  return rounded.toFixed(Number.isInteger(rounded) ? 0 : 2);
}

/** Returns YYYY-MM-DD in Asia/Dhaka timezone */
export function getDhakaDateString(dateObj: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dateObj);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/** Returns HH:mm (24h) in Asia/Dhaka timezone */
export function getDhakaTimeString(dateObj: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: DHAKA_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dateObj);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${hour === '24' ? '00' : hour}:${minute}`;
}

/** Returns HH:mm:ss in Asia/Dhaka timezone */
export function getDhakaClockDisplay(dateObj: Date = new Date()): string {
  return new Intl.DateTimeFormat('bn-BD', {
    timeZone: DHAKA_TZ,
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(dateObj);
}

/** Returns YYYY-MM in Asia/Dhaka timezone */
export function getDhakaMonthKey(dateObj: Date = new Date()): string {
  return getDhakaDateString(dateObj).slice(0, 7);
}

/** Formats YYYY-MM-DD into e.g. "৩০ নভেম্বর ২০২৬, সোমবার" */
export function formatBengaliDate(dateStr: string): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const dayName = BN_DAYS[utcDate.getUTCDay()] ?? '';
  const monthName = BN_MONTHS[m - 1] ?? '';
  return `${toBnDigits(d)} ${monthName} ${toBnDigits(y)}, ${dayName}`;
}

/** Formats YYYY-MM into e.g. "নভেম্বর ২০২৬" */
export function formatBengaliMonth(monthKey: string): string {
  if (!monthKey || !/^\d{4}-\d{2}$/.test(monthKey)) return monthKey;
  const [y, m] = monthKey.split('-').map(Number);
  const monthName = BN_MONTHS[m - 1] ?? '';
  return `${monthName} ${toBnDigits(y)}`;
}

/** Formats 24h HH:mm into readable Bengali time e.g. "সকাল ১০:০০" or "বিকাল ৫:০০" */
export function formatTime12Bn(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h < 5 ? 'রাত' : h < 12 ? 'সকাল' : h < 16 ? 'দুপুর' : h < 19 ? 'বিকাল' : 'রাত';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const minPad = String(m).padStart(2, '0');
  return `${period} ${toBnDigits(h12)}:${toBnDigits(minPad)}`;
}

/** Converts HH:mm string to minutes since midnight */
export function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.trim().split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

/**
 * Checks whether submitting meals for `targetDate` right now (in Asia/Dhaka)
 * is considered a Late Entry based on configured cut-off times & morning deadline.
 */
export function checkIsLateEntry(
  targetDate: string,
  cutoffTimes: string[],
  morningDeadline: string,
  submittedSlots: { morning?: boolean; noon?: boolean; night?: boolean }
): { isLate: boolean; passedCutoff?: string } {
  const todayDhaka = getDhakaDateString();
  // Past dates are always retroactive updates/late; future dates are on-time
  if (targetDate > todayDhaka) {
    return { isLate: false };
  }
  if (targetDate < todayDhaka) {
    return { isLate: true, passedCutoff: 'পূর্বের তারিখ' };
  }

  const nowMins = timeToMinutes(getDhakaTimeString());
  const sortedCutoffs = cutoffTimes
    .map((t) => ({ raw: t.trim(), mins: timeToMinutes(t) }))
    .filter((t) => t.mins >= 0)
    .sort((a, b) => a.mins - b.mins);

  // Check slot-specific cut-offs if 3 standard cut-offs are configured (e.g. 08:30, 10:00, 17:00)
  if (sortedCutoffs.length >= 3) {
    if (submittedSlots.morning && nowMins > sortedCutoffs[0].mins) {
      return { isLate: true, passedCutoff: sortedCutoffs[0].raw };
    }
    if (submittedSlots.noon && nowMins > sortedCutoffs[1].mins) {
      return { isLate: true, passedCutoff: sortedCutoffs[1].raw };
    }
    if (submittedSlots.night && nowMins > sortedCutoffs[2].mins) {
      return { isLate: true, passedCutoff: sortedCutoffs[2].raw };
    }
  }

  // Fallback / primary morning deadline check (e.g. 10:00 AM)
  const primaryMins = timeToMinutes(morningDeadline || '10:00');
  if (primaryMins >= 0 && nowMins > primaryMins) {
    // Find latest passed cutoff
    const passed = [...sortedCutoffs].reverse().find((c) => nowMins > c.mins);
    return { isLate: true, passedCutoff: passed ? passed.raw : morningDeadline };
  }

  return { isLate: false };
}

/** Shifts a YYYY-MM-DD string by `deltaDays` */
export function shiftDateString(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function getNextMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (m === 12) return `${y + 1}-01`;
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}
