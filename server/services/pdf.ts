// PDF text extraction with page-level text and item positions (for offsets + bounding boxes).
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { BoundingBox, DocumentPage, Rect } from '../../shared/types';

interface PositionedItem { start: number; end: number; rect: Rect }
export interface ExtractedPage extends DocumentPage { items: PositionedItem[] }

export class PdfError extends Error {}

export async function extractPdf(data: Uint8Array): Promise<ExtractedPage[]> {
  if (data.length < 5 || Buffer.from(data.subarray(0, 5)).toString('latin1') !== '%PDF-') {
    throw new PdfError('This file is not a valid PDF.');
  }
  let doc;
  try {
    doc = await getDocument({ data, isEvalSupported: false, useSystemFonts: true, disableFontFace: true, verbosity: 0 }).promise;
  } catch (err) {
    const msg = (err as Error).name === 'PasswordException' ? 'This PDF is password-protected.' : 'This PDF appears to be corrupted and could not be read.';
    throw new PdfError(msg);
  }

  const pages: ExtractedPage[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    let text = '';
    const items: PositionedItem[] = [];
    let prev: { x2: number; y: number; h: number; eol: boolean } | null = null;
    for (const it of content.items) {
      if (!('str' in it)) continue;
      const [x, y] = [it.transform[4], it.transform[5]];
      const h = it.height || Math.abs(it.transform[3]) || 10;
      // Insert a separator only where the PDF layout implies one (pdf.js items can split words).
      if (prev && !prev.eol && it.str && !/\s$/.test(text) && !/^\s/.test(it.str)) {
        if (Math.abs(y - prev.y) > prev.h * 0.6) text += '\n';
        else if (x - prev.x2 > h * 0.15) text += ' ';
      }
      const start = text.length;
      text += it.str;
      const [x1, y1] = viewport.convertToViewportPoint(x, y);
      const [x2, y2] = viewport.convertToViewportPoint(x + it.width, y + h);
      items.push({ start, end: text.length, rect: { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) } });
      if (it.hasEOL) text += '\n';
      if (it.str || it.hasEOL) prev = { x2: x + it.width, y, h, eol: it.hasEOL };
    }
    pages.push({ pageNumber: n, text: text.replace(/[ \t]+\n/g, '\n'), width: viewport.width, height: viewport.height, items });
    page.cleanup();
  }
  await doc.destroy();

  const totalChars = pages.reduce((s, p) => s + p.text.trim().length, 0);
  if (totalChars < 200) throw new PdfError('No readable text was found in this PDF (it may be empty or a scanned image).');
  return pages;
}

/** Union rectangles of all text items overlapping [start, end), merged per line. */
export function boundingBoxFor(page: ExtractedPage, start: number, end: number): BoundingBox | null {
  const rects = page.items.filter((i) => i.end > start && i.start < end && i.rect.w > 0).map((i) => i.rect);
  if (!rects.length) return null;
  const lines: Rect[] = [];
  for (const r of rects) {
    const line = lines.find((l) => Math.abs(l.y - r.y) < r.h * 0.5);
    if (line) {
      const x2 = Math.max(line.x + line.w, r.x + r.w);
      line.x = Math.min(line.x, r.x);
      line.w = x2 - line.x;
      line.h = Math.max(line.h, r.h);
    } else lines.push({ ...r });
  }
  const round = (v: number) => Math.round(v * 10) / 10;
  return { pageWidth: page.width, pageHeight: page.height, rects: lines.map((l) => ({ x: round(l.x), y: round(l.y), w: round(l.w), h: round(l.h) })) };
}
