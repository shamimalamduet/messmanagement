export type ReportTextFormat = 'whatsapp' | 'email';
export type ColumnAlign = 'left' | 'center' | 'right';

export interface TextTableColumnSpec {
  align: ColumnAlign;
  /** Minimum column width in space units (WhatsApp monospace spaces; auto-scaled for email). */
  minWidth?: number;
  /** Maximum column width in space units (grapheme-safe soft truncation with '…'). */
  maxWidth?: number;
  /** Columns sharing the same equalGroup are forced to the exact same visual width. */
  equalGroup?: string;
}

export interface AlignedTextTableOptions {
  headers?: string[];
  rows: string[][];
  footerRow?: string[];
  columns: TextTableColumnSpec[];
  format?: ReportTextFormat;
  /** Gap between columns in WhatsApp monospace spaces (auto-scaled for email). */
  colGap?: number;
  /** Character used for header/footer horizontal divider lines (default '─'). */
  dividerChar?: string;
  /** Whether to insert a divider line between headers and body rows (default true when headers set). */
  showHeaderDivider?: boolean;
  /** Whether to insert a divider line before footerRow (default true when footerRow set). */
  showFooterDivider?: boolean;
}

export interface AlignedKeyValueOptions {
  format?: ReportTextFormat;
  /** 'colon' renders `label  : value`; 'columns' renders `label      value` (right-aligned values). */
  style?: 'colon' | 'columns';
  footer?: [string, string];
  minLabelWidth?: number;
  maxLabelWidth?: number;
  maxValueWidth?: number;
  minValueWidth?: number;
  colGap?: number;
  dividerChar?: string;
}

const WHATSAPP_MEASURE_FONT =
  '500 16px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", "Noto Sans Bengali", "Hind Siliguri", monospace';
const EMAIL_MEASURE_FONT =
  '400 16px Arial, Helvetica, Roboto, "Noto Sans Bengali", "Hind Siliguri", sans-serif';

/**
 * Calibrated Noto Sans Bengali glyph advance widths (in em) used as fallback
 * when browser canvas measurement is unavailable or Bengali glyphs are missing.
 */
const BN_GLYPH_EM: Record<number, number> = {
  0x0985: 0.89, // অ
  0x0986: 1.16, // আ
  0x0987: 0.53, // ই
  0x0988: 0.69, // ঈ
  0x0989: 0.71, // উ
  0x098a: 0.85, // ঊ
  0x098b: 0.82, // ঋ
  0x098f: 0.76, // এ
  0x0990: 0.88, // ঐ
  0x0993: 0.74, // ও
  0x0994: 0.88, // ঔ
  0x0995: 0.81, // ক
  0x0996: 0.7, // খ
  0x0997: 0.65, // গ
  0x0998: 0.63, // ঘ
  0x0999: 0.73, // ঙ
  0x099a: 0.56, // চ
  0x099b: 0.69, // ছ
  0x099c: 0.92, // জ
  0x099d: 0.79, // ঝ
  0x099e: 1.02, // ঞ
  0x099f: 0.56, // ট
  0x09a0: 0.59, // ঠ
  0x09a1: 0.71, // ড
  0x09a2: 0.56, // ঢ
  0x09a3: 0.62, // ণ
  0x09a4: 0.71, // ত
  0x09a5: 0.65, // থ
  0x09a6: 0.61, // দ
  0x09a7: 0.59, // ধ
  0x09a8: 0.61, // ন
  0x09aa: 0.71, // প
  0x09ab: 0.84, // ফ
  0x09ac: 0.59, // ব
  0x09ad: 0.72, // ভ
  0x09ae: 0.62, // ম
  0x09af: 0.62, // য
  0x09b0: 0.59, // র
  0x09b2: 0.73, // ল
  0x09b6: 0.68, // শ
  0x09b7: 0.64, // ষ
  0x09b8: 0.68, // স
  0x09b9: 0.53, // হ
  0x09ce: 0.53, // ৎ
  0x09dc: 0.71, // ড়
  0x09dd: 0.56, // ঢ়
  0x09df: 0.62, // য়
  0x0982: 0.44, // ং
  0x0983: 0.44, // ঃ
  0x09be: 0.26, // া
  0x09bf: 0.26, // ি
  0x09c0: 0.26, // ী
  0x09c7: 0.35, // ে
  0x09c8: 0.35, // ৈ
  0x09cb: 0.61, // ো (ে + া)
  0x09cc: 0.61, // ৌ (ে + ৗ)
  0x09d7: 0.26, // ৗ
  0x09f3: 0.74, // ৳
};

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

