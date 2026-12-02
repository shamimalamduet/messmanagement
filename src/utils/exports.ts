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
  const accentBg = isUpdateMode ? '#d93025' : '#1a73e8';
  const totalBg = isUpdateMode ? '#fef2f2' : '#eff6ff';
  const totalBd = isUpdateMode ? '#fca5a5' : '#bfdbfe';
  const totalLabelColor = isUpdateMode ? '#991b1b' : '#1e40af';
  const totalValColor = isUpdateMode ? '#d93025' : '#1a73e8';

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

  const logsHtml = isUpdateMode
    ? `
      <div style="background-color:#fef2f2;border:1px solid #fecaca;border-radius:12px;padding:12px 14px;margin-bottom:14px;color:#7f1d1d;">
        <div style="font-size:13.5px;font-weight:700;margin-bottom:6px;line-height:1.35;">
          ⚠️ সর্বশেষ মিল পরিবর্তন / লেট এন্ট্রি:
        </div>
        ${
          latestLogs.length > 0
            ? `<div style="display:flex;flex-direction:column;gap:5px;">
                ${latestLogs
                  .map(
                    (log) =>
                      `<div style="font-size:13px;font-weight:500;line-height:1.45;color:#7f1d1d;">• ${escapeHtmlText(
                        formatUpdateLogSentence(log)
                      )}</div>`
                  )
                  .join('')}
              </div>`
            : `<div style="font-size:13px;font-weight:500;color:#991b1b;line-height:1.4;">
                সর্বশেষ মিল আপডেট অনুযায়ী পূর্ণাঙ্গ তালিকা নিচে দেওয়া হলো।
              </div>`
        }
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
          এন্ট্রি: ${escapeHtmlText(formatMealNum(summary.enteredCount))}/${escapeHtmlText(
    formatMealNum(summary.activeMemberCount)
  )} জন
        </span>
      </div>
    </div>

    <div style="padding:16px;background-color:#ffffff;display:flex;flex-direction:column;flex:1 1 auto;">
      ${logsHtml}

      <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-bottom:16px;">
        <div style="background-color:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:10px 8px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#92400e;">সকাল</div>
          <div style="font-size:24px;font-weight:700;color:#b45309;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2;">
            ${escapeHtmlText(formatMealNum(summary.totalMorning))}
          </div>
        </div>
        <div style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:10px 8px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#065f46;">দুপুর</div>
          <div style="font-size:24px;font-weight:700;color:#047857;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2;">
            ${escapeHtmlText(formatMealNum(summary.totalNoon))}
          </div>
        </div>
        <div style="background-color:#eef2ff;border:1px solid #c7d2fe;border-radius:12px;padding:10px 8px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:#3730a3;">রাত</div>
          <div style="font-size:24px;font-weight:700;color:#4338ca;margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2;">
            ${escapeHtmlText(formatMealNum(summary.totalNight))}
          </div>
        </div>
        <div style="background-color:${totalBg};border:1px solid ${totalBd};border-radius:12px;padding:10px 8px;text-align:center;">
          <div style="font-size:13px;font-weight:700;color:${totalLabelColor};">সর্বমোট মিল</div>
          <div style="font-size:24px;font-weight:700;color:${totalValColor};margin-top:2px;font-variant-numeric:tabular-nums;line-height:1.2;">
            ${escapeHtmlText(formatMealNum(summary.grandTotal))}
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
                ${escapeHtmlText(formatMealNum(summary.totalMorning))}
              </td>
              <td style="text-align:center;padding:11px 6px;font-size:15px;font-variant-numeric:tabular-nums;">
                ${escapeHtmlText(formatMealNum(summary.totalNoon))}
              </td>
              <td style="text-align:center;padding:11px 6px;font-size:15px;font-variant-numeric:tabular-nums;">
                ${escapeHtmlText(formatMealNum(summary.totalNight))}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div style="margin-top:auto;padding-top:16px;display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:600;color:#475569;border-top:1px dashed #e2e8f0;margin-top:16px;">
        <span>তৈরির সময়: ${escapeHtmlText(clockDisplay)} (ঢাকা)</span>
        <span>মোট মিল: ${escapeHtmlText(formatMealNum(summary.grandTotal))}</span>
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
    isUpdateMode
      ? wrappedLogLines.length > 0
        ? 42 + wrappedLogLines.length * 20
        : 64
      : 0;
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

  // Header Banner
  ctx.fillStyle = isUpdateMode ? '#d93025' : '#1a73e8';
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
    `এন্ট্রি: ${formatMealNum(summary.enteredCount)}/${formatMealNum(summary.activeMemberCount)} জন`,
    width - pad,
    84
  );
  ctx.textAlign = 'left';

  let y = headerHeight + pad;

  // Update logs box
  if (isUpdateMode) {
    ctx.fillStyle = '#fef2f2';
    ctx.strokeStyle = '#fecaca';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(pad, y, width - pad * 2, logBoxHeight, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#7f1d1d';
    ctx.font = `700 13.5px ${font}`;
    ctx.fillText('⚠️ সর্বশেষ মিল পরিবর্তন / লেট এন্ট্রি:', pad + 12, y + 12);

    ctx.font = `500 13px ${font}`;
    if (wrappedLogLines.length > 0) {
      wrappedLogLines.forEach((line, i) => {
        ctx.fillText(line, pad + 12, y + 36 + i * 20);
      });
    } else {
      ctx.fillText('সর্বশেষ মিল আপডেট অনুযায়ী পূর্ণাঙ্গ তালিকা নিচে দেওয়া হলো।', pad + 12, y + 36);
    }
    y += logBoxHeight + 14;
  }

  // 2x2 Summary Stat Boxes for Mobile Portrait
  const statGap = 10;
  const statW = (width - pad * 2 - statGap) / 2;
  const statH = 72;
  const stats = [
    { label: 'সকাল', val: formatMealNum(summary.totalMorning), bg: '#fffbeb', bd: '#fde68a', lc: '#92400e', vc: '#b45309' },
    { label: 'দুপুর', val: formatMealNum(summary.totalNoon), bg: '#ecfdf5', bd: '#a7f3d0', lc: '#065f46', vc: '#047857' },
    { label: 'রাত', val: formatMealNum(summary.totalNight), bg: '#eef2ff', bd: '#c7d2fe', lc: '#3730a3', vc: '#4338ca' },
    {
      label: 'সর্বমোট মিল',
      val: formatMealNum(summary.grandTotal),
      bg: isUpdateMode ? '#fef2f2' : '#eff6ff',
      bd: isUpdateMode ? '#fca5a5' : '#bfdbfe',
      lc: isUpdateMode ? '#991b1b' : '#1e40af',
      vc: isUpdateMode ? '#d93025' : '#1a73e8',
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
  ctx.fillText(formatMealNum(summary.totalMorning), tableX + colNameW + colSlotW * 0.5, y + 12);
  ctx.fillText(formatMealNum(summary.totalNoon), tableX + colNameW + colSlotW * 1.5, y + 12);
  ctx.fillText(formatMealNum(summary.totalNight), tableX + colNameW + colSlotW * 2.5, y + 12);
  ctx.textAlign = 'left';

  // Footer stamp pinned near bottom for balanced portrait ratio
  const stampY = Math.max(y + tableFooterHeight + 16, totalHeight - 32);
  ctx.fillStyle = '#475569';
  ctx.font = `600 12px ${font}`;
  ctx.fillText(`তৈরির সময়: ${clockDisplay} (ঢাকা)`, pad, stampY);
  ctx.textAlign = 'right';
  ctx.fillText(`মোট মিল: ${formatMealNum(summary.grandTotal)}`, width - pad, stampY);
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


