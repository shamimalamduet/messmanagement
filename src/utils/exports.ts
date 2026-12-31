import * as XLSX from 'xlsx';
import {
  AppSettings,
  BazaarEntry,
  DepositEntry,
  MealUpdateLog,
  Member,
  MonthData,
} from '../types';
import {
  buildMonthlyPdfSheetData,
  DailySummary,
  MonthlyCalculationResult,
} from './calculations';
import {
  formatBengaliDate,
  formatBengaliMonth,
  formatMealCount,
  formatMealNum,
  formatTaka,
  formatTakaPlain,
  formatTime12Bn,
  getDhakaClockDisplay,
  toBnDigits,
} from './dateAndFormat';
import {
  formatAlignedKeyValueBlock,
  formatAlignedTextTable,
  normalizeCellText,
  ReportTextFormat,
  stripMemberSerial,
  wrapCodeBlock,
} from './textTable';

export function formatUpdateLogSentence(log: MealUpdateLog): string {
  const changesText = log.changes
    .map((c) => {
      const fromStr = c.from === null || c.from <= 0 ? '-' : formatMealNum(c.from);
      const toStr = c.to === null || c.to <= 0 ? '-' : formatMealNum(c.to);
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

export type DailyReportTextFormat = ReportTextFormat;

export function buildDailyReportText(
  dateStr: string,
  summary: DailySummary,
  updateLogs: MealUpdateLog[],
  settings: AppSettings,
  isUpdateMode: boolean,
  options?: { format?: DailyReportTextFormat; includeUpdateLogs?: boolean }
): string {
  const format: DailyReportTextFormat = options?.format ?? 'whatsapp';
  const includeUpdateLogs = Boolean(options?.includeUpdateLogs);
  const isEmail = format === 'email';
  const bold = (text: string) => (isEmail ? text : `*${text}*`);

  const lines: string[] = [];
  const bnDate = formatBengaliDate(dateStr);

  lines.push(`🍽️ ${bold(`দৈনিক মিল রিপোর্ট — ${settings.messName}`)}`);
  lines.push(`📅 তারিখ: ${bnDate}`);
  lines.push(
    `👥 এন্ট্রি: ${toBnDigits(summary.enteredCount)}/${toBnDigits(summary.activeMemberCount)} জন`
  );
  lines.push('━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  lines.push(`📊 ${bold('মোট মিল সামারি:')}`);
  lines.push(
    ...wrapCodeBlock(
      formatAlignedTextTable({
        headers: ['সকাল', 'দুপুর', 'রাত', 'সর্বমোট'],
        rows: [
          [
            formatMealCount(summary.totalMorning),
            formatMealCount(summary.totalNoon),
            formatMealCount(summary.totalNight),
            formatMealCount(summary.grandTotal),
          ],
        ],
        columns: [
          { align: 'center', minWidth: 5, equalGroup: 'sum' },
          { align: 'center', minWidth: 5, equalGroup: 'sum' },
          { align: 'center', minWidth: 5, equalGroup: 'sum' },
          { align: 'center', minWidth: 5, equalGroup: 'sum' },
        ],
        format,
        colGap: 1,
      }),
      format
    )
  );
  lines.push('');

  lines.push(`📋 ${bold('সদস্য অনুযায়ী মিল তালিকা:')}`);

  const bodyRows: string[][] = summary.rows.map((row) => {
    const label = normalizeCellText(row.member.name);
    const m = formatMealNum(row.morning);
    const n = formatMealNum(row.noon);
    const ni = formatMealNum(row.night);
    const tot = row.hasAnyEntry ? formatMealNum(row.total) : '-';
    return [label, m, n, ni, tot];
  });

  const totalRow: string[] = [
    'সর্বমোট মিল',
    formatMealCount(summary.totalMorning),
    formatMealCount(summary.totalNoon),
    formatMealCount(summary.totalNight),
    formatMealCount(summary.grandTotal),
  ];

  const tableLines = formatAlignedTextTable({
    headers: ['মেম্বারের নাম', 'সকাল', 'দুপুর', 'রাত', 'মোট'],
    rows: bodyRows,
    footerRow: totalRow,
    columns: [
      { align: 'left', minWidth: 14, maxWidth: 14 },
      { align: 'center', minWidth: 4 },
      { align: 'center', minWidth: 4 },
      { align: 'center', minWidth: 4 },
      { align: 'center', minWidth: 4 },
    ],
    format,
    colGap: 1,
  });

  lines.push(...wrapCodeBlock(tableLines, format));

  if (includeUpdateLogs && isUpdateMode && updateLogs.length > 0) {
    lines.push('');
    lines.push(`⚠️ ${bold('সর্বশেষ মিল পরিবর্তন:')}`);
    const latestLogs = updateLogs.slice(-5).reverse();
    for (const log of latestLogs) {
      lines.push(`• ${formatUpdateLogSentence(log)}`);
    }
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
    return `https://wa.me/${cleanPhone}?text=${encoded}`;
  }
  return `https://wa.me/?text=${encoded}`;
}

export function sanitizeWhatsAppGroupUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withScheme);
    const host = u.hostname.toLowerCase();
    if (
      host !== 'chat.whatsapp.com' &&
      host !== 'wa.me' &&
      host !== 'api.whatsapp.com'
    ) {
      return '';
    }
    const clean = `https://${host}${u.pathname}${u.search}`;
    if (
      !/^https:\/\/(chat\.whatsapp\.com|wa\.me|api\.whatsapp\.com)\/[A-Za-z0-9_\-?=&/%.+]+$/.test(
        clean
      )
    ) {
      return '';
    }
    return clean.slice(0, 300);
  } catch {
    return '';
  }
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
        return val === null || val === undefined || val <= 0 ? '-' : val;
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
    ...(calc.grandTotalGasCredit > 0
      ? [
          [
            'গ্যাস বাবদ দিয়েছে',
            ...calc.rows.map((r) => Math.round(r.totalGasCredit)),
            Math.round(calc.grandTotalGasCredit),
          ],
        ]
      : []),
    [
      'এডভান্স জমা করেছে',
      ...calc.rows.map((r) => Math.round(r.totalAdvanceDeposit)),
      Math.round(calc.grandTotalAdvanceDeposit),
    ],
    [
      calc.grandTotalGasCredit > 0
        ? 'মোট জমা (বাজার + গ্যাস + এডভান্স)'
        : 'মোট জমা (বাজার + এডভান্স)',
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

let sharedAudioCtx: AudioContext | null = null;

function getOrCreateAudioCtx(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/** Unlocks Web Audio on user interaction so scheduled/push notification sounds play reliably */
export function ensureNotificationAudioUnlocked(): void {
  const ctx = getOrCreateAudioCtx();
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore audio unlock errors
  }
}

/** Plays a pleasant three-tone reminder chime using Web Audio API */
export function playReminderChime(): void {
  try {
    const ctx = getOrCreateAudioCtx();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const now = ctx.currentTime + 0.02;

    const notes = [587.33, 739.99, 880, 1174.66]; // D5 -> F#5 -> A5 -> D6 chime
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.14);
      gain.gain.setValueAtTime(0.001, now + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.24, now + i * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.14 + 0.55);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.14);
      osc.stop(now + i * 0.14 + 0.6);
    });

    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([160, 70, 160]);
    }
  } catch {
    // Audio playback may be blocked until user interaction; fail silently
  }
}