function getTextMeasureCtx(): CanvasRenderingContext2D | null {
  if (cachedMeasureCtx !== undefined) return cachedMeasureCtx;
  if (typeof document === 'undefined') {
    cachedMeasureCtx = null;
    return null;
  }
  try {
    const canvas = document.createElement('canvas');
    cachedMeasureCtx = canvas.getContext('2d');
  } catch {
    cachedMeasureCtx = null;
  }
  return cachedMeasureCtx;
}

function estimateWidthInSpacesFallback(str: string, format: ReportTextFormat): number {
  const isMono = format === 'whatsapp';
  const spaceEm = isMono ? 0.6 : 0.278;
  const chars = Array.from(str);
  let em = 0;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const code = ch.codePointAt(0) ?? 0;

    // Zero-width marks: ZWNJ, ZWJ, nukta, candrabindu, bottom vowel signs
    if (
      code === 0x200c ||
      code === 0x200d ||
      code === 0x09bc ||
      code === 0x0981 ||
      (code >= 0x09c1 && code <= 0x09c4) ||
      code === 0x09e2 ||
      code === 0x09e3
    ) {
      continue;
    }

    // Hasanta (virama) conjunct shaping
    if (code === 0x09cd) {
      const prev = i > 0 ? chars[i - 1].codePointAt(0) ?? 0 : 0;
      const next = i + 1 < chars.length ? chars[i + 1].codePointAt(0) ?? 0 : 0;
      if (next >= 0x0995 && next <= 0x09b9) {
        if (prev === 0x09b0) {
          em = em - (BN_GLYPH_EM[0x09b0] ?? 0.59) + (BN_GLYPH_EM[next] ?? 0.65);
        } else if (next === 0x09af) {
          em += 0.26;
        } else if (next === 0x09b0) {
          em += 0.05;
        } else {
          em += 0.14;
        }
        i++;
      }
      continue;
    }

    // Bengali digits ০-৯ (tabular ~0.59em)
    if (code >= 0x09e6 && code <= 0x09ef) {
      em += 0.59;
      continue;
    }

    if (BN_GLYPH_EM[code] !== undefined) {
      em += BN_GLYPH_EM[code];
      continue;
    }

    if (code >= 0x0980 && code <= 0x09ff) {
      em += 0.65;
      continue;
    }

    if (code === 0x2500 || code === 0x2501) {
      em += 0.6;
      continue;
    }

    if (code === 0x2026) {
      em += isMono ? 0.6 : 0.85;
      continue;
    }

    if (code === 0x2014 || code === 0x2013) {
      em += isMono ? 0.6 : 0.72;
      continue;
    }

    if (code > 0x1f000) {
      em += 1.25;
      continue;
    }

    if (isMono) {
      em += 0.6;
    } else if (code === 0x20) {
      em += 0.278;
    } else if ('.,:;!|ilIjtfr()-'.includes(ch)) {
      em += 0.29;
    } else if (code >= 0x30 && code <= 0x39) {
      em += 0.556;
    } else if (code >= 0x41 && code <= 0x5a) {
      em += 0.67;
    } else {
      em += 0.52;
    }
  }

  return em / spaceEm;
}

export function createSpaceWidthMeasurer(format: ReportTextFormat = 'whatsapp'): (str: string) => number {
  const ctx = getTextMeasureCtx();
  if (ctx) {
    const font = format === 'whatsapp' ? WHATSAPP_MEASURE_FONT : EMAIL_MEASURE_FONT;
    ctx.font = font;
    const spacePx = ctx.measureText('          ').width / 10;
    const shapedMa = ctx.measureText('মা').width;
    const doubleMa = ctx.measureText('মম').width;
    if (spacePx > 0.5 && doubleMa > 0 && shapedMa < doubleMa * 0.96) {
      const cache = new Map<string, number>();
      return (str: string) => {
        const hit = cache.get(str);
        if (hit !== undefined) return hit;
        const w = ctx.measureText(str).width / spacePx;
        cache.set(str, w);
        return w;
      };
    }
  }
  return (str: string) => estimateWidthInSpacesFallback(str, format);
}

