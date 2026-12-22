import type { ReactNode } from 'react';

/** Page title in the shell's large style, with an optional small teal line above it. */
export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {eyebrow ? <p className="mb-2 text-sm font-medium text-accent">{eyebrow}</p> : null}
        <h1 className="text-3xl font-medium tracking-tight text-ink sm:text-[40px] sm:leading-[1.1]">{title}</h1>
        {description ? <p className="mt-2 text-sm text-ink-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
