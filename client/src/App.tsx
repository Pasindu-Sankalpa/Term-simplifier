import { useEffect, useMemo, useRef, useState } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { panelWidths, useApp } from '@/store/app';
import { Sidebar } from '@/components/layout/Sidebar';
import { ResizeHandle } from '@/components/layout/ResizeHandle';
import { InfoDialog, SettingsDialog, SignInDialog, Toasts } from '@/components/layout/Dialogs';
import { PdfPanel } from '@/components/pdf/PdfPanel';
import HomePage from '@/pages/Home';
import NewAnalyzePage from '@/pages/NewAnalyze';
import ConversationPage from '@/pages/Conversation';

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max));

// Pixel limits that keep every panel usable, whatever the saved percentages say.
const SIDEBAR_MIN = 200;
const SIDEBAR_MAX = 480;
const DOCUMENT_MIN = 320;
const MAIN_MIN = 360;
const COLLAPSED_SIDEBAR = 64;
/** Releasing the document divider narrower than this closes the panel. */
const DOCUMENT_CLOSE_BELOW = 240;

type Drag = { panel: 'sidebar' | 'document'; px: number; raw: number };

export default function App() {
  const init = useApp((s) => s.init);
  const pdfOpen = useApp((s) => s.pdf.open);
  const openPdf = useApp((s) => s.openPdf);
  const sidebarCollapsed = useApp((s) => s.sidebarCollapsed);
  const sidebarPct = useApp((s) => panelWidths(s).sidebar);
  const documentPct = useApp((s) => panelWidths(s).document);
  const setPanelWidth = useApp((s) => s.setPanelWidth);
  const location = useLocation();

  useEffect(() => {
    void init();
  }, [init]);

  // Leaving a conversation closes the PDF panel (homepage / new analyze show no viewer by default).
  const inConversation = location.pathname.startsWith('/c/');
  const conversationId = inConversation ? location.pathname.split('/')[2] : null;
  const closePdf = useApp((s) => s.closePdf);
  useEffect(() => {
    if (!inConversation) closePdf();
  }, [inConversation, closePdf]);

  // Signing in/out or switching accounts changes whose history is shown: go back to the homepage.
  // Only when viewEpoch itself changes. `navigate` gets a new identity on every navigation, so
  // without this check every later click on a chat would be sent back home as well.
  const viewEpoch = useApp((s) => s.viewEpoch);
  const navigate = useNavigate();
  const handledEpoch = useRef(viewEpoch);
  useEffect(() => {
    if (viewEpoch === handledEpoch.current) return;
    handledEpoch.current = viewEpoch;
    if (window.location.pathname.startsWith('/c/')) navigate('/', { replace: true });
  }, [viewEpoch, navigate]);

  // ── Panel widths: saved as % of the window, shown in px within limits ──
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null); // the latest drag, for the pointer-up handler

  const sidebarMax = Math.min(SIDEBAR_MAX, vw * 0.4);
  const sidebarPx = drag?.panel === 'sidebar' ? drag.px : clamp((sidebarPct / 100) * vw, SIDEBAR_MIN, sidebarMax);
  const sidebarShown = sidebarCollapsed ? COLLAPSED_SIDEBAR : sidebarPx;
  const documentMax = vw - sidebarShown - MAIN_MIN;
  const documentPx = drag?.panel === 'document' ? drag.px : clamp((documentPct / 100) * vw, DOCUMENT_MIN, documentMax);

  const updateDrag = (d: Drag) => {
    dragRef.current = d;
    setDrag(d);
  };
  const dragSidebar = (x: number) => updateDrag({ panel: 'sidebar', raw: x, px: clamp(x, SIDEBAR_MIN, sidebarMax) });
  const dragDocument = (x: number) => {
    const raw = vw - x;
    // Dragging the divider out from the right edge opens the document at the dragged width.
    if (!pdfOpen) {
      if (raw < 120 || !conversationId) return;
      openPdf(conversationId);
    }
    updateDrag({ panel: 'document', raw, px: clamp(raw, 200, documentMax) });
  };
  const endDrag = () => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    if (d.panel === 'sidebar') setPanelWidth('sidebar', (d.px / vw) * 100);
    else if (d.raw < DOCUMENT_CLOSE_BELOW) closePdf();
    else setPanelWidth('document', (clamp(d.px, DOCUMENT_MIN, documentMax) / vw) * 100);
  };

  const routeKey = location.pathname === '/new' ? `/new-${location.key}` : location.pathname.split('/').slice(0, 3).join('/');
  // Same element while the location is unchanged, so dragging a divider doesn't re-render the page.
  const page = useMemo(
    () => (
      <Routes location={location}>
        <Route path="/" element={<HomePage />} />
        <Route path="/new" element={<NewAnalyzePage key={location.key} />} />
        <Route path="/c/:id" element={<ConversationPage view="chat" />} />
        <Route path="/c/:id/details" element={<ConversationPage view="details" />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
    ),
    [location],
  );

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar width={sidebarPx} resizing={drag?.panel === 'sidebar'} />
      {!sidebarCollapsed && (
        <ResizeHandle label="Resize sidebar" onDrag={dragSidebar} onDragEnd={endDrag} onReset={() => setPanelWidth('sidebar', null)} active={drag?.panel === 'sidebar'} />
      )}
      <main className="relative flex min-w-0 flex-1 flex-col">
        {/* Each page fades in with a CSS animation and replaces the previous one at once. There is no
            exit animation to wait for, so a delayed or missed animation can never leave this area blank. */}
        <div key={routeKey} className="flex min-h-0 flex-1 flex-col animate-fade-up motion-reduce:animate-none">
          {page}
        </div>
      </main>
      {conversationId && (
        <ResizeHandle
          label="Resize document panel"
          onDrag={dragDocument}
          onDragEnd={endDrag}
          onReset={() => setPanelWidth('document', null)}
          active={drag?.panel === 'document'}
          toggle={{
            icon: pdfOpen ? <ChevronRight /> : <ChevronLeft />,
            title: pdfOpen ? 'Close document' : 'Open document',
            onClick: () => (pdfOpen ? closePdf() : openPdf(conversationId)),
            align: pdfOpen ? 'center' : 'left',
          }}
        />
      )}
      <AnimatePresence>{pdfOpen && inConversation && <PdfPanel width={documentPx} resizing={drag?.panel === 'document'} />}</AnimatePresence>
      <SignInDialog />
      <SettingsDialog />
      <InfoDialog />
      <Toasts />
    </div>
  );
}
