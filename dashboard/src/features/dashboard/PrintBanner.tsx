import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../../lib/api';
import { queryKeys } from '../../lib/api/query-keys';
import { useT } from '../../lib/i18n';

/** A room created, renamed or given a new QR code within this window probably needs a fresh print. */
const RECENT_MS = 7 * 24 * 60 * 60 * 1000;

/** Flat, abstract composition: a platform, rounded cubes, a sphere and a ring. Decorative only. */
function BannerArt() {
  return (
    <svg viewBox="0 0 220 170" aria-hidden="true" focusable="false" className="h-full w-full">
      {/* platform */}
      <rect x="70" y="128" width="160" height="50" rx="10" fill="#2f5bd3" />
      <rect x="70" y="128" width="160" height="12" rx="6" fill="#4a77ea" />
      <ellipse cx="150" cy="130" rx="34" ry="9" fill="#2448b5" />
      {/* lavender ring */}
      <ellipse cx="160" cy="58" rx="20" ry="9" fill="none" stroke="#c48bf2" strokeWidth="4" transform="rotate(-18 160 58)" />
      {/* lime sphere */}
      <circle cx="142" cy="22" r="20" fill="#b7e34a" />
      <circle cx="135" cy="15" r="6" fill="#d6f27f" />
      {/* rounded cubes */}
      <rect x="40" y="58" width="40" height="40" rx="10" fill="#f3f7f6" transform="rotate(-16 60 78)" />
      <rect x="44" y="62" width="32" height="10" rx="5" fill="#ffffff" transform="rotate(-16 60 78)" />
      <rect x="96" y="84" width="22" height="40" rx="9" fill="#e8eeed" transform="rotate(12 107 104)" />
      <rect x="166" y="100" width="34" height="26" rx="8" fill="#ffffff" transform="rotate(-8 183 113)" />
      {/* small pieces */}
      <circle cx="104" cy="74" r="7" fill="#1f9d55" />
      <circle cx="92" cy="122" r="6" fill="#9b6cf0" />
      <circle cx="180" cy="90" r="5" fill="#2dd4bf" />
      <rect x="118" y="112" width="14" height="8" rx="4" fill="#1f9d55" transform="rotate(30 125 116)" />
    </svg>
  );
}

/**
 * The teal call-to-action card. It counts active rooms changed in the last 7 days (new room, new
 * QR code, edits) and prints exactly those; with none, it offers the full set of active rooms.
 */
export function PrintBanner() {
  const { t } = useT();
  const rooms = useQuery({ queryKey: queryKeys.roomsAll(false), queryFn: () => api.rooms.all(false) });
  const active = rooms.data ?? [];
  // Captured once per mount: the 'last 7 days' cut-off doesn't need to tick.
  const [since] = useState(() => Date.now() - RECENT_MS);
  const recent = active.filter((room) => Date.parse(room.updatedAt) >= since);
  const hasRecent = recent.length > 0;
  const to = hasRecent ? `/rooms/print?ids=${recent.map((room) => room.id).join(',')}` : '/rooms/print?all=1';
  const title = rooms.isPending
    ? t('dashboard.bannerTitle')
    : hasRecent
      ? t(recent.length === 1 ? 'dashboard.bannerRecentOne' : 'dashboard.bannerRecentMany', { count: recent.length })
      : t('dashboard.bannerUpToDate');
  const cta = hasRecent ? t('dashboard.bannerPrintRecent', { count: recent.length }) : t('dashboard.bannerPrintAll', { count: active.length });
  const isDisabled = rooms.isPending || rooms.isError || active.length === 0;
  return (
    <section
      aria-labelledby="print-banner-title"
      className="relative isolate overflow-hidden rounded-[20px] bg-gradient-to-br from-[#14807d] to-[#0f6e6b] p-6 text-white shadow-card"
    >
      <div className="relative z-10 max-w-[60%]">
        <p className="text-[11px] font-medium tracking-[0.08em] text-white/75 uppercase">{t('dashboard.bannerLabel')}</p>
        <h2 id="print-banner-title" className="mt-2 text-xl leading-snug font-semibold sm:text-2xl">
          {title}
        </h2>
        {rooms.isError ? <p className="mt-2 text-xs text-white/80">{t('dashboard.bannerError')}</p> : null}
        {isDisabled ? (
          <span aria-disabled="true" className="mt-5 inline-flex h-9 items-center rounded-full bg-white/60 px-4 text-xs font-semibold text-[#0f6e6b]">
            {t('dashboard.bannerCta')}
          </span>
        ) : (
          <Link
            to={to}
            className="mt-5 inline-flex h-9 items-center rounded-full bg-white px-4 text-xs font-semibold text-[#0f6e6b] shadow-sm transition-colors hover:bg-white/90"
          >
            {cta}
          </Link>
        )}
      </div>
      <div className="pointer-events-none absolute -bottom-2 end-0 h-full w-[48%] rtl:-scale-x-100">
        <BannerArt />
      </div>
    </section>
  );
}
