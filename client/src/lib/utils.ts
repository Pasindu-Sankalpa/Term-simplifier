import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { Classification, DocumentType, Grade, Severity } from '@shared/types';

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

export const formatBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export const docTypeLabel = (t: DocumentType) => (t === 'privacy_policy' ? 'Privacy Policy' : t === 'terms_of_service' ? 'Terms of Service' : 'Legal Document');

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export type Tone = 'good' | 'warn' | 'bad' | 'info';

/** Green = positive · red = high/medium-risk negative · yellow = moderate concern · gray = informational. */
export function toneOf(f: { classification: Classification; severity: Severity }): Tone {
  if (f.classification === 'positive') return 'good';
  if (f.classification === 'negative') return f.severity === 'low' ? 'warn' : 'bad';
  return f.severity === 'medium' || f.severity === 'high' ? 'warn' : 'info';
}

export const toneClasses: Record<Tone, { text: string; bg: string; ring: string; dot: string; label: string }> = {
  good: { text: 'text-good', bg: 'bg-good/10', ring: 'ring-good/30', dot: 'bg-good', label: 'Positive' },
  warn: { text: 'text-warn', bg: 'bg-warn/10', ring: 'ring-warn/30', dot: 'bg-warn', label: 'Concern' },
  bad: { text: 'text-bad', bg: 'bg-bad/10', ring: 'ring-bad/30', dot: 'bg-bad', label: 'High risk' },
  info: { text: 'text-info', bg: 'bg-info/10', ring: 'ring-info/30', dot: 'bg-info', label: 'Info' },
};

export const GRADES: Grade[] = ['A', 'B', 'C', 'D', 'E', 'F'];

export const gradeMeta: Record<Grade, { label: string; cls: string }> = {
  A: { label: 'Excellent, user-friendly terms', cls: 'bg-emerald-500 text-white' },
  B: { label: 'Generally favorable terms', cls: 'bg-lime-500 text-lime-950' },
  C: { label: 'Mixed terms with some concerns', cls: 'bg-amber-400 text-amber-950' },
  D: { label: 'Several unfavorable terms', cls: 'bg-orange-500 text-white' },
  E: { label: 'Many unfavorable terms', cls: 'bg-red-500 text-white' },
  F: { label: 'Highly unfavorable terms', cls: 'bg-red-800 text-white' },
};

export const severityRank: Record<Severity, number> = { info: 0, low: 1, medium: 2, high: 3 };
