// An analysis conversation: results card + chat (view="chat") or the detailed findings (view="details").
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CircleAlert, Download, FileText, ListTree, LoaderCircle, MessageSquare, PanelRight } from 'lucide-react';
import type { ChatFinding, ConversationDetail, Finding, Message, Reference } from '@shared/types';
import { askQuestion } from '@/lib/api';
import { loadDetail, peekDetail, putDetail, scrollPositions } from '@/lib/cache';
import { cn, uid } from '@/lib/utils';
import { selectedModel, useApp } from '@/store/app';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import { ResultsCard } from '@/components/analysis/ResultsCard';
import { DetailsView } from '@/components/analysis/DetailsView';
import { ChatInput, ChatMessages, SUGGESTIONS } from '@/components/chat/Chat';

/** Every finding with its evidence, numbered 1–5 for the top findings in the order the results card shows them. */
function chatFindings(conv: ConversationDetail): ChatFinding[] {
  const topIds = conv.findings.filter((f) => f.isTop).map((f) => f.id);
  return conv.findings.map((f) => ({
    title: f.title,
    description: f.description,
    quote: f.originalText,
    section: f.section,
    pageNumber: f.pageNumber,
    category: f.category,
    classification: f.classification,
    severity: f.severity,
    topRank: topIds.includes(f.id) ? topIds.indexOf(f.id) + 1 : null,
  }));
}

export default function ConversationPage({ view }: { view: 'chat' | 'details' }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { store, sessionReady, openReference, openPdf, touchConversation, toast, conversations, pdf } = useApp();
  const [conv, setConv] = useState<ConversationDetail | null>(() => peekDetail(store, id));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [exporting, setExporting] = useState(false);

  /** Chat view → the results card (summary + top findings); All findings → every finding. */
  async function downloadPdf() {
    if (!conv || exporting) return;
    setExporting(true);
    try {
      const { downloadFindingsPdf } = await import('@/lib/exportPdf');
      await downloadFindingsPdf(conv, view === 'details' ? 'all' : 'top');
    } catch (err) {
      toast(`Couldn't create the PDF: ${(err as Error).message}`, 'error');
    } finally {
      setExporting(false);
    }
  }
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
        context: { companyName: conv.companyName, documentType: conv.documentType, findings: chatFindings(conv) },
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
      {/* Always visible (the header doesn't scroll), so the views can be switched from anywhere. */}
      {conv && (
        <div role="tablist" aria-label="View" className="flex shrink-0 items-center rounded-lg border bg-muted/40 p-0.5">
          {([
            ['chat', 'Chat', MessageSquare, `/c/${id}`],
            ['details', `All findings`, ListTree, `/c/${id}/details`],
          ] as const).map(([key, label, Icon, to]) => (
            <button
              key={key}
              role="tab"
              aria-selected={view === key}
              onClick={() => view !== key && navigate(to)}
              title={key === 'chat' ? 'Results and chat' : 'Every finding, with filters'}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition',
                view === key ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Icon className="size-3.5" />
              <span className="hidden sm:inline">{label}</span>
              {key === 'details' && <span className="rounded bg-muted px-1 text-[10px] tabular-nums text-muted-foreground">{conv.findings.length}</span>}
            </button>
          ))}
        </div>
      )}
      {conv && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => void downloadPdf()}
          disabled={exporting}
          title={view === 'details' ? 'Download all findings as a PDF' : 'Download the results card (top findings) as a PDF'}
          aria-label={view === 'details' ? 'Download all findings as a PDF' : 'Download the results card as a PDF'}
          className="text-muted-foreground"
        >
          {exporting ? <LoaderCircle className="animate-spin" /> : <Download />}
        </Button>
      )}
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
