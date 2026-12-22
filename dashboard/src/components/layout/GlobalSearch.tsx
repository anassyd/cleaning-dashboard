import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router';
import { api } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { cn } from '../ui/cn';
import { RoomsIcon, SearchIcon, UsersIcon } from '../ui/icons';

interface Result {
  key: string;
  kind: 'room' | 'staff';
  title: string;
  subtitle: string;
  to: string;
}

const MAX_PER_GROUP = 6;

function useDebounced(value: string, delayMs: number): string {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebounced(value);
    }, delayMs);
    return () => {
      clearTimeout(timer);
    };
  }, [value, delayMs]);
  return debounced;
}

/**
 * Header search: rooms (server search) and staff (name or email). A room opens its detail page;
 * a staff member opens the proof trail filtered to them. Opens with Ctrl/⌘ + K too.
 */
export function GlobalSearch({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  // Mounted only while open, so every opening starts with an empty search.
  return isOpen ? <SearchDialog onClose={onClose} /> : null;
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [term, setTerm] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const query = useDebounced(term.trim(), 200);
  const hasQuery = query.length > 0;

  const rooms = useQuery({
    queryKey: ['global-search', 'rooms', query],
    queryFn: () => api.rooms.list({ search: query, page: 1, pageSize: MAX_PER_GROUP, includeInactive: true }),
    enabled: hasQuery,
  });
  const staff = useQuery({
    queryKey: ['global-search', 'staff'],
    queryFn: () => api.staff.list({ includeInactive: true }),
    enabled: true,
    staleTime: 60_000,
  });

  const needle = query.toLowerCase();
  const results: Result[] = hasQuery
    ? [
        ...(rooms.data?.items ?? []).map((room) => ({
          key: `room-${room.id}`,
          kind: 'room' as const,
          title: room.name,
          subtitle: t('common.floorN', { floor: room.floor }),
          to: `/rooms/${room.id}`,
        })),
        ...(staff.data?.items ?? [])
          .filter((person) => person.name.toLowerCase().includes(needle) || person.email.toLowerCase().includes(needle))
          .slice(0, MAX_PER_GROUP)
          .map((person) => ({
            key: `staff-${person.id}`,
            kind: 'staff' as const,
            title: person.name,
            subtitle: person.email,
            to: `/proof-trail?userId=${encodeURIComponent(person.id)}`,
          })),
      ]
    : [];

  useEffect(() => {
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
    return () => {
      previouslyFocused?.focus();
    };
  }, []);

  function go(result: Result | undefined) {
    if (!result) return;
    onClose();
    void navigate(result.to);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (results.length === 0) return;
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((index) => (index + delta + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      go(results[Math.min(activeIndex, results.length - 1)]);
    }
  }

  const isLoading = hasQuery && (rooms.isFetching || staff.isPending);
  const isError = hasQuery && (rooms.isError || staff.isError);
  const roomResults = results.filter((result) => result.kind === 'room');
  const staffResults = results.filter((result) => result.kind === 'staff');
  const activeKey = results[Math.min(activeIndex, results.length - 1)]?.key;

  function renderGroup(title: string, items: Result[]) {
    if (items.length === 0) return null;
    return (
      <li role="presentation">
        <p className="px-3 pt-3 pb-1 text-[11px] font-semibold tracking-[0.06em] text-ink-muted uppercase">{title}</p>
        <ul role="group" aria-label={title}>
          {items.map((result) => {
            const index = results.indexOf(result);
            const Icon = result.kind === 'room' ? RoomsIcon : UsersIcon;
            return (
              <li
                key={result.key}
                id={`search-${result.key}`}
                role="option"
                aria-selected={result.key === activeKey}
                onPointerEnter={() => {
                  setActiveIndex(index);
                }}
                onClick={() => {
                  go(result);
                }}
                className={cn(
                  'flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5',
                  result.key === activeKey ? 'bg-primary text-on-primary' : 'text-ink',
                )}
              >
                <span
                  className={cn(
                    'flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4',
                    result.key === activeKey ? 'bg-white/20' : 'bg-accent-soft text-accent',
                  )}
                >
                  <Icon />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold">{result.title}</span>
                  <span className={cn('block truncate text-xs', result.key === activeKey ? 'text-on-primary/80' : 'text-ink-muted')}>{result.subtitle}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </li>
    );
  }

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-scrim/50 backdrop-blur-sm" aria-hidden="true" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={t('search.title')} className="relative w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-panel shadow-overlay">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <SearchIcon width={18} height={18} className="shrink-0 text-accent" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            role="combobox"
            aria-expanded={results.length > 0}
            aria-controls="global-search-results"
            aria-activedescendant={activeKey ? `search-${activeKey}` : undefined}
            aria-label={t('search.title')}
            placeholder={t('search.placeholder')}
            value={term}
            maxLength={100}
            onChange={(event) => {
              setTerm(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={onKeyDown}
            className="h-14 w-full bg-transparent text-base text-ink placeholder:text-ink-muted focus:outline-none"
          />
          <kbd className="hidden shrink-0 rounded-md border border-line px-1.5 py-0.5 text-[10px] font-medium text-ink-muted sm:inline">Esc</kbd>
        </div>
        <div className="max-h-[50vh] overflow-y-auto p-2">
          {!hasQuery ? (
            <p className="px-3 py-6 text-center text-sm text-ink-muted">{t('search.hint')}</p>
          ) : isError ? (
            <p role="alert" className="px-3 py-6 text-center text-sm text-danger-ink">{t('search.error')}</p>
          ) : results.length === 0 ? (
            <p className="px-3 py-6 text-center text-sm text-ink-muted">{isLoading ? t('search.loading') : t('search.empty', { term: query })}</p>
          ) : (
            <ul id="global-search-results" role="listbox" aria-label={t('search.title')}>
              {renderGroup(t('search.rooms'), roomResults)}
              {renderGroup(t('search.staff'), staffResults)}
            </ul>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
