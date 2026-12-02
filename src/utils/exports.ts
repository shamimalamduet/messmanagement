import * as XLSX from 'xlsx';
import { AppSettings, MealUpdateLog, Member, MonthData } from '../types';
import {
  buildMonthlyPdfSheetData,
  DailySummary,
  MonthlyCalculationResult,
} from './calculations';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatMealNum,
  formatTakaPlain,
  formatTime12Bn,
} from './dateAndFormat';

export function formatUpdateLogSentence(log: MealUpdateLog): string {
  const changesText = log.changes
    .map((c) => {
      const fromStr = c.from === null ? '-' : formatMealNum(c.from);
      const toStr = formatMealNum(c.to);
      return `${c.slotLabel}: ${fromStr} ➔ ${toStr}`;
    })
    .join(', ');

  const tag =
    log.type === 'late'
      ? '⏰ লেট এন্ট্রি'
      : log.type === 'late_update'
      ? '⏰ লেট আপডেট'
      : '🔄 আপডেট';

  return `${log.memberName} মিল আপডেট করেছেন: ${changesText} (${tag} • ${formatTime12Bn(
    log.dhakaTime
  )})`;
}

export function buildDailyReportText(
  dateStr: string,
  summary: DailySummary,
  updateLogs: MealUpdateLog[],
  settings: AppSettings,
  isUpdateMode: boolean
): string {
  const lines: string[] = [];
  const bnDate = formatBengaliDate(dateStr);

  if (isUpdateMode && updateLogs.length > 0) {
    lines.push(`🔄 *আপডেট রিপোর্ট — ${settings.messName}*`);
  } else {
    lines.push(`🍽️ *দৈনিক মিল রিপোর্ট — ${settings.messName}*`);
  }
  lines.push(`📅 তারিখ: ${bnDate}`);
  lines.push('');

  if (isUpdateMode && updateLogs.length > 0) {
    lines.push('⚠️ *সর্বশেষ আপডেট:*');
    const latestLogs = updateLogs.slice(-3).reverse();
    for (const log of latestLogs) {
      lines.push(`• ${formatUpdateLogSentence(log)}`);
    }
    lines.push('');
  }

  lines.push('📊 *মোট মিল সামারি:*');
  lines.push(
    `• সকাল: ${formatMealNum(summary.totalMorning)} | দুপুর: ${formatMealNum(
      summary.totalNoon
    )} | রাত: ${formatMealNum(summary.totalNight)}`
  );
  lines.push(`• *সর্বমোট মিল: ${formatMealNum(summary.grandTotal)}*`);
  lines.push('');

  lines.push('👥 *সদস্য অনুযায়ী তালিকা (সকাল | দুপুর | রাত):*');
  for (const row of summary.rows) {
    const m = formatMealNum(row.morning);
    const n = formatMealNum(row.noon);
    const ni = formatMealNum(row.night);
    lines.push(`${row.member.name} — ${m} | ${n} | ${ni}`);
  }

  if (settings.managerWhatsApp && settings.managerWhatsApp.trim()) {
    lines.push('');
    lines.push(`📞 ম্যানেজার WhatsApp: ${settings.managerWhatsApp.trim()}`);
  }

  return lines.join('\n');
}

export function buildWhatsAppShareUrl(text: string, phoneNumber?: string): string {
  const encoded = encodeURIComponent(text);
  const cleanPhone = (phoneNumber || '').replace(/[^\d]/g, '');
  if (cleanPhone.length >= 10) {
    return `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encoded}`;
  }
  return `https://api.whatsapp.com/send?text=${encoded}`;
}