export function normalizeCellText(raw: string): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function stripMemberSerial(name: string): string {
  const clean = normalizeCellText(name);
  return clean.replace(/^[০-৯0-9]+\.\s*/, '').trim() || clean;
}

function splitGraphemes(str: string): string[] {
  const intlAny = Intl as unknown as {
    Segmenter?: new (
      locale?: string,
      options?: { granularity: 'grapheme' }
    ) => { segment: (input: string) => Iterable<{ segment: string }> };
  };
  if (typeof intlAny.Segmenter === 'function') {
    const seg = new intlAny.Segmenter('bn', { granularity: 'grapheme' });
    return Array.from(seg.segment(str), (s) => s.segment);
  }
  // Fallback cluster splitter preventing cuts right before Bengali marks/virama
  const chars = Array.from(str);
  const clusters: string[] = [];
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const code = ch.codePointAt(0) ?? 0;
    const isCombining =
      code === 0x200c ||
      code === 0x200d ||
      code === 0x09bc ||
      code === 0x0981 ||
      code === 0x0982 ||
      code === 0x0983 ||
      (code >= 0x09be && code <= 0x09cd) ||
      code === 0x09d7 ||
      code === 0x09e2 ||
      code === 0x09e3;
    const prevEndsWithHasanta =
      clusters.length > 0 && clusters[clusters.length - 1].endsWith('\u09cd');
    if ((isCombining || prevEndsWithHasanta) && clusters.length > 0) {
      clusters[clusters.length - 1] += ch;
    } else {
      clusters.push(ch);
    }
  }
  return clusters;
}

function truncateToSpaceWidth(
  str: string,
  maxWidth: number,
  widthOf: (s: string) => number
): string {
  if (widthOf(str) <= maxWidth) return str;
  const ellipsis = '…';
  const ellW = widthOf(ellipsis);
  const budget = Math.max(0.5, maxWidth - ellW);
  const clusters = splitGraphemes(str);
  let out = '';
  for (const cluster of clusters) {
    const next = out + cluster;
    if (widthOf(next) > budget) break;
    out = next;
  }
  return (out.trimEnd() || clusters[0] || '') + ellipsis;
}

/**
 * Formats a multi-column table into fixed-width space-padded lines using
 * real Bengali glyph widths and cumulative X offsets (zero rounding drift).
 */
