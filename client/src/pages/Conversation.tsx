// An analysis conversation: results card + chat (view="chat") or the detailed findings (view="details").
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CircleAlert, FileText, PanelRight } from 'lucide-react';
import type { ConversationDetail, Finding, Message, Reference } from '@shared/types';
import { askQuestion } from '@/lib/api';
import { loadDetail, peekDetail, putDetail, scrollPositions } from '@/lib/cache';
import { uid } from '@/lib/utils';
import { selectedModel, useApp } from '@/store/app';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { ResultsCard } from '@/components/analysis/ResultsCard';
import { DetailsView } from '@/components/analysis/DetailsView';
import { ChatInput, ChatMessages, SUGGESTIONS } from '@/components/chat/Chat';

export default function ConversationPage({ view }: { view: 'chat' | 'details' }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { store, sessionReady, openReference, openPdf, touchConversation, toast, conversations, pdf } = useApp();
  const [conv, setConv] = useState<ConversationDetail | null>(() => peekDetail(store, id));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedId = pdf.open && pdf.target?.conversationId === id ? pdf.target.findingId : undefined;

  // Load (cached) conversation; keep the sidebar title in sync after renames.
  useEffect(() => {
    if (!sessionReady) return; // don't look in the wrong account's history while the session loads
    let alive = true;
    setError(null);
    setConv(peekDetail(store, id));
    loadDetail(store, id)
      .then((d) => alive && (d ? setConv(d) : setError('This conversation could not be found.')))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [store, id, sessionReady]);
  const title = conversations.find((c) => c.id === id)?.title;

  // Detailed analysis shows the PDF alongside.
  useEffect(() => {
    if (view === 'details' && conv) openPdf(conv.id);
  }, [view, conv?.id, openPdf]); // eslint-disable-line react-hooks/exhaustive-deps

  // Restore scroll position per conversation/view.
  const scrollKey = `${id}:${view}`;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !conv) return;
    const saved = scrollPositions.get(scrollKey);
    el.scrollTop = saved ?? (view === 'chat' && conv.messages.length ? el.scrollHeight : 0);
  }, [scrollKey, conv?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectFinding = useCallback(
    (f: Finding) => openReference({ conversationId: id, pageNumber: f.pageNumber, quote: f.originalText, boundingBox: f.boundingBox, findingId: f.id }),
    [id, openReference],
  );
  const selectRef = useCallback((r: Reference) => openReference({ conversationId: id, pageNumber: r.pageNumber, quote: r.quote || undefined }), [id, openReference]);

  async function send(text: string) {
    if (!conv) return;
    const userMsg: Message = { id: uid(), role: 'user', content: text, references: [], createdAt: new Date().toISOString() };
    const history = conv.messages.map((m) => ({ role: m.role, content: m.content }));
    const withUser = { ...conv, messages: [...conv.messages, userMsg] };
    setConv(withUser);
    setPending(true);
    requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }));
    try {
      const r = await askQuestion({
        question: text,
        history,
        pages: conv.document.pages.map((p) => ({ pageNumber: p.pageNumber, text: p.text })),
        context: { companyName: conv.companyName, documentType: conv.documentType, findings: conv.findings.map((f) => ({ title: f.title, pageNumber: f.pageNumber, category: f.category })) },
        model: selectedModel(useApp.getState()),
      });
      const reply: Message = { id: uid(), role: 'assistant', content: r.answer, references: r.references, insufficient: r.insufficient, createdAt: new Date().toISOString() };
      const next = { ...withUser, messages: [...withUser.messages, reply], updatedAt: reply.createdAt };
      setConv(next);
      putDetail(store, next);
      touchConversation(id);
      await store.appendMessages(id, [userMsg, reply]);
    } catch (err) {
      toast((err as Error).message, 'error');
      const failed: Message = { id: uid(), role: 'assistant', content: `Sorry — I couldn't answer that: ${(err as Error).message}`, references: [], createdAt: new Date().toISOString() };
      setConv({ ...withUser, messages: [...withUser.messages, failed] });
    } finally {
      setPending(false);
      requestAnimationFrame(() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' }));
    }
  }

  if (error) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
        <CircleAlert className="size-8 text-bad" />
        <p className="font-medium">{error}</p>
        <Button variant="outline" onClick={() => navigate('/')}>Back to Home</Button>
      </div>
    );
  }

  const header = (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b px-4">
      <FileText className="size-4 text-muted-foreground" />
      <span className="truncate text-sm font-medium">{title ?? conv?.title ?? 'Loading…'}</span>
      {conv && <span className="hidden truncate text-xs text-muted-foreground md:inline">· {conv.document.originalFileName}</span>}
      <div className="flex-1" />
      {conv && !pdf.open && (
        <Button variant="ghost" size="sm" onClick={() => openPdf(conv.id)} className="text-muted-foreground"><PanelRight /> Document</Button>
      )}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {header}
      <div ref={scrollRef} onScroll={(e) => scrollPositions.set(scrollKey, e.currentTarget.scrollTop)} className="scrollbar-thin min-h-0 flex-1 overflow-y-auto">
        {!conv ? (
          <div className="mx-auto max-w-3xl space-y-4 p-6">
            <Skeleton className="h-24 rounded-2xl" />
            {[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-14 rounded-xl" />)}
          </div>
        ) : view === 'details' ? (
          <DetailsView conv={conv} selectedId={selectedId} onSelect={selectFinding} onBack={() => navigate(`/c/${id}`)} />
        ) : (
          <div className="mx-auto w-full max-w-3xl px-4 pb-8 pt-6 md:px-6">
            <ResultsCard conv={conv} selectedId={selectedId} onSelect={selectFinding} onViewMore={() => navigate(`/c/${id}/details`)} />
            <div className="mt-8">
              {conv.messages.length === 0 && !pending && (
                <div>
                  <p className="mb-3 text-sm text-muted-foreground">Ask a question about this document — answers cite the pages they come from.</p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {SUGGESTIONS.map((s) => (
                      <button key={s} onClick={() => void send(s)} className="rounded-xl border bg-card/60 px-3.5 py-2.5 text-left text-sm text-foreground/80 transition hover:border-primary/40 hover:bg-accent">
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <ChatMessages messages={conv.messages} pending={pending} onRef={selectRef} />
            </div>
          </div>
        )}
      </div>
      {conv && view === 'chat' && (
        <div className="shrink-0 px-4 pb-4 pt-2 md:px-6">
          <div className="mx-auto max-w-3xl">
            <ChatInput onSend={(t) => void send(t)} disabled={pending} />
            <p className="mt-2 text-center text-[11px] text-muted-foreground">Answers are generated from this document only and are not legal advice.</p>
          </div>
        </div>
      )}
    </div>
  );
}
