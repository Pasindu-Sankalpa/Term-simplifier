import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, Check, CircleAlert, FileText, LoaderCircle, RefreshCw, UploadCloud, X } from 'lucide-react';
import type { AnalyzeStage } from '@shared/types';
import { analyzePdf } from '@/lib/api';
import { selectedModel, useApp } from '@/store/app';
import { cn, formatBytes } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const STAGES: { key: AnalyzeStage; label: string }[] = [
  { key: 'upload', label: 'Uploading document' },
  { key: 'extract', label: 'Extracting document text' },
  { key: 'clauses', label: 'Identifying important clauses' },
  { key: 'evaluate', label: 'Evaluating privacy and user rights' },
  { key: 'insights', label: 'Generating simplified insights' },
];

export default function NewAnalyzePage() {
  const navigate = useNavigate();
  const { config, addConversation, toast } = useApp();
  const maxMB = config?.maxUploadMB ?? 20;
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);
  const [stage, setStage] = useState<AnalyzeStage>('upload');
  const [stageMsg, setStageMsg] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<(() => void) | null>(null);

  // Analyses keep running if the user navigates away; we only auto-open the result while still on this page.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  async function pick(f: File | undefined) {
    setError(null);
    setFileError(null);
    if (!f) return;
    if (f.type !== 'application/pdf' && !f.name.toLowerCase().endsWith('.pdf')) return setFileError('Only PDF files are supported.');
    if (f.size === 0) return setFileError('This file is empty.');
    if (f.size > maxMB * 1048576) return setFileError(`This file is ${formatBytes(f.size)} — the limit is ${maxMB} MB.`);
    const head = new Uint8Array(await f.slice(0, 5).arrayBuffer());
    if (String.fromCharCode(...head) !== '%PDF-') return setFileError('This file does not look like a valid PDF.');
    setFile(f);
  }

  async function start() {
    if (!file || running) return;
    setRunning(true);
    setError(null);
    setStage('upload');
    setStageMsg('');
    setProgress(0);
    const job = analyzePdf(file, selectedModel(useApp.getState()), (e) => {
      if (e.type === 'upload') setProgress(e.progress);
      else if (e.type === 'stage') {
        setStage(e.stage);
        setStageMsg(e.message);
        setProgress(e.progress ?? 0);
      }
    });
    abortRef.current = job.abort;
    try {
      const analysis = await job.promise;
      // Save to whichever account is active when the analysis finishes (it may have changed meanwhile).
      const conv = await useApp.getState().store.createConversation({ analysis, file, fileName: file.name });
      addConversation(conv);
      if (mounted.current) navigate(`/c/${conv.id}`);
      else toast(`Analysis of "${conv.title}" is ready.`, 'success');
    } catch (err) {
      setError((err as Error).message);
      if (!mounted.current) toast(`Analysis failed: ${(err as Error).message}`, 'error');
      if (useApp.getState().store.kind === 'cloud' && (err as { cloudUnavailable?: boolean }).cloudUnavailable) toast('Cloud is unavailable. Try again after reconnecting.', 'error');
    } finally {
      abortRef.current = null;
      setRunning(false);
    }
  }

  const stageIdx = STAGES.findIndex((s) => s.key === stage);

  return (
    <div className="scrollbar-thin flex h-full flex-col items-center justify-center overflow-y-auto px-6 py-10">
      <div className="w-full max-w-2xl">
        <div className="text-center">
          <h1 className="text-balance text-3xl font-bold tracking-tight md:text-4xl">Let's understand what you're agreeing to.</h1>
          <p className="text-balance mx-auto mt-3 max-w-xl text-muted-foreground">
            Upload a company's Terms of Service or Privacy Policy to discover the important details hidden in the fine print.
          </p>
        </div>

        <AnimatePresence mode="wait">
          {!running ? (
            <motion.div key="upload" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="mt-10">
              <div
                onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => { e.preventDefault(); setDragging(false); void pick(e.dataTransfer.files[0]); }}
                className={cn(
                  'relative rounded-3xl border-2 border-dashed bg-card/60 p-8 pb-20 shadow-sm transition',
                  dragging ? 'scale-[1.01] border-primary bg-primary/5' : 'hover:border-primary/40',
                )}
              >
                <input ref={inputRef} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
                {file ? (
                  <div className="flex items-center gap-4 rounded-2xl border bg-background/60 p-4">
                    <div className="flex size-12 items-center justify-center rounded-xl bg-bad/10 text-bad"><FileText className="size-6" /></div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{file.name}</p>
                      <p className="text-xs text-muted-foreground">{formatBytes(file.size)} · PDF · ready to analyze</p>
                    </div>
                    <Button variant="ghost" size="icon-sm" title="Replace" onClick={() => inputRef.current?.click()}><RefreshCw /></Button>
                    <Button variant="ghost" size="icon-sm" title="Remove" onClick={() => setFile(null)}><X /></Button>
                  </div>
                ) : (
                  <button type="button" onClick={() => inputRef.current?.click()} className="flex w-full flex-col items-center py-6 text-center">
                    <div className="flex size-16 items-center justify-center rounded-2xl bg-primary/10 text-primary"><UploadCloud className="size-8" /></div>
                    <p className="mt-4 font-medium">Drag & drop your PDF here</p>
                    <p className="mt-1 text-sm text-muted-foreground">Terms of Service or Privacy Policy · up to {maxMB} MB</p>
                    <span className="mt-4 inline-flex h-9 items-center rounded-full border px-4 text-sm font-medium transition hover:bg-accent">Browse Files</span>
                  </button>
                )}
                {(fileError || error) && (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-bad/30 bg-bad/10 p-3 text-sm text-bad">
                    <CircleAlert className="mt-0.5 size-4 shrink-0" />
                    <span>{fileError ?? error}</span>
                  </div>
                )}
                <div className="absolute bottom-4 left-6 right-4 flex items-center justify-between gap-3">
                  <span className="truncate text-xs text-muted-foreground">{file ? file.name : 'No document selected'}</span>
                  <button
                    type="button"
                    onClick={() => void start()}
                    disabled={!file}
                    title={file ? 'Analyze document' : 'Upload a PDF first'}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full bg-foreground text-background shadow-lg transition hover:scale-105 disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:shadow-none disabled:hover:scale-100"
                  >
                    <ArrowUp className="size-5" strokeWidth={2.5} />
                  </button>
                </div>
              </div>
            </motion.div>
          ) : (
            <motion.div key="progress" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-10 rounded-3xl border bg-card p-7 shadow-sm">
              <div className="flex items-center gap-3">
                <div className="flex size-11 items-center justify-center rounded-xl bg-bad/10 text-bad"><FileText className="size-5" /></div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{file?.name}</p>
                  <p className="text-xs text-muted-foreground">{file && formatBytes(file.size)}</p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => abortRef.current?.()}>Cancel</Button>
              </div>
              <ol className="mt-6 space-y-3.5">
                {STAGES.map((s, i) => {
                  const state = i < stageIdx ? 'done' : i === stageIdx ? 'active' : 'todo';
                  return (
                    <li key={s.key} className="flex items-start gap-3">
                      <span className={cn('mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full border text-xs', state === 'done' && 'border-primary bg-primary text-primary-foreground', state === 'active' && 'border-primary text-primary', state === 'todo' && 'text-muted-foreground')}>
                        {state === 'done' ? <Check className="size-3.5" /> : state === 'active' ? <LoaderCircle className="size-3.5 animate-spin" /> : i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={cn('text-sm', state === 'todo' ? 'text-muted-foreground' : 'font-medium')}>{s.label}</p>
                        {state === 'active' && (
                          <>
                            {stageMsg && <p className="mt-0.5 text-xs text-muted-foreground">{stageMsg}</p>}
                            {(s.key === 'upload' || s.key === 'clauses') && (
                              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
                                <motion.div className="h-full rounded-full bg-primary" animate={{ width: `${Math.max(4, progress * 100)}%` }} />
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-6 text-center text-xs text-muted-foreground">Long documents and local models can take a few minutes.</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