export function formatAlignedTextTable(options: AlignedTextTableOptions): string[] {
  const {
    headers,
    rows,
    footerRow,
    columns,
    format = 'whatsapp',
    colGap = 2,
    dividerChar = '─',
    showHeaderDivider = Boolean(headers),
    showFooterDivider = Boolean(footerRow),
  } = options;

  const isEmail = format === 'email';
  const scale = isEmail ? 2.15 : 1;
  const widthOf = createSpaceWidthMeasurer(format);
  const colCount = columns.length;
  const gap = Math.max(1, Math.round(colGap * scale));

  const prepareRow = (rawRow: string[]): string[] =>
    columns.map((col, idx) => {
      const clean = normalizeCellText(rawRow[idx] ?? '');
      if (col.maxWidth !== undefined && col.maxWidth > 0) {
        return truncateToSpaceWidth(clean, col.maxWidth * scale, widthOf);
      }
      return clean;
    });

  const cleanHeader = headers ? prepareRow(headers) : undefined;
  const cleanRows = rows.map(prepareRow);
  const cleanFooter = footerRow ? prepareRow(footerRow) : undefined;

  const allRows: string[][] = [
    ...(cleanHeader ? [cleanHeader] : []),
    ...cleanRows,
    ...(cleanFooter ? [cleanFooter] : []),
  ];

  // Compute raw width per column
  const colWidths = columns.map((col, idx) => {
    const minW = col.minWidth !== undefined ? Math.ceil(col.minWidth * scale) : 1;
    const maxDataW =
      allRows.length > 0 ? Math.max(...allRows.map((r) => widthOf(r[idx] ?? ''))) : 0;
    const raw = Math.max(minW, Math.ceil(maxDataW));
    if (col.maxWidth !== undefined && col.maxWidth > 0) {
      return Math.min(raw, Math.ceil(col.maxWidth * scale));
    }
    return raw;
  });

  // Synchronize widths for columns sharing an equalGroup
  const groupMax = new Map<string, number>();
  columns.forEach((col, idx) => {
    if (!col.equalGroup) return;
    groupMax.set(col.equalGroup, Math.max(groupMax.get(col.equalGroup) ?? 0, colWidths[idx]));
  });
  columns.forEach((col, idx) => {
    if (!col.equalGroup) return;
    colWidths[idx] = groupMax.get(col.equalGroup) ?? colWidths[idx];
  });

  // Cumulative column start/end X offsets
  const colStarts: number[] = [];
  let cursor = 0;
  for (let i = 0; i < colCount; i++) {
    colStarts.push(cursor);
    cursor += colWidths[i] + (i < colCount - 1 ? gap : 0);
  }
  const nominalTotalW = cursor;

  const renderRow = (cells: string[]): string => {
    let line = '';
    for (let i = 0; i < colCount; i++) {
      const cell = cells[i] ?? '';
      const cellW = widthOf(cell);
      const colStart = colStarts[i];
      const colW = colWidths[i];
      const align = columns[i].align;

      let targetLeft = colStart;
      if (align === 'right') {
        targetLeft = colStart + colW - cellW;
      } else if (align === 'center') {
        targetLeft = colStart + (colW - cellW) / 2;
      }

      if (i === 0) {
        const leading = Math.max(0, Math.round(targetLeft));
        line = ' '.repeat(leading) + cell;
      } else {
        const currentW = widthOf(line);
        const spaces = Math.max(1, Math.round(targetLeft - currentW));
        line += ' '.repeat(spaces) + cell;
      }
    }
    return line;
  };

  const renderedHeader = cleanHeader ? renderRow(cleanHeader) : undefined;
  const renderedRows = cleanRows.map(renderRow);
  const renderedFooter = cleanFooter ? renderRow(cleanFooter) : undefined;

  const renderedAll = [
    ...(renderedHeader ? [renderedHeader] : []),
    ...renderedRows,
    ...(renderedFooter ? [renderedFooter] : []),
  ];
  const ruleCharW = Math.max(0.25, widthOf(dividerChar));
  const maxRenderedW = Math.max(nominalTotalW, ...renderedAll.map(widthOf));
  const divider = dividerChar.repeat(Math.max(10, Math.round(maxRenderedW / ruleCharW)));

  const out: string[] = [];
  if (renderedHeader !== undefined) {
    out.push(renderedHeader);
    if (showHeaderDivider) out.push(divider);
  }
  out.push(...renderedRows);
  if (renderedFooter !== undefined) {
    if (showFooterDivider) out.push(divider);
    out.push(renderedFooter);
  }
  return out;
}

/**
 * Formats [label, value] pairs into fixed-width aligned rows using spaces.
 */
export function formatAlignedKeyValueBlock(
  pairs: Array<[string, string]>,
  options?: AlignedKeyValueOptions
): string[] {
  const {
    format = 'whatsapp',
    style = 'colon',
    footer,
    minLabelWidth = 8,
    maxLabelWidth,
    maxValueWidth,
    minValueWidth = 6,
    colGap,
    dividerChar = '─',
  } = options ?? {};

  if (style === 'columns') {
    return formatAlignedTextTable({
      rows: pairs,
      footerRow: footer,
      columns: [
        { align: 'left', minWidth: minLabelWidth, maxWidth: maxLabelWidth },
        { align: 'right', minWidth: minValueWidth, maxWidth: maxValueWidth },
      ],
      format,
      colGap: colGap ?? 2,
      dividerChar,
      showHeaderDivider: false,
      showFooterDivider: Boolean(footer),
    });
  }

  return formatAlignedTextTable({
    rows: pairs.map(([k, v]) => [k, ':', v]),
    footerRow: footer ? [footer[0], ':', footer[1]] : undefined,
    columns: [
      { align: 'left', minWidth: minLabelWidth, maxWidth: maxLabelWidth },
      { align: 'center', minWidth: 1 },
      { align: 'left', minWidth: minValueWidth, maxWidth: maxValueWidth },
    ],
    format,
    colGap: colGap ?? 1,
    dividerChar,
    showHeaderDivider: false,
    showFooterDivider: Boolean(footer),
  });
}

/** Wraps aligned lines in a WhatsApp monospace triple-backtick block (plain lines for email). */
export function wrapCodeBlock(lines: string[], format: ReportTextFormat = 'whatsapp'): string[] {
  if (format === 'email') return lines;
  return ['```', ...lines, '```'];
}
