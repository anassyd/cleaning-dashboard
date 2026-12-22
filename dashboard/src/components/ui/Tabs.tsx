import { useRef, type KeyboardEvent } from 'react';
import { cn } from './cn';

export interface TabItem<T extends string> {
  value: T;
  label: string;
}

/** Tab list with arrow-key navigation (WAI-ARIA tabs pattern). Panels use `tabPanelProps`. */
export function Tabs<T extends string>({ items, value, onChange, label }: { items: readonly TabItem<T>[]; value: T; onChange: (value: T) => void; label: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    // Arrow keys follow the reading direction (mirrored in right-to-left layouts).
    const isRtl = document.documentElement.dir === 'rtl';
    const forward = isRtl ? 'ArrowLeft' : 'ArrowRight';
    const backward = isRtl ? 'ArrowRight' : 'ArrowLeft';
    const offset = event.key === forward ? 1 : event.key === backward ? -1 : 0;
    if (offset === 0) return;
    event.preventDefault();
    const next = (index + offset + items.length) % items.length;
    const item = items[next];
    if (!item) return;
    onChange(item.value);
    refs.current[next]?.focus();
  }

  return (
    <div role="tablist" aria-label={label} className="inline-flex h-10 items-center rounded-xl bg-surface-muted p-1 text-ink-muted">
      {items.map((item, index) => {
        const isSelected = item.value === value;
        return (
          <button
            key={item.value}
            ref={(element) => {
              refs.current[index] = element;
            }}
            id={`tab-${item.value}`}
            type="button"
            role="tab"
            aria-selected={isSelected}
            aria-controls={`panel-${item.value}`}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => {
              onChange(item.value);
            }}
            onKeyDown={(event) => {
              onKeyDown(event, index);
            }}
            className={cn(
              'inline-flex h-8 items-center rounded-lg px-3.5 text-sm font-medium whitespace-nowrap transition-colors',
              isSelected ? 'bg-primary text-on-primary shadow-pill' : 'hover:text-accent',
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function tabPanelProps(value: string) {
  return { id: `panel-${value}`, role: 'tabpanel' as const, 'aria-labelledby': `tab-${value}` };
}
