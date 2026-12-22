import type { ReactNode } from 'react';
import { cn } from './cn';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'danger' | 'warning' | 'missed';

/* Neutral tones are outlined; status tones are subtly tinted (colour only where it carries meaning). */
const TONES: Record<BadgeTone, string> = {
  neutral: 'border-line text-ink-muted',
  info: 'border-line bg-surface-muted text-ink',
  success: 'border-success/20 bg-success-soft text-success-ink',
  danger: 'border-danger/20 bg-danger-soft text-danger-ink',
  warning: 'border-warning/25 bg-warning-soft text-warning-ink',
  missed: 'border-warning/25 bg-missed-soft text-warning-ink',
};

/** Status chip. Always carries text, never colour alone. */
export function Badge({ tone = 'neutral', children, className, title }: { tone?: BadgeTone; children: ReactNode; className?: string; title?: string }) {
  return (
    <span title={title} className={cn('inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums', TONES[tone], className)}>
      {children}
    </span>
  );
}
