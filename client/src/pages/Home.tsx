import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, FileSearch, Quote, Search, ShieldCheck, Sparkles } from 'lucide-react';
import type { ConversationSummary } from '@shared/types';
import { useApp } from '@/store/app';
import { cn, docTypeLabel, GRADES, timeAgo, toneOf, toneClasses } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Select, Skeleton } from '@/components/ui/primitives';
import { CompanyLogo, FindingIcon, GradeBadge } from '@/components/analysis/bits';

export default function HomePage() {
  const navigate = useNavigate();
  const { conversations, conversationsLoading, config } = useApp();
  const [q, setQ] = useState('');
  const [type, setType] = useState('all');
  const [grade, setGrade] = useState('all');
  const pageSize = config?.ui.homePageSize ?? 12;
  const [limit, setLimit] = useState(pageSize);
  const sentinel = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return [...conversations]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .filter((c) => type === 'all' || c.documentType === type)
      .filter((c) => grade === 'all' || c.grade === grade)
      .filter((c) => !s || [c.title, c.companyName].some((v) => v?.toLowerCase().includes(s))); // company name only
  }, [conversations, q, type, grade]);

  useEffect(() => setLimit(pageSize), [q, type, grade, pageSize]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setLimit((l) => l + pageSize), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, [pageSize, filtered.length]);

  return (
    <div className="scrollbar-thin h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-6 pb-20 pt-14 md:px-10">
        {/* Hero */}
        <section className="relative text-center">
          <div className="pointer-events-none absolute inset-x-0 -top-24 -z-10 mx-auto h-72 max-w-3xl rounded-full bg-gradient-to-r from-emerald-500/20 via-teal-400/10 to-sky-500/20 blur-3xl" />
          <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mx-auto inline-flex items-center gap-1.5 rounded-full border bg-card/60 px-3 py-1 text-xs text-muted-foreground backdrop-blur">
            <Sparkles className="size-3.5 text-primary" /> AI-powered legal document analysis
          </motion.div>
          <h1 className="text-balance mx-auto mt-5 max-w-3xl text-4xl font-extrabold tracking-tight md:text-6xl">
            Understand What You're{' '}
            <span className="bg-gradient-to-r from-emerald-400 to-teal-500 bg-clip-text text-transparent">Agreeing To.</span>
          </h1>
          <p className="text-balance mx-auto mt-5 max-w-2xl text-base text-muted-foreground md:text-lg">
            Upload Terms of Service or Privacy Policies and let AI uncover what companies are really saying about your data, privacy, and rights.
          </p>
          <Button size="lg" className="mt-8 rounded-full px-7 shadow-lg shadow-emerald-900/20" onClick={() => navigate('/new')}>
            <FileSearch /> Analyze a Document <ArrowRight />
          </Button>
        </section>

        {/* Awareness */}
        <section className="mt-16 grid gap-4 md:grid-cols-2">
          <div className="flex items-center gap-4 rounded-2xl border bg-gradient-to-br from-card to-muted/40 p-7">
            <Quote aria-hidden className="size-10 shrink-0 fill-primary/20 text-primary" />
            <p className="text-xl font-semibold leading-snug md:text-2xl">
              "I have read and agree to the Terms of Service" is probably the{' '}
              <span className="text-bad">biggest lie on the internet.</span>
            </p>
          </div>
          <div className="flex items-center gap-4 rounded-2xl border bg-gradient-to-br from-emerald-500/10 to-transparent p-7">
            <ShieldCheck className="size-10 shrink-0 text-primary" />
            <p className="text-xl font-semibold leading-snug md:text-2xl">
              You wouldn't hand a stranger your personal information. So why do you give it away with one click?
            </p>
          </div>
        </section>

        {/* Search + filters */}
        <section className="mt-16">
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Recent analyses</h2>
              <p className="mt-1 text-sm text-muted-foreground">Documents you've analyzed. Click a card to open its conversation.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full md:w-80">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search companies"
                  className="h-10 w-full rounded-xl border bg-card pl-9 pr-3 text-sm outline-none transition placeholder:text-muted-foreground focus:border-primary/60 focus:ring-2 focus:ring-primary/20"
                />
              </div>
              <Select value={type} onChange={(e) => setType(e.target.value)} className="h-10 rounded-xl" aria-label="Document type">
                <option value="all">All types</option>
                <option value="terms_of_service">Terms of Service</option>
                <option value="privacy_policy">Privacy Policy</option>
                <option value="other">Other</option>
              </Select>
              <Select value={grade} onChange={(e) => setGrade(e.target.value)} className="h-10 rounded-xl" aria-label="Grade">
                <option value="all">All grades</option>
                {GRADES.map((g) => <option key={g} value={g}>Grade {g}</option>)}
              </Select>
            </div>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {conversationsLoading && !conversations.length ? (
              Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)
            ) : filtered.length === 0 ? (
              <EmptyState filtered={conversations.length > 0} onAnalyze={() => navigate('/new')} />
            ) : (
              filtered.slice(0, limit).map((c, i) => <AnalysisCardSmall key={c.id} conv={c} index={i} onOpen={() => navigate(`/c/${c.id}`)} />)
            )}
          </div>
          {limit < filtered.length && <div ref={sentinel} className="h-10" />}
        </section>
      </div>
    </div>
  );
}

