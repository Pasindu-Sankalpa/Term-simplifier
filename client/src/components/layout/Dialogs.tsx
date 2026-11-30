// Sign-in (opens Google's own sign-in window), settings, and toasts.
import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CircleAlert, CircleCheck, Cloud, Cpu, HardDrive, LoaderCircle, Monitor, Moon, Sun } from 'lucide-react';
import { selectedModel, useApp } from '@/store/app';
import { cn, gradeMeta, GRADES } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, Select } from '@/components/ui/primitives';

function GoogleLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function SignInDialog() {
  const { signInOpen, setSignInOpen, signIn, signingIn, cloud } = useApp();
  const busy = signingIn || cloud.busy;
  return (
    <Dialog
      open={signInOpen}
      onOpenChange={setSignInOpen}
      title="Save your history to the cloud"
      description="Sign in with Google to keep your analyses and chats with your account. Anything you've analyzed in this browser is added to your account automatically."
    >
      <div className="flex flex-col items-center gap-3">
        <button
          type="button"
          onClick={signIn}
          className={cn(
            'flex h-11 w-full max-w-[300px] items-center justify-center gap-3 rounded-full border px-5 text-sm font-medium transition',
            'border-[#dadce0] bg-white text-[#1f1f1f] hover:bg-[#f7f8f8] dark:border-[#8e918f] dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1e1f20]',
          )}
        >
          {busy ? <LoaderCircle className="size-[18px] animate-spin text-muted-foreground" /> : <GoogleLogo className="size-[18px]" />}
          {signingIn ? 'Waiting for Google…' : cloud.busy ? 'Signing in…' : 'Continue with Google'}
        </button>
        <p className="text-center text-[11px] text-muted-foreground">
          {signingIn
            ? 'Finish signing in in the Google window. Click again if you closed it.'
            : "Google's sign-in window opens so you can pick an account that's already signed in to this browser, or sign in with your email and password."}
        </p>
      </div>
    </Dialog>
  );
}

export function SettingsDialog() {
  const { settingsOpen, setSettingsOpen, config, user, cloud, prefs, setTheme, retryCloud, setSignInOpen, setModel, refreshConfig } = useApp();
  const ok = Boolean(user && cloud.connected);
  const model = selectedModel({ config, prefs });
  // Re-read the model list each time Settings opens, so entries added to config.jsonc show up.
  useEffect(() => {
    if (settingsOpen) void refreshConfig();
  }, [settingsOpen, refreshConfig]);
  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen} title="Settings">
      <div className="space-y-5 text-sm">
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Appearance</h3>
          <div className="grid grid-cols-3 gap-2">
            {(['dark', 'light', 'system'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTheme(t)}
                title={t === 'system' ? "Follow your computer's light or dark setting" : undefined}
                className={cn('flex items-center justify-center gap-2 rounded-xl border p-3 capitalize transition', prefs.theme === t ? 'border-primary bg-primary/10 text-primary' : 'hover:bg-accent')}
              >
                {t === 'dark' ? <Moon className="size-4" /> : t === 'light' ? <Sun className="size-4" /> : <Monitor className="size-4" />}
                {t}
              </button>
            ))}
          </div>
        </section>
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Storage</h3>
          <div className="flex items-start gap-3 rounded-xl border p-3">
            {ok ? <Cloud className="mt-0.5 size-4 text-good" /> : <HardDrive className="mt-0.5 size-4 text-muted-foreground" />}
            <div className="flex-1">
              <p className="font-medium">{ok ? 'Cloud (MongoDB)' : user ? 'Cannot save changes. Database error.' : 'This browser only'}</p>
              <p className="text-xs text-muted-foreground">{ok ? (cloud.account ? `Signed in as ${cloud.account}` : 'Saved to the cloud database.') : user ? `Signed in as ${user.email}. ${cloud.error ?? 'Cloud unavailable.'}` : 'Sign in with Google to turn on cloud saving.'}</p>
            </div>
            {!user ? (
              <Button size="sm" variant="outline" onClick={() => { setSettingsOpen(false); setSignInOpen(true); }}>Sign in</Button>
            ) : !ok ? (
              <Button size="sm" variant="outline" onClick={() => void retryCloud()}>Retry</Button>
            ) : null}
          </div>
        </section>
        <section>
          <h3 className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">AI model</h3>
          <div className="flex items-center gap-3 rounded-xl border p-3">
            <Cpu className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <Select value={model ?? ''} onChange={(e) => setModel(e.target.value)} className="w-full truncate" aria-label="AI model">
                {(config?.models ?? []).map((m) => (
                  <option key={m.id} value={m.id}>{`${m.id} · ${m.model}`}</option>
                ))}
              </Select>
            </div>
          </div>
        </section>
      </div>
    </Dialog>
  );
}

