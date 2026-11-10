// The analysis results card shown at the top of a conversation.
import { motion } from 'framer-motion';
import { ChevronRight, ListTree } from 'lucide-react';
import type { ConversationDetail, Finding } from '@shared/types';
import { cn, docTypeLabel, gradeMeta, toneClasses, toneOf } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { CompanyLogo, FindingIcon, GradeBadge, PageChip, SeverityPill } from './bits';

export function ResultsCard({ conv, selectedId, onSelect, onViewMore }: {
  conv: ConversationDetail; selectedId?: string; onSelect: (f: Finding) => void; onViewMore: () => void;
}) {
  const top = conv.findings.filter((f) => f.isTop);
  const counts = { good: 0, warn: 0, bad: 0, info: 0 };
  conv.findings.forEach((f) => counts[toneOf(f)]++);

  return (
    <motion.section initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <header className="flex items-center gap-4 border-b bg-gradient-to-r from-muted/50 to-transparent p-5">
        <CompanyLogo name={conv.companyName} src={conv.companyLogo} size={52} />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-xl font-bold tracking-tight">{conv.companyName}</h2>
          <p className="truncate text-sm text-muted-foreground">
            {docTypeLabel(conv.documentType)}
            {conv.documentTitle && conv.documentTitle !== docTypeLabel(conv.documentType) ? ` · ${conv.documentTitle}` : ''} · {conv.document.pages.length} pages
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <GradeBadge grade={conv.grade} size="lg" />
          <span className="hidden text-[11px] text-muted-foreground sm:block">{gradeMeta[conv.grade].label}</span>
        </div>
      </header>

      {conv.summary && <p className="border-b px-5 py-4 text-sm leading-relaxed text-foreground/85">{conv.summary}</p>}

      <div className="px-3 py-3">
        <p className="px-2 pb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Top {top.length} findings</p>
        <ul className="space-y-1">
          {top.map((f) => {
            const tone = toneOf(f);
            return (
              <li key={f.id}>
                <button
                  onClick={() => onSelect(f)}
                  className={cn(
                    'group flex w-full items-start gap-3 rounded-xl border border-transparent p-3 text-left transition hover:bg-accent/60',
                    selectedId === f.id && cn('border-l-4 bg-accent/70', tone === 'good' ? 'border-l-good' : tone === 'bad' ? 'border-l-bad' : tone === 'warn' ? 'border-l-warn' : 'border-l-info'),
                  )}
                >
                  <FindingIcon finding={f} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14.5px] font-medium leading-snug">{f.title}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <SeverityPill finding={f} />
                      <span className="text-[11px] text-muted-foreground">{f.category}</span>
                    </div>
                  </div>
                  <PageChip page={f.pageNumber} onClick={() => onSelect(f)} active={selectedId === f.id} />
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3">
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {(['bad', 'warn', 'good', 'info'] as const).map((t) =>
            counts[t] ? (
              <span key={t} className="flex items-center gap-1.5">
                <span className={cn('size-2 rounded-full', toneClasses[t].dot)} />
                {counts[t]} {toneClasses[t].label.toLowerCase()}
              </span>
            ) : null,
          )}
        </div>
        <Button variant="secondary" size="sm" onClick={onViewMore} className="rounded-full">
          <ListTree /> View More <ChevronRight />
        </Button>
      </footer>
    </motion.section>
  );
}
