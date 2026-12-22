import { Children, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, OptionHTMLAttributes, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';

/** Same shape as a native change event, so call sites keep using `event.target.value`. */
export interface ListboxChange {
  target: { value: string };
}

export interface ListboxProps {
  value: string;
  onChange: (event: ListboxChange) => void;
  /** Plain `<option value>` elements, exactly as with a native select. */
  children: ReactNode;
  id?: string | undefined;
  /** Accessible name when there is no visible `<label htmlFor>`. */
  ariaLabel?: string | undefined;
  ariaDescribedBy?: string | undefined;
  isInvalid?: boolean;
  disabled?: boolean | undefined;
  className?: string | undefined;
}

interface OptionData {
  value: string;
  label: ReactNode;
  text: string;
  disabled: boolean;
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  return '';
}

function readOptions(children: ReactNode): OptionData[] {
  const options: OptionData[] = [];
  Children.forEach(children, (child) => {
    if (!isValidElement<OptionHTMLAttributes<HTMLOptionElement>>(child) || child.type !== 'option') return;
    const value = child.props.value;
    options.push({
      value: typeof value === 'string' || typeof value === 'number' ? String(value) : '',
      label: child.props.children,
      text: textOf(child.props.children),
      disabled: child.props.disabled === true,
    });
  });
  return options;
}

const POPOVER_MAX_HEIGHT = 288;

/**
 * A styled replacement for the native select (whose open list the OS draws and CSS can't theme).
 * Focus stays on the trigger and the active option is announced with aria-activedescendant,
 * so it also works inside the modal focus trap. The list is portalled with fixed positioning
 * so a scrolling modal can't clip it.
 */
export function Listbox({ value, onChange, children, id, ariaLabel, ariaDescribedBy, isInvalid = false, disabled = false, className }: ListboxProps) {
  const options = readOptions(children);
  const selectedIndex = options.findIndex((option) => option.value === value);
  const selected = selectedIndex >= 0 ? options[selectedIndex] : undefined;
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [rect, setRect] = useState<{ top: number; left: number; width: number; openUp: boolean } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const typeahead = useRef({ text: '', at: 0 });
  const listId = useId();

  function place() {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const box = trigger.getBoundingClientRect();
    const openUp = window.innerHeight - box.bottom < POPOVER_MAX_HEIGHT && box.top > window.innerHeight - box.bottom;
    setRect({ top: openUp ? box.top : box.bottom, left: box.left, width: box.width, openUp });
  }

  function open() {
    if (disabled) return;
    place();
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : options.findIndex((option) => !option.disabled));
    setIsOpen(true);
  }

  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled) return;
    setIsOpen(false);
    if (option.value !== value) onChange({ target: { value: option.value } });
  }

  function step(from: number, delta: 1 | -1): number {
    // Walk at most one full lap, skipping disabled options.
    const lap = options.map((_option, offset) => (from + delta * (offset + 1) + options.length * 2) % options.length);
    return lap.find((index) => options[index]?.disabled === false) ?? from;
  }

  useEffect(() => {
    if (!isOpen) return;
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (triggerRef.current?.contains(target) || listRef.current?.contains(target)) return;
      setIsOpen(false);
    }
    function onReflow(event: Event) {
      if (event.type === 'scroll' && listRef.current?.contains(event.target as Node)) return;
      setIsOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [isOpen]);

  useLayoutEffect(() => {
    if (!isOpen || activeIndex < 0) return;
    const item = listRef.current?.querySelector<HTMLElement>(`[data-index="${String(activeIndex)}"]`);
    // Not every environment implements scrollIntoView (jsdom in tests).
    if (item && typeof item.scrollIntoView === 'function') item.scrollIntoView({ block: 'nearest' });
  }, [isOpen, activeIndex]);

  function onKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (disabled) return;
    const { key } = event;
    if (!isOpen) {
      if (key === 'ArrowDown' || key === 'ArrowUp' || key === 'Enter' || key === ' ') {
        event.preventDefault();
        open();
      }
      return;
    }
    if (key === 'Escape' || key === 'Tab') {
      if (key === 'Escape') {
        event.preventDefault();
        // Close only the list, not the modal around it.
        event.stopPropagation();
      }
      setIsOpen(false);
    } else if (key === 'ArrowDown' || key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((index) => step(index < 0 ? -1 : index, key === 'ArrowDown' ? 1 : -1));
    } else if (key === 'Home' || key === 'End') {
      event.preventDefault();
      setActiveIndex(key === 'Home' ? step(-1, 1) : step(options.length, -1));
    } else if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      choose(activeIndex);
    } else if (key.length === 1) {
      const now = Date.now();
      const buffer = now - typeahead.current.at > 600 ? key : typeahead.current.text + key;
      typeahead.current = { text: buffer, at: now };
      const match = options.findIndex((option) => !option.disabled && option.text.toLowerCase().startsWith(buffer.toLowerCase()));
      if (match >= 0) setActiveIndex(match);
    }
  }

  const activeId = isOpen && activeIndex >= 0 ? `${listId}-${String(activeIndex)}` : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-describedby={ariaDescribedBy}
        aria-invalid={isInvalid || undefined}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-controls={isOpen ? listId : undefined}
        aria-activedescendant={activeId}
        disabled={disabled}
        onClick={() => {
          if (isOpen) setIsOpen(false);
          else open();
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'group flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl border bg-white/60 ps-3 pe-2.5 text-start text-sm text-ink shadow-sm transition-colors hover:border-accent/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/5',
          isOpen ? 'border-accent ring-2 ring-accent-soft' : isInvalid ? 'border-danger' : 'border-line',
          className,
        )}
      >
        <span className={cn('truncate', !selected && 'text-ink-muted')}>{selected?.label ?? ''}</span>
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={cn('size-4 shrink-0 text-ink-muted transition-transform duration-200', isOpen && 'rotate-180 text-accent')}
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      {isOpen && rect
        ? createPortal(
            <ul
              ref={listRef}
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              style={{
                position: 'fixed',
                left: rect.left,
                minWidth: rect.width,
                maxHeight: POPOVER_MAX_HEIGHT,
                ...(rect.openUp ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.top + 6 }),
              }}
              className="z-[70] overflow-y-auto rounded-2xl border border-line bg-panel p-1.5 text-sm shadow-overlay"
            >
              {options.map((option, index) => {
                const isSelected = index === selectedIndex;
                const isActive = index === activeIndex;
                return (
                  <li
                    key={`${option.value}-${String(index)}`}
                    id={`${listId}-${String(index)}`}
                    data-index={index}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    onPointerEnter={() => {
                      if (!option.disabled) setActiveIndex(index);
                    }}
                    onClick={() => {
                      choose(index);
                    }}
                    className={cn(
                      'flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2 whitespace-nowrap select-none',
                      isSelected ? 'bg-primary font-semibold text-on-primary' : isActive ? 'bg-accent-soft text-ink' : 'text-ink',
                      option.disabled && 'cursor-not-allowed opacity-50',
                    )}
                  >
                    <span>{option.label}</span>
                    {isSelected ? (
                      <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4 shrink-0">
                        <path d="m3.5 8.5 3 3 6-7" />
                      </svg>
                    ) : null}
                  </li>
                );
              })}
            </ul>,
            document.body,
          )
        : null}
    </>
  );
}
