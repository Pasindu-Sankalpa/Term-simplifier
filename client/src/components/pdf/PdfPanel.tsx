// Right-side PDF viewer: lazy page rendering, zoom, page navigation, text search and reference highlighting.
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import { ChevronDown, ChevronUp, LoaderCircle, Search, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { ConversationDetail, DocumentPage } from '@shared/types';
import { locateQuote } from '@shared/text';
import { loadDetail, loadPdf } from '@/lib/cache';
import { useApp, type PdfTarget } from '@/store/app';
import { Button } from '@/components/ui/button';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

const GAP = 12;
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** width: panel width in px (set by dragging its divider); resizing: follow the pointer without animating. */
export function PdfPanel({ width: panelWidth, resizing }: { width: number; resizing: boolean }) {
  const { store, pdf, closePdf } = useApp();
  const conversationId = pdf.conversationId!;
  const target = pdf.target?.conversationId === conversationId ? pdf.target : null;

  const [blob, setBlob] = useState<Blob | null>(null);
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(600);
  const [currentPage, setCurrentPage] = useState(1);
  const [query, setQuery] = useState('');
  const [searchIdx, setSearchIdx] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const pageRefs = useRef(new Map<number, HTMLDivElement>());

  useEffect(() => {
    let alive = true;
    setBlob(null);
    setError(null);
    Promise.all([loadPdf(store, conversationId), loadDetail(store, conversationId)])
      .then(([b, d]) => alive && (setBlob(b), setDetail(d)))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [store, conversationId]);

  // Track available width for fit-to-width scaling.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    // Debounced so pages don't re-render on every frame while the panel slides open.
    let t: ReturnType<typeof setTimeout>;
    const ro = new ResizeObserver(([e]) => {
      clearTimeout(t);
      t = setTimeout(() => setWidth(e.contentRect.width), 120);
    });
    ro.observe(el);
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, []);

  const pages: DocumentPage[] = detail?.document.pages ?? [];
  const sizeOf = (n: number) => pages[n - 1] ?? pages[0] ?? { width: 612, height: 792 };
  const baseWidth = Math.max(...(pages.length ? pages.map((p) => p.width) : [612]));
  const scale = (Math.max(200, width - 32) / baseWidth) * zoom;

  // Search over the extracted page text.
  const matches = useMemo(() => {
    const q = query.trim();
    if (q.length < 2) return [] as number[];
    const re = new RegExp(escapeRe(q).replace(/\s+/g, '\\s+'), 'i');
    return pages.filter((p) => re.test(p.text)).map((p) => p.pageNumber);
  }, [query, pages]);
  useEffect(() => setSearchIdx(0), [query]);

  const scrollToPage = useCallback((n: number, smooth = true) => {
    const el = pageRefs.current.get(n);
    if (el && scroller.current) scroller.current.scrollTo({ top: el.offsetTop - 8, behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  useEffect(() => {
    if (matches.length) scrollToPage(matches[searchIdx % matches.length]);
  }, [matches, searchIdx, scrollToPage]);

  // Jump to the referenced page whenever a finding / citation is clicked.
  useEffect(() => {
    if (target && numPages) scrollToPage(target.pageNumber, true);
  }, [target?.nonce, numPages]); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const mid = el.scrollTop + el.clientHeight / 3;
    let page = 1;
    for (const [n, div] of pageRefs.current) if (div.offsetTop <= mid) page = Math.max(page, n);
    setCurrentPage(page);
  };

  return (
    <motion.aside
      initial={{ width: 0, opacity: 0 }}
      animate={{ width: panelWidth, opacity: 1 }}
      exit={{ width: 0, opacity: 0 }}
      transition={resizing ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 40 }}
      className="relative flex h-full min-w-0 shrink-0 flex-col overflow-hidden border-l bg-muted/30"
    >
      {/* Toolbar */}
      <div className="flex h-12 shrink-0 items-center gap-1 border-b bg-background px-2">
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <Button variant="ghost" size="icon-sm" disabled={currentPage <= 1} onClick={() => scrollToPage(currentPage - 1)} title="Previous page"><ChevronUp /></Button>
          <input
            value={currentPage}
            onChange={(e) => {
              const n = Number(e.target.value);
              if (n >= 1 && n <= numPages) scrollToPage(n, false);
            }}
            className="h-7 w-9 rounded-md border bg-transparent text-center text-xs text-foreground outline-none focus:border-primary/60"
            aria-label="Page number"
          />
          <span>/ {numPages || '–'}</span>
          <Button variant="ghost" size="icon-sm" disabled={currentPage >= numPages} onClick={() => scrollToPage(currentPage + 1)} title="Next page"><ChevronDown /></Button>
        </div>
        <div className="mx-1 h-5 w-px bg-border" />
        <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)))} title="Zoom out"><ZoomOut /></Button>
        <button onClick={() => setZoom(1)} className="w-11 text-center text-xs text-muted-foreground hover:text-foreground" title="Fit width">{Math.round(zoom * 100)}%</button>
        <Button variant="ghost" size="icon-sm" onClick={() => setZoom((z) => Math.min(3, +(z + 0.15).toFixed(2)))} title="Zoom in"><ZoomIn /></Button>
        <div className="relative ml-auto flex items-center">
          <Search className="absolute left-2 size-3.5 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && matches.length && setSearchIdx((i) => (i + (e.shiftKey ? matches.length - 1 : 1)) % matches.length)}
            placeholder="Search document"
            className="h-8 w-40 rounded-lg border bg-transparent pl-7 pr-14 text-xs outline-none transition focus:w-52 focus:border-primary/60"
          />
          {query.trim().length >= 2 && (
            <span className="absolute right-2 text-[10px] text-muted-foreground">{matches.length ? `${(searchIdx % matches.length) + 1}/${matches.length} pg` : '0'}</span>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={closePdf} title="Close document"><X /></Button>
      </div>

      {/* Pages */}
      <div ref={scroller} onScroll={onScroll} className="scrollbar-thin relative min-h-0 flex-1 overflow-auto px-4 py-3">
        {error ? (
          <p className="p-6 text-center text-sm text-bad">{error}</p>
        ) : !blob || !detail ? (
          <div className="flex h-full items-center justify-center text-muted-foreground"><LoaderCircle className="size-6 animate-spin" /></div>
        ) : (
          <Document
            file={blob}
            onLoadSuccess={(d) => setNumPages(d.numPages)}
            onLoadError={(e) => setError(`Could not open the PDF: ${e.message}`)}
            loading={<div className="flex justify-center py-20 text-muted-foreground"><LoaderCircle className="size-6 animate-spin" /></div>}
            className="flex flex-col items-center"
          >
            {Array.from({ length: numPages }, (_, i) => i + 1).map((n) => (
              <PageSlot
                key={n}
                pageNumber={n}
                scale={scale}
                size={sizeOf(n)}
                target={target?.pageNumber === n ? target : null}
                query={query.trim().length >= 2 ? query.trim() : ''}
                root={scroller}
                register={(el) => (el ? pageRefs.current.set(n, el) : pageRefs.current.delete(n))}
              />
            ))}
          </Document>
        )}
      </div>
    </motion.aside>
  );
}

interface SlotProps {
  pageNumber: number;
  scale: number;
  size: { width: number; height: number };
  target: PdfTarget | null;
  query: string;
  root: React.RefObject<HTMLDivElement>;
  register: (el: HTMLDivElement | null) => void;
}

const PageSlot = memo(function PageSlot({ pageNumber, scale, size, target, query, root, register }: SlotProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);
  const [items, setItems] = useState<{ str?: string }[] | null>(null);
  const scrolledFor = useRef<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { root: root.current, rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);
  useEffect(() => {
    if (target) setVisible(true);
  }, [target]);

  // Map the quote onto text-layer items: per item, the [start, end) characters to highlight.
  const ranges = useMemo(() => {
    if (!target?.quote || !items) return null;
    let full = '';
    const starts = items.map((it) => {
      const s = full.length;
      full += it.str ?? '';
      return s;
    });
    const loc = locateQuote(full, target.quote);
    if (!loc) return null;
    const m = new Map<number, [number, number]>();
    items.forEach((it, i) => {
      const s = starts[i], e = s + (it.str?.length ?? 0);
      if (e > loc.start && s < loc.end) m.set(i, [Math.max(0, loc.start - s), Math.min(e, loc.end) - s]);
    });
    return m;
  }, [target?.quote, target?.nonce, items]); // eslint-disable-line react-hooks/exhaustive-deps

  const textRenderer = useCallback(
    ({ str, itemIndex }: { str: string; itemIndex: number }) => {
      const r = ranges?.get(itemIndex);
      let html = r
        ? `${escapeHtml(str.slice(0, r[0]))}<mark class="ts-hl">${escapeHtml(str.slice(r[0], r[1]))}</mark>${escapeHtml(str.slice(r[1]))}`
        : escapeHtml(str);
      if (query && !r) html = html.replace(new RegExp(escapeRe(escapeHtml(query)), 'gi'), (m) => `<mark class="ts-search">${m}</mark>`);
      return html;
    },
    [ranges, query],
  );

  const onTextRendered = () => {
    if (!target || scrolledFor.current === target.nonce) return;
    const mark = ref.current?.querySelector('mark.ts-hl, .ts-box');
    if (mark) {
      scrolledFor.current = target.nonce;
      mark.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  };

  const showBoxes = target && items && !ranges && target.boundingBox?.rects.length;
  useEffect(() => {
    if (showBoxes) onTextRendered();
  }); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      ref={(el) => {
        ref.current = el;
        register(el);
      }}
      data-page={pageNumber}
      className="relative mb-3 overflow-hidden rounded-sm bg-white shadow-md ring-1 ring-black/5 transition-shadow"
      style={{ width: size.width * scale, height: size.height * scale, marginBottom: GAP, boxShadow: target ? '0 0 0 3px rgba(234,179,8,0.55)' : undefined }}
    >
      {visible ? (
        <Page
          pageNumber={pageNumber}
          scale={scale}
          renderAnnotationLayer={false}
          onGetTextSuccess={(tc) => setItems(tc.items as { str?: string }[])}
          customTextRenderer={textRenderer}
          onRenderTextLayerSuccess={onTextRendered}
          loading={<div style={{ width: size.width * scale, height: size.height * scale }} />}
        />
      ) : null}
      {showBoxes &&
        target!.boundingBox!.rects.map((r, i) => {
          const k = scale * (size.width / target!.boundingBox!.pageWidth);
          return <div key={i} className="ts-box" style={{ left: r.x * k - 2, top: r.y * k - 2, width: r.w * k + 4, height: r.h * k + 4 }} />;
        })}
      <span className="pointer-events-none absolute bottom-1.5 right-2 rounded bg-black/50 px-1.5 py-0.5 text-[10px] text-white">{pageNumber}</span>
    </div>
  );
});
