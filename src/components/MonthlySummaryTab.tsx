import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  Archive,
  ArrowDownToLine,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Download,
  Eye,
  FileJson,
  FileSpreadsheet,
  FileText,
  ImageDown,
  Loader2,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import {
  AppSettings,
  FundTransaction,
  HouseRentPayment,
  Member,
  MonthData,
  MonthlyArchive,
} from '../types';
import { MonthlyAnalyticsCharts } from './MonthlyAnalyticsCharts';
import { MemberAvatar } from './MemberAvatar';
import {
  buildMonthlyPdfSheetData,
  calculateEstablishmentFundSummary,
  calculateMonthlySummary,
  round2,
} from '../utils/calculations';
import {
  BN_MONTHS,
  formatBengaliDate,
  formatBengaliMonth,
  formatMealCount,
  formatMealNum,
  formatTaka,
  getDhakaMonthKey,
  getNextMonthKey,
  parseBnOrEnNumber,
  sanitizeBnNumberInput,
  toBnDigits,
} from '../utils/dateAndFormat';
import {
  buildMemberLedgerWhatsAppText,
  buildWhatsAppShareUrl,
  CapturedReportPng,
  captureMemberLedgerPng,
  exportMonthlyCsv,
  exportMonthlyExcel,
  sharePngDirectlyToWhatsApp,
  triggerPngDownload,
} from '../utils/exports';
import {
  buildBulkDueReminderText,
  buildMemberDueReminderText,
  normalizeBdWhatsAppNumber,
} from '../utils/rosterAndMedia';
import {
  formatAlignedKeyValueBlock,
  formatAlignedTextTable,
  normalizeCellText,
  wrapCodeBlock,
} from '../utils/textTable';

interface MonthlySummaryTabProps {
  activeMonth: MonthData;
  archives: Record<string, MonthlyArchive>;
  members: Member[];
  fundTransactions?: FundTransaction[];
  houseRentPayments?: HouseRentPayment[];
  settings: AppSettings;
  onUpdateExpenseHeadAmount: (headId: string, amount: number) => void;
  onAddExpenseHead: (
    name: string,
    amount: number,
    splitMode?: 'equal' | 'meal_eaters' | 'custom'
  ) => void;
  onDeleteExpenseHead: (headId: string) => void;
  onToggleExpenseMember: (
    headId: string,
    memberId: string,
    currentlyParticipating?: boolean
  ) => void;
  onToggleExpenseSplitMode: (
    headId: string,
    nextMode?: 'equal' | 'meal_eaters' | 'custom'
  ) => void;
  onSetExpenseCustomAmount: (headId: string, memberId: string, amount: number | null) => void;
  onDeleteDayMeals?: (dateStr: string) => void;
  onEditCellMeals?: (payload: {
    date: string;
    memberId: string;
    morning: number | null;
    noon: number | null;
    night: number | null;
  }) => void;
  onSaveCurrentMonthBackup?: () => void;
  onUpdateOpeningBalance?: (memberId: string, amount: number) => void;
  onToggleMemberSettled?: (memberId: string) => void;
  onResetAndArchiveMonth: (
    nextMonthKey: string,
    carryForwardBalances?: Record<string, number>
  ) => void;
  onRestoreArchive?: (archiveKey: string, autoBackupCurrent: boolean) => void;
  onDeleteArchive: (monthKey: string) => void;
  onCollectMonthlyEstablishmentShares?: (
    entries: Array<{ memberId: string; amount: number }>,
    monthKey: string,
    descriptionSuffix?: string
  ) => void;
  onEnsureEstablishmentHead?: (mode?: 'equal' | 'meal_eaters' | 'custom') => void;
  onOpenFundTab?: () => void;
  isManagerLocked?: boolean;
  onRequireManagerLogin?: () => void;
  onToast: (message: string, type?: 'success' | 'info' | 'error') => void;
}

type ViewMode = 'pdf_sheet' | 'analytics' | 'archive_vault';

/** Strip leading numeric prefix like "১. " for compact PDF table column headers */
function compactMemberLabel(name: string): string {
  return name.replace(/^[০-৯0-9]+\.\s*/, '').trim() || name;
}

/** Format rounded integer in Bengali digits */
function toBnRound(n: number): string {
  const r = Math.round(n);
  return toBnDigits(r);
}

/** Format aggregate meal totals in Bengali digits (shows ০ for 0) */
function toBnMeal(n: number | null | undefined): string {
  if (n === null || n === undefined) return '-';
  return formatMealCount(n);
}

/** Format YYYY-MM-DD into compact Bengali date e.g. "০১/১২/২৬" */
function formatCompactBnDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return toBnDigits(`${parts[2]}/${parts[1]}/${parts[0].slice(2)}`);
}

