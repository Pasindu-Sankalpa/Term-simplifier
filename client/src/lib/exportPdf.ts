// Builds a clean, text-based PDF of an analysis (selectable text, light colors in any theme):
// "top" = the results card (summary + top findings), "all" = every finding grouped by category.
// jsPDF is loaded only when someone downloads.
import type { ConversationDetail, Finding, Grade } from '@shared/types';
import { CATEGORIES } from '@shared/types';
import { docTypeLabel, gradeMeta, severityRank, toneOf, type Tone } from '@/lib/utils';

type RGB = [number, number, number];

const TONE_RGB: Record<Tone, RGB> = { good: [16, 185, 129], bad: [239, 68, 68], warn: [245, 158, 11], info: [156, 163, 175] };
const GRADE_RGB: Record<Grade, RGB> = { A: [16, 185, 129], B: [132, 204, 22], C: [251, 191, 36], D: [249, 115, 22], E: [239, 68, 68], F: [153, 27, 27] };
const INK: RGB = [19, 32, 27];
const BODY: RGB = [67, 82, 76];
const MUTED: RGB = [95, 111, 104];
const RULE: RGB = [220, 229, 224];

/** The built-in PDF fonts cover Latin-1 only: swap typographic marks for plain ones and drop the rest. */
const clean = (s: string | undefined | null) =>
  (s ?? '')
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/[   ]/g, ' ')
    .replace(/[•●·]/g, '-')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA1-\xFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Terms Simplifier';