export function getBorderPortalUrl(): string {
  if (typeof window === 'undefined') return '/border/';
  const url = new URL(window.location.href);
  url.pathname = '/border/';
  url.search = '';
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

export interface DailyReportPngPayload {
  dateStr: string;
  summary: DailySummary;
  updateLogs: MealUpdateLog[];
  settings: AppSettings;
  isUpdateMode: boolean;
  clockDisplay: string;
}

export interface CapturedReportPng {
  blob: Blob;
  dataUrl: string;
  fileName: string;
}

function escapeHtmlText(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wrapCanvasTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function createMobilePortraitReportElement(payload: DailyReportPngPayload): HTMLDivElement {
  const { dateStr, summary, updateLogs, settings, isUpdateMode, clockDisplay } = payload;
  const latestLogs = isUpdateMode ? updateLogs.slice(-5).reverse() : [];
  const accentBg = '#1a73e8';
  const totalBg = '#eff6ff';
  const totalBd = '#bfdbfe';
  const totalLabelColor = '#1e40af';
  const totalValColor = '#1a73e8';

  const wrapper = document.createElement('div');
  wrapper.setAttribute('data-portrait-report-capture', 'true');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-10000px';
  wrapper.style.top = '0';
  wrapper.style.width = '430px';
  wrapper.style.minHeight = '760px';
  wrapper.style.backgroundColor = '#ffffff';
  wrapper.style.color = '#0f172a';
  wrapper.style.fontFamily = "'Hind Siliguri', sans-serif";
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.border = '1px solid #cbd5e1';
  wrapper.style.overflow = 'hidden';

  const logsHtml =
    isUpdateMode && latestLogs.length > 0
      ? `
      <div style="background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:12px 14px;margin-top:14px;color:#334155;">
        <div style="font-size:13.5px;font-weight:700;margin-bottom:6px;line-height:1.35;color:#0f172a;">
          ⚠️ সর্বশেষ মিল পরিবর্তন / লেট এন্ট্রি:
        </div>
        <div style="display:flex;flex-direction:column;gap:5px;">
          ${latestLogs
            .map(
              (log) =>
                `<div style="font-size:13px;font-weight:500;line-height:1.45;color:#334155;">• ${escapeHtmlText(
                  formatUpdateLogSentence(log)
                )}</div>`
            )
            .join('')}
        </div>
      </div>
    `
      : '';

  const rowsHtml = summary.rows
    .map((row, index) => {
      const bg = index % 2 === 0 ? '#ffffff' : '#f8fafc';
      const borderB = index < summary.rows.length - 1 ? '1px solid #e2e8f0' : 'none';
      const lateBadge = row.isLate
        ? `<span style="margin-left:5px;font-size:11.5px;color:#b45309;font-weight:700;">(⏰ লেট)</span>`
        : '';
      const cellStyle = (val: number | null) =>
        `text-align:center;padding:10px 6px;font-size:14.5px;color:${
          val !== null ? '#0f172a' : '#475569'
        };font-weight:${val !== null ? 700 : 500};font-variant-numeric:tabular-nums;`;

      return `
        <tr style="background-color:${bg};border-bottom:${borderB};">
          <td style="padding:10px 10px;font-size:14px;font-weight:600;color:#0f172a;line-height:1.35;">
            ${escapeHtmlText(row.member.name)}${lateBadge}
          </td>
          <td style="${cellStyle(row.morning)}">${escapeHtmlText(formatMealNum(row.morning))}</td>
          <td style="${cellStyle(row.noon)}">${escapeHtmlText(formatMealNum(row.noon))}</td>
          <td style="${cellStyle(row.night)}">${escapeHtmlText(formatMealNum(row.night))}</td>
        </tr>
      `;
    })
    .join('');

  wrapper.innerHTML = `
    <div style="background-color:${accentBg};color:#ffffff;padding:20px 18px 18px 18px;">
      <div style="font-size:22px;font-weight:700;line-height:1.35;">
        ${isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট'}
      </div>
      <div style="font-size:14px;font-weight:600;color:#f8fafc;margin-top:4px;line-height:1.35;">
        ${escapeHtmlText(settings.messName)}
      </div>
      <div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.28);display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13.5px;font-weight:600;color:#ffffff;">
        <span>📅 ${escapeHtmlText(formatBengaliDate(dateStr))}</span>
        <span style="background-color:rgba(255,255,255,0.2);padding:3px 9px;border-radius:8px;white-space:nowrap;">
          এন্ট্রি: ${escapeHtmlText(toBnDigits(summary.enteredCount))}/${escapeHtmlText(
    toBnDigits(summary.activeMemberCount)
  )} জন
        </span>
      </div>
    </div>

    <div style="padding:16px;background-color:#ffffff;display:flex;flex-direction:column;flex:1 1 auto;">
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:16px;">
        <div style="background-color:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:10px 8px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#92400e;">সকাল</div>
          <div style="font-size:24px;font-weight:700;color:#b45309;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2;">
            ${escapeHtmlText(formatMealCount(summary.totalMorning))}
          </div>
        </div>
        <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:10px 8px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#065f46;">দুপুর</div>
          <div style="font-size:24px;font-weight:700;color:#047857;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2;">
            ${escapeHtmlText(formatMealCount(summary.totalNoon))}
          </div>
        </div>
        <div style="background-color:#eef2ff;border:1px solid #c7d2fe;border-radius:12px;padding:10px 8px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#3730a3;">রাত</div>
          <div style="font-size:24px;font-weight:700;color:#4338ca;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2;">
            ${escapeHtmlText(formatMealCount(summary.totalNight))}
          </div>
        </div>
        <div style="background-color:${totalBg};border:1px solid ${totalBd};border-radius:12px;padding:10px 8px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:${totalLabelColor};">সর্বমোট মিল</div>
          <div style="font-size:24px;font-weight:700;color:${totalValColor};margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2;">
            ${escapeHtmlText(formatMealCount(summary.grandTotal))}
          </div>
        </div>
      </div>

      <div style="border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="background-color:#f1f5f9;color:#0f172a;border-bottom:1.5px solid #cbd5e1;">
              <th style="text-align:left;padding:10px;font-size:13.5px;font-weight:700;width:55%;">মেম্বারের নাম</th>
              <th style="text-align:center;padding:10px 6px;font-size:13.5px;font-weight:700;width:15%;">সকাল</th>
              <th style="text-align:center;padding:10px 6px;font-size:13.5px;font-weight:700;width:15%;">দুপুর</th>
              <th style="text-align:center;padding:10px 6px;font-size:13.5px;font-weight:700;width:15%;">রাত</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr style="background-color:#f1f5f9;border-top:2px solid #94a3b8;font-weight:700;color:#0f172a;">
              <td style="padding:11px 10px;font-size:14px;">সর্বমোট মিল</td>
              <td style="text-align:center;padding:11px 6px;font-size:15px;font-variant-numeric:tabular-nums;">
                ${escapeHtmlText(formatMealCount(summary.totalMorning))}
              </td>
              <td style="text-align:center;padding:11px 6px;font-size:15px;font-variant-numeric:tabular-nums;">
                ${escapeHtmlText(formatMealCount(summary.totalNoon))}
              </td>
              <td style="text-align:center;padding:11px 6px;font-size:15px;font-variant-numeric:tabular-nums;">
                ${escapeHtmlText(formatMealCount(summary.totalNight))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      ${logsHtml}

      <div style="margin-top:auto;padding-top:16px;display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:600;color:#475569;border-top:1px dashed #e2e8f0;margin-top:16px;">
        <span>তৈরির সময়: ${escapeHtmlText(clockDisplay)} (ঢাকা)</span>
        <span>মোট মিল: ${escapeHtmlText(formatMealCount(summary.grandTotal))}</span>
      </div>
    </div>
  `;

  return wrapper;
}

function renderDailyReportCanvasFallback(payload: DailyReportPngPayload): HTMLCanvasElement {
  const { dateStr, summary, updateLogs, settings, isUpdateMode, clockDisplay } = payload;
  const scale = 3;
  const width = 430;
  const pad = 16;
  const latestLogs = isUpdateMode ? updateLogs.slice(-5).reverse() : [];
  const font = "'Hind Siliguri', sans-serif";

  // Pre-measure wrapped update log lines for crisp portrait layout
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  const wrappedLogLines: string[] = [];
  if (mCtx && latestLogs.length > 0) {
    mCtx.font = `500 13px ${font}`;
    latestLogs.forEach((log) => {
      const sentence = `• ${formatUpdateLogSentence(log)}`;
      wrappedLogLines.push(...wrapCanvasTextLines(mCtx, sentence, width - pad * 2 - 24));
    });
  }

  const headerHeight = 114;
  const logBoxHeight =
    isUpdateMode && wrappedLogLines.length > 0 ? 42 + wrappedLogLines.length * 20 : 0;
  const statsGridHeight = 72 * 2 + 10; // 2x2 grid for portrait readability
  const rowHeight = 40;
  const tableHeaderHeight = 40;
  const tableFooterHeight = 42;
  const footerStampHeight = 42;

  const contentHeight =
    headerHeight +
    pad +
    (logBoxHeight > 0 ? logBoxHeight + 14 : 0) +
    statsGridHeight +
    16 +
    tableHeaderHeight +
    summary.rows.length * rowHeight +
    tableFooterHeight +
    footerStampHeight +
    pad;

  const totalHeight = Math.max(760, contentHeight);

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.scale(scale, scale);

  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);

  // Header Banner (Always Normal Blue #1a73e8)
  ctx.fillStyle = '#1a73e8';
  ctx.fillRect(0, 0, width, headerHeight);

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 22px ${font}`;
  ctx.textBaseline = 'top';
  ctx.fillText(isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট', pad, 16);

  ctx.font = `600 14px ${font}`;
  ctx.fillText(settings.messName, pad, 46);

  // Divider line in header
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(pad, 74);
  ctx.lineTo(width - pad, 74);
  ctx.stroke();

  ctx.font = `600 13.5px ${font}`;
  ctx.fillText(`📅 ${formatBengaliDate(dateStr)}`, pad, 84);
  ctx.textAlign = 'right';
  ctx.fillText(
    `এন্ট্রি: ${toBnDigits(summary.enteredCount)}/${toBnDigits(summary.activeMemberCount)} জন`,
    width - pad,
    84
  );
  ctx.textAlign = 'left';

  let y = headerHeight + pad;

  // 2x2 Summary Stat Boxes for Mobile Portrait
  const statGap = 10;
  const statW = (width - pad * 2 - statGap) / 2;
  const statH = 72;
  const stats = [
    { label: 'সকাল', val: formatMealCount(summary.totalMorning), bg: '#fffbeb', bd: '#fde68a', lc: '#92400e', vc: '#b45309' },
    { label: 'দুপুর', val: formatMealCount(summary.totalNoon), bg: '#ecfdf5', bd: '#a7f3d0', lc: '#065f46', vc: '#047857' },
    { label: 'রাত', val: formatMealCount(summary.totalNight), bg: '#eef2ff', bd: '#c7d2fe', lc: '#3730a3', vc: '#4338ca' },
    {
      label: 'সর্বমোট মিল',
      val: formatMealCount(summary.grandTotal),
      bg: '#eff6ff',
      bd: '#bfdbfe',
      lc: '#1e40af',
      vc: '#1a73e8',
    },
  ];
  stats.forEach((st, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const sx = pad + col * (statW + statGap);
    const sy = y + row * (statH + statGap);

    ctx.fillStyle = st.bg;
    ctx.strokeStyle = st.bd;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(sx, sy, statW, statH, 12);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = st.lc;
    ctx.font = `700 13px ${font}`;
    ctx.fillText(st.label, sx + statW / 2, sy + 11);
    ctx.fillStyle = st.vc;
    ctx.font = `700 24px ${font}`;
    ctx.fillText(st.val, sx + statW / 2, sy + 34);
  });
  ctx.textAlign = 'left';
  y += statsGridHeight + 16;

  // Table
  const tableX = pad;
  const tableW = width - pad * 2;
  const colSlotW = 58;
  const colNameW = tableW - colSlotW * 3;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(tableX, y, tableW, tableHeaderHeight);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(tableX, y, tableW, tableHeaderHeight);

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText('মেম্বারের নাম', tableX + 10, y + 12);
  ctx.textAlign = 'center';
  ctx.fillText('সকাল', tableX + colNameW + colSlotW * 0.5, y + 12);
  ctx.fillText('দুপুর', tableX + colNameW + colSlotW * 1.5, y + 12);
  ctx.fillText('রাত', tableX + colNameW + colSlotW * 2.5, y + 12);
  ctx.textAlign = 'left';
  y += tableHeaderHeight;

  summary.rows.forEach((row, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(tableX, y, tableW, rowHeight);
    ctx.strokeStyle = '#e2e8f0';
    ctx.strokeRect(tableX, y, tableW, rowHeight);

    ctx.fillStyle = '#0f172a';
    ctx.font = `600 13.5px ${font}`;
    const nameLabel = row.isLate ? `${row.member.name} (⏰ লেট)` : row.member.name;
    ctx.fillText(nameLabel, tableX + 10, y + 12);

    ctx.textAlign = 'center';
    const slots = [row.morning, row.noon, row.night];
    slots.forEach((val, sIdx) => {
      ctx.fillStyle = val !== null ? '#0f172a' : '#475569';
      ctx.font = `${val !== null ? 700 : 500} 14px ${font}`;
      ctx.fillText(formatMealNum(val), tableX + colNameW + colSlotW * (sIdx + 0.5), y + 12);
    });
    ctx.textAlign = 'left';
    y += rowHeight;
  });

  // Footer totals row
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(tableX, y, tableW, tableFooterHeight);
  ctx.strokeStyle = '#94a3b8';
  ctx.strokeRect(tableX, y, tableW, tableFooterHeight);

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 14px ${font}`;
  ctx.fillText('সর্বমোট মিল', tableX + 10, y + 13);
  ctx.textAlign = 'center';
  ctx.font = `700 15px ${font}`;
  ctx.fillText(formatMealCount(summary.totalMorning), tableX + colNameW + colSlotW * 0.5, y + 12);
  ctx.fillText(formatMealCount(summary.totalNoon), tableX + colNameW + colSlotW * 1.5, y + 12);
  ctx.fillText(formatMealCount(summary.totalNight), tableX + colNameW + colSlotW * 2.5, y + 12);
  ctx.textAlign = 'left';
  y += tableFooterHeight;

  // Update logs box placed at bottom of report (below member table)
  if (logBoxHeight > 0) {
    y += 14;
    ctx.fillStyle = '#f8fafc';
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pad, y, width - pad * 2, logBoxHeight, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 13.5px ${font}`;
    ctx.fillText('⚠️ সর্বশেষ মিল পরিবর্তন / লেট এন্ট্রি:', pad + 12, y + 12);

    ctx.fillStyle = '#334155';
    ctx.font = `500 13px ${font}`;
    wrappedLogLines.forEach((line, i) => {
      ctx.fillText(line, pad + 12, y + 36 + i * 20);
    });
    y += logBoxHeight;
  }

  // Footer stamp pinned near bottom for balanced portrait ratio
  const stampY = Math.max(y + 16, totalHeight - 32);
  ctx.fillStyle = '#475569';
  ctx.font = `600 12px ${font}`;
  ctx.fillText(`তৈরির সময়: ${clockDisplay} (ঢাকা)`, pad, stampY);
  ctx.textAlign = 'right';
  ctx.fillText(`মোট মিল: ${formatMealCount(summary.grandTotal)}`, width - pad, stampY);
  ctx.textAlign = 'left';

  return canvas;
}

export async function captureReportCardPng(
  _element: HTMLElement | null,
  fallbackPayload: DailyReportPngPayload
): Promise<CapturedReportPng> {
  const fileName = `${
    fallbackPayload.isUpdateMode ? 'update-meal-report' : 'daily-meal-report'
  }-portrait-${fallbackPayload.dateStr}.png`;

  let canvas: HTMLCanvasElement | null = null;
  let offscreenEl: HTMLDivElement | null = null;

  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
    offscreenEl = createMobilePortraitReportElement(fallbackPayload);
    document.body.appendChild(offscreenEl);

    const { default: html2canvas } = await import('html2canvas');
    canvas = await html2canvas(offscreenEl, {
      scale: 3,
      useCORS: true,
      backgroundColor: '#ffffff',
      width: 430,
      windowWidth: 430,
      logging: false,
      onclone: (clonedDoc) => {
        // Strip Tailwind v4 stylesheets using oklch/oklab/color-mix so html2canvas 1.4.1 never crashes.
        clonedDoc.querySelectorAll('style').forEach((styleEl) => {
          const text = styleEl.textContent || '';
          if (/oklch|oklab|color-mix|@property/i.test(text)) {
            styleEl.remove();
          }
        });
        clonedDoc.querySelectorAll('link[rel="stylesheet"]').forEach((linkEl) => {
          const href = linkEl.getAttribute('href') || '';
          if (!href.includes('fonts.googleapis.com')) {
            linkEl.remove();
          }
        });
        clonedDoc.body.style.backgroundColor = '#ffffff';
        clonedDoc.body.style.color = '#0f172a';
        clonedDoc.body.style.fontFamily = "'Hind Siliguri', sans-serif";
      },
    });
  } catch (err) {
    console.warn('html2canvas portrait capture failed, using Canvas 2D portrait fallback:', err);
    canvas = null;
  } finally {
    if (offscreenEl && offscreenEl.parentNode) {
      offscreenEl.parentNode.removeChild(offscreenEl);
    }
  }

  if (!canvas) {
    canvas = renderDailyReportCanvasFallback(fallbackPayload);
  }

  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png', 1.0)
  );
  if (!blob) {
    throw new Error('Failed to encode PNG blob');
  }

  return { blob, dataUrl, fileName };
}

// ============================================================================
// SHARED PNG DOWNLOAD & DIRECT WHATSAPP SHARE UTILITIES
// ============================================================================

export function triggerPngDownload(dataUrl: string, fileName: string): void {
  const link = document.createElement('a');
  link.download = fileName;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function copyPngBlobToClipboard(blob: Blob): Promise<boolean> {
  try {
    if (navigator.clipboard && 'ClipboardItem' in window) {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export interface WhatsAppPngShareOutcome {
  status: 'shared_native' | 'aborted' | 'fallback_downloaded';
  copiedToClipboard: boolean;
  whatsappUrl: string;
  directManagerWaUrl: string | null;
}

export async function sharePngDirectlyToWhatsApp(params: {
  captured: CapturedReportPng;
  title: string;
  shareCaption: string;
  whatsappText: string;
  managerWhatsApp?: string;
}): Promise<WhatsAppPngShareOutcome> {
  const { captured, title, shareCaption, whatsappText, managerWhatsApp } = params;
  const whatsappUrl = buildWhatsAppShareUrl(whatsappText);
  const cleanMgr = (managerWhatsApp || '').trim();
  const directManagerWaUrl = cleanMgr ? buildWhatsAppShareUrl(whatsappText, cleanMgr) : null;

  const pngFile = new File([captured.blob], captured.fileName, { type: 'image/png' });
  const nav = navigator as Navigator & {
    canShare?: (data?: ShareData) => boolean;
  };

  if (typeof nav.share === 'function' && nav.canShare?.({ files: [pngFile] })) {
    try {
      await nav.share({
        files: [pngFile],
        title,
        text: shareCaption,
      });
      return {
        status: 'shared_native',
        copiedToClipboard: false,
        whatsappUrl,
        directManagerWaUrl,
      };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          status: 'aborted',
          copiedToClipboard: false,
          whatsappUrl,
          directManagerWaUrl,
        };
      }
      // Fall through to clipboard + download + direct WhatsApp link
    }
  }

  const copiedToClipboard = await copyPngBlobToClipboard(captured.blob);
  triggerPngDownload(captured.dataUrl, captured.fileName);

  return {
    status: 'fallback_downloaded',
    copiedToClipboard,
    whatsappUrl,
    directManagerWaUrl,
  };
}

/** Captures an offscreen HTML card element via html2canvas cleanly without Tailwind oklch issues */
async function captureOffscreenHtmlCard(
  element: HTMLDivElement,
  width: number,
  fileName: string,
  fallbackRenderer: () => HTMLCanvasElement
): Promise<CapturedReportPng> {
  let canvas: HTMLCanvasElement | null = null;
  try {
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready;
    }
    document.body.appendChild(element);

    const { default: html2canvas } = await import('html2canvas');
    const measuredH = Math.max(element.scrollHeight, element.offsetHeight, 600);
    const safeScale = Math.max(1.75, Math.min(3, 4500 / Math.max(width, measuredH)));
    canvas = await html2canvas(element, {
      scale: safeScale,
      useCORS: true,
      backgroundColor: '#ffffff',
      width,
      windowWidth: width + 40,
      scrollX: 0,
      logging: false,
      onclone: (clonedDoc) => {
        clonedDoc.querySelectorAll('style').forEach((styleEl) => {
          const text = styleEl.textContent || '';
          if (/oklch|oklab|color-mix|@property/i.test(text)) {
            styleEl.remove();
          }
        });
        clonedDoc.querySelectorAll('link[rel="stylesheet"]').forEach((linkEl) => {
          const href = linkEl.getAttribute('href') || '';
          if (!href.includes('fonts.googleapis.com')) {
            linkEl.remove();
          }
        });
        clonedDoc.body.style.backgroundColor = '#ffffff';
        clonedDoc.body.style.color = '#0f172a';
        clonedDoc.body.style.fontFamily = "'Hind Siliguri', sans-serif";
      },
    });
  } catch (err) {
    console.warn('html2canvas offscreen card capture failed, falling back to Canvas 2D:', err);
    canvas = null;
  } finally {
    if (element.parentNode) {
      element.parentNode.removeChild(element);
    }
  }

  if (!canvas) {
    canvas = fallbackRenderer();
  }

  const dataUrl = canvas.toDataURL('image/png', 1.0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas!.toBlob((b) => resolve(b), 'image/png', 1.0)
  );
  if (!blob) {
    throw new Error('Failed to encode PNG blob');
  }
  return { blob, dataUrl, fileName };
}

// ============================================================================
// 1. MONTHLY BAZAAR LIST — WHATSAPP TEXT & MOBILE PORTRAIT PNG
// ============================================================================

export interface BazaarListPngPayload {
  monthKey: string;
  entries: BazaarEntry[];
  memberNameMap: Map<string, string>;
  totalBazaarCost: number;
  mealRate: number;
  grandMeals: number;
  messName: string;
}

function formatCompactBnDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length === 3) {
    return `${toBnDigits(parts[2])}/${toBnDigits(parts[1])}`;
  }
  return formatBengaliDate(isoDate).split(',')[0];
}

export function buildBazaarListWhatsAppText(payload: BazaarListPngPayload): string {
  const { monthKey, entries, memberNameMap, totalBazaarCost, mealRate, grandMeals, messName } =
    payload;
  const lines: string[] = [];
  lines.push(`🛒 *চলতি মাসের বাজার তালিকা — ${messName}*`);
  lines.push(`📅 মাস: ${formatBengaliMonth(monthKey)}`);

  const summaryPairs: Array<[string, string]> = [
    ['মোট এন্ট্রি', `${toBnDigits(entries.length)} টি`],
    ['মোট বাজার', formatTaka(Math.round(totalBazaarCost))],
  ];
  if (grandMeals > 0) {
    summaryPairs.push(['মোট মিল', formatMealCount(grandMeals)]);
    summaryPairs.push(['চলতি মিল রেট', `৳${toBnDigits(mealRate.toFixed(2))}`]);
  }
  lines.push(
    ...wrapCodeBlock(
      formatAlignedKeyValueBlock(summaryPairs, { style: 'columns', minLabelWidth: 12 })
    )
  );
  lines.push('');

  if (entries.length === 0) {
    lines.push('কোনো বাজার এন্ট্রি নেই।');
  } else {
    const rows = entries.map((item) => {
      const dateShort = formatCompactBnDate(item.date);
      const memberName = stripMemberSerial(memberNameMap.get(item.memberId) || item.memberId);
      const desc = item.category === 'gas' ? `${item.description} (গ্যাস)` : item.description;
      return [dateShort, memberName, desc || '-', formatTaka(Math.round(item.amount))];
    });
    const tableLines = formatAlignedTextTable({
      headers: ['তারিখ', 'সদস্য', 'বিবরণ', 'টাকা'],
      rows,
      footerRow: ['মোট', `${toBnDigits(entries.length)} টি`, '', formatTaka(Math.round(totalBazaarCost))],
      columns: [
        { align: 'left', minWidth: 5 },
        { align: 'left', minWidth: 10, maxWidth: 14 },
        { align: 'left', minWidth: 8, maxWidth: 14 },
        { align: 'right', minWidth: 7 },
      ],
      colGap: 2,
    });
    lines.push(...wrapCodeBlock(tableLines));
  }
  return lines.join('\n');
}

function createBazaarListPortraitElement(payload: BazaarListPngPayload): HTMLDivElement {
  const { monthKey, entries, memberNameMap, totalBazaarCost, mealRate, grandMeals, messName } =
    payload;
  const clock = getDhakaClockDisplay();

  // Member-wise bazaar totals
  const byMember = new Map<string, { name: string; total: number; count: number }>();
  for (const item of entries) {
    const name = memberNameMap.get(item.memberId) || item.memberId;
    const prev = byMember.get(item.memberId) || { name, total: 0, count: 0 };
    prev.total += Number(item.amount) || 0;
    prev.count += 1;
    byMember.set(item.memberId, prev);
  }
  const memberTotals = Array.from(byMember.values()).sort((a, b) => b.total - a.total);

  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-10000px';
  wrapper.style.top = '0';
  wrapper.style.width = '460px';
  wrapper.style.minHeight = '720px';
  wrapper.style.backgroundColor = '#ffffff';
  wrapper.style.color = '#0f172a';
  wrapper.style.fontFamily = "'Hind Siliguri', sans-serif";
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.border = '1px solid #cbd5e1';

  const rowsHtml =
    entries.length === 0
      ? `<tr><td colspan="3" style="padding:24px;text-align:center;font-size:14px;color:#64748b;">এখনো কোনো বাজার এন্ট্রি যোগ করা হয়নি।</td></tr>`
      : entries
          .map((item, idx) => {
            const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
            const dateShort = formatBengaliDate(item.date).split(',')[0];
            const memberName = memberNameMap.get(item.memberId) || item.memberId;
            const linkedTag = item.linkedDepositId
              ? `<span style="color:#0f766e;font-weight:700;font-size:12px;"> · জমায় যুক্ত</span>`
              : '';
            return `
              <tr style="background-color:${bg};border-bottom:1px solid #e2e8f0;">
                <td style="padding:10px 8px;font-size:13px;font-weight:600;color:#334155;white-space:nowrap;vertical-align:top;">
                  ${escapeHtmlText(dateShort)}
                </td>
                <td style="padding:10px 8px;vertical-align:top;">
                  <div style="font-size:14px;font-weight:700;color:#0f172a;line-height:1.3;">${escapeHtmlText(
                    memberName
                  )}</div>
                  <div style="font-size:13px;color:#475569;margin-top:2px;line-height:1.35;">${escapeHtmlText(
                    item.description
                  )}${linkedTag}</div>
                </td>
                <td style="padding:10px 10px;text-align:right;font-size:14.5px;font-weight:700;color:#0f172a;white-space:nowrap;vertical-align:top;font-variant-numeric:tabular-nums;">
                  ${escapeHtmlText(formatTaka(Math.round(item.amount)))}
                </td>
              </tr>
            `;
          })
          .join('');

  const memberSummaryHtml =
    memberTotals.length > 0
      ? `
        <div style="margin-top:14px;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:12px 14px;">
          <div style="font-size:13.5px;font-weight:700;color:#0f172a;margin-bottom:8px;">
            👥 বাজারকারী অনুযায়ী মোট হিসাব
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            ${memberTotals
              .map(
                (mt) => `
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:13.5px;color:#1e293b;">
                    <span>${escapeHtmlText(mt.name)} <span style="color:#64748b;font-size:12.5px;">(${escapeHtmlText(
                      toBnDigits(mt.count)
                    )} বার)</span></span>
                    <span style="font-weight:700;color:#0f766e;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                      formatTaka(Math.round(mt.total))
                    )}</span>
                  </div>
                `
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  wrapper.innerHTML = `
    <div style="background-color:#0f766e;color:#ffffff;padding:20px 18px 16px 18px;">
      <div style="font-size:22px;font-weight:700;line-height:1.35;">🛒 চলতি মাসের বাজার তালিকা</div>
      <div style="font-size:14.5px;font-weight:600;color:#e2e8f0;margin-top:3px;">${escapeHtmlText(
        messName
      )}</div>
      <div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.28);display:flex;justify-content:space-between;align-items:center;font-size:14px;font-weight:600;">
        <span>📅 ${escapeHtmlText(formatBengaliMonth(monthKey))}</span>
        <span style="background-color:rgba(255,255,255,0.2);padding:3px 10px;border-radius:8px;">
          মোট ${escapeHtmlText(toBnDigits(entries.length))} টি এন্ট্রি
        </span>
      </div>
    </div>

    <div style="padding:16px;background-color:#ffffff;display:flex;flex-direction:column;flex:1 1 auto;">
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:14px;">
        <div style="background-color:#f0fdfa;border:1px solid #99f6e4;border-radius:12px;padding:10px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#115e59;">সর্বমোট বাজার খরচ</div>
          <div style="font-size:22px;font-weight:700;color:#0f766e;margin-top:2px;font-variant-numeric:tabular-nums;">
            ${escapeHtmlText(formatTaka(Math.round(totalBazaarCost)))}
          </div>
        </div>
        <div style="background-color:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;padding:10px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#1e40af;">চলতি মিল রেট</div>
          <div style="font-size:22px;font-weight:700;color:#1d4ed8;margin-top:2px;font-variant-numeric:tabular-nums;">
            ${grandMeals > 0 ? `৳${escapeHtmlText(toBnDigits(mealRate.toFixed(2)))}` : '৳০'}
          </div>
        </div>
      </div>

      <div style="border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="background-color:#f1f5f9;border-bottom:1.5px solid #cbd5e1;color:#0f172a;">
              <th style="text-align:left;padding:10px 8px;font-size:13.5px;font-weight:700;">তারিখ</th>
              <th style="text-align:left;padding:10px 8px;font-size:13.5px;font-weight:700;">বাজারকারী ও বিবরণ</th>
              <th style="text-align:right;padding:10px 10px;font-size:13.5px;font-weight:700;">টাকা</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr style="background-color:#f1f5f9;border-top:2px solid #94a3b8;font-weight:700;color:#0f172a;">
              <td colspan="2" style="padding:11px 10px;font-size:14.5px;">সর্বমোট বাজার</td>
              <td style="padding:11px 10px;text-align:right;font-size:15.5px;color:#0f766e;font-variant-numeric:tabular-nums;">
                ${escapeHtmlText(formatTaka(Math.round(totalBazaarCost)))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      ${memberSummaryHtml}

      <div style="margin-top:auto;padding-top:16px;display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:600;color:#475569;border-top:1px dashed #cbd5e1;margin-top:16px;">
        <span>তৈরির সময়: ${escapeHtmlText(clock)} (ঢাকা)</span>
        <span>${escapeHtmlText(messName)}</span>
      </div>
    </div>
  `;
  return wrapper;
}

function renderSimpleListCanvasFallback(
  title: string,
  accentHex: string,
  monthKey: string,
  messName: string,
  totalLabel: string,
  totalValue: string,
  rows: { date: string; name: string; sub: string; amount: string }[]
): HTMLCanvasElement {
  const scale = 3;
  const width = 460;
  const pad = 16;
  const font = "'Hind Siliguri', sans-serif";
  const rowH = 48;
  const headerH = 108;
  const totalH = Math.max(540, headerH + 80 + Math.max(1, rows.length) * rowH + 80);

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.scale(scale, scale);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalH);

  ctx.fillStyle = accentHex;
  ctx.fillRect(0, 0, width, headerH);
  ctx.fillStyle = '#ffffff';
  ctx.textBaseline = 'top';
  ctx.font = `700 20px ${font}`;
  ctx.fillText(title, pad, 16);
  ctx.font = `600 14px ${font}`;
  ctx.fillText(messName, pad, 46);
  ctx.fillText(`📅 ${formatBengaliMonth(monthKey)}  |  ${totalLabel}: ${totalValue}`, pad, 74);

  let y = headerH + 16;
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(pad, y, width - pad * 2, 34);
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 13.5px ${font}`;
  ctx.fillText('তারিখ ও বিবরণ', pad + 10, y + 8);
  ctx.textAlign = 'right';
  ctx.fillText('টাকা', width - pad - 10, y + 8);
  ctx.textAlign = 'left';
  y += 34;

  rows.forEach((r, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(pad, y, width - pad * 2, rowH);
    ctx.strokeStyle = '#e2e8f0';
    ctx.strokeRect(pad, y, width - pad * 2, rowH);

    ctx.fillStyle = '#0f172a';
    ctx.font = `700 13.5px ${font}`;
    ctx.fillText(`${r.date} · ${r.name}`, pad + 10, y + 6);
    ctx.fillStyle = '#475569';
    ctx.font = `500 12.5px ${font}`;
    ctx.fillText(r.sub, pad + 10, y + 26);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#0f172a';
    ctx.font = `700 14px ${font}`;
    ctx.fillText(r.amount, width - pad - 10, y + 14);
    ctx.textAlign = 'left';
    y += rowH;
  });

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(pad, y, width - pad * 2, 40);
  ctx.fillStyle = '#0f172a';
  ctx.font = `700 14.5px ${font}`;
  ctx.fillText(totalLabel, pad + 10, y + 11);
  ctx.textAlign = 'right';
  ctx.fillStyle = accentHex;
  ctx.fillText(totalValue, width - pad - 10, y + 11);
  ctx.textAlign = 'left';

  return canvas;
}

export async function captureBazaarListPng(
  payload: BazaarListPngPayload
): Promise<CapturedReportPng> {
  const el = createBazaarListPortraitElement(payload);
  return captureOffscreenHtmlCard(
    el,
    460,
    `bazaar-list-${payload.monthKey}.png`,
    () =>
      renderSimpleListCanvasFallback(
        '🛒 চলতি মাসের বাজার তালিকা',
        '#0f766e',
        payload.monthKey,
        payload.messName,
        'সর্বমোট বাজার',
        formatTaka(Math.round(payload.totalBazaarCost)),
        payload.entries.map((item) => ({
          date: formatBengaliDate(item.date).split(',')[0],
          name: payload.memberNameMap.get(item.memberId) || item.memberId,
          sub: item.description,
          amount: formatTaka(Math.round(item.amount)),
        }))
      )
  );
}

// ============================================================================
// 2. MONTHLY DEPOSIT LIST — WHATSAPP TEXT & MOBILE PORTRAIT PNG
// ============================================================================

export interface DepositListPngPayload {
  monthKey: string;
  entries: DepositEntry[];
  memberNameMap: Map<string, string>;
  totalDeposits: number;
  totalAdvanceDeposit: number;
  totalBazaarCredit: number;
  totalGasCredit?: number;
  messName: string;
  onlyPureDeposits?: boolean;
}

export function buildDepositListWhatsAppText(payload: DepositListPngPayload): string {
  const {
    monthKey,
    entries,
    memberNameMap,
    totalDeposits,
    totalAdvanceDeposit,
    totalBazaarCredit,
    totalGasCredit = 0,
    messName,
    onlyPureDeposits = false,
  } = payload;
  const isPureOnly =
    onlyPureDeposits || (Math.round(totalBazaarCredit) === 0 && Math.round(totalGasCredit) === 0);
  const lines: string[] = [];
  lines.push(
    isPureOnly
      ? `💰 *চলতি মাসের শুধু জমা তালিকা — ${messName}*`
      : `💰 *চলতি মাসের জমা তালিকা — ${messName}*`
  );
  lines.push(`📅 মাস: ${formatBengaliMonth(monthKey)}`);

  if (isPureOnly) {
    lines.push(
      ...wrapCodeBlock(
        formatAlignedKeyValueBlock(
          [['মোট জমা (নগদ/এডভান্স)', formatTaka(Math.round(totalDeposits))]],
          { style: 'columns', minLabelWidth: 20 }
        )
      )
    );
  } else {
    const summaryPairs: Array<[string, string]> = [
      ['এডভান্স/নগদ', formatTaka(Math.round(totalAdvanceDeposit))],
      ['বাজার জমা', formatTaka(Math.round(totalBazaarCredit))],
    ];
    if (totalGasCredit > 0) {
      summaryPairs.push(['গ্যাস জমা', formatTaka(Math.round(totalGasCredit))]);
    }
    lines.push(
      ...wrapCodeBlock(
        formatAlignedKeyValueBlock(summaryPairs, {
          style: 'columns',
          minLabelWidth: 12,
          footer: ['সর্বমোট জমা', formatTaka(Math.round(totalDeposits))],
        })
      )
    );
  }
  lines.push('');

  if (entries.length === 0) {
    lines.push('কোনো টাকা জমা এন্ট্রি নেই।');
  } else {
    const rows = entries.map((dep) => {
      const dateShort = formatCompactBnDate(dep.date);
      const memberName = stripMemberSerial(memberNameMap.get(dep.memberId) || dep.memberId);
      return [dateShort, memberName, dep.note || 'জমা', formatTaka(Math.round(dep.amount))];
    });
    const tableLines = formatAlignedTextTable({
      headers: ['তারিখ', 'সদস্য', 'খাত/নোট', 'টাকা'],
      rows,
      footerRow: ['মোট', `${toBnDigits(entries.length)} টি`, '', formatTaka(Math.round(totalDeposits))],
      columns: [
        { align: 'left', minWidth: 5 },
        { align: 'left', minWidth: 10, maxWidth: 14 },
        { align: 'left', minWidth: 8, maxWidth: 14 },
        { align: 'right', minWidth: 7 },
      ],
      colGap: 2,
    });
    lines.push(...wrapCodeBlock(tableLines));
  }
  return lines.join('\n');
}

function createDepositListPortraitElement(payload: DepositListPngPayload): HTMLDivElement {
  const {
    monthKey,
    entries,
    memberNameMap,
    totalDeposits,
    totalAdvanceDeposit,
    totalBazaarCredit,
    totalGasCredit = 0,
    messName,
    onlyPureDeposits = false,
  } = payload;
  const isPureOnly =
    onlyPureDeposits || (Math.round(totalBazaarCredit) === 0 && Math.round(totalGasCredit) === 0);
  const clock = getDhakaClockDisplay();

  const byMember = new Map<string, { name: string; total: number; count: number }>();
  for (const dep of entries) {
    const name = memberNameMap.get(dep.memberId) || dep.memberId;
    const prev = byMember.get(dep.memberId) || { name, total: 0, count: 0 };
    prev.total += Number(dep.amount) || 0;
    prev.count += 1;
    byMember.set(dep.memberId, prev);
  }
  const memberTotals = Array.from(byMember.values()).sort((a, b) => b.total - a.total);

  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-10000px';
  wrapper.style.top = '0';
  wrapper.style.width = '460px';
  wrapper.style.minHeight = '720px';
  wrapper.style.backgroundColor = '#ffffff';
  wrapper.style.color = '#0f172a';
  wrapper.style.fontFamily = "'Hind Siliguri', sans-serif";
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.border = '1px solid #cbd5e1';

  const rowsHtml =
    entries.length === 0
      ? `<tr><td colspan="3" style="padding:24px;text-align:center;font-size:14px;color:#64748b;">এখনো কোনো টাকা জমা এন্ট্রি হয়নি।</td></tr>`
      : entries
          .map((dep, idx) => {
            const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
            const dateShort = formatBengaliDate(dep.date).split(',')[0];
            const memberName = memberNameMap.get(dep.memberId) || dep.memberId;
            return `
              <tr style="background-color:${bg};border-bottom:1px solid #e2e8f0;">
                <td style="padding:10px 8px;font-size:13px;font-weight:600;color:#334155;white-space:nowrap;vertical-align:top;">
                  ${escapeHtmlText(dateShort)}
                </td>
                <td style="padding:10px 8px;vertical-align:top;">
                  <div style="font-size:14px;font-weight:700;color:#0f172a;line-height:1.3;">${escapeHtmlText(
                    memberName
                  )}</div>
                  <div style="font-size:13px;color:#475569;margin-top:2px;line-height:1.35;">${escapeHtmlText(
                    dep.note || 'নগদ জমা'
                  )}</div>
                </td>
                <td style="padding:10px 10px;text-align:right;font-size:14.5px;font-weight:700;color:#047857;white-space:nowrap;vertical-align:top;font-variant-numeric:tabular-nums;">
                  ${escapeHtmlText(formatTaka(Math.round(dep.amount)))}
                </td>
              </tr>
            `;
          })
          .join('');

  const memberSummaryHtml =
    memberTotals.length > 0
      ? `
        <div style="margin-top:14px;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:12px 14px;">
          <div style="font-size:13.5px;font-weight:700;color:#0f172a;margin-bottom:8px;">
            👥 সদস্য অনুযায়ী মোট জমা
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            ${memberTotals
              .map(
                (mt) => `
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:13.5px;color:#1e293b;">
                    <span>${escapeHtmlText(mt.name)} <span style="color:#64748b;font-size:12.5px;">(${escapeHtmlText(
                      toBnDigits(mt.count)
                    )} বার)</span></span>
                    <span style="font-weight:700;color:#047857;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                      formatTaka(Math.round(mt.total))
                    )}</span>
                  </div>
                `
              )
              .join('')}
          </div>
        </div>
      `
      : '';

  const topSummaryCardsHtml = isPureOnly
    ? `
      <div style="margin-bottom:14px;background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:12px 14px;display:flex;justify-content:space-between;align-items:center;">
        <div>
          <div style="font-size:13px;font-weight:700;color:#065f46;">শুধু জমা (নগদ / এডভান্স)</div>
          <div style="font-size:11.5px;color:#047857;margin-top:2px;">বাজার খরচ বাদে আলাদা জমা</div>
        </div>
        <div style="font-size:23px;font-weight:700;color:#047857;font-variant-numeric:tabular-nums;">
          ${escapeHtmlText(formatTaka(Math.round(totalDeposits)))}
        </div>
      </div>
    `
    : `
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:14px;">
        <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:10px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#065f46;">সর্বমোট জমা</div>
          <div style="font-size:22px;font-weight:700;color:#047857;margin-top:2px;font-variant-numeric:tabular-nums;">
            ${escapeHtmlText(formatTaka(Math.round(totalDeposits)))}
          </div>
        </div>
        <div style="background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:12px;padding:10px;text-align:center;">
          <div style="font-size:12.5px;font-weight:700;color:#334155;">${
            totalGasCredit > 0 ? 'এডভান্স / বাজার / গ্যাস' : 'এডভান্স / বাজার জমা'
          }</div>
          <div style="font-size:13.5px;font-weight:700;color:#0f172a;margin-top:6px;font-variant-numeric:tabular-nums;">
            ${escapeHtmlText(formatTaka(Math.round(totalAdvanceDeposit)))} / ${escapeHtmlText(
              formatTaka(Math.round(totalBazaarCredit))
            )}${
              totalGasCredit > 0
                ? ` / ${escapeHtmlText(formatTaka(Math.round(totalGasCredit)))}`
                : ''
            }
          </div>
        </div>
      </div>
    `;

  wrapper.innerHTML = `
    <div style="background-color:#047857;color:#ffffff;padding:20px 18px 16px 18px;">
      <div style="font-size:22px;font-weight:700;line-height:1.35;">${
        isPureOnly ? '💰 চলতি মাসের শুধু জমা তালিকা' : '💰 চলতি মাসের জমা তালিকা'
      }</div>
      <div style="font-size:14.5px;font-weight:600;color:#d1fae5;margin-top:3px;">${escapeHtmlText(
        messName
      )}</div>
      <div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,0.28);display:flex;justify-content:space-between;align-items:center;font-size:14px;font-weight:600;">
        <span>📅 ${escapeHtmlText(formatBengaliMonth(monthKey))}</span>
        <span style="background-color:rgba(255,255,255,0.2);padding:3px 10px;border-radius:8px;">
          মোট ${escapeHtmlText(toBnDigits(entries.length))} টি জমা
        </span>
      </div>
    </div>

    <div style="padding:16px;background-color:#ffffff;display:flex;flex-direction:column;flex:1 1 auto;">
      ${topSummaryCardsHtml}

      <div style="border:1px solid #cbd5e1;border-radius:12px;overflow:hidden;">
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="background-color:#f1f5f9;border-bottom:1.5px solid #cbd5e1;color:#0f172a;">
              <th style="text-align:left;padding:10px 8px;font-size:13.5px;font-weight:700;">তারিখ</th>
              <th style="text-align:left;padding:10px 8px;font-size:13.5px;font-weight:700;">সদস্য ও মন্তব্য</th>
              <th style="text-align:right;padding:10px 10px;font-size:13.5px;font-weight:700;">টাকা</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
          <tfoot>
            <tr style="background-color:#f1f5f9;border-top:2px solid #94a3b8;font-weight:700;color:#0f172a;">
              <td colspan="2" style="padding:11px 10px;font-size:14.5px;">${
                isPureOnly ? 'মোট শুধু জমা' : 'সর্বমোট জমা'
              }</td>
              <td style="padding:11px 10px;text-align:right;font-size:15.5px;color:#047857;font-variant-numeric:tabular-nums;">
                ${escapeHtmlText(formatTaka(Math.round(totalDeposits)))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      ${memberSummaryHtml}

      <div style="margin-top:auto;padding-top:16px;display:flex;justify-content:space-between;align-items:center;font-size:12.5px;font-weight:600;color:#475569;border-top:1px dashed #cbd5e1;margin-top:16px;">
        <span>তৈরির সময়: ${escapeHtmlText(clock)} (ঢাকা)</span>
        <span>${escapeHtmlText(messName)}</span>
      </div>
    </div>
  `;
  return wrapper;
}

export async function captureDepositListPng(
  payload: DepositListPngPayload
): Promise<CapturedReportPng> {
  const el = createDepositListPortraitElement(payload);
  return captureOffscreenHtmlCard(
    el,
    460,
    `deposit-list-${payload.monthKey}.png`,
    () =>
      renderSimpleListCanvasFallback(
        '💰 চলতি মাসের জমা তালিকা',
        '#047857',
        payload.monthKey,
        payload.messName,
        'সর্বমোট জমা',
        formatTaka(Math.round(payload.totalDeposits)),
        payload.entries.map((dep) => ({
          date: formatBengaliDate(dep.date).split(',')[0],
          name: payload.memberNameMap.get(dep.memberId) || dep.memberId,
          sub: dep.note || 'নগদ জমা',
          amount: formatTaka(Math.round(dep.amount)),
        }))
      )
  );
}

// ============================================================================
// 3. MEMBER FULL STATEMENT (ALL ENABLED EXPENSES) — WHATSAPP TEXT & PORTRAIT PNG
// ============================================================================

export interface MemberLedgerPngPayload {
  calc: MonthlyCalculationResult;
  messName: string;
}

export function buildMemberLedgerWhatsAppText(payload: MemberLedgerPngPayload): string {
  const { calc, messName } = payload;
  const lines: string[] = [];
  lines.push(`📊 *সদস্যভিত্তিক পূর্ণাঙ্গ হিসাব — ${formatBengaliMonth(calc.monthKey)}*`);
  lines.push(`🏠 ${messName}`);

  const summaryPairs: Array<[string, string]> = [
    ['মোট মিল', formatMealCount(calc.grandMeals)],
    ['মিল রেট', `৳${toBnDigits(calc.mealRate.toFixed(2))}`],
    ['মোট বাজার', formatTaka(Math.round(calc.totalBazaarCost))],
    ['ফিক্সড বিল', formatTaka(Math.round(calc.totalFixedExpenses))],
    ['সর্বমোট খরচ', formatTaka(Math.round(calc.grandTotalCost))],
    ['সর্বমোট জমা', formatTaka(Math.round(calc.grandTotalCredit))],
  ];
  lines.push(
    ...wrapCodeBlock(
      formatAlignedKeyValueBlock(summaryPairs, { style: 'columns', minLabelWidth: 13 })
    )
  );
  lines.push('');

  lines.push('📋 *সদস্য অনুযায়ী দেনা-পাওনা:*');
  const memberRows = calc.rows.map((row) => {
    const bal = Math.round(row.balance);
    const balText =
      bal > 0
        ? `+${formatTaka(bal)}`
        : bal < 0
        ? `-${formatTaka(Math.abs(bal))}`
        : '৳০';
    return [
      normalizeCellText(row.member.name),
      formatMealCount(row.totalMeals),
      formatTaka(Math.round(row.totalPayable)),
      formatTaka(Math.round(row.totalCredit)),
      balText,
    ];
  });

  const netBal = Math.round(calc.grandTotalCredit - calc.grandTotalCost);
  const netBalText =
    netBal > 0
      ? `+${formatTaka(netBal)}`
      : netBal < 0
      ? `-${formatTaka(Math.abs(netBal))}`
      : '৳০';

  lines.push(
    ...wrapCodeBlock(
      formatAlignedTextTable({
        headers: ['মেম্বারের নাম', 'মিল', 'খরচ', 'জমা', 'জের'],
        rows: memberRows,
        footerRow: [
          'সর্বমোট',
          formatMealCount(calc.grandMeals),
          formatTaka(Math.round(calc.grandTotalCost)),
          formatTaka(Math.round(calc.grandTotalCredit)),
          netBalText,
        ],
        columns: [
          { align: 'left', minWidth: 12, maxWidth: 18 },
          { align: 'right', minWidth: 4 },
          { align: 'right', minWidth: 6, equalGroup: 'money' },
          { align: 'right', minWidth: 6, equalGroup: 'money' },
          { align: 'right', minWidth: 7 },
        ],
        colGap: 2,
      })
    )
  );

  if (calc.expenseHeadCalcs.length > 0) {
    const activeHeads = calc.expenseHeadCalcs.filter((e) => Math.round(e.head.amount) > 0);
    if (activeHeads.length > 0) {
      lines.push('');
      lines.push('🧾 *খাত অনুযায়ী ফিক্সড বিল:*');
      lines.push(
        ...wrapCodeBlock(
          formatAlignedTextTable({
            headers: ['খাতের নাম', 'টাকা'],
            rows: activeHeads.map((eCalc) => [
              eCalc.head.name,
              formatTaka(Math.round(eCalc.head.amount)),
            ]),
            footerRow: ['মোট বিল', formatTaka(Math.round(calc.totalFixedExpenses))],
            columns: [
              { align: 'left', minWidth: 16 },
              { align: 'right', minWidth: 8 },
            ],
            colGap: 2,
          })
        )
      );
    }
  }

  lines.push('');
  lines.push('_(+ পাবে / - দিবে)_');
  return lines.join('\n').trim();
}

function createMemberLedgerPortraitElement(payload: MemberLedgerPngPayload): HTMLDivElement {
  const { calc, messName } = payload;
  const clock = getDhakaClockDisplay();
  const CARD_WIDTH_PX = 880;

  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-10000px';
  wrapper.style.top = '0';
  wrapper.style.width = `${CARD_WIDTH_PX}px`;
  wrapper.style.backgroundColor = '#ffffff';
  wrapper.style.color = '#0f172a';
  wrapper.style.fontFamily = "'Hind Siliguri', sans-serif";
  wrapper.style.display = 'flex';
  wrapper.style.flexDirection = 'column';
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.border = '2px solid #0f172a';

  const memberCardsHtml = calc.rows
    .map((row) => {
      const bal = Math.round(row.balance);
      const isRec = bal > 0;
      const isDue = bal < 0;
      const badgeBg = isRec ? '#dcfce7' : isDue ? '#fee2e2' : '#e2e8f0';
      const badgeBorder = isRec ? '#16a34a' : isDue ? '#dc2626' : '#64748b';
      const badgeColor = isRec ? '#065f46' : isDue ? '#991b1b' : '#1e293b';
      const badgeText = isRec
        ? `পাবে +${formatTaka(bal)}`
        : isDue
        ? `দিবে -${formatTaka(Math.abs(bal))}`
        : 'পরিশোধিত';

      const expenseItemsHtml = calc.expenseHeadCalcs
        .map((eCalc) => {
          const val = Math.round(row.fixedCostBreakdown[eCalc.head.id] ?? 0);
          return `
            <div style="display:flex;justify-content:space-between;align-items:center;background-color:#f8fafc;border:1px solid #cbd5e1;border-radius:7px;padding:5px 8px;font-size:13px;">
              <span style="color:#1e293b;font-weight:600;">${escapeHtmlText(eCalc.head.name)}</span>
              <span style="color:#0f172a;font-weight:800;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                formatTaka(val)
              )}</span>
            </div>
          `;
        })
        .join('');

      return `
        <div style="border:1.5px solid #94a3b8;border-radius:12px;overflow:hidden;background-color:#ffffff;display:flex;flex-direction:column;">
          <div style="background-color:#f1f5f9;padding:9px 12px;border-bottom:1.5px solid #cbd5e1;display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <div style="min-width:0;">
              <div style="font-size:16px;font-weight:800;color:#0f172a;line-height:1.25;">${escapeHtmlText(
                row.member.name
              )}</div>
              <div style="font-size:12.5px;color:#334155;font-weight:600;margin-top:2px;font-variant-numeric:tabular-nums;">
                মোট মিল: ${escapeHtmlText(formatMealCount(row.totalMeals))} (স ${escapeHtmlText(
                  formatMealCount(row.totalMorning)
                )} · দু ${escapeHtmlText(formatMealCount(row.totalNoon))} · রা ${escapeHtmlText(
                  formatMealCount(row.totalNight)
                )})
              </div>
            </div>
            <div style="background-color:${badgeBg};border:1.5px solid ${badgeBorder};color:${badgeColor};padding:4px 9px;border-radius:8px;font-size:13.5px;font-weight:800;white-space:nowrap;font-variant-numeric:tabular-nums;">
              ${escapeHtmlText(badgeText)}
            </div>
          </div>

          <div style="padding:10px 12px;flex:1 1 auto;display:flex;flex-direction:column;justify-content:space-between;">
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;">
              <div style="display:flex;justify-content:space-between;align-items:center;background-color:#f0fdfa;border:1px solid #5eead4;border-radius:7px;padding:5px 8px;font-size:13px;">
                <span style="color:#115e59;font-weight:700;">মিল খরচ</span>
                <span style="color:#0f766e;font-weight:800;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                  formatTaka(Math.round(row.mealCost))
                )}</span>
              </div>
              ${expenseItemsHtml}
            </div>

            <div style="margin-top:9px;padding-top:8px;border-top:1px solid #cbd5e1;display:grid;grid-template-columns:repeat(${
              row.totalGasCredit > 0 ? 4 : 3
            },minmax(0,1fr));gap:6px;text-align:center;">
              <div style="background-color:#e2e8f0;border-radius:7px;padding:6px 4px;">
                <div style="font-size:11.5px;font-weight:700;color:#334155;">মোট খরচ</div>
                <div style="font-size:14px;font-weight:800;color:#0f172a;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                  formatTaka(Math.round(row.totalPayable))
                )}</div>
              </div>
              <div style="background-color:#dcfce7;border-radius:7px;padding:6px 4px;">
                <div style="font-size:11.5px;font-weight:700;color:#065f46;">বাজার জমা</div>
                <div style="font-size:14px;font-weight:800;color:#047857;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                  formatTaka(Math.round(row.totalBazaarCredit))
                )}</div>
              </div>
              ${
                row.totalGasCredit > 0
                  ? `<div style="background-color:#fef3c7;border-radius:7px;padding:6px 4px;">
                      <div style="font-size:11.5px;font-weight:700;color:#92400e;">গ্যাস বাবদ</div>
                      <div style="font-size:14px;font-weight:800;color:#b45309;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                        formatTaka(Math.round(row.totalGasCredit))
                      )}</div>
                    </div>`
                  : ''
              }
              <div style="background-color:#dbeafe;border-radius:7px;padding:6px 4px;">
                <div style="font-size:11.5px;font-weight:700;color:#1e40af;">এডভান্স</div>
                <div style="font-size:14px;font-weight:800;color:#1d4ed8;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                  formatTaka(Math.round(row.totalAdvanceDeposit))
                )}</div>
              </div>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const totalsHeadHtml = calc.expenseHeadCalcs
    .map(
      (eCalc) => `
        <div style="display:flex;justify-content:space-between;background-color:rgba(255,255,255,0.08);border-radius:7px;padding:5px 10px;font-size:13.5px;color:#f1f5f9;">
          <span>${escapeHtmlText(eCalc.head.name)}</span>
          <span style="font-weight:800;color:#ffffff;font-variant-numeric:tabular-nums;">${escapeHtmlText(
            formatTaka(Math.round(eCalc.effectiveTotal))
          )}</span>
        </div>
      `
    )
    .join('');

  wrapper.innerHTML = `
    <div style="background-color:#0f172a;color:#ffffff;padding:20px 22px 16px 22px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-end;gap:12px;">
        <div>
          <div style="font-size:24px;font-weight:800;line-height:1.25;">
            📊 সদস্যভিত্তিক পূর্ণাঙ্গ হিসাব
          </div>
          <div style="font-size:15.5px;font-weight:600;color:#cbd5e1;margin-top:3px;">
            ${escapeHtmlText(messName)} · ${escapeHtmlText(formatBengaliMonth(calc.monthKey))}
          </div>
        </div>
        <div style="font-size:12.5px;color:#cbd5e1;text-align:right;font-weight:600;">
          তৈরির সময়: ${escapeHtmlText(clock)} (ঢাকা)
        </div>
      </div>
      <div style="margin-top:14px;padding-top:12px;border-top:1px solid rgba(255,255,255,0.25);display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;text-align:center;">
        <div style="background-color:rgba(255,255,255,0.12);border-radius:10px;padding:8px 6px;">
          <div style="font-size:12px;color:#e2e8f0;font-weight:600;">মোট মিল</div>
          <div style="font-size:18px;font-weight:800;font-variant-numeric:tabular-nums;">${escapeHtmlText(
            formatMealCount(calc.grandMeals)
          )}</div>
        </div>
        <div style="background-color:rgba(255,255,255,0.12);border-radius:10px;padding:8px 6px;">
          <div style="font-size:12px;color:#e2e8f0;font-weight:600;">মিল রেট</div>
          <div style="font-size:18px;font-weight:800;color:#5eead4;font-variant-numeric:tabular-nums;">৳${escapeHtmlText(
            toBnDigits(calc.mealRate.toFixed(2))
          )}</div>
        </div>
        <div style="background-color:rgba(255,255,255,0.12);border-radius:10px;padding:8px 6px;">
          <div style="font-size:12px;color:#e2e8f0;font-weight:600;">সর্বমোট খরচ</div>
          <div style="font-size:18px;font-weight:800;color:#fde68a;font-variant-numeric:tabular-nums;">${escapeHtmlText(
            formatTaka(Math.round(calc.grandTotalCost))
          )}</div>
        </div>
        <div style="background-color:rgba(255,255,255,0.12);border-radius:10px;padding:8px 6px;">
          <div style="font-size:12px;color:#e2e8f0;font-weight:600;">সর্বমোট জমা</div>
          <div style="font-size:18px;font-weight:800;color:#86efac;font-variant-numeric:tabular-nums;">${escapeHtmlText(
            formatTaka(Math.round(calc.grandTotalCredit))
          )}</div>
        </div>
      </div>
    </div>

    <div style="padding:16px 18px;background-color:#f8fafc;display:flex;flex-direction:column;gap:14px;">
      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:stretch;">
        ${memberCardsHtml}
      </div>

      <div style="background-color:#0f172a;color:#ffffff;border-radius:12px;padding:14px 18px;">
        <div style="font-size:15.5px;font-weight:800;margin-bottom:9px;border-bottom:1px solid rgba(255,255,255,0.22);padding-bottom:6px;">
          সর্বমোট মেস সারসংক্ষেপ — ${escapeHtmlText(formatBengaliMonth(calc.monthKey))}
        </div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;">
          <div style="display:flex;justify-content:space-between;background-color:rgba(255,255,255,0.08);border-radius:7px;padding:5px 10px;font-size:13.5px;color:#f1f5f9;">
            <span>বাজার / মিল খরচ (${escapeHtmlText(formatMealCount(calc.grandMeals))} মিল)</span>
            <span style="font-weight:800;color:#ffffff;font-variant-numeric:tabular-nums;">${escapeHtmlText(
              formatTaka(Math.round(calc.totalBazaarCost))
            )}</span>
          </div>
          ${totalsHeadHtml}
        </div>
        <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:9px;padding-top:9px;border-top:1px solid rgba(255,255,255,0.22);">
          <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;color:#fde68a;">
            <span>সর্বমোট মাসিক খরচ</span>
            <span style="font-variant-numeric:tabular-nums;">${escapeHtmlText(
              formatTaka(Math.round(calc.grandTotalCost))
            )}</span>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:800;color:#86efac;">
            <span>মোট জমা (বাজার ${escapeHtmlText(
              formatTaka(Math.round(calc.grandTotalBazaarCredit))
            )}${
              calc.grandTotalGasCredit > 0
                ? ` + গ্যাস ${escapeHtmlText(formatTaka(Math.round(calc.grandTotalGasCredit)))}`
                : ''
            } + এডভান্স ${escapeHtmlText(
              formatTaka(Math.round(calc.grandTotalAdvanceDeposit))
            )})</span>
            <span style="font-variant-numeric:tabular-nums;">${escapeHtmlText(
              formatTaka(Math.round(calc.grandTotalCredit))
            )}</span>
          </div>
        </div>
      </div>
    </div>
  `;

  return wrapper;
}