function downloadArchiveJson(
  monthData: MonthData,
  membersSnapshot: Member[],
  label: string,
  extra?: {
    fundTransactions?: FundTransaction[];
    houseRentPayments?: HouseRentPayment[];
  }
): void {
  const payload = {
    type: 'monthly_meal_archive_proof',
    exportedAt: new Date().toISOString(),
    monthKey: monthData.monthKey,
    membersSnapshot,
    monthData,
    fundTransactions: extra?.fundTransactions ?? [],
    houseRentPayments: extra?.houseRentPayments ?? [],
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `meal-backup-proof-${label}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const MonthlySummaryTab: React.FC<MonthlySummaryTabProps> = ({
  activeMonth,
  archives,
  members,
  fundTransactions = [],
  houseRentPayments = [],
  settings,
  onUpdateExpenseHeadAmount,
  onAddExpenseHead,
  onDeleteExpenseHead,
  onToggleExpenseMember,
  onToggleExpenseSplitMode,
  onSetExpenseCustomAmount,
  onDeleteDayMeals,
  onEditCellMeals,
  onSaveCurrentMonthBackup,
  onUpdateOpeningBalance,
  onToggleMemberSettled,
  onResetAndArchiveMonth,
  onRestoreArchive,
  onDeleteArchive,
  onCollectMonthlyEstablishmentShares,
  onEnsureEstablishmentHead,
  onOpenFundTab,
  isManagerLocked = false,
  onRequireManagerLogin,
  onToast,
}) => {
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>('ACTIVE');
  const [viewMode, setViewMode] = useState<ViewMode>('pdf_sheet');
  const [capturingPage, setCapturingPage] = useState<null | 1 | 2>(null);
  const [sharingPageWa, setSharingPageWa] = useState<null | 1 | 2 | 'both'>(null);
  const [pageWaFallbacks, setPageWaFallbacks] = useState<
    Partial<
      Record<
        1 | 2 | 'both',
        {
          whatsappUrl: string;
          directManagerWaUrl: string | null;
          files: CapturedReportPng[];
          canNativeShare: boolean;
          title: string;
          caption: string;
          copiedToClipboard: boolean;
        }
      >
    >
  >({});
  const [exportingPdf, setExportingPdf] = useState<boolean>(false);
  const [downloadingLedgerPng, setDownloadingLedgerPng] = useState<boolean>(false);
  const [sharingLedgerWa, setSharingLedgerWa] = useState<boolean>(false);
  const [ledgerWaFallback, setLedgerWaFallback] = useState<{
    whatsappUrl: string;
    directManagerWaUrl: string | null;
  } | null>(null);
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);
  const [amountDrafts, setAmountDrafts] = useState<Record<string, string>>({});
  const [customDrafts, setCustomDrafts] = useState<Record<string, string>>({});
  const [pendingDeleteArchiveKey, setPendingDeleteArchiveKey] = useState<string | null>(null);
  const [archiveMathChallenge, setArchiveMathChallenge] = useState<{
    question: string;
    answer: number;
  }>({ question: '৭ + ৫', answer: 12 });
  const [archiveMathInput, setArchiveMathInput] = useState<string>('');

  const createArchiveMathChallenge = () => {
    const isAdd = Math.random() >= 0.5;
    if (isAdd) {
      const a = Math.floor(Math.random() * 9) + 3; // 3..11
      const b = Math.floor(Math.random() * 8) + 2; // 2..9
      return { question: `${toBnDigits(a)} + ${toBnDigits(b)}`, answer: a + b };
    }
    const a = Math.floor(Math.random() * 10) + 10; // 10..19
    const b = Math.floor(Math.random() * (a - 3)) + 2; // 2..(a-2)
    return { question: `${toBnDigits(a)} - ${toBnDigits(b)}`, answer: a - b };
  };

  const openDeleteArchiveModal = (key: string) => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    setArchiveMathChallenge(createArchiveMathChallenge());
    setArchiveMathInput('');
    setPendingDeleteArchiveKey(key);
  };

  const isArchiveMathVerified =
    archiveMathInput.trim() !== '' &&
    parseBnOrEnNumber(archiveMathInput.trim()) === archiveMathChallenge.answer;

  // Page 1 Daily Meal Matrix: Cell Edit Modal & Date Row Delete Confirmation
  const [editingCell, setEditingCell] = useState<{
    dateStr: string;
    displayDate: string;
    memberId: string;
    memberName: string;
  } | null>(null);
  const [cellMorningInput, setCellMorningInput] = useState<string>('');
  const [cellNoonInput, setCellNoonInput] = useState<string>('');
  const [cellNightInput, setCellNightInput] = useState<string>('');
  const [pendingDeleteDateRow, setPendingDeleteDateRow] = useState<{
    dateStr: string;
    displayDate: string;
    dayShort: string;
    serial: number;
    dayTotal: number;
  } | null>(null);

  // Inline "+ নতুন খরচ" quick-add form inside Table 3A (মোট খরচের হিসাব)
  const [showExtraForm, setShowExtraForm] = useState<boolean>(false);
  const [extraName, setExtraName] = useState<string>('');
  const [extraAmount, setExtraAmount] = useState<string>('');
  const [extraSplitMode, setExtraSplitMode] = useState<'equal' | 'meal_eaters' | 'custom'>(
    'equal'
  );

  // Month-Start System Reset Modal
  const [showResetModal, setShowResetModal] = useState<boolean>(false);
  const [resetModalMode, setResetModalMode] = useState<'reset_current' | 'start_new_month'>(
    'start_new_month'
  );
  const [downloadExcelBeforeReset, setDownloadExcelBeforeReset] = useState<boolean>(true);
  const [downloadJsonBeforeReset, setDownloadJsonBeforeReset] = useState<boolean>(true);
  const [carryForwardOnNewMonth, setCarryForwardOnNewMonth] = useState<boolean>(false);
  const [nextMonthInput, setNextMonthInput] = useState<string>(() =>
    getNextMonthKey(activeMonth.monthKey)
  );

  // Inline opening balance edit state (পূর্বের জের)
  const [editingOpeningMemberId, setEditingOpeningMemberId] = useState<string | null>(null);
  const [openingDraft, setOpeningDraft] = useState<string>('');

  // Archive Restore Modal state
  const [pendingRestoreArchiveKey, setPendingRestoreArchiveKey] = useState<string | null>(null);
  const [autoBackupBeforeRestore, setAutoBackupBeforeRestore] = useState<boolean>(true);

  // One-click PDF download for any previous archived month (returns to active running month automatically)
  const [pendingArchivePdf, setPendingArchivePdf] = useState<{
    archiveKey: string;
    returnMonthKey: string;
    returnViewMode: 'pdf_sheet' | 'analytics' | 'archive_vault';
  } | null>(null);

  const page1Ref = useRef<HTMLDivElement>(null);
  const page2Ref = useRef<HTMLDivElement>(null);
  const expenseHeadsSectionRef = useRef<HTMLTableElement>(null);

  const archiveKeys = useMemo(
    () =>
      Object.keys(archives).sort((a, b) => {
        const atA = archives[a]?.archivedAt || a;
        const atB = archives[b]?.archivedAt || b;
        return atB.localeCompare(atA);
      }),
    [archives]
  );

  const getArchiveDisplayLabel = (key: string, arch?: MonthlyArchive): string => {
    const mk = arch?.monthKey || key.slice(0, 7);
    const base = formatBengaliMonth(mk);
    const isManualBackup = arch?.backupType === 'manual_backup' || key.includes('__backup_');
    if (isManualBackup) return `${base} (বর্তমান ব্যাকআপ)`;
    const isResetBackup = arch?.backupType === 'current_reset' || key.includes('__reset_');
    return isResetBackup ? `${base} (রিসেট ব্যাকআপ)` : `${base} (${mk})`;
  };

  const isViewingArchive = selectedMonthKey !== 'ACTIVE' && Boolean(archives[selectedMonthKey]);
  const isExportingCapture = exportingPdf || capturingPage !== null || sharingPageWa !== null;
  const targetMonthData: MonthData = isViewingArchive
    ? archives[selectedMonthKey]
    : activeMonth;
  const targetMembers: Member[] = isViewingArchive
    ? archives[selectedMonthKey].membersSnapshot
    : members;

  const calc = useMemo(
    () => calculateMonthlySummary(targetMonthData, targetMembers),
    [targetMonthData, targetMembers]
  );

  const activeCalc = useMemo(
    () => calculateMonthlySummary(activeMonth, members),
    [activeMonth, members]
  );

  const pdfSheetData = useMemo(
    () => buildMonthlyPdfSheetData(targetMonthData, calc, 0),
    [targetMonthData, calc]
  );

  const activeMembersCount = useMemo(
    () => targetMembers.filter((m) => m.enabled).length,
    [targetMembers]
  );

  const maxMealsInMonth = useMemo(
    () => Math.max(1, ...calc.rows.map((r) => r.totalMeals)),
    [calc.rows]
  );

  const openCellEditor = (dateStr: string, displayDate: string, member: Member) => {
    if (isViewingArchive || !onEditCellMeals || !dateStr) return;
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    const entry = targetMonthData.mealsByDate[dateStr]?.[member.id];
    setCellMorningInput(
      entry?.morning !== null && entry?.morning !== undefined && entry.morning > 0
        ? toBnDigits(String(entry.morning))
        : ''
    );
    setCellNoonInput(
      entry?.noon !== null && entry?.noon !== undefined && entry.noon > 0
        ? toBnDigits(String(entry.noon))
        : ''
    );
    setCellNightInput(
      entry?.night !== null && entry?.night !== undefined && entry.night > 0
        ? toBnDigits(String(entry.night))
        : ''
    );
    setEditingCell({
      dateStr,
      displayDate,
      memberId: member.id,
      memberName: member.name,
    });
  };

  const parseCellOptionalMeal = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const num = parseBnOrEnNumber(trimmed);
    if (Number.isNaN(num) || num <= 0) return null;
    return Math.round(num * 100) / 100;
  };

  const handleSaveCellEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCell || !onEditCellMeals) return;
    onEditCellMeals({
      date: editingCell.dateStr,
      memberId: editingCell.memberId,
      morning: parseCellOptionalMeal(cellMorningInput),
      noon: parseCellOptionalMeal(cellNoonInput),
      night: parseCellOptionalMeal(cellNightInput),
    });
    setEditingCell(null);
  };

  const handleClearCellEdit = () => {
    if (!editingCell || !onEditCellMeals) return;
    onEditCellMeals({
      date: editingCell.dateStr,
      memberId: editingCell.memberId,
      morning: null,
      noon: null,
      night: null,
    });
    setEditingCell(null);
  };

  const canEditPage1Matrix =
    !isViewingArchive && !exportingPdf && capturingPage === null && Boolean(onEditCellMeals);

  const handleAddExtraSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!extraName.trim()) return;
    const parsedAmt = parseBnOrEnNumber(extraAmount);
    const amt = extraSplitMode === 'custom' || Number.isNaN(parsedAmt) ? 0 : parsedAmt;
    onAddExpenseHead(
      toBnDigits(extraName.trim()),
      Math.max(0, Math.round(amt * 100) / 100),
      extraSplitMode
    );
    setExtraName('');
    setExtraAmount('');
    setExtraSplitMode('equal');
    setShowExtraForm(false);
  };

  const handleJumpToExpenseHeads = () => {
    if (viewMode !== 'pdf_sheet') {
      setViewMode('pdf_sheet');
      window.setTimeout(() => {
        expenseHeadsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 120);
    } else {
      expenseHeadsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleExcelExport = () => {
    exportMonthlyExcel(calc, targetMonthData, targetMembers, settings.messName);
    onToast('📥 ২-পাতার Excel ফাইল (.xlsx) ডাউনলোড হয়েছে!', 'success');
  };

  const handleCsvExport = () => {
    exportMonthlyCsv(calc);
    onToast('📄 বাংলা UTF-8 CSV ফাইল ডাউনলোড হয়েছে!', 'success');
  };

  const waitForPdfRefs = (): Promise<{ p1: HTMLDivElement; p2: HTMLDivElement } | null> =>
    new Promise((resolve) => {
      let attempts = 0;
      const check = () => {
        if (page1Ref.current && page2Ref.current) {
          resolve({ p1: page1Ref.current, p2: page2Ref.current });
          return;
        }
        attempts += 1;
        if (attempts > 25) {
          resolve(null);
          return;
        }
        window.setTimeout(check, 60);
      };
      check();
    });

  /** Removes Tailwind v4 color syntax unsupported by html2canvas, hides .no-print controls, and locks crisp export styling */
  const prepareClonedDocForExport = (clonedDoc: Document) => {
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
    clonedDoc.querySelectorAll('.no-print').forEach((el) => {
      (el as HTMLElement).style.display = 'none';
    });
    clonedDoc.querySelectorAll('img').forEach((imgEl) => {
      const wAttr = Number(imgEl.getAttribute('width') || 0);
      const hAttr = Number(imgEl.getAttribute('height') || 0);
      if (wAttr > 0 && hAttr > 0) {
        imgEl.style.width = `${wAttr}px`;
        imgEl.style.height = `${hAttr}px`;
        imgEl.style.minWidth = `${wAttr}px`;
        imgEl.style.minHeight = `${hAttr}px`;
        imgEl.style.maxWidth = `${wAttr}px`;
        imgEl.style.maxHeight = `${hAttr}px`;
        imgEl.style.objectFit = 'cover';
        imgEl.style.borderRadius = '9999px';
        imgEl.style.display = 'inline-block';
      }
    });
    clonedDoc.querySelectorAll('table').forEach((tableEl) => {
      (tableEl as HTMLElement).style.fontFamily = "'Noto Sans Bengali', 'Hind Siliguri', Arial, sans-serif";
    });
    clonedDoc.querySelectorAll('th, td').forEach((cellEl) => {
      const el = cellEl as HTMLElement;
      if (el.style.display === 'none' || el.classList.contains('no-print')) return;
      el.style.verticalAlign = 'middle';
      el.style.fontFamily = "'Noto Sans Bengali', 'Hind Siliguri', Arial, sans-serif";
      const curTop = parseFloat(el.style.paddingTop || el.style.padding || '0');
      const curBottom = parseFloat(el.style.paddingBottom || el.style.padding || '0');
      if (el.tagName === 'TD' || el.tagName === 'TH') {
        el.style.paddingTop = `${Math.max(2, Math.min(4, Number.isNaN(curTop) ? 2 : curTop))}px`;
        el.style.paddingBottom = `${Math.max(7, Number.isNaN(curBottom) ? 7 : curBottom + 3)}px`;
        el.style.lineHeight = '1.35';
      }
    });
    const exportFixStyle = clonedDoc.createElement('style');
    exportFixStyle.textContent = `
      table, th, td {
        box-sizing: border-box;
        font-family: 'Noto Sans Bengali', 'Hind Siliguri', Arial, sans-serif !important;
      }
      th, td {
        vertical-align: middle !important;
      }
      td div, th div, td span, th span {
        line-height: 1.3 !important;
      }
    `;
    clonedDoc.head.appendChild(exportFixStyle);
    clonedDoc.body.style.backgroundColor = '#ffffff';
    clonedDoc.body.style.color = '#0f172a';
    clonedDoc.body.style.margin = '0';
    clonedDoc.body.style.padding = '0';
    clonedDoc.body.style.fontFamily = "'Noto Sans Bengali', 'Hind Siliguri', Arial, sans-serif";
  };

  const waitForImagesLoaded = async (container: HTMLElement) => {
    const imgs = Array.from(container.querySelectorAll('img'));
    if (imgs.length === 0) return;
    await Promise.race([
      Promise.all(
        imgs.map((img) => {
          if (img.complete && img.naturalWidth > 0) return Promise.resolve();
          return new Promise<void>((resolve) => {
            img.addEventListener('load', () => resolve(), { once: true });
            img.addEventListener('error', () => resolve(), { once: true });
          });
        })
      ),
      new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
    ]);
  };

  /** Generates and downloads a crisp real 2-page A4 Landscape PDF (works everywhere including iframes) */
  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      if (viewMode !== 'pdf_sheet') {
        setViewMode('pdf_sheet');
      }
      const refs = await waitForPdfRefs();
      if (!refs) {
        onToast('পিডিএফ শিট প্রস্তুত করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
        return;
      }
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready.catch(() => {});
      }
      // Allow React to commit clean export-only table view (hiding toggles/inputs/delete column) before measuring
      await new Promise((r) => window.setTimeout(r, 150));
      await Promise.all([waitForImagesLoaded(refs.p1), waitForImagesLoaded(refs.p2)]);

      const measureCaptureSize = (el: HTMLElement) => {
        const w = Math.max(
          PDF_SHEET_WIDTH_PX,
          Math.ceil(el.scrollWidth),
          Math.ceil(el.offsetWidth)
        );
        const h = Math.max(Math.ceil(el.scrollHeight), Math.ceil(el.offsetHeight), 600);
        const longest = Math.max(w, h);
        const scale = Math.max(1.75, Math.min(2.6, 4096 / longest));
        return { w, h, scale };
      };

      const m1 = measureCaptureSize(refs.p1);
      const m2 = measureCaptureSize(refs.p2);

      const [canvas1, canvas2] = await Promise.all([
        html2canvas(refs.p1, {
          scale: m1.scale,
          useCORS: true,
          backgroundColor: '#ffffff',
          width: m1.w,
          windowWidth: m1.w + 80,
          x: 0,
          y: 0,
          scrollX: 0,
          scrollY: 0,
          logging: false,
          onclone: prepareClonedDocForExport,
        }),
        html2canvas(refs.p2, {
          scale: m2.scale,
          useCORS: true,
          backgroundColor: '#ffffff',
          width: m2.w,
          windowWidth: m2.w + 80,
          x: 0,
          y: 0,
          scrollX: 0,
          scrollY: 0,
          logging: false,
          onclone: prepareClonedDocForExport,
        }),
      ]);

      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      const pageWidth = pdf.internal.pageSize.getWidth(); // 297mm
      const pageHeight = pdf.internal.pageSize.getHeight(); // 210mm
      const margin = 5;
      const maxW = pageWidth - margin * 2; // 287mm
      const maxH = pageHeight - margin * 2; // 200mm

      // Keep both pages at the exact same wide physical width inside A4 Landscape while ensuring zero overflow
      const p1RenderHAtMaxW = (canvas1.height / canvas1.width) * maxW;
      const p2RenderHAtMaxW = (canvas2.height / canvas2.width) * maxW;
      const heightClampFactor = Math.min(
        1,
        maxH / Math.max(p1RenderHAtMaxW, 1),
        maxH / Math.max(p2RenderHAtMaxW, 1)
      );
      const commonRenderW = maxW * heightClampFactor;

      const addCanvasEqualWidth = (canvas: HTMLCanvasElement, isFirstPage: boolean) => {
        if (!isFirstPage) pdf.addPage('a4', 'landscape');
        const imgData = canvas.toDataURL('image/png', 1.0);
        const renderW = commonRenderW;
        const renderH = (canvas.height / canvas.width) * renderW;
        const offsetX = (pageWidth - renderW) / 2;
        const offsetY = Math.max(margin, (pageHeight - renderH) / 2);
        pdf.addImage(imgData, 'PNG', offsetX, offsetY, renderW, renderH, undefined, 'FAST');
      };

      addCanvasEqualWidth(canvas1, true);
      addCanvasEqualWidth(canvas2, false);

      pdf.save(`monthly-meal-report-${calc.monthKey}.pdf`);
      onToast(
        '📄 ২-পাতার A4 ল্যান্ডস্কেপ PDF ডাউনলোড হয়েছে! (পুরো পাতার তথ্য সমান প্রস্থে প্রস্তুত)',
        'success'
      );
    } catch (err) {
      console.error('PDF export failed:', err);
      onToast('PDF তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrintPdf = () => {
    // Always generate & download real 2-page PDF so print/PDF works reliably even inside iframes
    void handleDownloadPdf();
  };

  const handleDownloadArchivePdf = (archiveKey: string) => {
    if (!archives[archiveKey] || exportingPdf) return;
    setPendingArchivePdf({
      archiveKey,
      returnMonthKey: selectedMonthKey,
      returnViewMode: viewMode,
    });
    setSelectedMonthKey(archiveKey);
    setViewMode('pdf_sheet');
  };

  useEffect(() => {
    if (!pendingArchivePdf) return;
    if (selectedMonthKey !== pendingArchivePdf.archiveKey || viewMode !== 'pdf_sheet') return;
    let cancelled = false;
    const { returnMonthKey, returnViewMode } = pendingArchivePdf;
    const run = async () => {
      await handleDownloadPdf();
      if (!cancelled) {
        setSelectedMonthKey(returnMonthKey);
        setViewMode(returnViewMode);
        setPendingArchivePdf(null);
      }
    };
    const timer = window.setTimeout(() => {
      void run();
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingArchivePdf, selectedMonthKey, viewMode]);

  const openCurrentMonthResetModal = () => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    setResetModalMode('reset_current');
    setNextMonthInput(activeMonth.monthKey);
    setShowResetModal(true);
  };

  const openStartNewMonthModal = () => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    setResetModalMode('start_new_month');
    setNextMonthInput(getNextMonthKey(activeMonth.monthKey));
    setCarryForwardOnNewMonth(false);
    setShowResetModal(true);
  };

  const unsettledCarryForwardMap = useMemo(() => {
    const map: Record<string, number> = {};
    for (const r of activeCalc.rows) {
      if (r.isSettled) continue;
      const rounded = Math.round(r.balance);
      if (rounded !== 0) {
        map[r.member.id] = rounded;
      }
    }
    return map;
  }, [activeCalc.rows]);

  const handleConfirmSystemReset = () => {
    if (isManagerLocked) {
      onRequireManagerLogin?.();
      return;
    }
    if (downloadExcelBeforeReset) {
      exportMonthlyExcel(activeCalc, activeMonth, members, settings.messName);
    }
    if (downloadJsonBeforeReset) {
      downloadArchiveJson(activeMonth, members, activeMonth.monthKey, {
        fundTransactions,
        houseRentPayments,
      });
    }
    const cleanNext =
      resetModalMode === 'reset_current'
        ? activeMonth.monthKey
        : /^\d{4}-\d{2}$/.test(nextMonthInput)
          ? nextMonthInput
          : getNextMonthKey(activeMonth.monthKey);
    const carryMap =
      resetModalMode === 'start_new_month' &&
      carryForwardOnNewMonth &&
      Object.keys(unsettledCarryForwardMap).length > 0
        ? unsettledCarryForwardMap
        : undefined;
    onResetAndArchiveMonth(cleanNext, carryMap);
    setSelectedMonthKey('ACTIVE');
    setShowResetModal(false);
  };

  const handleCommitOpeningBalance = (memberId: string) => {
    if (!onUpdateOpeningBalance) {
      setEditingOpeningMemberId(null);
      return;
    }
    const raw = openingDraft.trim();
    if (raw === '' || raw === '-' || raw === '+') {
      onUpdateOpeningBalance(memberId, 0);
      setEditingOpeningMemberId(null);
      return;
    }
    const isNeg = raw.startsWith('-');
    const numericPart = raw.replace(/^[+-]/, '');
    const parsed = parseBnOrEnNumber(numericPart);
    if (!Number.isNaN(parsed)) {
      const signed = Math.round((isNeg ? -Math.abs(parsed) : Math.abs(parsed)) * 100) / 100;
      onUpdateOpeningBalance(memberId, signed);
    }
    setEditingOpeningMemberId(null);
  };

  const captureSheetPagePng = async (pageNum: 1 | 2): Promise<CapturedReportPng> => {
    const targetEl = pageNum === 1 ? page1Ref.current : page2Ref.current;
    if (!targetEl) {
      throw new Error(`পাতা ${toBnDigits(pageNum)} পাওয়া যায়নি।`);
    }
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      await document.fonts.ready.catch(() => {});
    }
    await waitForImagesLoaded(targetEl);
    const captureWidth = Math.max(
      PDF_SHEET_WIDTH_PX,
      Math.ceil(targetEl.scrollWidth),
      Math.ceil(targetEl.offsetWidth)
    );
    const captureHeight = Math.max(Math.ceil(targetEl.scrollHeight), Math.ceil(targetEl.offsetHeight), 600);
    const safeScale = Math.max(1.85, Math.min(2.6, 4096 / Math.max(captureWidth, captureHeight)));
    const canvas = await html2canvas(targetEl, {
      scale: safeScale,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: captureWidth,
      windowWidth: captureWidth + 80,
      x: 0,
      y: 0,
      scrollX: 0,
      scrollY: 0,
      onclone: prepareClonedDocForExport,
    });
    const dataUrl = canvas.toDataURL('image/png', 1.0);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => {
          if (b) {
            resolve(b);
            return;
          }
          try {
            const byteString = atob(dataUrl.split(',')[1] || '');
            const ab = new ArrayBuffer(byteString.length);
            const ia = new Uint8Array(ab);
            for (let i = 0; i < byteString.length; i += 1) {
              ia[i] = byteString.charCodeAt(i);
            }
            resolve(new Blob([ab], { type: 'image/png' }));
          } catch (err) {
            reject(err);
          }
        },
        'image/png',
        1.0
      );
    });
    return {
      blob,
      dataUrl,
      fileName: `monthly-report-${calc.monthKey}-page${pageNum}.png`,
    };
  };

  const invokeNativeShareFiles = async (
    files: CapturedReportPng[],
    title: string,
    caption: string
  ): Promise<'shared' | 'aborted' | 'unsupported'> => {
    const pngFiles = files.map((f) => new File([f.blob], f.fileName, { type: 'image/png' }));
    const nav = navigator as Navigator & {
      canShare?: (data?: ShareData) => boolean;
    };
    if (typeof nav.share !== 'function' || !nav.canShare?.({ files: pngFiles })) {
      return 'unsupported';
    }
    try {
      await nav.share({ files: pngFiles, title, text: caption });
      return 'shared';
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return 'aborted';
      }
      return 'unsupported';
    }
  };

  const canBrowserNativeShareFiles = (files: CapturedReportPng[]): boolean => {
    try {
      const pngFiles = files.map((f) => new File([f.blob], f.fileName, { type: 'image/png' }));
      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };
      return typeof nav.share === 'function' && Boolean(nav.canShare?.({ files: pngFiles }));
    } catch {
      return false;
    }
  };

  const handleDownloadSheetPng = async (pageNum: 1 | 2) => {
    if (!(pageNum === 1 ? page1Ref.current : page2Ref.current)) return;
    setCapturingPage(pageNum);
    try {
      await new Promise((r) => window.setTimeout(r, 90));
      const captured = await captureSheetPagePng(pageNum);
      triggerPngDownload(captured.dataUrl, captured.fileName);
      onToast(`🖼️ মাসিক রিপোর্ট পাতা ${toBnDigits(pageNum)} (PNG) ডাউনলোড হয়েছে!`, 'success');
    } catch (err) {
      console.error('Failed to capture monthly page PNG:', err);
      onToast('ইমেজ ডাউনলোড করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setCapturingPage(null);
    }
  };

  const handleShareSheetPageWhatsApp = async (pageNum: 1 | 2) => {
    if (!(pageNum === 1 ? page1Ref.current : page2Ref.current)) return;
    setSharingPageWa(pageNum);
    setPageWaFallbacks((prev) => {
      const next = { ...prev };
      delete next[pageNum];
      return next;
    });
    try {
      await new Promise((r) => window.setTimeout(r, 90));
      const captured = await captureSheetPagePng(pageNum);
      const monthLabel = formatBengaliMonth(calc.monthKey);
      const title =
        pageNum === 1
          ? `পাতা ১: মাসিক দৈনিক মিল শিট (${monthLabel})`
          : `পাতা ২: বাজার হিসাব, মোট খরচ ও দেনা পাওনার হিসাব (${monthLabel})`;
      const caption =
        pageNum === 1
          ? `📋 পাতা ১: মাসিক দৈনিক মিল শিট — ${monthLabel} (${settings.messName})`
          : `📊 পাতা ২: বাজার হিসাব, মোট খরচ ও দেনা পাওনা — ${monthLabel} (${settings.messName})`;
      const whatsappText =
        pageNum === 1
          ? [
              `📋 *পাতা ১: মাসিক দৈনিক মিল শিট (${monthLabel})*`,
              `🏠 ${settings.messName}`,
              ...wrapCodeBlock(
                formatAlignedTextTable({
                  headers: ['মেম্বারের নাম', 'মোট মিল'],
                  rows: calc.rows.map((r) => [
                    normalizeCellText(r.member.name),
                    formatMealCount(r.totalMeals),
                  ]),
                  footerRow: ['সর্বমোট মিল', formatMealCount(calc.grandMeals)],
                  columns: [
                    { align: 'left', minWidth: 16, maxWidth: 24 },
                    { align: 'right', minWidth: 7 },
                  ],
                  colGap: 2,
                })
              ),
              `(সংযুক্ত PNG ছবি দেখুন)`,
            ].join('\n')
          : [
              `📊 *পাতা ২: বাজার হিসাব, মোট খরচ ও দেনা পাওনার হিসাব (${monthLabel})*`,
              `🏠 ${settings.messName}`,
              ...wrapCodeBlock(
                formatAlignedKeyValueBlock(
                  [
                    ['মোট বাজার', formatTaka(Math.round(calc.totalBazaarCost))],
                    ['মিল রেট', `৳${toBnDigits(calc.mealRate.toFixed(2))}`],
                    ['ফিক্সড বিল', formatTaka(Math.round(calc.totalFixedExpenses))],
                    ['সর্বমোট খরচ', formatTaka(Math.round(calc.grandTotalCost))],
                    ['সর্বমোট জমা', formatTaka(Math.round(calc.grandTotalCredit))],
                  ],
                  { style: 'columns', minLabelWidth: 13 }
                )
              ),
              ...wrapCodeBlock(
                formatAlignedTextTable({
                  headers: ['মেম্বারের নাম', 'খরচ', 'জমা', 'জের'],
                  rows: calc.rows.map((r) => {
                    const b = Math.round(r.balance);
                    const bText =
                      b > 0 ? `+${formatTaka(b)}` : b < 0 ? `-${formatTaka(Math.abs(b))}` : '৳০';
                    return [
                      normalizeCellText(r.member.name),
                      formatTaka(Math.round(r.totalPayable)),
                      formatTaka(Math.round(r.totalCredit)),
                      bText,
                    ];
                  }),
                  footerRow: [
                    'সর্বমোট',
                    formatTaka(Math.round(calc.grandTotalCost)),
                    formatTaka(Math.round(calc.grandTotalCredit)),
                    (() => {
                      const net = Math.round(calc.grandTotalCredit - calc.grandTotalCost);
                      return net > 0
                        ? `+${formatTaka(net)}`
                        : net < 0
                        ? `-${formatTaka(Math.abs(net))}`
                        : '৳০';
                    })(),
                  ],
                  columns: [
                    { align: 'left', minWidth: 12, maxWidth: 18 },
                    { align: 'right', minWidth: 6, equalGroup: 'amt' },
                    { align: 'right', minWidth: 6, equalGroup: 'amt' },
                    { align: 'right', minWidth: 7 },
                  ],
                  colGap: 2,
                })
              ),
              `_(+ পাবে / - দিবে) · সংযুক্ত PNG ছবি দেখুন_`,
            ].join('\n');

      const outcome = await sharePngDirectlyToWhatsApp({
        captured,
        title,
        shareCaption: caption,
        whatsappText,
        managerWhatsApp: settings.managerWhatsApp,
      });

      if (outcome.status === 'shared_native') {
        onToast(
          `📲 পাতা ${toBnDigits(pageNum)} (PNG) WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!`,
          'success'
        );
      } else if (outcome.status === 'fallback_downloaded') {
        setPageWaFallbacks((prev) => ({
          ...prev,
          [pageNum]: {
            whatsappUrl: outcome.whatsappUrl,
            directManagerWaUrl: outcome.directManagerWaUrl,
            files: [captured],
            canNativeShare: canBrowserNativeShareFiles([captured]),
            title,
            caption,
            copiedToClipboard: outcome.copiedToClipboard,
          },
        }));
        onToast(
          outcome.copiedToClipboard
            ? `🖼️ পাতা ${toBnDigits(pageNum)} PNG কপি ও ডাউনলোড হয়েছে! WhatsApp খুলে Paste (Ctrl+V) করুন।`
            : `🖼️ পাতা ${toBnDigits(pageNum)} PNG ডাউনলোড হয়েছে! WhatsApp খুলে ছবিটি অ্যাটাচ করুন।`,
          'success'
        );
      }
    } catch (err) {
      console.error(`Failed to share monthly page ${pageNum} PNG to WhatsApp:`, err);
      onToast(
        `পাতা ${toBnDigits(pageNum)} PNG WhatsApp-এ শেয়ার করতে সমস্যা হয়েছে।`,
        'error'
      );
    } finally {
      setSharingPageWa(null);
    }
  };

  const handleShareBothPagesWhatsApp = async () => {
    if (!page1Ref.current || !page2Ref.current) return;
    setSharingPageWa('both');
    setPageWaFallbacks((prev) => {
      const next = { ...prev };
      delete next.both;
      return next;
    });
    try {
      await new Promise((r) => window.setTimeout(r, 90));
      const p1 = await captureSheetPagePng(1);
      const p2 = await captureSheetPagePng(2);
      const monthLabel = formatBengaliMonth(calc.monthKey);
      const title = `মাসিক রিপোর্ট (পাতা ১ ও ২) — ${monthLabel}`;
      const caption = `📊 মাসিক রিপোর্ট (পাতা ১ ও ২) — ${monthLabel} (${settings.messName})`;
      const whatsappText = [
        `📊 *মাসিক হিসাব রিপোর্ট (${monthLabel})*`,
        `🏠 ${settings.messName}`,
        `• পাতা ১: মাসিক দৈনিক মিল শিট`,
        `• পাতা ২: বাজার হিসাব, মোট খরচ ও দেনা-পাওনা`,
        ...wrapCodeBlock(
          formatAlignedKeyValueBlock(
            [
              ['মোট সদস্য', `${toBnDigits(calc.rows.length)} জন`],
              ['মোট মিল', formatMealCount(calc.grandMeals)],
              ['মিল রেট', `৳${toBnDigits(calc.mealRate.toFixed(2))}`],
              ['মোট বাজার', formatTaka(Math.round(calc.totalBazaarCost))],
              ['ফিক্সড বিল', formatTaka(Math.round(calc.totalFixedExpenses))],
              ['সর্বমোট খরচ', formatTaka(Math.round(calc.grandTotalCost))],
              ['সর্বমোট জমা', formatTaka(Math.round(calc.grandTotalCredit))],
            ],
            { style: 'columns', minLabelWidth: 13 }
          )
        ),
        `(সংযুক্ত ২টি PNG ছবি দেখুন)`,
      ].join('\n');

      const nativeRes = await invokeNativeShareFiles([p1, p2], title, caption);
      if (nativeRes === 'shared') {
        onToast('📲 পাতা ১ ও ২ (PNG) WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!', 'success');
        return;
      }
      if (nativeRes === 'aborted') return;

      triggerPngDownload(p1.dataUrl, p1.fileName);
      window.setTimeout(() => triggerPngDownload(p2.dataUrl, p2.fileName), 180);

      const whatsappUrl = buildWhatsAppShareUrl(whatsappText);
      const cleanMgr = (settings.managerWhatsApp || '').trim();
      const directManagerWaUrl = cleanMgr
        ? buildWhatsAppShareUrl(whatsappText, cleanMgr)
        : null;

      setPageWaFallbacks((prev) => ({
        ...prev,
        both: {
          whatsappUrl,
          directManagerWaUrl,
          files: [p1, p2],
          canNativeShare: canBrowserNativeShareFiles([p1, p2]),
          title,
          caption,
          copiedToClipboard: false,
        },
      }));
      onToast(
        '🖼️ পাতা ১ ও পাতা ২ (২টি PNG) ডাউনলোড হয়েছে! WhatsApp খুলে ছবি দুটি অ্যাটাচ করে পাঠান।',
        'success'
      );
    } catch (err) {
      console.error('Failed to share both monthly PNG pages to WhatsApp:', err);
      onToast('২ পাতার PNG WhatsApp-এ শেয়ার করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setSharingPageWa(null);
    }
  };

  const dismissPageWaFallback = (key: 1 | 2 | 'both') => {
    setPageWaFallbacks((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const renderSheetWaFallbackBanner = (key: 1 | 2 | 'both', label: string) => {
    const fb = pageWaFallbacks[key];
    if (!fb) return null;
    return (
      <div
        className={`no-print ${
          key === 'both' ? '' : 'mb-4'
        } p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2`}
      >
        <span className="text-xs text-emerald-900 font-medium leading-relaxed">
          🖼️ {label}{' '}
          {fb.copiedToClipboard
            ? 'কপি ও ডাউনলোড হয়েছে। WhatsApp খুলে Paste (Ctrl+V) বা ছবি অ্যাটাচ করুন:'
            : 'ডাউনলোড হয়েছে। WhatsApp খুলে ছবি অ্যাটাচ করে পাঠান:'}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {fb.canNativeShare && (
            <button
              type="button"
              onClick={async () => {
                const res = await invokeNativeShareFiles(fb.files, fb.title, fb.caption);
                if (res === 'shared') {
                  onToast('📲 WhatsApp-এ PNG শেয়ার সম্পন্ন হয়েছে!', 'success');
                  dismissPageWaFallback(key);
                }
              }}
              className="min-h-[34px] px-3 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
            >
              📲 সরাসরি শেয়ার (PNG)
            </button>
          )}
          <a
            href={fb.directManagerWaUrl || fb.whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[34px] px-3 py-1 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            {settings.managerWhatsApp.trim()
              ? `ম্যানেজার WhatsApp (${settings.managerWhatsApp})`
              : 'WhatsApp খুলুন'}
          </a>
          {fb.directManagerWaUrl && (
            <a
              href={fb.whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[34px] px-3 py-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 transition"
            >
              গ্রুপে/অন্যান্যতে পাঠান
            </a>
          )}
          <button
            type="button"
            onClick={() => dismissPageWaFallback(key)}
            aria-label="বন্ধ করুন"
            className="p-1.5 rounded-lg text-emerald-800 hover:bg-emerald-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  };

  const handleDownloadMemberLedgerPng = async () => {
    setDownloadingLedgerPng(true);
    try {
      const captured = await captureMemberLedgerPng({
        calc,
        messName: settings.messName,
      });
      triggerPngDownload(captured.dataUrl, captured.fileName);
      onToast(
        `🖼️ সদস্যভিত্তিক পূর্ণাঙ্গ হিসাব (${formatBengaliMonth(calc.monthKey)}) PNG ডাউনলোড হয়েছে!`,
        'success'
      );
    } catch (err) {
      console.error('Member ledger PNG capture failed:', err);
      onToast('পূর্ণাঙ্গ হিসাবের PNG তৈরি করতে সমস্যা হয়েছে।', 'error');
    } finally {
      setDownloadingLedgerPng(false);
    }
  };

  const handleShareMemberLedgerWhatsApp = async () => {
    setSharingLedgerWa(true);
    setLedgerWaFallback(null);
    try {
      const payload = { calc, messName: settings.messName };
      const captured = await captureMemberLedgerPng(payload);
      const waText = buildMemberLedgerWhatsAppText(payload);
      const outcome = await sharePngDirectlyToWhatsApp({
        captured,
        title: `সদস্যভিত্তিক পূর্ণাঙ্গ হিসাব — ${formatBengaliMonth(calc.monthKey)}`,
        shareCaption: `📊 সদস্যভিত্তিক পূর্ণাঙ্গ হিসাব — ${formatBengaliMonth(calc.monthKey)} (${settings.messName})`,
        whatsappText: waText,
        managerWhatsApp: settings.managerWhatsApp,
      });

      if (outcome.status === 'shared_native') {
        onToast('📲 পূর্ণাঙ্গ হিসাবের PNG WhatsApp-এ শেয়ার সম্পন্ন হয়েছে!', 'success');
      } else if (outcome.status === 'fallback_downloaded') {
        setLedgerWaFallback({
          whatsappUrl: outcome.whatsappUrl,
          directManagerWaUrl: outcome.directManagerWaUrl,
        });
        onToast(
          outcome.copiedToClipboard
            ? '🖼️ পূর্ণাঙ্গ হিসাব PNG কপি ও ডাউনলোড হয়েছে! নিচ থেকে WhatsApp খুলে Paste (Ctrl+V) করুন।'
            : '🖼️ পূর্ণাঙ্গ হিসাব PNG ডাউনলোড হয়েছে! নিচ থেকে WhatsApp খুলে ছবিটি অ্যাটাচ করুন।',
          'success'
        );
      }
    } catch (err) {
      console.error('Member ledger WhatsApp share failed:', err);
      onToast('WhatsApp-এ শেয়ার করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।', 'error');
    } finally {
      setSharingLedgerWa(false);
    }
  };

  // Explicit crisp hex styles inside captured containers for A4 Landscape PDF & WhatsApp PNG readability
  const PDF_SHEET_WIDTH_PX = 1360;
  const cellBorder: React.CSSProperties = {
    border: '1.5px solid #0f172a',
    padding: isExportingCapture ? '2px 4px 7px 4px' : '5.5px 6px',
    textAlign: 'center',
    verticalAlign: 'middle',
    lineHeight: isExportingCapture ? 1.35 : undefined,
  };

  const headerShade: React.CSSProperties = {
    backgroundColor: '#dbeafe',
    color: '#0f172a',
    fontWeight: 700,
  };

  return (
    <div className="space-y-6 print-container">
      {/* Top Navigation Bar: Month Selector + Clean 3-Mode View Switcher */}
      <div className="no-print bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
          <div className="inline-flex items-center gap-2 text-sm font-semibold text-slate-800 shrink-0">
            <Archive className="w-4 h-4 text-teal-700" />
            <span>মাস:</span>
          </div>
          <select
            value={selectedMonthKey}
            onChange={(e) => {
              setSelectedMonthKey(e.target.value);
              if (viewMode === 'archive_vault') setViewMode('pdf_sheet');
            }}
            aria-label="মাস ও আর্কাইভ নির্বাচন"
            className="flex-1 sm:flex-none min-w-0 max-w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
          >
            <option value="ACTIVE">
              চলতি মাস — {formatBengaliMonth(activeMonth.monthKey)} ({activeMonth.monthKey})
            </option>
            {archiveKeys.map((key) => (
              <option key={key} value={key}>
                সংরক্ষিত ব্যাকআপ — {getArchiveDisplayLabel(key, archives[key])}
              </option>
            ))}
          </select>
          {isViewingArchive && !pendingArchivePdf && (
            <button
              type="button"
              onClick={() => setSelectedMonthKey('ACTIVE')}
              className="min-h-[40px] px-3 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold hover:bg-amber-100 whitespace-nowrap transition"
            >
              চলতি মাসে ফিরুন
            </button>
          )}
        </div>

        {/* Clean 3-Mode View Switcher */}
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl w-full lg:w-fit overflow-x-auto no-scrollbar scroll-touch snap-x">
          <button
            type="button"
            onClick={() => setViewMode('pdf_sheet')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition ${
              viewMode === 'pdf_sheet'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <FileText className="w-4 h-4" />
            অফিসিয়াল পিডিএফ শিট (২ পাতা)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('analytics')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition ${
              viewMode === 'analytics'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="w-4 h-4" />
            গ্রাফ ও চার্ট বিশ্লেষণ
          </button>
          <button
            type="button"
            onClick={() => setViewMode('archive_vault')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition ${
              viewMode === 'archive_vault'
                ? 'bg-white text-teal-800 shadow-xs'
                : 'text-slate-700 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            ব্যাকআপ আর্কাইভ ({toBnDigits(archiveKeys.length)})
          </button>
        </div>
      </div>

      {/* Quick Download Strip for Saved Previous Months (Running month stays active) */}
      {!isViewingArchive && viewMode === 'pdf_sheet' && archiveKeys.length > 0 && (
        <div className="no-print bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="text-xs text-slate-700 leading-relaxed">
            <strong className="text-slate-900">পূর্ববর্তী সংরক্ষিত সামারি:</strong>{' '}
            চলতি মাস ({formatBengaliMonth(activeMonth.monthKey)}) সক্রিয় আছে — এখান থেকেই যেকোনো আগের মাসের রিপোর্ট সরাসরি ডাউনলোড করতে পারবেন।
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {archiveKeys.slice(0, 2).map((key) => {
              const arch = archives[key];
              const shortLabel = formatBengaliMonth(arch.monthKey);
              const archCalc = calculateMonthlySummary(
                arch,
                Array.isArray(arch.membersSnapshot) && arch.membersSnapshot.length > 0
                  ? arch.membersSnapshot
                  : members
              );
              return (
                <div
                  key={`quick-dl-${key}`}
                  className="inline-flex items-center gap-1 rounded-xl bg-white border border-slate-200 pl-2.5 pr-1 py-1"
                >
                  <span className="text-[11px] font-semibold text-slate-700 whitespace-nowrap">
                    {shortLabel}
                  </span>
                  <button
                    type="button"
                    disabled={exportingPdf}
                    onClick={() => handleDownloadArchivePdf(key)}
                    title={`${shortLabel}-এর PDF ডাউনলোড করুন`}
                    className="min-h-[28px] px-2 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FileText className="w-3 h-3" />
                    PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      exportMonthlyExcel(archCalc, arch, arch.membersSnapshot, settings.messName);
                      onToast(`📥 ${shortLabel} Excel ডাউনলোড হয়েছে!`, 'success');
                    }}
                    title={`${shortLabel}-এর Excel ডাউনলোড করুন`}
                    className="min-h-[28px] px-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FileSpreadsheet className="w-3 h-3" />
                    Excel
                  </button>
                </div>
              );
            })}
            {archiveKeys.length > 2 && (
              <button
                type="button"
                onClick={() => setViewMode('archive_vault')}
                className="min-h-[30px] px-2.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
              >
                সবগুলো দেখুন ({toBnDigits(archiveKeys.length)})
              </button>
            )}
          </div>
        </div>
      )}

      {/* Locked Archive Proof Banner */}
      {isViewingArchive && viewMode !== 'archive_vault' && (
        <div className="no-print p-4 rounded-2xl bg-amber-50 border border-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-5 h-5 text-amber-800 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-amber-950">
                সংরক্ষিত পূর্বের মাসের ব্যাকআপ প্রমাণ — {formatBengaliMonth(calc.monthKey)}
              </div>
              <p className="text-xs text-amber-800">
                মাস রিসেটের সময় এই হিসাবটি স্থায়ীভাবে সংরক্ষণ করা হয়েছে। নিচে যেকোনো সদস্যের নামের উপর ক্লিক করে সম্পূর্ণ প্রমাণ দেখতে পারবেন।
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              const arch = selectedMonthKey !== 'ACTIVE' ? archives[selectedMonthKey] : undefined;
              downloadArchiveJson(targetMonthData, targetMembers, calc.monthKey, {
                fundTransactions:
                  arch?.fundTransactionsSnapshot ??
                  fundTransactions.filter((t) => t.monthKey === calc.monthKey),
                houseRentPayments:
                  arch?.houseRentPaymentsSnapshot ??
                  houseRentPayments.filter((p) => p.monthKey === calc.monthKey),
              });
            }}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-800 hover:bg-amber-900 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-center transition"
          >
            <FileJson className="w-4 h-4" />
            JSON প্রমাণ ডাউনলোড
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 1: OFFICIAL 2-PAGE PDF SHEET VIEW (+ KPI TOP & LEDGER BELOW) */}
      {/* ================================================================= */}
      {viewMode === 'pdf_sheet' && (
        <div className="space-y-6">
          {/* Official PDF Sheet Export Action Toolbar (Excel, CSV, PDF Download/Print, WhatsApp 2-Page PNG) */}
          <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <div className="text-sm sm:text-base font-bold text-slate-900">
                  অফিসিয়াল শিট এক্সপোর্ট ও প্রিন্ট — {formatBengaliMonth(calc.monthKey)}
                </div>
                <p className="text-xs text-slate-600 mt-0.5">
                  মাসিক হিসাবের ২ পাতার শিট Excel, CSV, PDF অথবা WhatsApp-এ সরাসরি PNG আকারে পাঠান
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
                <button
                  type="button"
                  onClick={handleExcelExport}
                  className="min-h-[44px] px-3 sm:px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span className="truncate">Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleCsvExport}
                  className="min-h-[44px] px-3 sm:px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span className="truncate">CSV</span>
                </button>

                <button
                  type="button"
                  onClick={handlePrintPdf}
                  disabled={exportingPdf || capturingPage !== null || sharingPageWa !== null}
                  className="min-h-[44px] px-3 sm:px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
                >
                  {exportingPdf ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <Printer className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">{exportingPdf ? 'PDF হচ্ছে...' : 'PDF প্রিন্ট'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handleShareBothPagesWhatsApp()}
                  disabled={exportingPdf || capturingPage !== null || sharingPageWa !== null}
                  className="min-h-[44px] px-3 sm:px-4 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition cursor-pointer"
                >
                  {sharingPageWa === 'both' ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : (
                    <MessageCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">{sharingPageWa === 'both' ? 'PNG হচ্ছে...' : 'WhatsApp (২ পাতা)'}</span>
                </button>
              </div>
            </div>
            {renderSheetWaFallbackBanner('both', 'পাতা ১ ও পাতা ২ (২টি PNG)')}
          </div>

          {/* Executive Financial KPI Row (Top of Official PDF Sheet Tab) */}
          <div className="no-print grid grid-cols-2 lg:grid-cols-5 gap-2.5 sm:gap-3">
            {/* Focal KPI: Meal Rate (Strictly Bazaar Cost ÷ Total Meals) */}
            <div className="col-span-2 lg:col-span-1 bg-slate-900 border border-slate-900 rounded-2xl p-3.5 sm:p-5 text-white flex flex-col justify-between">
              <div className="text-xs font-medium text-slate-300">
                মিল রেট (শুধু বাজার ÷ মিল)
              </div>
              <div className="mt-1.5 sm:mt-2 text-2xl sm:text-3xl font-bold font-mono-num tracking-tight">
                ৳{toBnDigits(calc.mealRate.toFixed(2))}
              </div>
              <div className="mt-1 sm:mt-1.5 text-xs text-slate-300 tabular-nums">
                মোট মিল: {toBnMeal(calc.grandMeals)} ({toBnDigits(calc.mealEatersCount)} জন) · ফিক্সড বিল বাদে
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 min-w-0">
              <div className="text-xs font-medium text-slate-500">মোট বাজার খরচ</div>
              <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold text-slate-900 font-mono-num truncate">
                {formatTaka(Math.round(calc.totalBazaarCost))}
              </div>
              <div className="mt-1 text-[11px] sm:text-xs text-slate-500 tabular-nums">
                {toBnDigits(targetMonthData.bazaarEntries.length)} টি বাজার এন্ট্রি
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 min-w-0">
              <div className="text-xs font-medium text-slate-500">গ্যাস ও ফিক্সড বিল</div>
              <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold text-amber-700 font-mono-num truncate">
                {formatTaka(Math.round(calc.totalFixedExpenses))}
              </div>
              <div className="mt-1 text-[11px] sm:text-xs text-slate-500 tabular-nums">
                {toBnDigits(calc.expenseHeadCalcs.length)} টি খরচের খাত
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 min-w-0">
              <div className="text-xs font-medium text-slate-500">সর্বমোট মাসিক খরচ</div>
              <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold text-slate-900 font-mono-num truncate">
                {formatTaka(Math.round(calc.grandTotalCost))}
              </div>
              <div className="mt-1 text-[11px] sm:text-xs text-slate-500">বাজার + গ্যাস + ফিক্সড</div>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-5 min-w-0">
              <div className="text-xs font-medium text-slate-500">মোট জমা (বাজার+এডভান্স)</div>
              <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold text-teal-700 font-mono-num truncate">
                {formatTaka(Math.round(calc.grandTotalCredit))}
              </div>
              <div className="mt-1 text-[11px] sm:text-xs text-slate-500 tabular-nums truncate">
                ফান্ড: {formatTaka(Math.round(calc.messNetBalance))}
              </div>
            </div>
          </div>

          {/* -------------------- PAGE 1: দৈনিক মিল শিট -------------------- */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 print-container">
            <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  পাতা ১: মাসিক দৈনিক মিল শিট ({formatBengaliMonth(calc.monthKey)})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {!isViewingArchive && onEditCellMeals
                    ? 'কোনো সদস্যের সেলে ক্লিক করে মিল এডিট করুন · ভুল তারিখের রো ডান পাশের ডিলিট বাটন দিয়ে মুছুন'
                    : 'তারিখ অনুযায়ী প্রতিটি সদস্যের দৈনিক মোট মিল ও প্রতিদিনের সর্বমোট মিল'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleJumpToExpenseHeads}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-teal-50 border border-teal-200 hover:bg-teal-100 text-xs font-semibold text-teal-800 inline-flex items-center gap-1.5 whitespace-nowrap transition"
                >
                  <Receipt className="w-3.5 h-3.5" />
                  খরচের খাত ও টগল (পাতা ২) ↓
                </button>
                <button
                  type="button"
                  onClick={() => void handleDownloadSheetPng(1)}
                  disabled={capturingPage !== null || sharingPageWa !== null}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  {capturingPage === 1 ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageDown className="w-3.5 h-3.5" />
                  )}
                  পাতা ১ PNG ডাউনলোড
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareSheetPageWhatsApp(1)}
                  disabled={capturingPage !== null || sharingPageWa !== null}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  {sharingPageWa === 1 ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <MessageCircle className="w-3.5 h-3.5" />
                  )}
                  {sharingPageWa === 1 ? 'তৈরি হচ্ছে...' : 'WhatsApp-এ PNG পাঠান'}
                </button>
              </div>
            </div>
            {renderSheetWaFallbackBanner(1, 'পাতা ১ (মাসিক দৈনিক মিল শিট) PNG')}

            <div className="overflow-x-auto">
              <div
                ref={page1Ref}
                style={{
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  padding: isExportingCapture ? '8px' : '12px',
                  width: `${PDF_SHEET_WIDTH_PX}px`,
                  minWidth: `${PDF_SHEET_WIDTH_PX}px`,
                  boxSizing: 'border-box',
                  fontFamily: "'Hind Siliguri', sans-serif",
                }}
              >
                {isExportingCapture && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderBottom: '2px solid #0f172a',
                      paddingBottom: '4px',
                      marginBottom: '6px',
                      color: '#0f172a',
                    }}
                  >
                    <div style={{ fontSize: '15px', fontWeight: 700 }}>
                      {settings.messName || 'মেসখাতা'} — মাসিক দৈনিক মিল শিট ({formatBengaliMonth(calc.monthKey)})
                    </div>
                    <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#334155' }}>
                      পাতা ১ / ২ • মোট মিল: {toBnMeal(calc.grandMeals)} • মিল রেট: ৳{toBnDigits(calc.mealRate.toFixed(2))}
                    </div>
                  </div>
                )}
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    border: '2px solid #0f172a',
                    fontSize: isExportingCapture ? '12px' : '14px',
                    lineHeight: isExportingCapture ? 1.3 : 1.3,
                    color: '#0f172a',
                  }}
                >
                  <thead>
                    <tr style={headerShade}>
                      <th style={{ ...cellBorder, width: '40px' }} rowSpan={2}>
                        ক্রম
                      </th>
                      <th style={{ ...cellBorder, width: '50px' }} rowSpan={2}>
                        দিন
                      </th>
                      <th style={{ ...cellBorder, width: '92px' }}>তারিখ</th>
                      {calc.rows.map((r) => (
                        <th
                          key={r.member.id}
                          style={{
                            ...cellBorder,
                            lineHeight: 1.2,
                            padding: isExportingCapture ? '4px 3px' : '7px 5px',
                            minWidth: '64px',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '2px',
                            }}
                          >
                            {settings.showMemberPhotos !== false && r.member.photoUrl && (
                              <MemberAvatar member={r.member} show size="xs" />
                            )}
                            <span>{compactMemberLabel(r.member.name)}</span>
                          </div>
                        </th>
                      ))}
                      <th style={{ ...cellBorder, width: '82px', lineHeight: 1.2 }}>
                        মোট মিল পার ডে
                      </th>
                      {canEditPage1Matrix && onDeleteDayMeals && (
                        <th
                          className="no-print"
                          rowSpan={2}
                          style={{ ...cellBorder, width: '54px', padding: '5px 4px', fontSize: '12px' }}
                        >
                          মুছুন
                        </th>
                      )}
                    </tr>
                    <tr style={headerShade}>
                      <th style={{ ...cellBorder, padding: '2px 4px', fontSize: '11.5px' }}>০</th>
                      {calc.rows.map((r, idx) => (
                        <th
                          key={`num-${r.member.id}`}
                          style={{ ...cellBorder, padding: '2px 4px', fontSize: '11.5px' }}
                        >
                          {toBnDigits(idx + 1)}
                        </th>
                      ))}
                      <th style={{ ...cellBorder, padding: '2px 4px' }} />
                    </tr>
                  </thead>
                  <tbody>
                    {pdfSheetData.dailyMatrixRows.length === 0 ? (
                      <tr style={{ backgroundColor: '#ffffff' }}>
                        <td
                          colSpan={calc.rows.length + 4 + (canEditPage1Matrix && onDeleteDayMeals ? 1 : 0)}
                          style={{
                            ...cellBorder,
                            padding: '18px',
                            color: '#475569',
                            fontWeight: 500,
                          }}
                        >
                          এখনো কোনো দিনের মিল এন্ট্রি দেওয়া হয়নি — মিল এন্ট্রি দিলে এখানে তারিখ অনুযায়ী সারি স্বয়ংক্রিয়ভাবে যুক্ত হবে।
                        </td>
                      </tr>
                    ) : (
                      pdfSheetData.dailyMatrixRows.map((dRow, rowIdx) => {
                        const rowDateStr = dRow.dateStr;
                        return (
                          <tr
                            key={rowDateStr || dRow.serial}
                            style={{ backgroundColor: rowIdx % 2 === 0 ? '#ffffff' : '#f8fafc' }}
                          >
                            <td style={{ ...cellBorder, fontWeight: 600, padding: isExportingCapture ? '2px 4px 6px 4px' : '5px 5px' }}>
                              {toBnDigits(dRow.serial)}
                            </td>
                            <td style={{ ...cellBorder, fontWeight: 600, padding: isExportingCapture ? '2px 4px 6px 4px' : '5px 5px' }}>
                              {dRow.dayShort}
                            </td>
                            <td
                              style={{
                                ...cellBorder,
                                fontVariantNumeric: 'tabular-nums',
                                color: '#0f172a',
                                fontWeight: 600,
                                padding: isExportingCapture ? '2px 5px 6px 5px' : '5px 6px',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {toBnDigits(dRow.displayDate)}
                            </td>
                            {calc.rows.map((mRow) => {
                              const val = dRow.mealsByMember[mRow.member.id];
                              const interactive = canEditPage1Matrix && Boolean(rowDateStr);
                              return (
                                <td
                                  key={`${rowDateStr || dRow.serial}-${mRow.member.id}`}
                                  onClick={
                                    canEditPage1Matrix && rowDateStr
                                      ? () =>
                                          openCellEditor(
                                            rowDateStr,
                                            dRow.displayDate,
                                            mRow.member
                                          )
                                      : undefined
                                  }
                                  title={
                                    interactive
                                      ? `${mRow.member.name} (${toBnDigits(dRow.displayDate)}) — এডিট করতে ক্লিক করুন`
                                      : undefined
                                  }
                                  className={
                                    interactive
                                      ? 'cursor-pointer hover:bg-teal-50 transition-colors'
                                      : undefined
                                  }
                                  style={{
                                    ...cellBorder,
                                    fontVariantNumeric: 'tabular-nums',
                                    color:
                                      val !== null && val !== undefined && val > 0
                                        ? '#0f172a'
                                        : '#64748b',
                                    fontWeight:
                                      val !== null && val !== undefined && val > 0 ? 600 : 400,
                                    padding: isExportingCapture ? '2px 4px 6px 4px' : '5px 5px',
                                  }}
                                >
                                  {val !== null && val !== undefined && val > 0
                                    ? formatMealNum(val)
                                    : '-'}
                                </td>
                              );
                            })}
                            <td
                              style={{
                                ...cellBorder,
                                backgroundColor: '#e2e8f0',
                                color: dRow.dayTotal > 0 ? '#0f172a' : '#64748b',
                                fontWeight: dRow.dayTotal > 0 ? 700 : 500,
                                fontVariantNumeric: 'tabular-nums',
                                padding: isExportingCapture ? '2px 5px 6px 5px' : '5px 6px',
                              }}
                            >
                              {toBnMeal(dRow.dayTotal)}
                            </td>
                            {canEditPage1Matrix && onDeleteDayMeals && (
                              <td
                                className="no-print"
                                style={{
                                  ...cellBorder,
                                  padding: '3px 4px',
                                  textAlign: 'center',
                                }}
                              >
                                {rowDateStr &&
                                targetMonthData.mealsByDate?.[rowDateStr] &&
                                Object.keys(targetMonthData.mealsByDate[rowDateStr]).length > 0 ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setPendingDeleteDateRow({
                                        dateStr: rowDateStr,
                                        displayDate: dRow.displayDate,
                                        dayShort: dRow.dayShort,
                                        serial: dRow.serial,
                                        dayTotal: dRow.dayTotal,
                                      })
                                    }
                                    title={`${toBnDigits(dRow.displayDate)} তারিখের পুরো রো ডিলিট করুন`}
                                    aria-label={`${toBnDigits(dRow.displayDate)} রো ডিলিট করুন`}
                                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                ) : (
                                  <span className="text-slate-300 text-xs">-</span>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                  <tfoot>
                    <tr style={{ ...headerShade, borderTop: '2px solid #0f172a' }}>
                      <td
                        colSpan={3}
                        style={{ ...cellBorder, padding: isExportingCapture ? '4px 6px' : '7px 6px', fontWeight: 700 }}
                      >
                        মোট মিল
                      </td>
                      {calc.rows.map((r) => (
                        <td
                          key={`tot-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            padding: isExportingCapture ? '4px 4px' : '7px 5px',
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnMeal(r.totalMeals)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          padding: isExportingCapture ? '4px 4px' : '7px 5px',
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnMeal(calc.grandMeals)}
                      </td>
                      {canEditPage1Matrix && onDeleteDayMeals && (
                        <td className="no-print" style={{ ...cellBorder, padding: '5px 4px' }} />
                      )}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          </section>

          {/* ---- PAGE 2: বাজার হিসাব + মিল হিসাব + মোট খরচের হিসাব + দেনা পাওনার হিসাব ---- */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 print-container print-page-break">
            <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-100">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  পাতা ২: বাজার হিসাব, মোট খরচ ও দেনা পাওনার হিসাব ({formatBengaliMonth(calc.monthKey)})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  তারিখসহ বাজার তালিকা, গ্যাস সিলিন্ডার (সবার সমান ভাগ / কাস্টম), মোট খরচ এবং বাজার, গ্যাস ও এডভান্স অনুযায়ী পাওনা-দেনা
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadSheetPng(2)}
                  disabled={capturingPage !== null || sharingPageWa !== null}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 text-xs font-semibold text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  {capturingPage === 2 ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImageDown className="w-3.5 h-3.5" />
                  )}
                  পাতা ২ PNG ডাউনলোড
                </button>
                <button
                  type="button"
                  onClick={() => void handleShareSheetPageWhatsApp(2)}
                  disabled={capturingPage !== null || sharingPageWa !== null}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap transition cursor-pointer"
                >
                  {sharingPageWa === 2 ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <MessageCircle className="w-3.5 h-3.5" />
                  )}
                  {sharingPageWa === 2 ? 'তৈরি হচ্ছে...' : 'WhatsApp-এ PNG পাঠান'}
                </button>
              </div>
            </div>
            {renderSheetWaFallbackBanner(2, 'পাতা ২ (বাজার, মোট খরচ ও দেনা-পাওনা) PNG')}

            <div className="overflow-x-auto">
              <div
                ref={page2Ref}
                style={{
                  backgroundColor: '#ffffff',
                  color: '#0f172a',
                  padding: isExportingCapture ? '8px' : '12px',
                  width: `${PDF_SHEET_WIDTH_PX}px`,
                  minWidth: `${PDF_SHEET_WIDTH_PX}px`,
                  boxSizing: 'border-box',
                  fontFamily: "'Hind Siliguri', sans-serif",
                  display: 'flex',
                  flexDirection: 'column',
                  gap: isExportingCapture ? '8px' : '14px',
                }}
              >
                {isExportingCapture && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      borderBottom: '2px solid #0f172a',
                      paddingBottom: '4px',
                      color: '#0f172a',
                    }}
                  >
                    <div style={{ fontSize: '15px', fontWeight: 700 }}>
                      {settings.messName || 'মেসখাতা'} — বাজার হিসাব, মোট খরচ ও দেনা পাওনার হিসাব ({formatBengaliMonth(calc.monthKey)})
                    </div>
                    <div style={{ fontSize: '11.5px', fontWeight: 600, color: '#334155' }}>
                      পাতা ২ / ২ • মোট বাজার: ৳{toBnRound(calc.totalBazaarCost)} • মিল রেট: ৳{toBnDigits(calc.mealRate.toFixed(2))}
                    </div>
                  </div>
                )}
                {/* TABLE 1: বাজার হিসাব (তারিখসহ) */}
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    border: '2px solid #0f172a',
                    fontSize: isExportingCapture ? '12px' : '14px',
                    lineHeight: isExportingCapture ? 1.15 : 1.3,
                    color: '#0f172a',
                  }}
                >
                  <thead>
                    <tr style={headerShade}>
                      <th
                        colSpan={pdfSheetData.bazaarSlotCount + 3}
                        style={{ ...cellBorder, padding: isExportingCapture ? '4px' : '7px', fontSize: isExportingCapture ? '13.5px' : '15px' }}
                      >
                        বাজার হিসাব ({formatBengaliMonth(calc.monthKey)}) — তারিখ ও টাকা
                      </th>
                    </tr>
                    <tr style={headerShade}>
                      <th style={{ ...cellBorder, width: '38px' }}>ক্রম</th>
                      <th style={{ ...cellBorder, width: '165px' }}>সদস্য</th>
                      {Array.from({ length: pdfSheetData.bazaarSlotCount }, (_, i) => (
                        <th key={`baz-h-${i}`} style={{ ...cellBorder, minWidth: '64px' }}>
                          তারিখ ও টাকা
                        </th>
                      ))}
                      <th style={{ ...cellBorder, width: '82px' }}>মোট বাজার</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pdfSheetData.bazaarMemberRows.map((bRow) => (
                      <tr key={bRow.member.id} style={{ backgroundColor: '#ffffff' }}>
                        <td
                          style={{
                            ...cellBorder,
                            backgroundColor: '#e2e8f0',
                            fontWeight: 600,
                            padding: isExportingCapture ? '2.5px 4px' : '5px',
                          }}
                        >
                          {toBnDigits(bRow.serial)}
                        </td>
                        <td
                          style={{
                            ...cellBorder,
                            backgroundColor: '#e2e8f0',
                            fontWeight: 600,
                            padding: isExportingCapture ? '2.5px 6px' : '5px 8px',
                            textAlign: 'left',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                            {settings.showMemberPhotos !== false && bRow.member.photoUrl && (
                              <MemberAvatar member={bRow.member} show size="xs" />
                            )}
                            <span>{compactMemberLabel(bRow.member.name)}</span>
                          </span>
                        </td>
                        {Array.from({ length: pdfSheetData.bazaarSlotCount }, (_, idx) => {
                          const entry = bRow.entries[idx];
                          return (
                            <td
                              key={`${bRow.member.id}-slot-${idx}`}
                              title={entry ? `${entry.date}: ${entry.description}` : undefined}
                              style={{
                                ...cellBorder,
                                fontVariantNumeric: 'tabular-nums',
                                padding: '5px 5px',
                              }}
                            >
                              {entry ? (
                                <div style={{ lineHeight: 1.25 }}>
                                  <div
                                    style={{
                                      fontSize: '11.5px',
                                      color: '#1e293b',
                                      fontWeight: 600,
                                    }}
                                  >
                                    {formatCompactBnDate(entry.date)}
                                  </div>
                                  <div
                                    style={{
                                      fontSize: '13.5px',
                                      fontWeight: 700,
                                      color: '#0f172a',
                                    }}
                                  >
                                    ৳{toBnRound(entry.amount)}
                                  </div>
                                </div>
                              ) : (
                                ''
                              )}
                            </td>
                          );
                        })}
                        <td
                          style={{
                            ...cellBorder,
                            backgroundColor: '#e2e8f0',
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                            padding: isExportingCapture ? '2.5px 5px' : '5px 6px',
                          }}
                        >
                          {toBnRound(bRow.totalBazaar)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr style={{ ...headerShade, borderTop: '2px solid #0f172a' }}>
                      <td
                        colSpan={pdfSheetData.bazaarSlotCount + 2}
                        style={{
                          ...cellBorder,
                          textAlign: 'right',
                          padding: isExportingCapture ? '4px 8px' : '7px 10px',
                          fontWeight: 700,
                        }}
                      >
                        পুরো মাসে মোট বাজার
                      </td>
                      <td
                        style={{
                          ...cellBorder,
                          padding: isExportingCapture ? '4px' : '7px',
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnRound(calc.totalBazaarCost)}
                      </td>
                    </tr>
                  </tfoot>
                </table>

                {/* TABLE 2: মিল হিসাব */}
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    border: '2px solid #0f172a',
                    fontSize: isExportingCapture ? '12px' : '13.5px',
                    lineHeight: isExportingCapture ? 1.15 : 1.3,
                    color: '#0f172a',
                  }}
                >
                  <thead>
                    <tr style={headerShade}>
                      <th
                        colSpan={calc.rows.length + 2}
                        style={{ ...cellBorder, padding: isExportingCapture ? '4px' : '7px', fontSize: isExportingCapture ? '13.5px' : '15px' }}
                      >
                        মিল হিসাব
                      </th>
                    </tr>
                    <tr style={headerShade}>
                      <th style={{ ...cellBorder, width: '195px' }}>খাত</th>
                      {calc.rows.map((r) => (
                        <th
                          key={`mh-${r.member.id}`}
                          style={{ ...cellBorder, padding: '6px 5px', lineHeight: 1.3 }}
                        >
                          {compactMemberLabel(r.member.name)}
                        </th>
                      ))}
                      <th style={{ ...cellBorder, width: '84px' }}>মোট</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ backgroundColor: '#ffffff' }}>
                      <td style={{ ...cellBorder, fontWeight: 700, padding: '6px 8px' }}>
                        কে কত মিল খেয়েছে
                      </td>
                      {calc.rows.map((r) => (
                        <td
                          key={`me-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnMeal(r.totalMeals)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnMeal(calc.grandMeals)}
                      </td>
                    </tr>
                    <tr style={{ backgroundColor: '#ffffff' }}>
                      <td style={{ ...cellBorder, fontWeight: 700, padding: '6px 8px' }}>
                        কে কত বাজার খরচ করেছে
                      </td>
                      {calc.rows.map((r) => (
                        <td
                          key={`bc-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnRound(r.totalBazaarSpent)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnRound(calc.totalBazaarCost)}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr style={headerShade}>
                      <td
                        colSpan={calc.rows.length + 2}
                        style={{
                          ...cellBorder,
                          padding: '7px',
                          fontSize: '14px',
                          fontWeight: 700,
                        }}
                      >
                        মিল রেট {toBnDigits(calc.mealRate.toFixed(2))} (মিল খেয়েছে:{' '}
                        {toBnDigits(calc.mealEatersCount)} জন)
                      </td>
                    </tr>
                  </tfoot>
                </table>

                {/* TABLE 3A: মোট খরচের হিসাব (প্রথম কলামে দাম + ৩ ধরনের টগল + কাস্টম ইনপুট + শেষ কলামে যোগফল) */}
                <table
                  ref={expenseHeadsSectionRef}
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    border: '2px solid #0f172a',
                    fontSize: isExportingCapture ? '12px' : '13.5px',
                    lineHeight: isExportingCapture ? 1.15 : 1.3,
                    color: '#0f172a',
                  }}
                >
                  <thead>
                    <tr style={headerShade}>
                      <th
                        colSpan={calc.rows.length + 2}
                        style={{ ...cellBorder, padding: isExportingCapture ? '4px 6px' : '7px 8px', fontSize: isExportingCapture ? '13.5px' : '15px' }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                          }}
                        >
                          <span style={{ flex: 1, textAlign: 'center' }}>মোট খরচের হিসাব</span>
                          {!isViewingArchive && !isExportingCapture && (
                            <button
                              type="button"
                              onClick={() => setShowExtraForm((prev) => !prev)}
                              className="no-print"
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                padding: '4px 10px',
                                borderRadius: '8px',
                                backgroundColor: '#0f766e',
                                color: '#ffffff',
                                fontSize: '11.5px',
                                fontWeight: 700,
                                border: 'none',
                                cursor: 'pointer',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              <Plus style={{ width: '13px', height: '13px' }} />
                              <span>অতিরিক্ত খরচ</span>
                            </button>
                          )}
                        </div>
                      </th>
                    </tr>
                    <tr style={headerShade}>
                      <th style={{ ...cellBorder, width: '235px', padding: '5px 6px' }}>
                        {!isViewingArchive && !isExportingCapture
                          ? 'খরচের খাত ও দাম'
                          : 'খরচের খাত'}
                      </th>
                      {calc.rows.map((r) => (
                        <th
                          key={`tc-h-${r.member.id}`}
                          style={{ ...cellBorder, padding: '5px 4px', lineHeight: 1.25 }}
                        >
                          {compactMemberLabel(r.member.name)}
                        </th>
                      ))}
                      <th style={{ ...cellBorder, width: '78px', padding: '5px 4px' }}>মোট</th>
                    </tr>
                  </thead>
                  <tbody>
                    {/* Inline "+ অতিরিক্ত খরচ" Form Row inside Table 3A (Hidden on PDF/PNG/Print) */}
                    {showExtraForm && !isViewingArchive && !isExportingCapture && (
                      <tr className="no-print" style={{ backgroundColor: '#f0fdfa' }}>
                        <td
                          colSpan={calc.rows.length + 2}
                          style={{ ...cellBorder, padding: '8px', textAlign: 'left' }}
                        >
                          <form
                            onSubmit={handleAddExtraSubmit}
                            style={{
                              display: 'flex',
                              flexWrap: 'wrap',
                              alignItems: 'center',
                              gap: '8px',
                            }}
                          >
                            <input
                              type="text"
                              required
                              placeholder="নতুন খাত (যেমন: হুজুরের খাবার, পানির বিল)"
                              value={extraName}
                              onChange={(e) => setExtraName(e.target.value)}
                              style={{
                                flex: '2 1 180px',
                                padding: '6px 10px',
                                borderRadius: '8px',
                                border: '1px solid #94a3b8',
                                backgroundColor: '#ffffff',
                                fontSize: '12px',
                                color: '#0f172a',
                              }}
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              required={extraSplitMode !== 'custom'}
                              disabled={extraSplitMode === 'custom'}
                              placeholder={
                                extraSplitMode === 'custom'
                                  ? 'কাস্টম (সেলে লিখুন)'
                                  : 'টাকা (যেমন: ৫০০ বা 500)'
                              }
                              value={extraSplitMode === 'custom' ? '' : extraAmount}
                              onChange={(e) =>
                                setExtraAmount(sanitizeBnNumberInput(e.target.value, true))
                              }
                              style={{
                                width: '140px',
                                padding: '6px 10px',
                                borderRadius: '8px',
                                border: '1px solid #94a3b8',
                                backgroundColor:
                                  extraSplitMode === 'custom' ? '#f1f5f9' : '#ffffff',
                                fontSize: '12px',
                                fontWeight: 700,
                                color: '#0f172a',
                              }}
                            />
                            <select
                              value={extraSplitMode}
                              onChange={(e) =>
                                setExtraSplitMode(
                                  e.target.value as 'equal' | 'meal_eaters' | 'custom'
                                )
                              }
                              style={{
                                padding: '6px 8px',
                                borderRadius: '8px',
                                border: '1px solid #94a3b8',
                                backgroundColor: '#ffffff',
                                fontSize: '11.5px',
                                color: '#0f172a',
                              }}
                            >
                              <option value="meal_eaters">
                                যারা খেয়েছে ({toBnDigits(calc.mealEatersCount)} জন)
                              </option>
                              <option value="equal">
                                সক্রিয় ({toBnDigits(activeMembersCount)} জন)
                              </option>
                              <option value="custom">কাস্টম (ম্যানুয়াল টাকা)</option>
                            </select>
                            <button
                              type="submit"
                              style={{
                                padding: '6px 12px',
                                borderRadius: '8px',
                                backgroundColor: '#0f766e',
                                color: '#ffffff',
                                fontSize: '12px',
                                fontWeight: 700,
                                border: 'none',
                                cursor: 'pointer',
                              }}
                            >
                              যুক্ত করুন
                            </button>
                            <button
                              type="button"
                              onClick={() => setShowExtraForm(false)}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '8px',
                                backgroundColor: '#ffffff',
                                color: '#475569',
                                fontSize: '12px',
                                fontWeight: 600,
                                border: '1px solid #cbd5e1',
                                cursor: 'pointer',
                              }}
                            >
                              বাতিল
                            </button>
                          </form>
                        </td>
                      </tr>
                    )}

                    {/* Row 1: মিল খরচ পার পার্সন (Strictly Bazaar-only) */}
                    <tr style={{ backgroundColor: '#ffffff' }}>
                      <td style={{ ...cellBorder, fontWeight: 700, padding: '6px 6px' }}>
                        মিল খরচ পার পার্সন
                      </td>
                      {calc.rows.map((r) => (
                        <td
                          key={`mc-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnRound(r.mealCost)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                          backgroundColor: '#f8fafc',
                        }}
                      >
                        {toBnRound(calc.totalBazaarCost)}
                      </td>
                    </tr>

                    {/* Rows 2+: Expense Heads (Col 1: Name + Price Input + 3 Mode Toggles | Cells: Share/Custom Input + ON/OFF Toggle | Last Col: Auto Sum) */}
                    {calc.expenseHeadCalcs.map((eCalc) => {
                      const participatingSet = new Set(eCalc.participatingMemberIds);
                      const mode = eCalc.head.splitMode || 'equal';
                      const isCustomMode = mode === 'custom';
                      const isEstablishmentHead =
                        eCalc.head.id === 'exp_establishment' ||
                        eCalc.head.name.trim().includes('সংস্থাপন');
                      const estFundSummaryForRow = isEstablishmentHead
                        ? calculateEstablishmentFundSummary(fundTransactions, calc.monthKey)
                        : null;
                      const estPendingEntries =
                        isEstablishmentHead && estFundSummaryForRow
                          ? calc.rows
                              .map((row) => {
                                const share = round2(
                                  Math.max(0, Number(row.fixedCostBreakdown[eCalc.head.id] ?? 0))
                                );
                                const already = round2(
                                  estFundSummaryForRow.paidAmountByMemberThisMonth[row.member.id] ||
                                    0
                                );
                                const rem = round2(Math.max(0, share - already));
                                return {
                                  memberId: row.member.id,
                                  share,
                                  already,
                                  remaining: rem,
                                };
                              })
                              .filter((item) => item.remaining > 0.01)
                          : [];
                      const estTotalPendingAmount = round2(
                        estPendingEntries.reduce((sum, item) => sum + item.remaining, 0)
                      );
                      const estTotalPulledThisMonth =
                        isEstablishmentHead && estFundSummaryForRow
                          ? round2(estFundSummaryForRow.monthMonthlyFees)
                          : 0;
                      const displayedAmount =
                        amountDrafts[eCalc.head.id] !== undefined
                          ? amountDrafts[eCalc.head.id]
                          : eCalc.head.amount === 0
                          ? ''
                          : toBnDigits(String(eCalc.head.amount));

                      return (
                        <tr key={eCalc.head.id} style={{ backgroundColor: '#ffffff' }}>
                          {/* Column 1: Expense Name + Inline Price Input + 3 Split Mode Toggles */}
                          <td
                            style={{
                              ...cellBorder,
                              fontWeight: 700,
                              padding: '5px 6px',
                              textAlign:
                                !isViewingArchive && !isExportingCapture ? 'left' : 'center',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent:
                                  !isViewingArchive && !isExportingCapture
                                    ? 'space-between'
                                    : 'center',
                                gap: '6px',
                              }}
                            >
                              <div
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  minWidth: 0,
                                }}
                              >
                                <span style={{ lineHeight: 1.2 }}>{eCalc.head.name}</span>
                                {!isViewingArchive &&
                                  !isExportingCapture &&
                                  !eCalc.head.isDefault && (
                                    <button
                                      type="button"
                                      onClick={() => onDeleteExpenseHead(eCalc.head.id)}
                                      title={`${eCalc.head.name} মুছুন`}
                                      aria-label={`${eCalc.head.name} মুছুন`}
                                      className="no-print"
                                      style={{
                                        border: 'none',
                                        background: 'transparent',
                                        color: '#dc2626',
                                        cursor: 'pointer',
                                        padding: '1px',
                                        display: 'inline-flex',
                                        flexShrink: 0,
                                      }}
                                    >
                                      <Trash2 style={{ width: '12px', height: '12px' }} />
                                    </button>
                                  )}
                              </div>

                              {/* Inline Price Input right beside the expense head name (hidden in Custom mode & during capture) */}
                              {!isViewingArchive && !isExportingCapture && !isCustomMode && (
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={displayedAmount}
                                  placeholder="টাকা"
                                  aria-label={`${eCalc.head.name} মোট দাম`}
                                  className="no-print"
                                  onChange={(e) => {
                                    const bnStr = sanitizeBnNumberInput(e.target.value, true);
                                    setAmountDrafts((prev) => ({
                                      ...prev,
                                      [eCalc.head.id]: bnStr,
                                    }));
                                    if (bnStr === '') {
                                      onUpdateExpenseHeadAmount(eCalc.head.id, 0);
                                    } else {
                                      const val = parseBnOrEnNumber(bnStr);
                                      if (!Number.isNaN(val) && val >= 0) {
                                        onUpdateExpenseHeadAmount(eCalc.head.id, val);
                                      }
                                    }
                                  }}
                                  onBlur={() => {
                                    setAmountDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[eCalc.head.id];
                                      return next;
                                    });
                                  }}
                                  style={{
                                    width: '72px',
                                    textAlign: 'center',
                                    padding: '2px 5px',
                                    borderRadius: '6px',
                                    border: '1px solid #0f766e',
                                    backgroundColor: '#f0fdfa',
                                    color: '#0f172a',
                                    fontWeight: 700,
                                    fontSize: '11.5px',
                                    flexShrink: 0,
                                  }}
                                />
                              )}
                            </div>

                            {/* 3-Mode Toggle Controls (Hidden on PDF/PNG/Print) */}
                            {!isViewingArchive && !isExportingCapture ? (
                              <>
                              <div
                                className="no-print"
                                style={{
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  gap: '3px',
                                  marginTop: '5px',
                                }}
                              >
                                {(
                                  [
                                    {
                                      id: 'meal_eaters' as const,
                                      label: `যারা খেয়েছে (${toBnDigits(calc.mealEatersCount)})`,
                                    },
                                    {
                                      id: 'equal' as const,
                                      label: `সক্রিয় (${toBnDigits(activeMembersCount)})`,
                                    },
                                    {
                                      id: 'custom' as const,
                                      label: 'কাস্টম',
                                    },
                                  ] as const
                                ).map((opt) => {
                                  const active = mode === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() =>
                                        onToggleExpenseSplitMode(eCalc.head.id, opt.id)
                                      }
                                      style={{
                                        padding: '2px 5px',
                                        borderRadius: '5px',
                                        fontSize: '9.5px',
                                        fontWeight: 700,
                                        lineHeight: 1.2,
                                        cursor: 'pointer',
                                        border: active
                                          ? '1px solid #0f766e'
                                          : '1px solid #cbd5e1',
                                        backgroundColor: active ? '#0f766e' : '#f8fafc',
                                        color: active ? '#ffffff' : '#334155',
                                        whiteSpace: 'nowrap',
                                      }}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                              {eCalc.head.id === 'exp_establishment' &&
                                (settings.establishmentMonthlyFee ?? 0) > 0 &&
                                mode !== 'custom' &&
                                (() => {
                                  const feePerPerson = settings.establishmentMonthlyFee ?? 0;
                                  const expectedTotal =
                                    Math.round(
                                      feePerPerson * eCalc.participatingMemberIds.length * 100
                                    ) / 100;
                                  const needsSync =
                                    Math.abs(eCalc.head.amount - expectedTotal) >= 1;
                                  return (
                                    <div
                                      className="no-print"
                                      style={{
                                        display: 'flex',
                                        flexWrap: 'wrap',
                                        alignItems: 'center',
                                        gap: '4px',
                                        marginTop: '4px',
                                      }}
                                    >
                                      <span
                                        style={{
                                          fontSize: '9.5px',
                                          fontWeight: 600,
                                          color: '#0f766e',
                                        }}
                                      >
                                        চাঁদা: ৳{toBnDigits(feePerPerson)} ×{' '}
                                        {toBnDigits(eCalc.participatingMemberIds.length)}
                                      </span>
                                      {needsSync && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onUpdateExpenseHeadAmount(
                                              eCalc.head.id,
                                              expectedTotal
                                            )
                                          }
                                          style={{
                                            padding: '1px 5px',
                                            borderRadius: '4px',
                                            fontSize: '9.5px',
                                            fontWeight: 700,
                                            border: '1px solid #0f766e',
                                            backgroundColor: '#f0fdfa',
                                            color: '#0f766e',
                                            cursor: 'pointer',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          ফি অনুযায়ী বসাও (৳{toBnDigits(expectedTotal)})
                                        </button>
                                      )}
                                    </div>
                                  );
                                })()}
                              {isEstablishmentHead &&
                                !isViewingArchive &&
                                !isExportingCapture &&
                                (eCalc.effectiveTotal > 0 ? (
                                  <div
                                    className="no-print"
                                    style={{
                                      display: 'flex',
                                      flexDirection: 'column',
                                      gap: '4px',
                                      marginTop: '6px',
                                      padding: '5px 6px',
                                      borderRadius: '7px',
                                      backgroundColor: '#f0fdfa',
                                      border: '1px solid #99f6e4',
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'space-between',
                                        gap: '4px',
                                        fontSize: '9.5px',
                                        fontWeight: 700,
                                        color: '#b45309',
                                      }}
                                    >
                                      <span
                                        style={{
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '3px',
                                        }}
                                      >
                                        মাস শেষে ফান্ডে জমা
                                      </span>
                                      <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                                        ৳{toBnRound(eCalc.effectiveTotal)}
                                      </span>
                                    </div>
                                    {onOpenFundTab && (
                                      <div
                                        style={{
                                          display: 'flex',
                                          alignItems: 'center',
                                          gap: '4px',
                                        }}
                                      >
                                        <button
                                          type="button"
                                          onClick={onOpenFundTab}
                                          style={{
                                            padding: '2px 6px',
                                            borderRadius: '5px',
                                            border: '1px solid #0f766e',
                                            backgroundColor: '#ffffff',
                                            color: '#0f766e',
                                            fontSize: '9.5px',
                                            fontWeight: 700,
                                            cursor: 'pointer',
                                            whiteSpace: 'nowrap',
                                          }}
                                        >
                                          ফান্ড হিসাব দেখুন
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <div
                                    className="no-print"
                                    style={{
                                      marginTop: '5px',
                                      padding: '3px 6px',
                                      borderRadius: '6px',
                                      backgroundColor: '#fffbeb',
                                      border: '1px solid #fde68a',
                                      fontSize: '9.5px',
                                      fontWeight: 600,
                                      color: '#92400e',
                                    }}
                                  >
                                    অটো মোট লিখুন অথবা <strong>কাস্টম</strong> সিলেক্ট করে কে কত দিবে হাতে লিখুন
                                  </div>
                                ))}
                            </>
                            ) : (
                              <div
                                style={{
                                  fontSize: '10px',
                                  fontWeight: 500,
                                  color: '#334155',
                                  marginTop: '2px',
                                }}
                              >
                                {mode === 'meal_eaters'
                                  ? `(যারা খেয়েছে: ${toBnDigits(
                                      eCalc.participatingMemberIds.length
                                    )} জন)`
                                  : mode === 'custom'
                                  ? `(কাস্টম: ${toBnDigits(
                                      eCalc.participatingMemberIds.length
                                    )} জন)`
                                  : `(সক্রিয়: ${toBnDigits(
                                      eCalc.participatingMemberIds.length
                                    )} জন)`}
                              </div>
                            )}
                          </td>

                          {/* Member Share Cells (Auto-split or Custom Manual Input + Cell ON/OFF Toggle) */}
                          {calc.rows.map((r) => {
                            const isParticipating = participatingSet.has(r.member.id);
                            const shareVal = r.fixedCostBreakdown[eCalc.head.id] ?? 0;
                            const cellKey = `${eCalc.head.id}:${r.member.id}`;
                            const rawCustomVal =
                              eCalc.head.customMemberAmounts?.[r.member.id];
                            const displayedCustom =
                              customDrafts[cellKey] !== undefined
                                ? customDrafts[cellKey]
                                : rawCustomVal === undefined || rawCustomVal === 0
                                ? ''
                                : toBnDigits(String(rawCustomVal));

                            return (
                              <td
                                key={`${eCalc.head.id}-${r.member.id}`}
                                style={{
                                  ...cellBorder,
                                  fontWeight: 600,
                                  fontVariantNumeric: 'tabular-nums',
                                  backgroundColor:
                                    !isExportingCapture && !isParticipating
                                      ? '#f8fafc'
                                      : '#ffffff',
                                  color:
                                    !isExportingCapture && !isParticipating
                                      ? '#94a3b8'
                                      : '#000000',
                                  padding: '4px 3px',
                                }}
                              >
                                <div
                                  style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '3px',
                                  }}
                                >
                                  {isCustomMode &&
                                  isParticipating &&
                                  !isViewingArchive &&
                                  !isExportingCapture ? (
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      value={displayedCustom}
                                      placeholder="০"
                                      aria-label={`${eCalc.head.name} - ${r.member.name} কাস্টম টাকা`}
                                      onChange={(e) => {
                                        const bnStr = sanitizeBnNumberInput(
                                          e.target.value,
                                          true
                                        );
                                        setCustomDrafts((prev) => ({
                                          ...prev,
                                          [cellKey]: bnStr,
                                        }));
                                        if (bnStr === '') {
                                          onSetExpenseCustomAmount(
                                            eCalc.head.id,
                                            r.member.id,
                                            0
                                          );
                                        } else {
                                          const val = parseBnOrEnNumber(bnStr);
                                          if (!Number.isNaN(val) && val >= 0) {
                                            onSetExpenseCustomAmount(
                                              eCalc.head.id,
                                              r.member.id,
                                              val
                                            );
                                          }
                                        }
                                      }}
                                      onBlur={() => {
                                        setCustomDrafts((prev) => {
                                          const next = { ...prev };
                                          delete next[cellKey];
                                          return next;
                                        });
                                      }}
                                      style={{
                                        width: '54px',
                                        textAlign: 'center',
                                        padding: '2px 4px',
                                        borderRadius: '5px',
                                        border: '1px solid #0f766e',
                                        backgroundColor: '#f0fdfa',
                                        color: '#0f172a',
                                        fontWeight: 700,
                                        fontSize: '11.5px',
                                      }}
                                    />
                                  ) : (
                                    <span>{toBnRound(shareVal)}</span>
                                  )}

                                  {!isViewingArchive && !isExportingCapture && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onToggleExpenseMember(
                                          eCalc.head.id,
                                          r.member.id,
                                          isParticipating
                                        )
                                      }
                                      aria-pressed={isParticipating}
                                      aria-label={`${eCalc.head.name} - ${r.member.name}`}
                                      title={`${r.member.name}: ${
                                        isParticipating
                                          ? 'চালু আছে (বন্ধ করতে ক্লিক)'
                                          : 'বন্ধ আছে (চালু করতে ক্লিক)'
                                      }`}
                                      className="no-print"
                                      style={{
                                        width: '28px',
                                        height: '15px',
                                        borderRadius: '9999px',
                                        border: 'none',
                                        padding: '2px',
                                        cursor: 'pointer',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: isParticipating
                                          ? 'flex-end'
                                          : 'flex-start',
                                        backgroundColor: isParticipating
                                          ? '#0d9488'
                                          : '#cbd5e1',
                                        transition: 'background-color 150ms ease',
                                      }}
                                    >
                                      <span
                                        style={{
                                          width: '11px',
                                          height: '11px',
                                          borderRadius: '9999px',
                                          backgroundColor: '#ffffff',
                                          display: 'block',
                                        }}
                                      />
                                    </button>
                                  )}

                                  {isEstablishmentHead &&
                                    !isViewingArchive &&
                                    !isExportingCapture &&
                                    shareVal > 0 && (
                                      <span
                                        className="no-print"
                                        style={{
                                          fontSize: '9px',
                                          fontWeight: 700,
                                          color: '#b45309',
                                          whiteSpace: 'nowrap',
                                        }}
                                      >
                                        মাস শেষে জমা
                                      </span>
                                    )}
                                </div>
                              </td>
                            );
                          })}

                          {/* Rightmost Column: Always Read-Only Automatic Sum (যোগফল) */}
                          <td
                            style={{
                              ...cellBorder,
                              fontWeight: 700,
                              fontVariantNumeric: 'tabular-nums',
                              backgroundColor: '#f8fafc',
                              padding: '4px 5px',
                            }}
                          >
                            {toBnRound(eCalc.effectiveTotal)}
                          </td>
                        </tr>
                      );
                    })}

                    {/* Inline prompt row if সংস্থাপন ফান্ড is missing from this month's table */}
                    {!isViewingArchive &&
                      !isExportingCapture &&
                      onEnsureEstablishmentHead &&
                      !calc.expenseHeadCalcs.some(
                        (eCalc) =>
                          eCalc.head.id === 'exp_establishment' ||
                          eCalc.head.name.trim().includes('সংস্থাপন')
                      ) && (
                        <tr className="no-print" style={{ backgroundColor: '#f0fdfa' }}>
                          <td
                            style={{
                              ...cellBorder,
                              fontWeight: 700,
                              padding: '7px 6px',
                              textAlign: 'left',
                              color: '#115e59',
                            }}
                          >
                            <div>সংস্থাপন ফান্ড</div>
                            <div style={{ fontSize: '9.5px', fontWeight: 600, color: '#0f766e', marginTop: '2px' }}>
                              ({formatBengaliMonth(calc.monthKey)})
                            </div>
                          </td>
                          <td
                            colSpan={calc.rows.length + 1}
                            style={{
                              ...cellBorder,
                              padding: '7px 10px',
                              textAlign: 'left',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                flexWrap: 'wrap',
                                alignItems: 'center',
                                gap: '6px',
                              }}
                            >
                              <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#115e59' }}>
                                এই মাসে সংস্থাপন ফান্ড যুক্ত করুন:
                              </span>
                              <button
                                type="button"
                                onClick={() => onEnsureEstablishmentHead('equal')}
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '7px',
                                  border: 'none',
                                  backgroundColor: '#0f766e',
                                  color: '#ffffff',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                + অটো বণ্টন (৳{toBnDigits(settings.establishmentMonthlyFee ?? 100)}/জন)
                              </button>
                              <button
                                type="button"
                                onClick={() => onEnsureEstablishmentHead('custom')}
                                style={{
                                  padding: '4px 10px',
                                  borderRadius: '7px',
                                  border: '1px solid #0f766e',
                                  backgroundColor: '#ffffff',
                                  color: '#0f766e',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                + হাতে লিখে (কাস্টম)
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}

                    <tr style={{ ...headerShade, borderTop: '2px solid #000000' }}>
                      <td style={{ ...cellBorder, padding: '6px', fontWeight: 700 }}>
                        মোট খরচ পার পার্সন
                      </td>
                      {calc.rows.map((r) => (
                        <td
                          key={`tp-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            padding: '6px 4px',
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnRound(r.totalPayable)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          padding: '6px 4px',
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnRound(calc.grandTotalCost)}
                      </td>
                    </tr>
                  </tbody>
                </table>

                {/* TABLE 3B: দেনা পাওনার হিসাব */}
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    border: '2px solid #0f172a',
                    fontSize: isExportingCapture ? '12px' : '13.5px',
                    lineHeight: isExportingCapture ? 1.15 : 1.3,
                    color: '#0f172a',
                  }}
                >
                  <thead>
                    <tr style={headerShade}>
                      <th
                        colSpan={calc.rows.length + 2}
                        style={{ ...cellBorder, padding: isExportingCapture ? '4px' : '7px', fontSize: isExportingCapture ? '13.5px' : '15px' }}
                      >
                        দেনা পাওনার হিসাব (মোট খরচ বনাম বাজার ও এডভান্স জমা)
                      </th>
                    </tr>
                    <tr style={headerShade}>
                      <th style={{ ...cellBorder, width: '185px' }}>হিসাবের বিবরণ</th>
                      {calc.rows.map((r) => (
                        <th
                          key={`dp-h-${r.member.id}`}
                          style={{ ...cellBorder, padding: '5px 4px', lineHeight: 1.25 }}
                        >
                          {compactMemberLabel(r.member.name)}
                        </th>
                      ))}
                      <th style={{ ...cellBorder, width: '78px' }}>মোট</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr style={{ backgroundColor: '#ffffff' }}>
                      <td style={{ ...cellBorder, fontWeight: 700 }}>মোট খরচ</td>
                      {calc.rows.map((r) => (
                        <td
                          key={`dp-cost-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnRound(r.totalPayable)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnRound(calc.grandTotalCost)}
                      </td>
                    </tr>

                    <tr style={{ backgroundColor: '#ffffff' }}>
                      <td style={{ ...cellBorder, fontWeight: 700 }}>বাজার খরচ করেছে</td>
                      {calc.rows.map((r) => (
                        <td
                          key={`dp-baz-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            fontWeight: 600,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnRound(r.totalBazaarCredit)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnRound(calc.grandTotalBazaarCredit)}
                      </td>
                    </tr>

                    {calc.grandTotalGasCredit > 0 && (
                      <tr style={{ backgroundColor: '#fffbeb' }}>
                        <td style={{ ...cellBorder, fontWeight: 700, color: '#92400e' }}>
                          গ্যাস বাবদ দিয়েছে
                        </td>
                        {calc.rows.map((r) => (
                          <td
                            key={`dp-gas-${r.member.id}`}
                            style={{
                              ...cellBorder,
                              fontWeight: 600,
                              color: r.totalGasCredit > 0 ? '#92400e' : '#64748b',
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {toBnRound(r.totalGasCredit)}
                          </td>
                        ))}
                        <td
                          style={{
                            ...cellBorder,
                            fontWeight: 700,
                            color: '#92400e',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnRound(calc.grandTotalGasCredit)}
                        </td>
                      </tr>
                    )}

                    <tr style={{ backgroundColor: '#ffffff' }}>
                      <td style={{ ...cellBorder, fontWeight: 700 }}>এডভান্স জমা করেছে</td>
                      {calc.rows.map((r) => (
                        <td
                          key={`dp-adv-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            fontWeight: 600,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnRound(r.totalAdvanceDeposit)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnRound(calc.grandTotalAdvanceDeposit)}
                      </td>
                    </tr>

                    <tr style={{ backgroundColor: '#f1f5f9' }}>
                      <td style={{ ...cellBorder, fontWeight: 700 }}>
                        {calc.grandTotalGasCredit > 0
                          ? 'মোট জমা (বাজার + গ্যাস + এডভান্স)'
                          : 'মোট জমা (বাজার + এডভান্স)'}
                      </td>
                      {calc.rows.map((r) => (
                        <td
                          key={`dp-totdep-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {toBnRound(r.totalCredit)}
                        </td>
                      ))}
                      <td
                        style={{
                          ...cellBorder,
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnRound(calc.grandTotalCredit)}
                      </td>
                    </tr>

                    {calc.rows.some((r) => Math.abs(r.openingBalance) >= 1) && (
                      <tr style={{ backgroundColor: '#eef2ff' }}>
                        <td style={{ ...cellBorder, fontWeight: 700, color: '#312e81' }}>
                          পূর্বের জের (+পাবে / -দিবে)
                        </td>
                        {calc.rows.map((r) => {
                          const ob = Math.round(r.openingBalance);
                          return (
                            <td
                              key={`dp-ob-${r.member.id}`}
                              style={{
                                ...cellBorder,
                                fontWeight: 700,
                                fontVariantNumeric: 'tabular-nums',
                                color: ob > 0 ? '#065f46' : ob < 0 ? '#991b1b' : '#475569',
                              }}
                            >
                              {ob > 0 ? `+${toBnDigits(ob)}` : ob < 0 ? toBnDigits(ob) : '০'}
                            </td>
                          );
                        })}
                        <td
                          style={{
                            ...cellBorder,
                            fontWeight: 700,
                            fontVariantNumeric: 'tabular-nums',
                            color: '#312e81',
                          }}
                        >
                          {toBnRound(calc.grandOpeningBalance)}
                        </td>
                      </tr>
                    )}

                    <tr style={{ ...headerShade, borderTop: '2px solid #0f172a' }}>
                      <td rowSpan={2} style={{ ...cellBorder, fontWeight: 700, fontSize: '14px' }}>
                        পাওনা / দেনা
                      </td>
                      {calc.rows.map((r) => (
                        <td
                          key={`bal-${r.member.id}`}
                          style={{
                            ...cellBorder,
                            fontWeight: 700,
                            fontSize: '13.5px',
                            fontVariantNumeric: 'tabular-nums',
                            color: r.isSettled ? '#047857' : '#0f172a',
                          }}
                        >
                          {r.isSettled ? '০' : toBnRound(r.balance)}
                        </td>
                      ))}
                      <td
                        rowSpan={2}
                        style={{
                          ...cellBorder,
                          backgroundColor: '#e2e8f0',
                          fontWeight: 700,
                          fontSize: '13.5px',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {toBnRound(
                          calc.rows.reduce(
                            (sum, r) => (r.isSettled ? sum : sum + r.balance),
                            0
                          )
                        )}
                      </td>
                    </tr>

                    <tr>
                      {calc.rows.map((r) => {
                        const roundedBal = r.isSettled ? 0 : Math.round(r.balance);
                        const isReceivable = roundedBal > 0;
                        const isDue = roundedBal < 0;
                        return (
                          <td
                            key={`st-${r.member.id}`}
                            style={{
                              ...cellBorder,
                              padding: '7px 5px',
                              fontSize: '13px',
                              fontWeight: 700,
                              backgroundColor: r.isSettled
                                ? '#bbf7d0'
                                : isReceivable
                                ? '#bbf7d0'
                                : isDue
                                ? '#fecaca'
                                : '#f1f5f9',
                              color: r.isSettled
                                ? '#064e3b'
                                : isReceivable
                                ? '#064e3b'
                                : isDue
                                ? '#7f1d1d'
                                : '#0f172a',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {r.isSettled
                              ? 'পরিশোধিত'
                              : isReceivable
                              ? 'টাকা পাবে'
                              : isDue
                              ? 'টাকা দিবে'
                              : 'পরিশোধিত'}
                          </td>
                        );
                      })}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {/* Interactive Member Ledger Table (Below Page 2 inside Official PDF Sheet Tab) */}
          <section className="no-print bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="p-5 border-b border-slate-100 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                <div>
                  <h3 className="text-base sm:text-lg font-bold text-slate-900">
                    সদস্যভিত্তিক পূর্ণাঙ্গ হিসাব — {formatBengaliMonth(calc.monthKey)}
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    মিল খরচসহ সকল এনাবল করা খরচ ({calc.expenseHeadCalcs.map((e) => e.head.name).join(', ') || 'কোনো ফিক্সড খাত নেই'}) · নামের উপর ক্লিক করে বিস্তারিত প্রমাণ দেখুন
                  </p>
                </div>

                {/* PNG Download, Direct WhatsApp Share & Bulk Due Reminder Buttons */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(() => {
                    const unsettledDueRows = calc.rows.filter(
                      (r) => Math.round(r.balance) < 0 && !r.isSettled
                    );
                    if (unsettledDueRows.length === 0) return null;
                    const bulkText = buildBulkDueReminderText({
                      messName: settings.messName,
                      monthKey: calc.monthKey,
                      dueMembers: unsettledDueRows.map((r) => ({
                        name: r.member.name,
                        dueAmount: Math.abs(Math.round(r.balance)),
                      })),
                      paymentInfo: settings.paymentInfo,
                    });
                    return (
                      <a
                        href={buildWhatsAppShareUrl(bulkText)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[40px] px-3.5 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                      >
                        <MessageCircle className="w-4 h-4 text-amber-700" />
                        সব বকেয়া রিমাইন্ডার ({toBnDigits(unsettledDueRows.length)})
                      </a>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={handleDownloadMemberLedgerPng}
                    disabled={downloadingLedgerPng}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                  >
                    {downloadingLedgerPng ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ImageDown className="w-4 h-4" />
                    )}
                    PNG ডাউনলোড
                  </button>
                  <button
                    type="button"
                    onClick={handleShareMemberLedgerWhatsApp}
                    disabled={sharingLedgerWa}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition"
                  >
                    {sharingLedgerWa ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <MessageCircle className="w-4 h-4" />
                    )}
                    WhatsApp-এ পাঠান (PNG)
                  </button>
                </div>
              </div>

              {/* Compact Manager Cashbox & Gas Auto-Sync Summary Strip */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-700">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                  <Wallet className="w-3.5 h-3.5 text-teal-700" />
                  ম্যানেজারের হাতে ক্যাশ (এ্যাডভান্স ফান্ড):{' '}
                  <strong
                    className={`font-mono-num ${
                      calc.cashInHandBeforeFixed < 0 ? 'text-rose-700' : 'text-teal-800'
                    }`}
                  >
                    {formatTaka(Math.round(calc.cashInHandBeforeFixed))}
                  </strong>
                </span>
                <span className="text-slate-400 hidden sm:inline">·</span>
                <span>
                  ফিক্সড বিল বাদে:{' '}
                  <strong
                    className={`font-mono-num ${
                      calc.cashInHandAfterFixed < 0 ? 'text-rose-700' : 'text-slate-900'
                    }`}
                  >
                    {formatTaka(Math.round(calc.cashInHandAfterFixed))}
                  </strong>
                </span>
                {calc.totalGasEntryCost > 0 && (
                  <>
                    <span className="text-slate-400 hidden sm:inline">·</span>
                    <span className="text-orange-800 font-medium">
                      🔥 গ্যাস সিলিন্ডার এন্ট্রি: {formatTaka(Math.round(calc.totalGasEntryCost))}
                    </span>
                  </>
                )}
                {Math.abs(calc.grandOpeningBalance) >= 1 && (
                  <>
                    <span className="text-slate-400 hidden sm:inline">·</span>
                    <span className="text-indigo-800 font-medium">
                      মোট পূর্বের জের: {calc.grandOpeningBalance > 0 ? '+' : ''}
                      {formatTaka(Math.round(calc.grandOpeningBalance))}
                    </span>
                  </>
                )}
              </div>

              {/* Separate Read-Only Establishment & Admission Fund Balance Strip (never alters Meal Rate) */}
              {(() => {
                const fundSum = calculateEstablishmentFundSummary(fundTransactions, calc.monthKey);
                if (
                  fundSum.totalPooledCollected <= 0 &&
                  fundSum.totalPooledSpent <= 0 &&
                  fundTransactions.length === 0
                ) {
                  return null;
                }
                return (
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 px-3.5 py-2.5 rounded-xl bg-amber-50/75 border border-amber-200/80 text-xs text-slate-800">
                    <span className="inline-flex items-center gap-1.5 font-bold text-amber-950">
                      <Coins className="w-3.5 h-3.5 text-amber-600" />
                      সংস্থাপন ও ভর্তি তহবিল (মিল রেটের বাইরে):{' '}
                      <strong
                        className={`font-mono-num ${
                          fundSum.remainingBalance < 0 ? 'text-rose-700' : 'text-emerald-800'
                        }`}
                      >
                        {formatTaka(Math.round(fundSum.remainingBalance))}
                      </strong>
                    </span>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] sm:text-xs text-slate-700">
                      <span>
                        সর্বমোট সংগৃহীত:{' '}
                        <strong className="font-mono-num text-slate-900">
                          {formatTaka(Math.round(fundSum.totalPooledCollected))}
                        </strong>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>
                        তহবিল খরচ:{' '}
                        <strong className="font-mono-num text-rose-700">
                          {formatTaka(Math.round(fundSum.totalPooledSpent))}
                        </strong>
                      </span>
                      <span className="text-slate-300">·</span>
                      <span>
                        চলতি মাসে জমা:{' '}
                        <strong className="font-mono-num text-amber-900">
                          {formatTaka(Math.round(fundSum.monthCollectedAmount))}
                        </strong>
                      </span>
                      {onOpenFundTab && (
                        <button
                          type="button"
                          onClick={onOpenFundTab}
                          className="ml-1 px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold transition cursor-pointer"
                        >
                          সংস্থাপন ফান্ড দেখুন
                        </button>
                      )}
                    </div>
                  </div>
                );
              })()}

              {ledgerWaFallback && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-emerald-900 font-medium">
                    🖼️ পূর্ণাঙ্গ হিসাবের PNG তৈরি ও ডাউনলোড হয়েছে। WhatsApp খুলে ছবিটি Paste (Ctrl+V) বা অ্যাটাচ করুন:
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={ledgerWaFallback.directManagerWaUrl || ledgerWaFallback.whatsappUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      {settings.managerWhatsApp.trim()
                        ? `ম্যানেজার WhatsApp (${settings.managerWhatsApp})`
                        : 'WhatsApp খুলুন'}
                    </a>
                    {ledgerWaFallback.directManagerWaUrl && (
                      <a
                        href={ledgerWaFallback.whatsappUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[36px] px-3 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        গ্রুপে/অন্যান্যতে পাঠান
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-700">
                    <th className="py-3.5 px-4 whitespace-nowrap">মেম্বারের নাম</th>
                    <th className="py-3.5 px-3 whitespace-nowrap">মোট মিল</th>
                    <th className="py-3.5 px-3 text-right whitespace-nowrap">মিল খরচ</th>
                    {calc.expenseHeadCalcs.map((eCalc) => (
                      <th
                        key={`th-exp-${eCalc.head.id}`}
                        className="py-3.5 px-3 text-right whitespace-nowrap text-amber-900"
                      >
                        {eCalc.head.name}
                      </th>
                    ))}
                    <th className="py-3.5 px-3 text-right whitespace-nowrap">মোট খরচ</th>
                    <th className="py-3.5 px-3 text-right whitespace-nowrap">বাজার</th>
                    {calc.grandTotalGasCredit > 0 && (
                      <th className="py-3.5 px-3 text-right whitespace-nowrap text-amber-800">
                        গ্যাস বাবদ
                      </th>
                    )}
                    <th className="py-3.5 px-3 text-right whitespace-nowrap">এডভান্স</th>
                    <th className="py-3.5 px-3 text-right whitespace-nowrap text-indigo-900">
                      পূর্বের জের
                    </th>
                    <th className="py-3.5 px-4 text-right whitespace-nowrap">পাওনা / দেনা</th>
                    <th className="py-3.5 px-3 text-center whitespace-nowrap">
                      স্ট্যাটাস / রিমাইন্ডার
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {calc.rows.map((row) => {
                    const roundedBal = Math.round(row.balance);
                    const isExpanded = expandedMemberId === row.member.id;
                    const mealPct = Math.min(100, (row.totalMeals / maxMealsInMonth) * 100);
                    const memberBazaars = targetMonthData.bazaarEntries
                      .filter((b) => b.memberId === row.member.id)
                      .sort((a, b) => a.date.localeCompare(b.date));
                    const memberAdvances = targetMonthData.deposits
                      .filter((d) => d.memberId === row.member.id && d.source !== 'bazaar')
                      .sort((a, b) => a.date.localeCompare(b.date));

                    return (
                      <React.Fragment key={row.member.id}>
                        <tr
                          onClick={() =>
                            setExpandedMemberId(isExpanded ? null : row.member.id)
                          }
                          className={`cursor-pointer transition-colors ${
                            isExpanded ? 'bg-teal-50/50' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="py-3.5 px-4 font-semibold text-slate-900 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4 text-teal-700 shrink-0" />
                              ) : (
                                <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <MemberAvatar
                                member={row.member}
                                show={settings.showMemberPhotos !== false}
                                size="xs"
                              />
                              <span>{row.member.name}</span>
                            </div>
                          </td>
                          <td className="py-3.5 px-3 min-w-[110px]">
                            <div className="flex items-center gap-2">
                              <span className="font-mono-num font-bold text-slate-900 w-10">
                                {toBnMeal(row.totalMeals)}
                              </span>
                              <div className="flex-1 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                <div
                                  className="h-full bg-teal-600 rounded-full"
                                  style={{ width: `${mealPct}%` }}
                                />
                              </div>
                            </div>
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono-num text-slate-800 whitespace-nowrap">
                            {formatTaka(Math.round(row.mealCost))}
                          </td>
                          {calc.expenseHeadCalcs.map((eCalc) => (
                            <td
                              key={`td-exp-${row.member.id}-${eCalc.head.id}`}
                              className="py-3.5 px-3 text-right font-mono-num text-slate-800 whitespace-nowrap"
                            >
                              {formatTaka(
                                Math.round(row.fixedCostBreakdown[eCalc.head.id] ?? 0)
                              )}
                            </td>
                          ))}
                          <td className="py-3.5 px-3 text-right font-mono-num font-bold text-slate-900 whitespace-nowrap">
                            {formatTaka(Math.round(row.totalPayable))}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono-num text-slate-800 whitespace-nowrap">
                            {formatTaka(Math.round(row.totalBazaarCredit))}
                          </td>
                          {calc.grandTotalGasCredit > 0 && (
                            <td className="py-3.5 px-3 text-right font-mono-num text-amber-800 font-semibold whitespace-nowrap">
                              {formatTaka(Math.round(row.totalGasCredit))}
                            </td>
                          )}
                          <td className="py-3.5 px-3 text-right font-mono-num text-slate-800 whitespace-nowrap">
                            {formatTaka(Math.round(row.totalAdvanceDeposit))}
                          </td>
                          <td
                            onClick={(e) => e.stopPropagation()}
                            className="py-3 px-3 text-right font-mono-num whitespace-nowrap"
                          >
                            {!isViewingArchive &&
                            onUpdateOpeningBalance &&
                            editingOpeningMemberId === row.member.id ? (
                              <input
                                type="text"
                                inputMode="text"
                                autoFocus
                                value={openingDraft}
                                placeholder="যেমন: -২০০ বা ৫০০"
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  const lead = raw.startsWith('-')
                                    ? '-'
                                    : raw.startsWith('+')
                                      ? '+'
                                      : '';
                                  setOpeningDraft(
                                    lead + sanitizeBnNumberInput(raw.replace(/^[+-]/, ''), false)
                                  );
                                }}
                                onBlur={() => handleCommitOpeningBalance(row.member.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleCommitOpeningBalance(row.member.id);
                                  if (e.key === 'Escape') setEditingOpeningMemberId(null);
                                }}
                                className="w-24 px-2 py-1 rounded-lg border border-indigo-400 bg-white text-right text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-400/30"
                              />
                            ) : (
                              <button
                                type="button"
                                disabled={isViewingArchive || !onUpdateOpeningBalance}
                                onClick={() => {
                                  if (isManagerLocked) {
                                    onRequireManagerLogin?.();
                                    return;
                                  }
                                  const roundedOb = Math.round(row.openingBalance);
                                  setOpeningDraft(
                                    roundedOb === 0 ? '' : toBnDigits(String(roundedOb))
                                  );
                                  setEditingOpeningMemberId(row.member.id);
                                }}
                                title={
                                  isViewingArchive
                                    ? 'পূর্বের জের'
                                    : 'পূর্বের মাসের জের এডিট করতে ক্লিক করুন (+পাবে, -দিবে)'
                                }
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-xs font-semibold transition ${
                                  Math.round(row.openingBalance) > 0
                                    ? 'text-emerald-700 bg-emerald-50'
                                    : Math.round(row.openingBalance) < 0
                                      ? 'text-rose-700 bg-rose-50'
                                      : 'text-slate-400 hover:text-indigo-700 hover:bg-indigo-50'
                                } disabled:cursor-default`}
                              >
                                {Math.round(row.openingBalance) > 0
                                  ? `+${formatTaka(Math.round(row.openingBalance))}`
                                  : Math.round(row.openingBalance) < 0
                                    ? `-${formatTaka(Math.abs(Math.round(row.openingBalance)))}`
                                    : '৳০'}
                                {!isViewingArchive && onUpdateOpeningBalance && (
                                  <Pencil className="w-2.5 h-2.5 opacity-60" />
                                )}
                              </button>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono-num font-bold whitespace-nowrap">
                            {row.isSettled ? (
                              <span className="inline-flex flex-col items-end leading-tight">
                                <span className="text-emerald-700 font-bold">৳০</span>
                                <span className="text-[10px] font-medium text-slate-400 line-through">
                                  {roundedBal > 0
                                    ? `+${formatTaka(roundedBal)}`
                                    : roundedBal < 0
                                      ? `-${formatTaka(Math.abs(roundedBal))}`
                                      : '৳০'}
                                </span>
                              </span>
                            ) : roundedBal > 0 ? (
                              <span className="text-emerald-700">
                                পাবে +{formatTaka(roundedBal)}
                              </span>
                            ) : roundedBal < 0 ? (
                              <span className="text-rose-700">
                                দিবে -{formatTaka(Math.abs(roundedBal))}
                              </span>
                            ) : (
                              <span className="text-slate-600">পরিশোধিত</span>
                            )}
                          </td>
                          <td
                            onClick={(e) => e.stopPropagation()}
                            className="py-2.5 px-3 text-center whitespace-nowrap"
                          >
                            <div className="inline-flex items-center justify-center gap-1.5">
                              {roundedBal !== 0 && !isViewingArchive && onToggleMemberSettled ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isManagerLocked) {
                                      onRequireManagerLogin?.();
                                      return;
                                    }
                                    onToggleMemberSettled(row.member.id);
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 border transition ${
                                    row.isSettled
                                      ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
                                      : 'bg-white border-slate-300 text-slate-700 hover:border-emerald-500 hover:text-emerald-700'
                                  }`}
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  {row.isSettled ? 'পরিশোধিত' : 'বাকি'}
                                </button>
                              ) : row.isSettled || roundedBal === 0 ? (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[11px] font-semibold">
                                  পরিশোধিত ✓
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-400">বাকি</span>
                              )}

                              {roundedBal < 0 && !row.isSettled && (
                                <a
                                  href={buildWhatsAppShareUrl(
                                    buildMemberDueReminderText({
                                      messName: settings.messName,
                                      monthKey: calc.monthKey,
                                      memberName: row.member.name,
                                      dueAmount: Math.abs(roundedBal),
                                      totalPayable: row.totalPayable,
                                      totalCredit: row.totalCredit,
                                      openingBalance: row.openingBalance,
                                      paymentInfo: settings.paymentInfo,
                                    }),
                                    normalizeBdWhatsAppNumber(row.member.phone) || undefined
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={`${row.member.name}-কে WhatsApp-এ বকেয়া রিমাইন্ডার পাঠান`}
                                  className="p-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 inline-flex items-center justify-center transition"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>

                        {/* Expanded Challenge-Proof Breakdown */}
                        {isExpanded && (
                          <tr className="bg-slate-50/90">
                            <td
                              colSpan={
                                (calc.grandTotalGasCredit > 0 ? 10 : 9) +
                                calc.expenseHeadCalcs.length
                              }
                              className="p-4 sm:p-5"
                            >
                              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs sm:text-sm">
                                {/* 1. Meal & Expense Head Breakdown */}
                                <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2">
                                  <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                                    মিল ও খাতভিত্তিক খরচ
                                  </div>
                                  <div className="flex justify-between text-slate-700">
                                    <span>সকাল / দুপুর / রাত:</span>
                                    <span className="font-mono-num font-semibold text-slate-900">
                                      {toBnMeal(row.totalMorning)} / {toBnMeal(row.totalNoon)} /{' '}
                                      {toBnMeal(row.totalNight)}
                                    </span>
                                  </div>
                                  <div className="flex justify-between text-slate-700">
                                    <span>
                                      মিল খরচ ({toBnMeal(row.totalMeals)} × ৳
                                      {toBnDigits(calc.mealRate.toFixed(2))}):
                                    </span>
                                    <span className="font-mono-num font-semibold text-slate-900">
                                      {formatTaka(Math.round(row.mealCost))}
                                    </span>
                                  </div>
                                  {calc.expenseHeadCalcs.map((eCalc) => (
                                    <div
                                      key={eCalc.head.id}
                                      className="flex justify-between text-slate-700"
                                    >
                                      <span>{eCalc.head.name}:</span>
                                      <span className="font-mono-num font-semibold text-slate-900">
                                        {formatTaka(
                                          Math.round(
                                            row.fixedCostBreakdown[eCalc.head.id] ?? 0
                                          )
                                        )}
                                      </span>
                                    </div>
                                  ))}
                                  <div className="flex justify-between pt-1.5 border-t border-slate-100 font-bold text-slate-900">
                                    <span>সর্বমোট খরচ:</span>
                                    <span className="font-mono-num">
                                      {formatTaka(Math.round(row.totalPayable))}
                                    </span>
                                  </div>
                                </div>

                                {/* 2. Date-wise Bazaar Proof */}
                                <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2">
                                  <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                                    তারিখসহ বাজারের প্রমাণ ({toBnDigits(memberBazaars.length)} বার)
                                  </div>
                                  {memberBazaars.length === 0 ? (
                                    <p className="text-slate-500">
                                      এই মাসে কোনো বাজার এন্ট্রি নেই।
                                    </p>
                                  ) : (
                                    <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                                      {memberBazaars.map((b) => (
                                        <li
                                          key={b.id}
                                          className="flex items-center justify-between gap-2 text-slate-700"
                                        >
                                          <span className="truncate">
                                            <span className="font-mono-num text-slate-600">
                                              {formatCompactBnDate(b.date)}
                                            </span>{' '}
                                            · {b.description}
                                          </span>
                                          <span className="font-mono-num font-semibold text-slate-900 shrink-0">
                                            {formatTaka(Math.round(b.amount))}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>

                                {/* 3. Date-wise Advance Deposit Proof */}
                                <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2">
                                  <div className="font-bold text-slate-900 border-b border-slate-100 pb-1.5">
                                    এডভান্স জমার প্রমাণ ({toBnDigits(memberAdvances.length)} বার)
                                  </div>
                                  {memberAdvances.length === 0 ? (
                                    <p className="text-slate-500">কোনো আলাদা এডভান্স জমা নেই।</p>
                                  ) : (
                                    <ul className="space-y-1.5 max-h-40 overflow-y-auto">
                                      {memberAdvances.map((d) => (
                                        <li
                                          key={d.id}
                                          className="flex items-center justify-between gap-2 text-slate-700"
                                        >
                                          <span className="truncate">
                                            <span className="font-mono-num text-slate-600">
                                              {formatCompactBnDate(d.date)}
                                            </span>{' '}
                                            · {d.note || 'জমা'}
                                          </span>
                                          <span className="font-mono-num font-semibold text-teal-700 shrink-0">
                                            {formatTaka(Math.round(d.amount))}
                                          </span>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-slate-100 border-t-2 border-slate-300 font-bold text-slate-900">
                    <td className="py-3.5 px-4 whitespace-nowrap">সর্বমোট</td>
                    <td className="py-3.5 px-3 font-mono-num text-teal-800 whitespace-nowrap">
                      {toBnMeal(calc.grandMeals)}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num whitespace-nowrap">
                      {formatTaka(Math.round(calc.totalBazaarCost))}
                    </td>
                    {calc.expenseHeadCalcs.map((eCalc) => (
                      <td
                        key={`tf-exp-${eCalc.head.id}`}
                        className="py-3.5 px-3 text-right font-mono-num text-amber-900 whitespace-nowrap"
                      >
                        {formatTaka(Math.round(eCalc.effectiveTotal))}
                      </td>
                    ))}
                    <td className="py-3.5 px-3 text-right font-mono-num whitespace-nowrap">
                      {formatTaka(Math.round(calc.grandTotalCost))}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num whitespace-nowrap">
                      {formatTaka(Math.round(calc.grandTotalBazaarCredit))}
                    </td>
                    {calc.grandTotalGasCredit > 0 && (
                      <td className="py-3.5 px-3 text-right font-mono-num text-amber-900 whitespace-nowrap">
                        {formatTaka(Math.round(calc.grandTotalGasCredit))}
                      </td>
                    )}
                    <td className="py-3.5 px-3 text-right font-mono-num whitespace-nowrap">
                      {formatTaka(Math.round(calc.grandTotalAdvanceDeposit))}
                    </td>
                    <td className="py-3.5 px-3 text-right font-mono-num text-indigo-900 whitespace-nowrap">
                      {Math.round(calc.grandOpeningBalance) > 0 ? '+' : ''}
                      {formatTaka(Math.round(calc.grandOpeningBalance))}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono-num whitespace-nowrap">
                      {formatTaka(Math.round(calc.messNetBalance))}
                    </td>
                    <td className="py-3.5 px-3 text-center text-xs text-slate-600 whitespace-nowrap">
                      {toBnDigits(calc.rows.filter((r) => r.isSettled).length)}/
                      {toBnDigits(calc.rows.length)} পরিশোধিত
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* VIEW 2: ANALYTICS & CHARTS TAB (MULTI-MONTH + EXPENSE + MEALS)    */}
      {/* ================================================================= */}
      {viewMode === 'analytics' && (
        <MonthlyAnalyticsCharts
          activeMonth={activeMonth}
          archives={archives}
          members={members}
          selectedMonthKey={selectedMonthKey}
          onSelectMonthKey={setSelectedMonthKey}
        />
      )}

      {/* ================================================================= */}
      {/* VIEW 3: ARCHIVE & BACKUP PROOF VAULT (FOR CHALLENGES)             */}
      {/* ================================================================= */}
      {viewMode === 'archive_vault' && (
        <section className="no-print space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-teal-50 text-teal-700 shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-900">
                  পূর্বের মাসের ব্যাকআপ ও আর্কাইভ ভল্ট (চ্যালেঞ্জ প্রুফ)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                  <strong>“ব্যাকআপ রাখুন”</strong> বাটনে ক্লিক করলে চলতি মাসের কোনো ডেটা না মুছেই শুধু বর্তমান ডেটার (প্রতিদিনের মিল, বাজার, ফিক্সড বিল ও জমা) একটি স্থায়ী ব্যাকআপ সংরক্ষিত হবে। এছাড়া <strong>“বর্তমান মাস রিসেট করুন”</strong> বা <strong>“নতুন মাস শুরু করুন ও ব্যাকআপ নিন”</strong> বাটনে রিসেট করলেও পূর্বের হিসাব এখানে ব্যাকআপ থাকে।
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-start lg:justify-end gap-2 shrink-0">
              {onSaveCurrentMonthBackup && (
                <button
                  type="button"
                  onClick={onSaveCurrentMonthBackup}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
                >
                  <Save className="w-4 h-4" />
                  ব্যাকআপ রাখুন
                </button>
              )}
              <button
                type="button"
                onClick={openCurrentMonthResetModal}
                className="min-h-[42px] px-3.5 py-2 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
              >
                <RefreshCw className="w-4 h-4" />
                বর্তমান মাস রিসেট করুন
              </button>
              <button
                type="button"
                onClick={openStartNewMonthModal}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition"
              >
                <Archive className="w-4 h-4" />
                নতুন মাস শুরু করুন ও ব্যাকআপ নিন
              </button>
            </div>
          </div>

          {archiveKeys.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
              <div className="text-sm font-semibold text-slate-700">
                এখনো কোনো ব্যাকআপ সংরক্ষিত হয়নি
              </div>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                “ব্যাকআপ রাখুন” বাটনে ক্লিক করলে চলতি মাসের ({formatBengaliMonth(activeMonth.monthKey)}) বর্তমান ডেটা কোনো পরিবর্তন ছাড়াই এখানে ব্যাকআপ হিসেবে সংরক্ষিত হয়ে যাবে।
              </p>
              {onSaveCurrentMonthBackup && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onSaveCurrentMonthBackup}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
                  >
                    <Save className="w-4 h-4" />
                    ব্যাকআপ রাখুন
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {archiveKeys.map((key) => {
                const arch = archives[key];
                const archCalc = calculateMonthlySummary(arch, arch.membersSnapshot);
                const archDateStr = arch.archivedAt
                  ? formatBengaliDate(arch.archivedAt.slice(0, 10))
                  : arch.monthKey || key;
                const archTimeStr = arch.archivedAt
                  ? (() => {
                      const dt = new Date(arch.archivedAt);
                      if (Number.isNaN(dt.getTime())) return '';
                      return dt.toLocaleTimeString('bn-BD', {
                        timeZone: 'Asia/Dhaka',
                        hour: 'numeric',
                        minute: '2-digit',
                      });
                    })()
                  : '';
                const archLabel = getArchiveDisplayLabel(key, arch);
                const isManualBackup =
                  arch.backupType === 'manual_backup' || key.includes('__backup_');
                const isResetBackup =
                  !isManualBackup &&
                  (arch.backupType === 'current_reset' || key.includes('__reset_'));

                return (
                  <div
                    key={key}
                    className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-base font-bold text-slate-900">
                            {archLabel}
                          </h4>
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded-md ${
                              isManualBackup
                                ? 'bg-sky-50 text-sky-800 border border-sky-200'
                                : isResetBackup
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-teal-50 text-teal-800 border border-teal-200'
                            }`}
                          >
                            {isManualBackup
                              ? 'বর্তমান ব্যাকআপ'
                              : isResetBackup
                                ? 'রিসেট ব্যাকআপ'
                                : 'মাসিক আর্কাইভ'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          ব্যাকআপ সংরক্ষিত: {archDateStr}
                          {archTimeStr ? ` • ${archTimeStr}` : ''}
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-teal-800 font-mono-num shrink-0">
                        মিল রেট ৳{toBnDigits(archCalc.mealRate.toFixed(2))}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 border border-slate-200/80 rounded-xl p-3">
                      <div>
                        <div className="text-xs text-slate-600">মোট মিল</div>
                        <div className="text-sm font-bold text-slate-900 font-mono-num">
                          {toBnMeal(archCalc.grandMeals)}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-600">মোট বাজার</div>
                        <div className="text-sm font-bold text-slate-900 font-mono-num">
                          {formatTaka(Math.round(archCalc.totalBazaarCost))}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-600">সর্বমোট খরচ</div>
                        <div className="text-sm font-bold text-teal-800 font-mono-num">
                          {formatTaka(Math.round(archCalc.grandTotalCost))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMonthKey(key);
                          setViewMode('pdf_sheet');
                        }}
                        className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        সম্পূর্ণ প্রমাণ দেখুন
                      </button>
                      <button
                        type="button"
                        disabled={exportingPdf}
                        onClick={() => handleDownloadArchivePdf(key)}
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-teal-200 bg-teal-50 hover:bg-teal-100 disabled:opacity-60 text-teal-800 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        {pendingArchivePdf?.archiveKey === key ? 'তৈরি হচ্ছে...' : 'PDF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          exportMonthlyExcel(
                            archCalc,
                            arch,
                            arch.membersSnapshot,
                            settings.messName
                          );
                          onToast(`📥 ${archLabel} Excel ডাউনলোড হয়েছে!`, 'success');
                        }}
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Excel
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          downloadArchiveJson(arch, arch.membersSnapshot, key, {
                            fundTransactions: arch.fundTransactionsSnapshot ?? [],
                            houseRentPayments: arch.houseRentPaymentsSnapshot ?? [],
                          });
                          onToast(`💾 ${archLabel} JSON ব্যাকআপ ডাউনলোড হয়েছে!`, 'success');
                        }}
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        <FileJson className="w-3.5 h-3.5" />
                        JSON
                      </button>
                      {onRestoreArchive && (
                        <button
                          type="button"
                          onClick={() => {
                            if (isManagerLocked) {
                              onRequireManagerLogin?.();
                              return;
                            }
                            setAutoBackupBeforeRestore(true);
                            setPendingRestoreArchiveKey(key);
                          }}
                          title={`${archLabel} ব্যাকআপটি বর্তমান মাস হিসেবে রিস্টোর করুন`}
                          className="min-h-[40px] px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          রিস্টোর
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openDeleteArchiveModal(key)}
                        title={`${archLabel} ব্যাকআপ ডিলিট করুন`}
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        ডিলিট
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* MONTH-START SYSTEM RESET & BACKUP PROOF MODAL */}
      {showResetModal && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="summary-reset-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowResetModal(false);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-50 text-rose-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3
                  id="summary-reset-modal-title"
                  className="text-lg font-bold text-slate-900"
                >
                  {resetModalMode === 'reset_current'
                    ? 'বর্তমান মাস রিসেট করুন'
                    : 'নতুন মাস শুরু করুন ও ব্যাকআপ নিন'}
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {resetModalMode === 'reset_current' ? (
                    <>
                      বর্তমান মাস ({formatBengaliMonth(activeMonth.monthKey)}) এর সম্পূর্ণ হিসাব প্রথমে{' '}
                      <strong>ব্যাকআপ আর্কাইভ ভল্টে</strong> স্থায়ীভাবে সংরক্ষিত হবে এবং নিচের অপশন অনুযায়ী Excel ও JSON ব্যাকআপ ডাউনলোড হয়ে বর্তমান মাসটি শূন্য থেকে নতুনভাবে শুরু হবে।
                    </>
                  ) : (
                    <>
                      চলতি মাস ({formatBengaliMonth(activeMonth.monthKey)}) এর সম্পূর্ণ হিসাব{' '}
                      <strong>ব্যাকআপ আর্কাইভ ভল্টে</strong> স্থায়ীভাবে জমা থাকবে এবং নিচের অপশন অনুযায়ী Excel ও JSON ব্যাকআপ ডাউনলোড হয়ে নতুন মাস শুরু হবে।
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5 text-slate-700">
              <div className="flex justify-between">
                <span>
                  {resetModalMode === 'reset_current' ? 'রিসেট ও ব্যাকআপ হবে:' : 'ব্যাকআপ হবে:'}
                </span>
                <strong className="font-mono-num">
                  {formatBengaliMonth(activeMonth.monthKey)} ({activeMonth.monthKey})
                </strong>
              </div>
              <div className="flex justify-between">
                <span>মোট মিল / মিল রেট:</span>
                <strong className="font-mono-num">
                  {toBnMeal(activeCalc.grandMeals)} / ৳{toBnDigits(activeCalc.mealRate.toFixed(2))}
                </strong>
              </div>
              <div className="flex justify-between">
                <span>মোট বাজার খরচ:</span>
                <strong className="font-mono-num">
                  {formatTaka(Math.round(activeCalc.totalBazaarCost))}
                </strong>
              </div>
              <div className="flex justify-between">
                <span>সর্বমোট খরচ / মোট জমা:</span>
                <strong className="font-mono-num">
                  {formatTaka(Math.round(activeCalc.grandTotalCost))} /{' '}
                  {formatTaka(Math.round(activeCalc.grandTotalCredit))}
                </strong>
              </div>
            </div>

            {resetModalMode === 'reset_current' ? (
              <div className="p-3 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900 leading-relaxed">
                <strong>নিরাপদ ব্যাকআপ:</strong> বর্তমান মাস ({formatBengaliMonth(activeMonth.monthKey)}) রিসেট করার আগে এর সম্পূর্ণ ডেটা স্বয়ংক্রিয়ভাবে <strong>ব্যাকআপ ও আর্কাইভ ভল্টে</strong> সংরক্ষণ করা হবে।
              </div>
            ) : (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  কোন মাস থেকে নতুন হিসাব শুরু করবেন?
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="নতুন মাস নির্বাচন"
                    value={nextMonthInput.split('-')[1] || '01'}
                    onChange={(e) => {
                      const yr = nextMonthInput.split('-')[0] || getDhakaMonthKey().slice(0, 4);
                      setNextMonthInput(`${yr}-${e.target.value}`);
                    }}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                  >
                    {BN_MONTHS.map((mName, idx) => {
                      const mm = String(idx + 1).padStart(2, '0');
                      return (
                        <option key={mm} value={mm}>
                          {mName}
                        </option>
                      );
                    })}
                  </select>
                  <select
                    aria-label="নতুন বছর নির্বাচন"
                    value={nextMonthInput.split('-')[0] || getDhakaMonthKey().slice(0, 4)}
                    onChange={(e) => {
                      const mm = nextMonthInput.split('-')[1] || '01';
                      setNextMonthInput(`${e.target.value}-${mm}`);
                    }}
                    className="min-h-[42px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-semibold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                  >
                    {[2024, 2025, 2026, 2027, 2028, 2029, 2030].map((yr) => (
                      <option key={yr} value={String(yr)}>
                        {toBnDigits(yr)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setNextMonthInput(getDhakaMonthKey())}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition"
                  >
                    চলতি মাস ({formatBengaliMonth(getDhakaMonthKey())})
                  </button>
                  <button
                    type="button"
                    onClick={() => setNextMonthInput(getNextMonthKey(activeMonth.monthKey))}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 transition"
                  >
                    পরবর্তী মাস ({formatBengaliMonth(getNextMonthKey(activeMonth.monthKey))})
                  </button>
                </div>
                <div className="text-xs font-semibold text-teal-800">
                  নির্বাচিত শুরু মাস: {formatBengaliMonth(nextMonthInput)}
                </div>
                {nextMonthInput === activeMonth.monthKey && (
                  <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                    <strong>সতর্কতা:</strong> আপনি বর্তমান মাসটিই ({formatBengaliMonth(activeMonth.monthKey)}) নির্বাচন করেছেন। আর্কাইভ ভল্টে সংরক্ষণের জন্য পরবর্তী বা ভিন্ন একটি মাস নির্বাচন করুন।
                  </div>
                )}
              </div>
            )}

            <div className="space-y-2">
              {resetModalMode === 'start_new_month' && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-indigo-50 border border-indigo-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={carryForwardOnNewMonth}
                    onChange={(e) => setCarryForwardOnNewMonth(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-indigo-400 text-indigo-700"
                  />
                  <span className="text-xs text-indigo-950 leading-relaxed">
                    <strong>আগের মাসের জের (পাবে/দিবে) নতুন মাসের মিল শিটে সরাসরি যোগ করুন</strong>
                    <span className="block text-[11px] text-indigo-800 mt-0.5">
                      {Object.keys(unsettledCarryForwardMap).length > 0
                        ? `ডিফল্টভাবে নতুন মাস পরিষ্কারভাবে শুরু হবে; আগের মাসের ${toBnDigits(Object.keys(unsettledCarryForwardMap).length)} জন অপরিশোধিত সদস্যের দেনা-পাওনা “জের” ট্যাবে এবং ভাড়া/সংস্থাপন হিসাব নিজ নিজ ট্যাবে নিরাপদে জমা থাকবে। শুধু নতুন মাসের মিল শিটেই জের যোগ করতে চাইলে টিক দিন।`
                        : 'ডিফল্টভাবে নতুন মাস পরিষ্কারভাবে শুরু হবে; ভাড়া ও সংস্থাপন হিসাব নিজ নিজ ট্যাবে নিরাপদে জমা থাকবে।'}
                    </span>
                  </span>
                </label>
              )}

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-teal-50 border border-teal-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadExcelBeforeReset}
                  onChange={(e) => setDownloadExcelBeforeReset(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-teal-400 text-teal-700"
                />
                <span className="text-xs text-teal-900 leading-relaxed">
                  <strong>Excel প্রমাণ (.xlsx)</strong> ফাইল ডাউনলোড করে রাখুন
                </span>
              </label>

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={downloadJsonBeforeReset}
                  onChange={(e) => setDownloadJsonBeforeReset(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-400 text-teal-700"
                />
                <span className="text-xs text-slate-800 leading-relaxed">
                  <strong>JSON ব্যাকআপ ফাইল</strong> ডাউনলোড করে রাখুন (চ্যালেঞ্জ প্রুফ)
                </span>
              </label>
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowResetModal(false)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmSystemReset}
                className="flex-[1.6] min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition"
              >
                {resetModalMode === 'reset_current'
                  ? 'ব্যাকআপ নিয়ে রিসেট করুন'
                  : 'ব্যাকআপ নিন ও নতুন মাস শুরু করুন'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ARCHIVE ONE-CLICK RESTORE CONFIRMATION MODAL */}
      {pendingRestoreArchiveKey && archives[pendingRestoreArchiveKey] && onRestoreArchive && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingRestoreArchiveKey(null);
          }}
        >
          <div className="bg-white border border-indigo-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-indigo-100 text-indigo-700 shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900">ব্যাকআপ থেকে রিস্টোর করবেন?</h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  <strong>
                    {getArchiveDisplayLabel(
                      pendingRestoreArchiveKey,
                      archives[pendingRestoreArchiveKey]
                    )}
                  </strong>{' '}
                  এর সমস্ত মিল, বাজার, ফিক্সড বিল ও জমা বর্তমান সক্রিয় মাসে ফিরিয়ে আনা হবে।
                </p>
              </div>
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-teal-50 border border-teal-200 cursor-pointer">
              <input
                type="checkbox"
                checked={autoBackupBeforeRestore}
                onChange={(e) => setAutoBackupBeforeRestore(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-teal-400 text-teal-700"
              />
              <span className="text-xs text-teal-900 leading-relaxed">
                <strong>রিস্টোর করার আগে বর্তমান ডেটার অটো ব্যাকআপ রাখুন</strong> (প্রস্তাবিত — এতে
                বর্তমান হিসাব নিরাপদ থাকবে)
              </span>
            </label>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingRestoreArchiveKey(null)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  const key = pendingRestoreArchiveKey;
                  onRestoreArchive(key, autoBackupBeforeRestore);
                  setPendingRestoreArchiveKey(null);
                  setSelectedMonthKey('ACTIVE');
                  setViewMode('pdf_sheet');
                }}
                className="flex-[1.4] min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
              >
                <RotateCcw className="w-4 h-4" />
                হ্যাঁ, রিস্টোর করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ARCHIVE BACKUP PERMANENT DELETE WARNING MODAL */}
      {pendingDeleteArchiveKey && archives[pendingDeleteArchiveKey] && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-archive-warning-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteArchiveKey(null);
          }}
        >
          <div className="bg-white border border-rose-200 rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-rose-100 text-rose-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3
                  id="delete-archive-warning-title"
                  className="text-lg font-bold text-rose-900"
                >
                  সতর্কবার্তা: ব্যাকআপ স্থায়ীভাবে ডিলিট করবেন?
                </h3>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  আপনি{' '}
                  <strong>
                    {getArchiveDisplayLabel(
                      pendingDeleteArchiveKey,
                      archives[pendingDeleteArchiveKey]
                    )}
                  </strong>{' '}
                  এর সংরক্ষিত ব্যাকআপ ডিলিট করতে যাচ্ছেন।
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 leading-relaxed space-y-1.5">
              <p className="font-bold">⚠️ ডিলিট করার আগে ভালোভাবে যাচাই করুন:</p>
              <p>
                এই ব্যাকআপ মুছে ফেললে ওই মাসের প্রতিদিনের মিল, তারিখসহ বাজার, গ্যাস ও ফিক্সড বিল এবং জমার সমস্ত প্রমাণ স্থায়ীভাবে হারিয়ে যাবে — পরবর্তীতে আর ফেরত আনা যাবে না।
              </p>
            </div>

            <button
              type="button"
              onClick={() => {
                const arch = archives[pendingDeleteArchiveKey];
                const lbl = getArchiveDisplayLabel(pendingDeleteArchiveKey, arch);
                downloadArchiveJson(arch, arch.membersSnapshot, pendingDeleteArchiveKey, {
                  fundTransactions: arch.fundTransactionsSnapshot ?? [],
                  houseRentPayments: arch.houseRentPaymentsSnapshot ?? [],
                });
                onToast(`💾 ${lbl} JSON ব্যাকআপ ডাউনলোড হয়েছে!`, 'success');
              }}
              className="w-full min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition"
            >
              <FileJson className="w-4 h-4 text-teal-700" />
              ডিলিটের আগে JSON ব্যাকআপ ডাউনলোড করে রাখুন
            </button>

            {/* Small Math Verification Challenge (যোগ/বিয়োগ কনফার্মেশন) */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="archive-delete-math-input"
                  className="text-xs font-bold text-slate-800"
                >
                  ডিলিট নিশ্চিত করতে নিচের হিসাবটির উত্তর লিখুন:
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setArchiveMathChallenge(createArchiveMathChallenge());
                    setArchiveMathInput('');
                  }}
                  className="text-[11px] font-semibold text-teal-700 hover:text-teal-800 underline"
                >
                  নতুন প্রশ্ন
                </button>
              </div>
              <div className="flex items-center gap-2.5">
                <div className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-base font-bold font-mono-num text-slate-900 whitespace-nowrap select-none">
                  {archiveMathChallenge.question} = ?
                </div>
                <input
                  id="archive-delete-math-input"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="উত্তর লিখুন"
                  value={archiveMathInput}
                  onChange={(e) => setArchiveMathInput(sanitizeBnNumberInput(e.target.value, false))}
                  className={`flex-1 min-h-[42px] px-3.5 rounded-xl border bg-white text-base font-bold font-mono-num text-slate-900 focus:outline-none focus:ring-2 ${
                    isArchiveMathVerified
                      ? 'border-emerald-500 focus:ring-emerald-500/25'
                      : 'border-slate-300 focus:ring-rose-500/25 focus:border-rose-500'
                  }`}
                />
              </div>
              {archiveMathInput.trim() !== '' && !isArchiveMathVerified && (
                <p className="text-[11px] font-medium text-rose-600">
                  উত্তর সঠিক হয়নি — সঠিক সংখ্যাটি লিখলে ডিলিট বাটন চালু হবে।
                </p>
              )}
              {isArchiveMathVerified && (
                <p className="text-[11px] font-semibold text-emerald-700">
                  ✓ উত্তর সঠিক হয়েছে — এখন ডিলিট করতে পারবেন।
                </p>
              )}
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setPendingDeleteArchiveKey(null);
                  setArchiveMathInput('');
                }}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition"
              >
                বাতিল
              </button>
              <button
                type="button"
                disabled={!isArchiveMathVerified}
                onClick={() => {
                  if (!isArchiveMathVerified) return;
                  const keyToDelete = pendingDeleteArchiveKey;
                  if (selectedMonthKey === keyToDelete) {
                    setSelectedMonthKey('ACTIVE');
                  }
                  onDeleteArchive(keyToDelete);
                  setPendingDeleteArchiveKey(null);
                  setArchiveMathInput('');
                }}
                className="flex-[1.5] min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
              >
                <Trash2 className="w-4 h-4" />
                হ্যাঁ, স্থায়ীভাবে ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Page 1 Daily Meal Cell Edit Modal */}
      {editingCell && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cell-meal-edit-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingCell(null);
          }}
        >
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700 shrink-0">
                  <Pencil className="w-4 h-4" />
                </div>
                <div>
                  <h3 id="cell-meal-edit-title" className="text-base font-bold text-slate-900">
                    মিল এডিট করুন
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    <strong>{editingCell.memberName}</strong> · {formatBengaliDate(editingCell.dateStr)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                aria-label="বন্ধ করুন"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCellEdit} className="space-y-3.5">
              {(
                [
                  { key: 'morning', label: 'সকাল', value: cellMorningInput, setter: setCellMorningInput },
                  { key: 'noon', label: 'দুপুর', value: cellNoonInput, setter: setCellNoonInput },
                  { key: 'night', label: 'রাত', value: cellNightInput, setter: setCellNightInput },
                ] as const
              ).map((slot) => (
                <div
                  key={slot.key}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={`cell-edit-${slot.key}`}
                      className="text-sm font-semibold text-slate-800"
                    >
                      {slot.label}
                    </label>
                    <input
                      id={`cell-edit-${slot.key}`}
                      type="text"
                      inputMode="decimal"
                      placeholder="০ বা খালি (-)"
                      value={slot.value}
                      onChange={(e) =>
                        slot.setter(sanitizeBnNumberInput(e.target.value, true))
                      }
                      className="w-32 min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-right text-sm font-bold font-mono-num text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-600"
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[0, 0.5, 1, 2].map((qv) => {
                      const isSelected =
                        qv === 0
                          ? slot.value.trim() === '' || parseBnOrEnNumber(slot.value) === 0
                          : slot.value.trim() !== '' && parseBnOrEnNumber(slot.value) === qv;
                      return (
                        <button
                          key={qv}
                          type="button"
                          onClick={() => slot.setter(qv === 0 ? '' : toBnDigits(String(qv)))}
                          className={`min-h-[34px] rounded-lg text-xs font-semibold font-mono-num transition ${
                            isSelected
                              ? 'bg-teal-700 text-white border border-teal-700'
                              : 'bg-white text-slate-700 border border-slate-300 hover:border-teal-500'
                          }`}
                        >
                          {qv === 0 ? '- (০)' : toBnDigits(String(qv))}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}

              <div className="px-3.5 py-2.5 rounded-xl bg-teal-50 border border-teal-200 flex items-center justify-between text-xs font-semibold text-teal-900">
                <span>এই তারিখে মোট মিল:</span>
                <span className="text-sm font-bold font-mono-num">
                  {formatMealCount(
                    (parseCellOptionalMeal(cellMorningInput) ?? 0) +
                      (parseCellOptionalMeal(cellNoonInput) ?? 0) +
                      (parseCellOptionalMeal(cellNightInput) ?? 0)
                  )}
                </span>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleClearCellEdit}
                  className="min-h-[42px] px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  মুছুন (-)
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCell(null)}
                  className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="flex-[1.5] min-h-[42px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
                >
                  <Save className="w-4 h-4" />
                  আপডেট করুন
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Page 1 Delete Entire Date Row Confirmation Modal */}
      {pendingDeleteDateRow && onDeleteDayMeals && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-date-row-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingDeleteDateRow(null);
          }}
        >
          <div className="bg-white border border-rose-200 rounded-2xl max-w-md w-full p-5 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 border border-rose-200 flex items-center justify-center text-rose-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 id="delete-date-row-title" className="text-base font-bold text-rose-900">
                  এই তারিখের রো ডিলিট করবেন?
                </h3>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  তারিখ:{' '}
                  <strong>
                    {toBnDigits(pendingDeleteDateRow.serial)} · {pendingDeleteDateRow.dayShort} ·{' '}
                    {toBnDigits(pendingDeleteDateRow.displayDate)}
                  </strong>{' '}
                  ({formatBengaliDate(pendingDeleteDateRow.dateStr)})
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-900 leading-relaxed">
              এই তারিখে মোট{' '}
              <strong>{formatMealCount(pendingDeleteDateRow.dayTotal)} টি মিল</strong> এন্ট্রি আছে।
              ডিলিট করলে এই তারিখের সব সদস্যের মিল এন্ট্রি ও আপডেট লগ ডাটাবেস থেকে মুছে যাবে।
            </div>

            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setPendingDeleteDateRow(null)}
                className="flex-1 min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700 transition"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteDayMeals(pendingDeleteDateRow.dateStr);
                  setPendingDeleteDateRow(null);
                }}
                className="flex-[1.5] min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition"
              >
                <Trash2 className="w-4 h-4" />
                হ্যাঁ, রো ডিলিট করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