function AnalysisCardSmall({ conv, index, onOpen }: { conv: ConversationSummary; index: number; onOpen: () => void }) {
  const findings = conv.topFindings.slice(0, 5);
  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: Math.min(index, 8) * 0.03 }}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      tabIndex={0}
      role="link"
      className="group flex cursor-pointer flex-col rounded-2xl border bg-card p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
    >
      <header className="flex items-start gap-3">
        <CompanyLogo name={conv.companyName} src={conv.companyLogo} size={44} />
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[17px] font-semibold leading-tight group-hover:text-primary">{conv.title}</h3>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{conv.documentTitle || docTypeLabel(conv.documentType)}</p>
        </div>
        <GradeBadge grade={conv.grade} />
      </header>
      <div className="mt-3 flex items-center gap-2 text-[11px] text-muted-foreground">
        <span className="rounded-md bg-muted px-1.5 py-0.5 font-medium">{docTypeLabel(conv.documentType)}</span>
        <span>· {timeAgo(conv.updatedAt)}</span>
      </div>
      <ul className="mt-4 space-y-2.5 border-t pt-4">
        {findings.map((f) => (
          <li key={f.id} className="flex items-start gap-2.5 text-[13px] leading-snug">
            <FindingIcon finding={f} className="mt-px size-4" />
            <span className="line-clamp-2 text-foreground/85">{f.title}</span>
          </li>
        ))}
        {!findings.length && <li className="text-xs text-muted-foreground">No highlighted findings.</li>}
      </ul>
      <div className="mt-4 flex gap-1 pt-1">
        {findings.map((f) => <span key={f.id} className={cn('h-1 flex-1 rounded-full', toneClasses[toneOf(f)].dot)} />)}
      </div>
    </motion.article>
  );
}

function CardSkeleton() {
  return (
    <div className="rounded-2xl border bg-card p-5">
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 rounded-xl" />
        <div className="flex-1 space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
        <Skeleton className="h-7 w-20 rounded-full" />
      </div>
      <div className="mt-5 space-y-3 border-t pt-4">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-3.5" />)}</div>
    </div>
  );
}

function EmptyState({ filtered, onAnalyze }: { filtered: boolean; onAnalyze: () => void }) {
  return (
    <div className="col-span-full flex flex-col items-center rounded-2xl border border-dashed px-6 py-16 text-center">
      <div className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><FileSearch className="size-7" /></div>
      <h3 className="mt-4 text-lg font-semibold">{filtered ? 'No analyses match your search' : 'No documents analyzed yet'}</h3>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">
        {filtered ? 'Try a different company name, document type or grade.' : 'Upload a Terms of Service or Privacy Policy PDF to see what it really says.'}
      </p>
      {!filtered && <Button className="mt-5 rounded-full" onClick={onAnalyze}>Analyze your first document</Button>}
    </div>
  );
}
