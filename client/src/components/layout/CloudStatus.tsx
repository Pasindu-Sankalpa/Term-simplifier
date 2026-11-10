// Colab-style cloud save button.
//   gray cloud-off   → signed out: click to sign in with Google
//   green cloud ✓    → signed in, MongoDB connected: click for status
//   amber cloud-off  → signed in, database unreachable: click for the error, the retry countdown and "Try now"
import { useEffect, useState } from 'react';
import * as Popover from '@radix-ui/react-popover';
import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useApp } from '@/store/app';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

function CloudIcon({ ok, className }: { ok: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M17.5 19H8a6 6 0 1 1 5.66-8h.84a4.5 4.5 0 1 1 3 8Z" fill={ok ? 'currentColor' : 'none'} fillOpacity={ok ? 0.18 : 0} />
      {ok ? <path d="m9 14.2 2.2 2.2 4.3-4.4" strokeWidth={2.2} /> : <path d="M3 3l18 18" />}
    </svg>
  );
}

/** Seconds left until `at`, refreshed every second while `active`. */
function useSecondsUntil(at: number | null, active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active || !at) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [active, at]);
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : null;
}

export function CloudStatus({ compact, side = 'top' }: { compact?: boolean; side?: 'top' | 'right' }) {
  const { user, cloud, signingIn, setSignInOpen, retryCloud } = useApp();
  const [open, setOpen] = useState(false);
  const ok = Boolean(user && cloud.connected);
  const dbError = Boolean(user && !cloud.connected);
  const working = cloud.busy || signingIn || Boolean(cloud.syncMessage);

  const label = signingIn
    ? 'Waiting for Google sign-in…'
    : cloud.syncMessage
      ? cloud.syncMessage
      : ok
        ? 'Cloud saving on'
        : dbError
          ? 'Cannot save changes. Database error.'
          : 'Saved in this browser only. Click to sign in with Google and turn on cloud saving.';

  const button = (
    <button
      type="button"
      onClick={user ? undefined : () => setSignInOpen(true)}
      title={label}
      aria-label={label}
      className={cn(
        'relative flex shrink-0 items-center justify-center rounded-lg transition',
        compact ? 'size-9' : 'size-8',
        ok ? 'text-good hover:bg-good/10' : dbError ? 'text-warn hover:bg-warn/10' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {working ? <LoaderCircle className="size-[18px] animate-spin" /> : <CloudIcon ok={ok} className="size-[20px]" />}
      {(ok || dbError) && !working && <span className={cn('absolute right-1 top-1 size-1.5 rounded-full shadow-[0_0_6px]', ok ? 'bg-good shadow-good' : 'bg-warn shadow-warn')} />}
    </button>
  );

  if (!user) return button; // signed out: the button opens the sign-in dialog

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>{button}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side={side}
          align={side === 'top' ? 'start' : 'end'}
          sideOffset={8}
          collisionPadding={12}
          className="z-50 w-[300px] rounded-xl border bg-card p-4 text-sm shadow-xl outline-none"
        >
          {ok ? <ConnectedPanel email={user.email} syncMessage={cloud.syncMessage} /> : <DatabaseErrorPanel open={open} onRetry={() => void retryCloud()} />}
          <Popover.Arrow className="fill-border" width={12} height={6} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ConnectedPanel({ email, syncMessage }: { email: string; syncMessage: string | null }) {
  return (
    <div className="flex gap-3">
      <CloudIcon ok className="mt-0.5 size-5 shrink-0 text-good" />
      <div className="min-w-0">
        <p className="font-semibold">Cloud saving on</p>
        <p className="mt-1 text-xs text-muted-foreground">Your history is saved to your account{email ? ` (${email})` : ''}.</p>
        {syncMessage && <p className="mt-2 text-xs text-muted-foreground">{syncMessage}</p>}
      </div>
    </div>
  );
}

function DatabaseErrorPanel({ open, onRetry }: { open: boolean; onRetry: () => void }) {
  const { cloud, config } = useApp();
  const seconds = useSecondsUntil(cloud.nextRetryAt, open);
  const autoRetry = (config?.cloudRetrySeconds ?? 0) > 0;
  return (
    <div className="flex gap-3">
      <CircleAlert className="mt-0.5 size-5 shrink-0 text-bad" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold">Cannot save changes. Database error.</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Changes can't be saved to your cloud account right now. They're kept in this browser and uploaded automatically once the database connects.
        </p>
        {cloud.error && <p className="mt-2 break-words rounded-md bg-muted px-2 py-1.5 font-mono text-[11px] leading-relaxed text-muted-foreground">{cloud.error}</p>}
        <div className="mt-3 flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            {cloud.busy ? 'Connecting…' : seconds !== null && autoRetry ? `Trying again in ${seconds}s` : 'Not retrying automatically'}
          </span>
          <Button size="sm" variant="outline" onClick={onRetry} disabled={cloud.busy}>
            {cloud.busy ? <LoaderCircle className="animate-spin" /> : null}
            Try now
          </Button>
        </div>
      </div>
    </div>
  );
}