export function buildMailtoUrl(
  emails: string,
  subject: string,
  body: string
): string {
  const cleanEmails = emails
    .split(',')
    .map((e) => e.trim())
    .filter(Boolean)
    .join(',');
  return `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(
    cleanEmails
  )}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Downloads multi-sheet .xlsx Excel workbook matching the 2-page PDF monthly layout */
export function exportMonthlyExcel(
  calc: MonthlyCalculationResult,
  monthData: MonthData,
  _members: Member[],
  messName: string
): void {
  const wb = XLSX.utils.book_new();
  const pdfData = buildMonthlyPdfSheetData(monthData, calc, 0);
  const memberNames = calc.rows.map((r) => r.member.name);

  // Sheet 1: দৈনিক মিল শিট (Exact Page 1 Matrix: ক্রম | দিন | তারিখ | মেম্বার ১..N | মোট মিল পার ডে)
  const page1Rows: (string | number)[][] = [
    ['ক্রম', 'দিন', 'তারিখ', ...memberNames, 'মোট মিল পার ডে'],
    ['', '', 0, ...calc.rows.map((_, idx) => idx + 1), ''],
    ...pdfData.dailyMatrixRows.map((dRow) => [
      dRow.serial,
      dRow.dayShort,
      dRow.displayDate,
      ...calc.rows.map((mRow) => {
        const val = dRow.mealsByMember[mRow.member.id];
        return val === null || val === undefined ? '' : val;
      }),
      dRow.dayTotal,
    ]),
    ['মোট মিল', '', '', ...calc.rows.map((r) => r.totalMeals), calc.grandMeals],
  ];
  const wsPage1 = XLSX.utils.aoa_to_sheet(page1Rows);
  wsPage1['!cols'] = [
    { wch: 6 },
    { wch: 7 },
    { wch: 12 },
    ...memberNames.map(() => ({ wch: 15 })),
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPage1, 'দৈনিক মিল শিট');

  // Sheet 2: বাজার, মিল, মোট খরচ ও দেনা-পাওনা হিসাব (Exact Page 2 Stacked Tables)
  const slotHeaders = Array.from({ length: pdfData.bazaarSlotCount }, (_, i) => `বাজার ${i + 1} (তারিখ ও টাকা)`);
  const formatShortDate = (iso: string) => {
    const parts = iso.split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0].slice(2)}` : iso;
  };
  const page2Rows: (string | number)[][] = [
    ['বাজার হিসাব (তারিখসহ)'],
    ['ক্রম', 'সদস্য', ...slotHeaders, 'মোট বাজার'],
    ...pdfData.bazaarMemberRows.map((bRow) => [
      bRow.serial,
      bRow.member.name,
      ...Array.from({ length: pdfData.bazaarSlotCount }, (_, i) =>
        bRow.entries[i]
          ? `${formatShortDate(bRow.entries[i].date)} : ${Math.round(bRow.entries[i].amount)}`
          : ''
      ),
      bRow.totalBazaar,
    ]),
    [
      '',
      'পুরো মাসে মোট বাজার',
      ...Array.from({ length: pdfData.bazaarSlotCount }, () => ''),
      calc.totalBazaarCost,
    ],
    [],
    ['মিল হিসাব'],
    ['খাত', ...memberNames, 'মোট'],
    ['কে কত মিল খেয়েছে', ...calc.rows.map((r) => r.totalMeals), calc.grandMeals],
    [
      'কে কত বাজার খরচ করেছে',
      ...calc.rows.map((r) => Math.round(r.totalBazaarSpent)),
      Math.round(calc.totalBazaarCost),
    ],
    [`মিল রেট ${calc.mealRate.toFixed(2)}`],
    [],
    ['মোট খরচের হিসাব'],
    [
      'মিল খরচ পার পার্সন',
      ...calc.rows.map((r) => Math.round(r.mealCost)),
      Math.round(calc.totalBazaarCost),
    ],
    ...calc.expenseHeadCalcs.map((eCalc) => [
      eCalc.head.splitMode === 'meal_eaters'
        ? `${eCalc.head.name} (যারা খেয়েছে: ${eCalc.participatingMemberIds.length} জন)`
        : eCalc.head.name,
      ...calc.rows.map((r) => Math.round(r.fixedCostBreakdown[eCalc.head.id] ?? 0)),
      Math.round(eCalc.effectiveTotal),
    ]),
    [
      'মোট খরচ পার পার্সন',
      ...calc.rows.map((r) => Math.round(r.totalPayable)),
      Math.round(calc.grandTotalCost),
    ],
    [],
    ['দেনা পাওনার হিসাব'],
    [
      'মোট খরচ',
      ...calc.rows.map((r) => Math.round(r.totalPayable)),
      Math.round(calc.grandTotalCost),
    ],
    [
      'বাজার খরচ করেছে',
      ...calc.rows.map((r) => Math.round(r.totalBazaarCredit)),
      Math.round(calc.grandTotalBazaarCredit),
    ],
    [
      'এডভান্স জমা করেছে',
      ...calc.rows.map((r) => Math.round(r.totalAdvanceDeposit)),
      Math.round(calc.grandTotalAdvanceDeposit),
    ],
    [
      'মোট জমা (বাজার + এডভান্স)',
      ...calc.rows.map((r) => Math.round(r.totalCredit)),
      Math.round(calc.grandTotalCredit),
    ],
    ['পাওনা / দেনা', ...calc.rows.map((r) => Math.round(r.balance)), Math.round(calc.messNetBalance)],
    [
      'অবস্থা',
      ...calc.rows.map((r) =>
        Math.round(r.balance) > 0
          ? 'টাকা পাবে'
          : Math.round(r.balance) < 0
          ? 'টাকা দিবে'
          : 'পরিশোধিত'
      ),
      '',
    ],
  ];
  const wsPage2 = XLSX.utils.aoa_to_sheet(page2Rows);
  wsPage2['!cols'] = [
    { wch: 24 },
    ...memberNames.map(() => ({ wch: 15 })),
    { wch: 14 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPage2, 'বাজার ও দেনা পাওনা');

  // Sheet 3: সকাল-দুপুর-রাত সামারি
  const mealSheetRows: (string | number)[][] = [
    [`${messName} — সকাল-দুপুর-রাত সামারি (${formatBengaliMonth(calc.monthKey)})`],
    [],
    ['মেম্বারের নাম', 'মোট সকাল', 'মোট দুপুর', 'মোট রাত', 'সর্বমোট মিল'],
    ...calc.rows.map((r) => [
      r.member.name,
      r.totalMorning,
      r.totalNoon,
      r.totalNight,
      r.totalMeals,
    ]),
    ['সর্বমোট', calc.grandMorning, calc.grandNoon, calc.grandNight, calc.grandMeals],
  ];
  const wsMeals = XLSX.utils.aoa_to_sheet(mealSheetRows);
  wsMeals['!cols'] = [{ wch: 28 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, wsMeals, 'সকাল-দুপুর-রাত সামারি');

  XLSX.writeFile(wb, `monthly-meal-report-${calc.monthKey}.xlsx`);
}

/** Downloads UTF-8 BOM CSV so Bengali renders cleanly in Excel */
export function exportMonthlyCsv(
  calc: MonthlyCalculationResult
): void {
  const headers = [
    'মেম্বারের নাম',
    'মোট সকাল',
    'মোট দুপুর',
    'মোট রাত',
    'সর্বমোট মিল',
    'মিল খরচ (টাকা)',
    'ফিক্সড খরচ (টাকা)',
    'সর্বমোট খরচ (টাকা)',
    'মোট জমা (টাকা)',
    'ব্যালেন্স (টাকা)',
    'অবস্থা',
  ];

  const escapeCsv = (v: string | number) => {
    const s = String(v);
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const lines = [
    headers.map(escapeCsv).join(','),
    ...calc.rows.map((r) =>
      [
        r.member.name,
        r.totalMorning,
        r.totalNoon,
        r.totalNight,
        r.totalMeals,
        formatTakaPlain(r.mealCost),
        formatTakaPlain(r.totalFixedCost),
        formatTakaPlain(r.totalPayable),
        formatTakaPlain(r.totalDeposit),
        formatTakaPlain(r.balance),
        r.balance > 0 ? 'পাবে' : r.balance < 0 ? 'দিবে' : 'পরিশোধিত',
      ]
        .map(escapeCsv)
        .join(',')
    ),
    [
      'সর্বমোট',
      calc.grandMorning,
      calc.grandNoon,
      calc.grandNight,
      calc.grandMeals,
      formatTakaPlain(calc.totalBazaarCost),
      formatTakaPlain(calc.totalFixedExpenses),
      formatTakaPlain(calc.grandTotalCost),
      formatTakaPlain(calc.grandTotalDeposits),
      formatTakaPlain(calc.messNetBalance),
      '',
    ]
      .map(escapeCsv)
      .join(','),
  ];

  // UTF-8 BOM prefix for proper Bengali rendering in Microsoft Excel
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `meal-summary-${calc.monthKey}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Plays a pleasant two-tone reminder chime using Web Audio API */
export function playReminderChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [587.33, 880]; // D5 -> A5 pleasant bell
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + i * 0.18);
      gain.gain.setValueAtTime(0.001, now + i * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.18 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.18);
      osc.stop(now + i * 0.18 + 0.6);
    });
  } catch {
    // Audio playback may be blocked until user interaction; fail silently
  }
}

export function getBorderPortalUrl(): string {
  if (typeof window === 'undefined') return '?mode=border';
  const url = new URL(window.location.href);
  // Strip any trailing /border segment so hosted root or subpath stays valid
  url.pathname = url.pathname.replace(/\/border\/?$/i, '/') || '/';
  url.search = '?mode=border';
  url.hash = '';
  return url.toString();
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