export async function downloadFindingsPdf(conv: ConversationDetail, mode: 'top' | 'all') {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 18; // page margin
  const CW = W - 2 * M; // content width
  const BOTTOM = H - 18; // leave room for the footer
  const PT = 0.3528; // mm per point
  const lineH = (size: number) => size * 1.3 * PT;
  let y = M;

  const font = (size: number, style: 'normal' | 'bold' | 'italic' | 'bolditalic' = 'normal', color: RGB = BODY) => {
    doc.setFont('helvetica', style);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  /** Wraps text to a width with the current font; returns the lines. */
  const wrap = (s: string, width: number): string[] => doc.splitTextToSize(clean(s), width);
  const newPageIfNeeded = (height: number) => {
    if (y + height > BOTTOM) {
      doc.addPage();
      y = M;
    }
  };
  const paragraph = (s: string, size: number, style: 'normal' | 'bold' | 'italic' = 'normal', color: RGB = BODY, x = M, width = CW) => {
    font(size, style, color);
    for (const line of wrap(s, width)) {
      newPageIfNeeded(lineH(size));
      doc.text(line, x, y, { baseline: 'top' });
      y += lineH(size);
    }
  };

  // ── Header ──
  const badge = 20;
  font(8, 'bold', MUTED);
  doc.text('TERMS SIMPLIFIER  -  ANALYSIS REPORT', M, y, { baseline: 'top', charSpace: 0.4 });
  y += 6;
  const headWidth = CW - badge - 6;
  font(20, 'bold', INK);
  for (const line of wrap(conv.companyName || conv.title, headWidth)) {
    doc.text(line, M, y, { baseline: 'top' });
    y += lineH(20);
  }
  const subtitle = [docTypeLabel(conv.documentType), conv.documentTitle && conv.documentTitle !== docTypeLabel(conv.documentType) ? conv.documentTitle : '', `${conv.document.pages.length} pages`]
    .filter(Boolean)
    .join(' - ');
  paragraph(subtitle, 10, 'normal', MUTED, M, headWidth);
  const analyzed = new Date(conv.createdAt);
  paragraph(`Analyzed ${Number.isNaN(analyzed.getTime()) ? '' : analyzed.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}  -  File: ${conv.document.originalFileName}`, 9, 'normal', MUTED, M, headWidth);

  // Grade badge, top right.
  const bx = W - M - badge;
  const by = M + 6;
  doc.setFillColor(...GRADE_RGB[conv.grade]);
  doc.roundedRect(bx, by, badge, badge, 3, 3, 'F');
  font(24, 'bold', conv.grade === 'F' ? [244, 247, 245] : INK);
  doc.text(conv.grade, bx + badge / 2, by + badge / 2, { align: 'center', baseline: 'middle' });
  font(7.5, 'normal', MUTED);
  doc.text(wrap(gradeMeta[conv.grade].label, 40), W - M, by + badge + 3, { align: 'right', baseline: 'top' });
  y = Math.max(y, by + badge + 10) + 2;

  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.3);
  doc.line(M, y, W - M, y);
  y += 6;

  // ── Summary and counts ──
  if (conv.summary) {
    paragraph('Summary', 11, 'bold', INK);
    y += 1;
    paragraph(conv.summary, 10);
    y += 4;
  }
  const count = (c: Finding['classification']) => conv.findings.filter((f) => f.classification === c).length;
  const top = conv.findings.filter((f) => f.isTop);
  paragraph(
    `${conv.findings.length} findings: ${count('negative')} negative, ${count('neutral')} neutral, ${count('positive')} positive.` +
      (mode === 'top' ? ` Showing the top ${top.length}.` : ''),
    9,
    'normal',
    MUTED,
  );
  y += 5;

  // ── Findings ──
  const drawFinding = (f: Finding, number?: number) => {
    const x = M + 5;
    const width = CW - 5;
    font(11, 'bold');
    const title = wrap(`${number ? `${number}. ` : ''}${f.title}`, width);
    font(8.5);
    const meta = wrap([cap(f.classification), `${cap(f.severity)} severity`, f.category, `Page ${f.pageNumber}`, f.section].filter(Boolean).join('  -  '), width);
    font(10);
    const explanation = f.description ? wrap(f.description, width) : [];
    font(9.5, 'italic');
    const quote = f.originalText ? wrap(`"${clean(f.originalText)}"`, width - 4) : [];
    const height =
      title.length * lineH(11) + 1 + meta.length * lineH(8.5) + (explanation.length ? 2 + explanation.length * lineH(10) : 0) + (quote.length ? 2 + quote.length * lineH(9.5) : 0);

    newPageIfNeeded(height + 2);
    doc.setFillColor(...TONE_RGB[toneOf(f)]);
    doc.rect(M, y, 1.4, height, 'F');
    let cy = y;
    const put = (lines: string[], size: number, style: 'normal' | 'bold' | 'italic', color: RGB, dx = 0) => {
      font(size, style, color);
      for (const line of lines) {
        doc.text(line, x + dx, cy, { baseline: 'top' });
        cy += lineH(size);
      }
    };
    put(title, 11, 'bold', INK);
    cy += 1;
    put(meta, 8.5, 'normal', MUTED);
    if (explanation.length) {
      cy += 2;
      put(explanation, 10, 'normal', BODY);
    }
    if (quote.length) {
      cy += 2;
      put(quote, 9.5, 'italic', MUTED, 4);
    }
    y += height + 6;
  };

  const sectionHeading = (s: string) => {
    newPageIfNeeded(lineH(10) + 14);
    font(10, 'bold', [11, 117, 83]);
    doc.text(clean(s).toUpperCase(), M, y, { baseline: 'top', charSpace: 0.3 });
    y += lineH(10) + 3;
  };

  if (mode === 'top') {
    sectionHeading(`Top ${top.length} findings`);
    top.forEach((f, i) => drawFinding(f, i + 1));
  } else {
    const order = [...CATEGORIES] as string[];
    const groups = new Map<string, Finding[]>();
    for (const f of conv.findings) groups.set(f.category, [...(groups.get(f.category) ?? []), f]);
    const sorted = [...groups.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
    for (const [category, findings] of sorted) {
      sectionHeading(`${category} (${findings.length})`);
      [...findings].sort((a, b) => severityRank[b.severity] - severityRank[a.severity]).forEach((f) => drawFinding(f));
      y += 2;
    }
  }

  // ── Footer on every page ──
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...RULE);
    doc.line(M, H - 13, W - M, H - 13);
    font(7.5, 'normal', MUTED);
    doc.text('Generated by Terms Simplifier. AI-generated summary; not legal advice. Check the quoted text in the original document.', M, H - 9, { baseline: 'top' });
    doc.text(`Page ${i} of ${pages}`, W - M, H - 9, { baseline: 'top', align: 'right' });
  }

  doc.save(`${fileSafe(conv.companyName || conv.title)} - ${mode === 'top' ? 'Top findings' : 'All findings'}.pdf`);
}
