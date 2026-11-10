import { useEffect } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '@/store/app';
import { Sidebar } from '@/components/layout/Sidebar';
import { SettingsDialog, SignInDialog, Toasts } from '@/components/layout/Dialogs';
import { PdfPanel } from '@/components/pdf/PdfPanel';
import HomePage from '@/pages/Home';
import NewAnalyzePage from '@/pages/NewAnalyze';
import ConversationPage from '@/pages/Conversation';

export default function App() {
  const init = useApp((s) => s.init);
  const pdfOpen = useApp((s) => s.pdf.open);
  const location = useLocation();

  useEffect(() => {
    void init();
  }, [init]);

  // Leaving a conversation closes the PDF panel (homepage / new analyze show no viewer by default).
  const inConversation = location.pathname.startsWith('/c/');
  const closePdf = useApp((s) => s.closePdf);
  useEffect(() => {
    if (!inConversation) closePdf();
  }, [inConversation, closePdf]);

  // Signing in/out or switching accounts changes whose history is shown: go back to the homepage.
  const viewEpoch = useApp((s) => s.viewEpoch);
  const navigate = useNavigate();
  useEffect(() => {
    if (viewEpoch && window.location.pathname.startsWith('/c/')) navigate('/', { replace: true });
  }, [viewEpoch, navigate]);

  const routeKey = location.pathname === '/new' ? `/new-${location.key}` : location.pathname.split('/').slice(0, 3).join('/');

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar />
      <main className="relative flex min-w-0 flex-1 flex-col">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={routeKey}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="flex min-h-0 flex-1 flex-col"
          >
            <Routes location={location}>
              <Route path="/" element={<HomePage />} />
              <Route path="/new" element={<NewAnalyzePage key={location.key} />} />
              <Route path="/c/:id" element={<ConversationPage view="chat" />} />
              <Route path="/c/:id/details" element={<ConversationPage view="details" />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </motion.div>
        </AnimatePresence>
      </main>
      <AnimatePresence>{pdfOpen && inConversation && <PdfPanel />}</AnimatePresence>
      <SignInDialog />
      <SettingsDialog />
      <Toasts />
    </div>
  );
}