export async function captureMemberLedgerPng(
  payload: MemberLedgerPngPayload
): Promise<CapturedReportPng> {
  const el = createMemberLedgerPortraitElement(payload);
  return captureOffscreenHtmlCard(
    el,
    880,
    `member-full-statement-${payload.calc.monthKey}.png`,
    () =>
      renderSimpleListCanvasFallback(
        `📊 সদস্যভিত্তিক পূর্ণাঙ্গ হিসাব`,
        '#0f172a',
        payload.calc.monthKey,
        payload.messName,
        'সর্বমোট খরচ',
        formatTaka(Math.round(payload.calc.grandTotalCost)),
        payload.calc.rows.map((r) => ({
          date: `মিল: ${formatMealCount(r.totalMeals)}`,
          name: r.member.name,
          sub: `খরচ: ${formatTaka(Math.round(r.totalPayable))} | জমা: ${formatTaka(
            Math.round(r.totalCredit)
          )}`,
          amount:
            Math.round(r.balance) > 0
              ? `পাবে +${formatTaka(Math.round(r.balance))}`
              : Math.round(r.balance) < 0
              ? `দিবে -${formatTaka(Math.abs(Math.round(r.balance)))}`
              : 'পরিশোধিত',
        }))
      )
  );
}

// ============================================================================
// 4. MONTHLY BAZAAR DUTY ROSTER CALENDAR — SHAREABLE PNG
// ============================================================================

