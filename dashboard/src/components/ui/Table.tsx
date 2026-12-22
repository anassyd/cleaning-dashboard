import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from './cn';

/** A horizontally scrollable table (tablet widths) with a sticky header. */
export function Table({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="w-full min-w-[720px] border-collapse text-start text-sm">
        {children}
      </table>
    </div>
  );
}

export function THead({ children }: { children: ReactNode }) {
  return <thead className="border-b border-line text-ink-muted [&_tr]:border-0 [&_tr:hover]:bg-transparent">{children}</thead>;
}

const ALIGN = /\btext-(start|end|center|left|right)\b/;

export function Th({ className, ...rest }: ThHTMLAttributes<HTMLTableCellElement>) {
  return <th scope="col" className={cn('h-10 px-4 align-middle', className && ALIGN.test(className) ? null : 'text-start', ' text-[11px] font-medium tracking-[0.06em] whitespace-nowrap uppercase first:ps-6 last:pe-6', className)} {...rest} />;
}

export function Tr({ className, ...rest }: HTMLAttributes<HTMLTableRowElement>) {
  return <tr className={cn('border-b border-line transition-colors last:border-b-0 hover:bg-surface-muted', className)} {...rest} />;
}

export function Td({ className, ...rest }: TdHTMLAttributes<HTMLTableCellElement>) {
  return <td className={cn('px-4 py-3 align-middle tabular-nums', className && ALIGN.test(className) ? null : 'text-start', ' first:ps-6 last:pe-6', className)} {...rest} />;
}