const FINDING_KINDS = [
  { label: 'Positive', cls: 'border-good/40 bg-good/10 text-good', text: 'Protects you or goes beyond the legal minimum, such as "we do not sell your data" or deleting your data on request. Adds to the score.' },
  { label: 'Neutral', cls: 'border-yellow-500/50 bg-yellow-400/15 text-yellow-700 dark:text-yellow-300', text: 'Standard or informational practice that is still worth knowing about. Does not change the score.' },
  { label: 'Negative', cls: 'border-bad/40 bg-bad/10 text-bad', text: 'Reduces your rights or privacy, or is one-sided in the company’s favor. Subtracts from the score.' },
] as const;

const GRADE_TEXT: Record<(typeof GRADES)[number], string> = {
  A: 'The terms of service treat you fairly, respect your rights, and will not abuse your data.',
  B: 'The terms of service are fair towards the user but they could be improved.',
  C: 'The terms of service are okay but some issues need your consideration.',
  D: 'The terms of service are very uneven, or there are some important issues that need your attention.',
  E: 'The terms of service raise very serious concerns.',
  F: 'The terms of service are highly unfavorable and work against you in many serious ways.',
};

/** Profile menu → Info: how findings are scored and what each grade means. */
export function InfoDialog() {
  const { infoOpen, setInfoOpen } = useApp();
  return (
    <Dialog open={infoOpen} onOpenChange={setInfoOpen} title="How it works" className="max-w-2xl">
      {/* Scrolls inside the card's padding, so the scrollbar never covers the rounded corners. */}
      <div className="scrollbar-thin -mr-3 max-h-[calc(85vh-6rem)] space-y-6 overflow-y-auto pr-3 text-sm">
        <section>
          <h3 className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Findings score</h3>
          <ul className="space-y-2.5">
            {FINDING_KINDS.map((k) => (
              <li key={k.label} className="flex items-start gap-3">
                <span className={cn('inline-flex w-[5.5rem] shrink-0 justify-center rounded-full border px-2 py-0.5 text-xs font-semibold', k.cls)}>{k.label}</span>
                <span className="leading-relaxed text-foreground/85">{k.text}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            Each finding counts by its severity: high = 3, medium = 2, low = 1, info = 0. The score is (positive − negative) ÷ all of those weights, from −1 to +1.
          </p>
        </section>
        <section>
          <h3 className="mb-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">Overall rating</h3>
          <ul className="space-y-2.5">
            {GRADES.map((g) => (
              <li key={g} className="flex items-start gap-3">
                <span className={cn('inline-flex w-[5.5rem] shrink-0 justify-center rounded-md px-2 py-1 text-sm font-semibold shadow-sm', gradeMeta[g].cls)}>Grade {g}</span>
                <span className="pt-1 leading-relaxed text-foreground/85">{GRADE_TEXT[g]}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            The grade comes from the findings score: A ≥ 0.45, B ≥ 0.10, C ≥ −0.25, D ≥ −0.50, E ≥ −0.75, F below that. Four or more high-severity negative findings cap the grade at D.
          </p>
        </section>
      </div>
    </Dialog>
  );
}

export function Toasts() {
  const toasts = useApp((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-5 left-1/2 z-[60] flex -translate-x-1/2 flex-col items-center gap-2">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.97 }}
            className="pointer-events-auto flex max-w-md items-center gap-2 rounded-xl border bg-card px-4 py-2.5 text-sm shadow-xl"
          >
            {t.tone === 'success' && <CircleCheck className="size-4 shrink-0 text-good" />}
            {t.tone === 'error' && <CircleAlert className="size-4 shrink-0 text-bad" />}
            {t.message}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
