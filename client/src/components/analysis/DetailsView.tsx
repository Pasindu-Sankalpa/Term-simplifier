// Detailed analysis: every finding, grouped by category, with filters.
import { useMemo, useState } from 'react';
import { ArrowLeft, FileSearch } from 'lucide-react';
import type { Classification, ConversationDetail, Finding, Severity } from '@shared/types';
import { CATEGORIES } from '@shared/types';
import { cn, severityRank } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/primitives';
import { CompanyLogo, FindingIcon, GradeBadge, SeverityPill } from './bits';

export function DetailsView({ conv, selectedId, onSelect, onBack }: {
  conv: ConversationDetail; selectedId?: string; onSelect: (f: Finding) => void; onBack: () => void;
}) {
  const [cls, setCls] = useState<Classification | 'all'>('all');
  const [category, setCategory] = useState('all');
  const [severity, setSeverity] = useState<Severity | 'all'>('all');

  const filtered = conv.findings.filter(
    (f) => (cls === 'all' || f.classification === cls) && (category === 'all' || f.category === category) && (severity === 'all' || f.severity === severity),
  );
  const groups = useMemo(() => {
    const order = [...CATEGORIES] as string[];
    const map = new Map<string, Finding[]>();
    for (const f of filtered) map.set(f.category, [...(map.get(f.category) ?? []), f]);
    return [...map.entries()]
      .sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]))
      .map(([cat, fs]) => [cat, fs.sort((a, b) => severityRank[b.severity] - severityRank[a.severity])] as const);
  }, [filtered]);
  const present = [...new Set(conv.findings.map((f) => f.category))];
  const count = (c: Classification) => conv.findings.filter((f) => f.classification === c).length;

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pb-16 pt-6 md:px-6">
      <Button variant="ghost" size="sm" onClick={onBack} className="-ml-2 text-muted-foreground"><ArrowLeft /> Back to conversation</Button>

      <header className="mt-3 flex items-center gap-4">
        <CompanyLogo name={conv.companyName} src={conv.companyLogo} size={48} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-2xl font-bold tracking-tight">{conv.companyName}</h1>
          <p className="text-sm text-muted-foreground">{conv.findings.length} findings · {conv.documentTitle}</p>
        </div>
        <GradeBadge grade={conv.grade} size="lg" />
      </header>

      <div className="sticky top-0 z-10 -mx-4 mt-6 flex items-center gap-2 overflow-x-auto border-b bg-background/85 px-4 py-3 backdrop-blur md:-mx-6 md:px-6">
        {([['all', `All ${conv.findings.length}`], ['negative', `Negative ${count('negative')}`], ['neutral', `Neutral ${count('neutral')}`], ['positive', `Positive ${count('positive')}`]] as const).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setCls(k)}
            className={cn(
              'h-8 shrink-0 whitespace-nowrap rounded-full border px-3 text-xs font-medium transition',
              cls === k
                ? k === 'negative'
                  ? 'border-bad bg-bad/10 text-bad'
                  : k === 'positive'
                    ? 'border-good bg-good/10 text-good'
                    : k === 'neutral'
                      ? 'border-yellow-500 bg-yellow-400/15 text-yellow-700 dark:text-yellow-300'
                      : 'border-primary bg-primary/10 text-primary'
                : 'text-muted-foreground hover:bg-accent',
            )}
          >
            {label}
          </button>
        ))}
        <div className="ml-auto flex min-w-0 shrink gap-2">
          <div className="w-44 min-w-[7rem] shrink">
            <Select value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 w-full truncate text-xs" aria-label="Category" title={category === 'all' ? 'All categories' : category}>
              <option value="all">All categories</option>
              {present.map((c) => <option key={c}>{c}</option>)}
            </Select>
          </div>
          <div className="w-32 min-w-[6.5rem] shrink">
            <Select value={severity} onChange={(e) => setSeverity(e.target.value as Severity | 'all')} className="h-8 w-full truncate text-xs" aria-label="Severity">
              <option value="all">Any severity</option>
              {(['high', 'medium', 'low', 'info'] as const).map((s) => <option key={s} value={s} className="capitalize">{s}</option>)}
            </Select>
          </div>
        </div>
      </div>

      {groups.length === 0 && <p className="py-16 text-center text-sm text-muted-foreground">No findings match these filters.</p>}

      {groups.map(([cat, fs]) => (
        <section key={cat} className="mt-8">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {cat} <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium normal-case">{fs.length}</span>
          </h2>
          <div className="space-y-3">
            {fs.map((f) => (
              <article
                key={f.id}
                id={`finding-${f.id}`}
                className={cn('rounded-2xl border bg-card p-5 transition', selectedId === f.id && 'border-primary/60 ring-2 ring-primary/20')}
              >
                <div className="flex items-start gap-3">
                  <FindingIcon finding={f} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <h3 className="font-semibold leading-snug">{f.title}</h3>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                      <SeverityPill finding={f} />
                      <span className="capitalize">· {f.classification}</span>
                      <span>· {f.category}</span>
                    </div>
                    {f.description && <p className="mt-3 text-sm leading-relaxed text-foreground/85">{f.description}</p>}
                    <blockquote className="mt-3 rounded-xl border-l-4 border-l-primary/50 bg-muted/60 px-4 py-3 text-[13px] italic leading-relaxed text-muted-foreground">
                      “{f.originalText}”
                    </blockquote>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        Reference: Page {f.pageNumber}
                        {f.section ? ` – ${f.section}` : ''}
                      </span>
                      <Button size="sm" variant={selectedId === f.id ? 'default' : 'outline'} onClick={() => onSelect(f)} className="rounded-full">
                        <FileSearch /> View in Document
                      </Button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