export interface BazaarRosterCalendarPngDay {
  dateStr: string;
  dayNum: number;
  isToday: boolean;
  isScheduled: boolean;
  primaryName: string | null;
  alternateName: string | null;
  isAlternateActing: boolean;
  isCustomOverride: boolean;
  completedAmount: number;
  actualShoppers?: Array<{ name: string; amount: number }>;
  completionStatus?: 'pending' | 'matched' | 'alternate_done' | 'unscheduled_done';
  rebalanceNote?: string | null;
}

export interface BazaarRosterCalendarPngPayload {
  messName: string;
  monthKey: string;
  leadingBlanks: number;
  days: BazaarRosterCalendarPngDay[];
  scheduledCount: number;
  completedCount?: number;
  alternateActingCount: number;
  rebalancedCount?: number;
}

const ROSTER_WEEKDAYS_BN = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'];

function createBazaarRosterCalendarElement(
  payload: BazaarRosterCalendarPngPayload
): HTMLDivElement {
  const {
    messName,
    monthKey,
    leadingBlanks,
    days,
    scheduledCount,
    completedCount = 0,
    alternateActingCount,
    rebalancedCount = 0,
  } = payload;
  const clock = getDhakaClockDisplay();

  const wrapper = document.createElement('div');
  wrapper.style.position = 'fixed';
  wrapper.style.left = '-10000px';
  wrapper.style.top = '0';
  wrapper.style.width = '900px';
  wrapper.style.backgroundColor = '#ffffff';
  wrapper.style.color = '#0f172a';
  wrapper.style.fontFamily = "'Hind Siliguri', sans-serif";
  wrapper.style.boxSizing = 'border-box';
  wrapper.style.border = '1px solid #cbd5e1';

  // Build rows of 7 cells each
  const cells: Array<BazaarRosterCalendarPngDay | null> = [];
  for (let i = 0; i < leadingBlanks; i++) cells.push(null);
  for (const d of days) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);

  const weeksHtml: string[] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const rowCells = cells.slice(i, i + 7);
    const tds = rowCells
      .map((cell, colIdx) => {
        if (!cell) {
          return `<td style="width:14.2857%;height:96px;background-color:#f8fafc;border:1px solid #cbd5e1;vertical-align:top;padding:6px;box-sizing:border-box;"></td>`;
        }
        const isWeekend = colIdx === 5 || colIdx === 6;
        const status =
          cell.completionStatus || (cell.completedAmount > 0 ? 'matched' : 'pending');
        const cellBg =
          status === 'matched'
            ? '#ecfdf5'
            : status === 'alternate_done'
            ? '#fffbeb'
            : cell.isToday
            ? '#f0fdfa'
            : !cell.isScheduled
            ? '#f8fafc'
            : cell.rebalanceNote
            ? '#f5f3ff'
            : cell.isAlternateActing
            ? '#fffbeb'
            : '#ffffff';
        const dayColor = cell.isToday
          ? '#0f766e'
          : !cell.isScheduled && status === 'pending'
          ? '#94a3b8'
          : isWeekend
          ? '#be123c'
          : '#0f172a';
        const borderCss = cell.isToday ? '2px solid #0f766e' : '1px solid #cbd5e1';

        const todayTag = cell.isToday
          ? `<span style="font-size:9px;font-weight:700;background-color:#0f766e;color:#ffffff;padding:1px 4px;border-radius:3px;margin-left:4px;">আজ</span>`
          : '';
        const topCheck =
          status === 'matched'
            ? `<span style="display:inline-block;width:16px;height:16px;line-height:16px;text-align:center;border-radius:999px;background-color:#059669;color:#ffffff;font-size:10.5px;font-weight:800;">✓</span>`
            : status === 'alternate_done'
            ? `<span style="display:inline-block;padding:0 4px;line-height:15px;border-radius:4px;background-color:#d97706;color:#ffffff;font-size:9px;font-weight:700;">বদলি ✓</span>`
            : '';

        const shoppers = cell.actualShoppers || [];
        let bodyHtml = `<div style="margin-top:20px;text-align:center;font-size:10.5px;color:#94a3b8;font-weight:500;">বাজার নেই</div>`;

        if (status === 'matched' && shoppers.length > 0) {
          const shopperLines = shoppers
            .map(
              (s) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:3px;padding:2.5px 5px;border-radius:4px;background-color:#ffffff;border:1px solid #6ee7b7;font-size:10.5px;font-weight:700;color:#065f46;margin-top:2px;">
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">✓ ${escapeHtmlText(
                  s.name
                )}</span>
                <span style="white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                  formatTaka(Math.round(s.amount))
                )}</span>
              </div>
            `
            )
            .join('');
          bodyHtml = `
            <div style="margin-top:5px;">
              ${shopperLines}
              <div style="margin-top:3px;font-size:9.5px;font-weight:600;color:#047857;text-align:right;">
                রোস্টার অনুযায়ী
              </div>
            </div>
          `;
        } else if (status === 'alternate_done' && shoppers.length > 0) {
          const plannedLine = cell.primaryName
            ? `<div style="font-size:9.5px;color:#be123c;text-decoration:line-through;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.2;">মূল: ${escapeHtmlText(
                cell.primaryName
              )}</div>`
            : '';
          const shopperLines = shoppers
            .map(
              (s) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:3px;padding:2.5px 5px;border-radius:4px;background-color:#fef3c7;border:1px solid #f59e0b;font-size:10.5px;font-weight:700;color:#78350f;margin-top:2px;">
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtmlText(
                  s.name
                )}</span>
                <span style="white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                  formatTaka(Math.round(s.amount))
                )}</span>
              </div>
            `
            )
            .join('');
          bodyHtml = `
            <div style="margin-top:4px;">
              ${plannedLine}
              ${shopperLines}
              <div style="margin-top:2px;font-size:9px;font-weight:700;color:#b45309;">
                বিকল্প করেছেন
              </div>
            </div>
          `;
        } else if (status === 'unscheduled_done' && shoppers.length > 0) {
          const shopperLines = shoppers
            .map(
              (s) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:3px;padding:2.5px 5px;border-radius:4px;background-color:#ecfdf5;border:1px solid #a7f3d0;font-size:10.5px;font-weight:700;color:#065f46;margin-top:2px;">
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtmlText(
                  s.name
                )}</span>
                <span style="white-space:nowrap;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                  formatTaka(Math.round(s.amount))
                )}</span>
              </div>
            `
            )
            .join('');
          bodyHtml = `<div style="margin-top:6px;">${shopperLines}</div>`;
        } else if (cell.isScheduled && cell.primaryName) {
          if (cell.isAlternateActing && cell.alternateName) {
            bodyHtml = `
              <div style="margin-top:5px;">
                <div style="font-size:9.5px;color:#be123c;text-decoration:line-through;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.25;">
                  ${escapeHtmlText(cell.primaryName)} (নেই)
                </div>
                <div style="margin-top:2px;padding:3px 5px;border-radius:5px;background-color:#fef3c7;border:1px solid #f59e0b;font-size:11px;font-weight:700;color:#78350f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.25;">
                  ${escapeHtmlText(cell.alternateName)}
                </div>
                <div style="margin-top:2px;font-size:9px;font-weight:700;color:#b45309;line-height:1.1;">
                  অলটারনেট দায়িত্ব
                </div>
              </div>
            `;
          } else {
            const boxBg = cell.rebalanceNote
              ? '#ede9fe'
              : cell.isCustomOverride
              ? '#eef2ff'
              : '#f0fdfa';
            const boxBorder = cell.rebalanceNote
              ? '#c4b5fd'
              : cell.isCustomOverride
              ? '#a5b4fc'
              : '#99f6e4';
            const boxColor = cell.rebalanceNote
              ? '#4c1d95'
              : cell.isCustomOverride
              ? '#312e81'
              : '#115e59';
            const altHtml = cell.alternateName
              ? `<div style="margin-top:3px;font-size:9.5px;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.25;">বিকল্প: <strong style="color:#1e293b;">${escapeHtmlText(
                  cell.alternateName
                )}</strong></div>`
              : '';
            const rebalHtml = cell.rebalanceNote
              ? `<div style="margin-top:2px;font-size:9px;font-weight:700;color:#6d28d9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">↺ ${escapeHtmlText(
                  cell.rebalanceNote
                )}</div>`
              : '';
            bodyHtml = `
              <div style="margin-top:6px;">
                <div style="padding:3px 5px;border-radius:5px;background-color:${boxBg};border:1px solid ${boxBorder};font-size:11px;font-weight:700;color:${boxColor};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.3;">
                  ${escapeHtmlText(cell.primaryName)}
                </div>
                ${altHtml}
                ${rebalHtml}
              </div>
            `;
          }
        }

        return `
          <td style="width:14.2857%;height:96px;background-color:${cellBg};border:${borderCss};vertical-align:top;padding:6px;box-sizing:border-box;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:2px;">
              <div style="display:flex;align-items:center;">
                <span style="font-size:14px;font-weight:800;color:${dayColor};line-height:1;font-variant-numeric:tabular-nums;">${escapeHtmlText(
                  toBnDigits(cell.dayNum)
                )}</span>${todayTag}
              </div>
              ${topCheck}
            </div>
            ${bodyHtml}
          </td>
        `;
      })
      .join('');
    weeksHtml.push(`<tr>${tds}</tr>`);
  }

  // Count acting/completed duty days & spend per member
  const dutyStatsMap = new Map<string, { planned: number; done: number; spent: number }>();
  for (const d of days) {
    if (d.actualShoppers && d.actualShoppers.length > 0) {
      for (const s of d.actualShoppers) {
        const prev = dutyStatsMap.get(s.name) || { planned: 0, done: 0, spent: 0 };
        prev.done += 1;
        prev.spent += s.amount;
        dutyStatsMap.set(s.name, prev);
      }
    } else if (d.isScheduled) {
      const activeName = d.isAlternateActing && d.alternateName ? d.alternateName : d.primaryName;
      if (activeName) {
        const prev = dutyStatsMap.get(activeName) || { planned: 0, done: 0, spent: 0 };
        prev.planned += 1;
        dutyStatsMap.set(activeName, prev);
      }
    }
  }
  const dutyCounts = Array.from(dutyStatsMap.entries()).sort(
    (a, b) => b[1].done + b[1].planned - (a[1].done + a[1].planned)
  );
  const summaryStripHtml =
    dutyCounts.length > 0
      ? `
        <div style="margin-top:12px;padding:10px 14px;border-radius:10px;background-color:#f8fafc;border:1px solid #cbd5e1;font-size:11.5px;color:#334155;line-height:1.7;">
          <strong style="color:#0f172a;margin-right:8px;">সদস্যভিত্তিক হিসাব:</strong>
          ${dutyCounts
            .map(([name, st]) => {
              const totalDays = st.done + st.planned;
              const spentPart =
                st.done > 0
                  ? ` <span style="color:#059669;">(✓${escapeHtmlText(
                      toBnDigits(st.done)
                    )} · ${escapeHtmlText(formatTaka(Math.round(st.spent)))})</span>`
                  : '';
              return `<span style="display:inline-block;margin-right:12px;white-space:nowrap;">${escapeHtmlText(
                name
              )}: <strong style="color:#0f766e;">${escapeHtmlText(
                toBnDigits(totalDays)
              )} দিন</strong>${spentPart}</span>`;
            })
            .join('')}
        </div>
      `
      : '';

  const weekdayHeadersHtml = ROSTER_WEEKDAYS_BN.map((wd, idx) => {
    const color = idx === 5 || idx === 6 ? '#be123c' : '#1e293b';
    return `<th style="width:14.2857%;padding:9px 4px;text-align:center;font-size:13px;font-weight:700;color:${color};background-color:#f1f5f9;border:1px solid #cbd5e1;">${escapeHtmlText(
      wd
    )}</th>`;
  }).join('');

  wrapper.innerHTML = `
    <div style="background-color:#0f766e;color:#ffffff;padding:18px 22px;display:flex;align-items:center;justify-content:space-between;gap:16px;">
      <div>
        <div style="font-size:21px;font-weight:800;line-height:1.25;">বাজার ডিউটি রোস্টার ক্যালেন্ডার</div>
        <div style="font-size:13.5px;color:#ccfbf1;margin-top:3px;font-weight:600;">
          ${escapeHtmlText(messName)} · ${escapeHtmlText(formatBengaliMonth(monthKey))}
        </div>
      </div>
      <div style="text-align:right;font-size:12px;color:#f0fdfa;font-weight:600;">
        <div style="font-size:15px;font-weight:800;color:#ffffff;">
          নির্ধারিত: ${escapeHtmlText(toBnDigits(scheduledCount))} দিন${
    completedCount > 0 ? ` · সম্পন্ন: ${escapeHtmlText(toBnDigits(completedCount))}` : ''
  }
        </div>
        ${
          alternateActingCount > 0 || rebalancedCount > 0
            ? `<div style="margin-top:2px;color:#fde68a;">${
                alternateActingCount > 0
                  ? `অলটারনেট: ${escapeHtmlText(toBnDigits(alternateActingCount))} দিন`
                  : ''
              }${alternateActingCount > 0 && rebalancedCount > 0 ? ' · ' : ''}${
                rebalancedCount > 0
                  ? `প্ল্যান সমন্বয়: ${escapeHtmlText(toBnDigits(rebalancedCount))} দিন`
                  : ''
              }</div>`
            : ''
        }
      </div>
    </div>

    <div style="padding:14px 18px 16px 18px;background-color:#ffffff;">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px;font-size:11px;color:#475569;font-weight:600;">
        <div>বিকল্প কেউ বাজার করলে পরবর্তী রোস্টার প্ল্যান স্বয়ংক্রিয়ভাবে সমন্বয় হয়।</div>
        <div style="display:flex;align-items:center;gap:10px;white-space:nowrap;">
          <span><span style="display:inline-block;width:9px;height:9px;background-color:#059669;border-radius:2px;margin-right:3px;vertical-align:middle;"></span>রোস্টার ✓</span>
          <span><span style="display:inline-block;width:9px;height:9px;background-color:#f59e0b;border-radius:2px;margin-right:3px;vertical-align:middle;"></span>বিকল্প/বদলি</span>
          <span><span style="display:inline-block;width:9px;height:9px;background-color:#7c3aed;border-radius:2px;margin-right:3px;vertical-align:middle;"></span>প্ল্যান সমন্বয়</span>
          <span><span style="display:inline-block;width:9px;height:9px;background-color:#0f766e;border-radius:2px;margin-right:3px;vertical-align:middle;"></span>নির্ধারিত</span>
        </div>
      </div>

      <table style="width:100%;table-layout:fixed;border-collapse:collapse;">
        <thead>
          <tr>${weekdayHeadersHtml}</tr>
        </thead>
        <tbody>
          ${weeksHtml.join('')}
        </tbody>
      </table>

      ${summaryStripHtml}

      <div style="margin-top:10px;display:flex;align-items:center;justify-content:space-between;font-size:11.5px;font-weight:600;color:#64748b;">
        <span>তৈরির সময়: ${escapeHtmlText(clock)} (ঢাকা)</span>
        <span>${escapeHtmlText(messName)}</span>
      </div>
    </div>
  `;

  return wrapper;
}

export async function captureBazaarRosterCalendarPng(
  payload: BazaarRosterCalendarPngPayload
): Promise<CapturedReportPng> {
  const el = createBazaarRosterCalendarElement(payload);
  return captureOffscreenHtmlCard(
    el,
    900,
    `bazaar-roster-calendar-${payload.monthKey}.png`,
    () =>
      renderSimpleListCanvasFallback(
        `বাজার ডিউটি রোস্টার ক্যালেন্ডার`,
        '#0f766e',
        payload.monthKey,
        payload.messName,
        'নির্ধারিত দিন',
        `${toBnDigits(payload.scheduledCount)} দিন`,
        payload.days
          .filter((d) => d.isScheduled || (d.actualShoppers && d.actualShoppers.length > 0))
          .map((d) => {
            const actualText =
              d.actualShoppers && d.actualShoppers.length > 0
                ? d.actualShoppers.map((s) => s.name).join(', ')
                : null;
            return {
              date: formatCompactBnDate(d.dateStr),
              name: actualText
                ? `✓ ${actualText}${d.completionStatus === 'alternate_done' ? ' (বিকল্প)' : ''}`
                : d.isAlternateActing && d.alternateName
                ? `${d.alternateName} (অলটারনেট)`
                : d.primaryName || '-',
              sub: d.rebalanceNote
                ? `প্ল্যান সমন্বয়: ${d.rebalanceNote}`
                : d.completionStatus === 'alternate_done' && d.primaryName
                ? `মূল: ${d.primaryName}`
                : d.alternateName
                ? `বিকল্প: ${d.alternateName}`
                : '',
              amount: d.completedAmount > 0 ? formatTaka(Math.round(d.completedAmount)) : '',
            };
          })
      )
  );
}

export async function showNativeAppNotification(params: {
  title: string;
  body: string;
  tag?: string;
  isPortal?: boolean;
  silent?: boolean;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const icon = params.isPortal ? '/portal-192x192.png' : '/pwa-192x192.png';
  const badge = params.isPortal ? '/portal-192x192.png' : '/pwa-192x192.png';
  const isSilent = Boolean(params.silent);
  const tag = params.tag || `messkhata_${params.isPortal ? 'portal' : 'app'}`;
  const targetUrl = params.isPortal ? '/border/' : '/';

  try {
    if ('serviceWorker' in navigator) {
      const reg =
        (params.isPortal
          ? await navigator.serviceWorker.getRegistration('/border/')
          : undefined) ||
        (await navigator.serviceWorker.getRegistration()) ||
        (await navigator.serviceWorker.ready.catch(() => undefined));
      if (reg && typeof reg.showNotification === 'function') {
        const options = {
          body: params.body,
          icon,
          badge,
          tag,
          renotify: true,
          requireInteraction: true,
          silent: isSilent,
          vibrate: isSilent ? undefined : [260, 100, 260],
          data: { url: targetUrl },
        } as NotificationOptions;
        await reg.showNotification(params.title, options);
        return true;
      }
    }
  } catch {
    // Fallback to Notification constructor below
  }

  try {
    const n = new Notification(params.title, {
      body: params.body,
      icon,
      badge,
      tag,
      silent: isSilent,
      requireInteraction: true,
    });
    n.onclick = () => {
      try {
        window.focus();
      } catch {
        // Ignore focus errors
      }
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
