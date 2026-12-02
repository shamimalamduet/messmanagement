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

function renderDailyReportCanvasFallback(payload: DailyReportPngPayload): HTMLCanvasElement {
  const { dateStr, summary, updateLogs, settings, isUpdateMode, clockDisplay } = payload;
  const scale = 2;
  const width = 680;
  const latestLogs = isUpdateMode ? updateLogs.slice(-4).reverse() : [];
  const logBoxHeight = latestLogs.length > 0 ? 44 + latestLogs.length * 24 : 0;
  const rowHeight = 36;
  const headerHeight = 82;
  const statsHeight = 72;
  const tableHeaderHeight = 38;
  const tableFooterHeight = 40;
  const footerStampHeight = 34;
  const pad = 20;
  const totalHeight =
    headerHeight +
    pad +
    (logBoxHeight > 0 ? logBoxHeight + 14 : 0) +
    statsHeight +
    14 +
    tableHeaderHeight +
    summary.rows.length * rowHeight +
    tableFooterHeight +
    footerStampHeight +
    pad;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.scale(scale, scale);

  const font = "'Hind Siliguri', sans-serif";
  // Background
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, totalHeight);

  // Header Banner
  ctx.fillStyle = isUpdateMode ? '#d93025' : '#1a73e8';
  ctx.fillRect(0, 0, width, headerHeight);

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 20px ${font}`;
  ctx.textBaseline = 'top';
  ctx.fillText(isUpdateMode ? '🔄 আপডেট রিপোর্ট' : '🍽️ দৈনিক মিল রিপোর্ট', 20, 16);

  ctx.font = `400 13px ${font}`;
  ctx.fillText(settings.messName, 20, 46);

  ctx.textAlign = 'right';
  ctx.font = `600 14px ${font}`;
  ctx.fillText(formatBengaliDate(dateStr), width - 20, 18);
  ctx.font = `400 12px ${font}`;
  ctx.fillText(
    `এন্ট্রি: ${formatMealNum(summary.enteredCount)}/${formatMealNum(summary.activeMemberCount)} জন`,
    width - 20,
    44
  );
  ctx.textAlign = 'left';

  let y = headerHeight + pad;

  // Update logs box
  if (latestLogs.length > 0) {
    ctx.fillStyle = '#fef2f2';
    ctx.strokeStyle = '#fecaca';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(20, y, width - 40, logBoxHeight, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#991b1b';
    ctx.font = `700 13px ${font}`;
    ctx.fillText('⚠️ সর্বশেষ মিল পরিবর্তন / লেট এন্ট্রি:', 32, y + 10);

    ctx.font = `400 12px ${font}`;
    latestLogs.forEach((log, i) => {
      const line = `• ${formatUpdateLogSentence(log)}`;
      ctx.fillText(line.slice(0, 82), 32, y + 32 + i * 24);
    });
    y += logBoxHeight + 14;
  }

  // 4 Summary stat boxes
  const statGap = 10;
  const statW = (width - 40 - statGap * 3) / 4;
  const stats = [
    { label: 'সকাল', val: formatMealNum(summary.totalMorning), bg: '#fffbeb', bd: '#fde68a', lc: '#92400e', vc: '#b45309' },
    { label: 'দুপুর', val: formatMealNum(summary.totalNoon), bg: '#ecfdf5', bd: '#a7f3d0', lc: '#065f46', vc: '#047857' },
    { label: 'রাত', val: formatMealNum(summary.totalNight), bg: '#eef2ff', bd: '#c7d2fe', lc: '#3730a3', vc: '#4338ca' },
    {
      label: 'সর্বমোট',
      val: formatMealNum(summary.grandTotal),
      bg: isUpdateMode ? '#fef2f2' : '#eff6ff',
      bd: isUpdateMode ? '#fca5a5' : '#bfdbfe',
      lc: isUpdateMode ? '#991b1b' : '#1e40af',
      vc: isUpdateMode ? '#d93025' : '#1a73e8',
    },
  ];
  stats.forEach((st, idx) => {
    const sx = 20 + idx * (statW + statGap);
    ctx.fillStyle = st.bg;
    ctx.strokeStyle = st.bd;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(sx, y, statW, statsHeight, 10);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = st.lc;
    ctx.font = `600 12px ${font}`;
    ctx.fillText(st.label, sx + statW / 2, y + 12);
    ctx.fillStyle = st.vc;
    ctx.font = `700 22px ${font}`;
    ctx.fillText(st.val, sx + statW / 2, y + 34);
  });
  ctx.textAlign = 'left';
  y += statsHeight + 14;

  // Table
  const tableX = 20;
  const tableW = width - 40;
  const colNameW = tableW - 240;
  const colSlotW = 80;

  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(tableX, y, tableW, tableHeaderHeight);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(tableX, y, tableW, tableHeaderHeight);

  ctx.fillStyle = '#334155';
  ctx.font = `700 13px ${font}`;
  ctx.fillText('মেম্বারের নাম', tableX + 12, y + 11);
  ctx.textAlign = 'center';
  ctx.fillText('সকাল', tableX + colNameW + colSlotW * 0.5, y + 11);
  ctx.fillText('দুপুর', tableX + colNameW + colSlotW * 1.5, y + 11);
  ctx.fillText('রাত', tableX + colNameW + colSlotW * 2.5, y + 11);
  ctx.textAlign = 'left';
  y += tableHeaderHeight;

  summary.rows.forEach((row, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
    ctx.fillRect(tableX, y, tableW, rowHeight);
    ctx.strokeStyle = '#e2e8f0';
    ctx.strokeRect(tableX, y, tableW, rowHeight);

    ctx.fillStyle = '#0f172a';
    ctx.font = `500 13px ${font}`;
    const nameLabel = row.isLate ? `${row.member.name} (⏰ লেট)` : row.member.name;
    ctx.fillText(nameLabel, tableX + 12, y + 10);

    ctx.textAlign = 'center';
    const slots = [row.morning, row.noon, row.night];
    slots.forEach((val, sIdx) => {
      ctx.fillStyle = val !== null ? '#0f172a' : '#94a3b8';
      ctx.font = `${val !== null ? 600 : 400} 13px ${font}`;
      ctx.fillText(formatMealNum(val), tableX + colNameW + colSlotW * (sIdx + 0.5), y + 10);
    });
    ctx.textAlign = 'left';
    y += rowHeight;
  });

  // Footer totals row
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(tableX, y, tableW, tableFooterHeight);
  ctx.strokeStyle = '#cbd5e1';
  ctx.strokeRect(tableX, y, tableW, tableFooterHeight);

  ctx.fillStyle = '#0f172a';
  ctx.font = `700 13px ${font}`;
  ctx.fillText('সর্বমোট মিল', tableX + 12, y + 12);
  ctx.textAlign = 'center';
  ctx.fillText(formatMealNum(summary.totalMorning), tableX + colNameW + colSlotW * 0.5, y + 12);
  ctx.fillText(formatMealNum(summary.totalNoon), tableX + colNameW + colSlotW * 1.5, y + 12);
  ctx.fillText(formatMealNum(summary.totalNight), tableX + colNameW + colSlotW * 2.5, y + 12);
  ctx.textAlign = 'left';
  y += tableFooterHeight;

  // Footer stamp
  ctx.fillStyle = '#64748b';
  ctx.font = `400 11.5px ${font}`;
  ctx.fillText(`তৈরির সময়: ${clockDisplay} (ঢাকা)`, 20, y + 12);
  ctx.textAlign = 'right';
  ctx.fillText(`মোট মিল: ${formatMealNum(summary.grandTotal)}`, width - 20, y + 12);
  ctx.textAlign = 'left';

  return canvas;
}

export async function captureReportCardPng(
  element: HTMLElement | null,
  fallbackPayload: DailyReportPngPayload
): Promise<CapturedReportPng> {
  const fileName = `${
    fallbackPayload.isUpdateMode ? 'update-meal-report' : 'daily-meal-report'
  }-${fallbackPayload.dateStr}.png`;

  let canvas: HTMLCanvasElement | null = null;

  if (element) {
    try {
      const { default: html2canvas } = await import('html2canvas');
      canvas = await html2canvas(element, {
        scale: 2.5,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        onclone: (clonedDoc) => {
          // Strip Tailwind v4 stylesheets using oklch/oklab/color-mix so html2canvas 1.4.1 never crashes.
          // The report card uses 100% self-contained inline hex styles.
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
      console.warn('html2canvas capture failed, using Canvas 2D fallback:', err);
      canvas = null;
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


