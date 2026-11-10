// Chat messages (with clickable page references) and the fixed bottom input.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import { motion } from 'framer-motion';
import { ArrowUp, CircleHelp, Sparkles } from 'lucide-react';
import type { Message, Reference } from '@shared/types';
import { cn } from '@/lib/utils';
import { PageChip } from '@/components/analysis/bits';

export const SUGGESTIONS = [
  'What personal information does this company collect?',
  'Can this company share my data with third parties?',
  'Does the company use my data to train AI models?',
  'Can I delete my account and personal information?',
  'What happens if I disagree with the terms?',
  'Explain the most concerning clauses in simple language.',
];

/** Replace [n] markers in markdown text with clickable reference chips. */
function withRefs(children: ReactNode, refs: Reference[], onRef: (r: Reference) => void): ReactNode {
  if (typeof children === 'string') {
    const parts = children.split(/(\[\d+(?:\s*,\s*\d+)*\])/g);
    if (parts.length === 1) return children;
    return parts.map((part, i) => {
      const m = part.match(/^\[(\d+(?:\s*,\s*\d+)*)\]$/);
      if (!m) return part;
      return m[1].split(',').map((n) => {
        const ref = refs.find((r) => r.id === Number(n.trim()));
        return ref ? (
          <button key={`${i}-${n}`} onClick={() => onRef(ref)} title={ref.quote || `Page ${ref.pageNumber}`} className="mx-0.5 inline-flex h-5 -translate-y-px items-center rounded-md bg-primary/15 px-1.5 align-middle text-[11px] font-semibold text-primary transition hover:bg-primary/25">
            p. {ref.pageNumber}
          </button>
        ) : null;
      });
    });
  }
  if (Array.isArray(children)) return children.map((c, i) => <span key={i}>{withRefs(c, refs, onRef)}</span>);
  return children;
}

export function ChatMessages({ messages, pending, onRef }: { messages: Message[]; pending: boolean; onRef: (r: Reference) => void }) {
  return (
    <div className="space-y-6">
      {messages.map((m) => (
        <motion.div key={m.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className={cn('flex', m.role === 'user' && 'justify-end')}>
          {m.role === 'user' ? (
            <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-muted px-4 py-2.5 text-[15px]">{m.content}</div>
          ) : (
            <div className="flex w-full gap-3">
              <div className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-teal-600 text-white"><Sparkles className="size-3.5" /></div>
              <div className="min-w-0 flex-1">
                {m.insufficient && (
                  <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-warn/10 px-2.5 py-1 text-[11px] font-medium text-warn"><CircleHelp className="size-3.5" />Not clearly covered by this document</div>
                )}
                <div className="markdown text-[15px] leading-relaxed">
                  <ReactMarkdown
                    components={{
                      p: ({ children }) => <p>{withRefs(children, m.references, onRef)}</p>,
                      li: ({ children }) => <li>{withRefs(children, m.references, onRef)}</li>,
                    }}
                  >
                    {m.content}
                  </ReactMarkdown>
                </div>
                {m.references.length > 0 && (
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground">Sources:</span>
                    {[...new Map(m.references.map((r) => [r.pageNumber, r])).values()].map((r) => <PageChip key={r.id} page={r.pageNumber} onClick={() => onRef(r)} />)}
                  </div>
                )}
              </div>
            </div>
          )}
        </motion.div>
      ))}
      {pending && (
        <div className="flex gap-3">
          <div className="flex size-7 items-center justify-center rounded-full bg-gradient-to-br from-emerald-400 to-teal-600 text-white"><Sparkles className="size-3.5" /></div>
          <div className="flex items-center gap-1 pt-2">
            {[0, 1, 2].map((i) => <motion.span key={i} className="size-1.5 rounded-full bg-muted-foreground" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ repeat: Infinity, duration: 1, delay: i * 0.15 }} />)}
          </div>
        </div>
      )}
    </div>
  );
}

export function ChatInput({ onSend, disabled }: { onSend: (text: string) => void; disabled: boolean }) {
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 200)}px`;
  }, [text]);

  const send = () => {
    const t = text.trim();
    if (!t || disabled) return;
    onSend(t);
    setText('');
  };

  return (
    <div className="flex items-end gap-2 rounded-3xl border bg-card p-2 pl-4 shadow-lg shadow-black/10 transition focus-within:border-primary/40">
      <textarea
        ref={ref}
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            send();
          }
        }}
        placeholder="Ask anything about this document..."
        className="scrollbar-thin max-h-[200px] flex-1 resize-none bg-transparent py-2 text-[15px] outline-none placeholder:text-muted-foreground"
      />
      <button
        onClick={send}
        disabled={!text.trim() || disabled}
        title="Send"
        className="flex size-9 shrink-0 items-center justify-center rounded-full bg-foreground text-background transition hover:opacity-90 disabled:bg-muted disabled:text-muted-foreground"
      >
        <ArrowUp className="size-[18px]" strokeWidth={2.5} />
      </button>
    </div>
  );
}
