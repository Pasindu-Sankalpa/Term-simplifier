// Small presentational pieces shared by cards, results and details.
import { useState } from 'react';
import { CircleAlert, CircleCheck, CircleMinus, CircleX, FileText } from 'lucide-react';
import type { Finding, Grade } from '@shared/types';
import { cn, gradeMeta, toneClasses, toneOf } from '@/lib/utils';

export function GradeBadge({ grade, size = 'md', className }: { grade: Grade; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  const s = size === 'lg' ? 'h-9 px-3.5 text-base' : size === 'sm' ? 'h-6 px-2 text-[11px]' : 'h-7 px-2.5 text-xs';
  return (
    <span title={gradeMeta[grade].label} className={cn('inline-flex shrink-0 items-center gap-1 rounded-full font-bold uppercase tracking-wide shadow-sm', s, gradeMeta[grade].cls, className)}>
      Grade {grade}
    </span>
  );
}

export function CompanyLogo({ name, src, size = 40, className }: { name: string; src?: string; size?: number; className?: string }) {
  const [failed, setFailed] = useState(false);
  const initials = name.replace(/\(.*?\)/g, '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return (
    <div
      className={cn('flex shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-white font-semibold text-white', className)}
      style={{ width: size, height: size, fontSize: size * 0.36, background: !src || failed ? `linear-gradient(135deg, hsl(${hue} 60% 45%), hsl(${(hue + 40) % 360} 65% 35%))` : undefined }}
    >
      {src && !failed ? <img src={src} alt="" className="size-[70%] object-contain" onError={() => setFailed(true)} /> : initials}
    </div>
  );
}

export function FindingIcon({ finding, className }: { finding: Pick<Finding, 'classification' | 'severity'>; className?: string }) {
  const tone = toneOf(finding);
  const Icon = finding.classification === 'positive' ? CircleCheck : tone === 'bad' ? CircleX : tone === 'warn' ? CircleAlert : CircleMinus;
  return <Icon className={cn('size-[18px] shrink-0', toneClasses[tone].text, className)} />;
}

export function SeverityPill({ finding }: { finding: Pick<Finding, 'classification' | 'severity'> }) {
  const tone = toneOf(finding);
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium capitalize ring-1 ring-inset', toneClasses[tone].bg, toneClasses[tone].text, toneClasses[tone].ring)}>
      <span className={cn('size-1.5 rounded-full', toneClasses[tone].dot)} />
      {finding.classification === 'neutral' ? finding.severity : `${finding.classification} · ${finding.severity}`}
    </span>
  );
}

export function PageChip({ page, onClick, active }: { page: number; onClick?: () => void; active?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick?.();
      }}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition hover:border-primary/50 hover:text-primary',
        active && 'border-primary/60 bg-primary/10 text-primary',
      )}
    >
      <FileText className="size-3" />p. {page}
    </button>
  );
}
