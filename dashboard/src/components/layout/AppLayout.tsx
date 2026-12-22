import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../../features/auth/auth-context';
import { IconButton } from '../ui/Button';
import { cn } from '../ui/cn';
import {
  BellIcon,
  CloseIcon,
  DashboardIcon,
  LanguageIcon,
  LogoutIcon,
  MenuIcon,
  MonitorIcon,
  MoonIcon,
  RoomsIcon,
  SearchIcon,
  ShieldIcon,
  SunIcon,
  UsersIcon,
} from '../ui/icons';
import { useT, type MessageKey } from '../../lib/i18n';
import { initialsOf } from '../../lib/initials';
import { GlobalSearch } from './GlobalSearch';
import { setTheme, useThemePreference, type ThemePreference } from '../../lib/theme';

interface NavItem {
  to: string;
  labelKey: MessageKey;
  icon: typeof DashboardIcon;
  end: boolean;
}

const NAV_ITEMS: readonly NavItem[] = [
  { to: '/', labelKey: 'nav.dashboard', icon: DashboardIcon, end: true },
  { to: '/rooms', labelKey: 'nav.rooms', icon: RoomsIcon, end: false },
  { to: '/proof-trail', labelKey: 'nav.proofTrail', icon: ShieldIcon, end: false },
  { to: '/staff', labelKey: 'nav.staff', icon: UsersIcon, end: false },
];

/** English / Arabic switch: persisted in localStorage, English by default. */
function LanguageToggle() {
  const { t, lang, setLang } = useT();
  return (
    <button
      type="button"
      aria-label={`${t('lang.label')}: ${t('lang.switch')}`}
      title={t('lang.label')}
      onClick={() => {
        setLang(lang === 'ar' ? 'en' : 'ar');
      }}
      className="inline-flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-xs font-medium text-accent transition-colors hover:bg-accent-soft"
    >
      <LanguageIcon width={16} height={16} />
      <span lang={lang === 'ar' ? 'en' : 'ar'}>{t('lang.switch')}</span>
    </button>
  );
}

const THEME_ORDER: readonly ThemePreference[] = ['light', 'dark', 'system'];

/** Theme toggle (bonus, D-47): cycles light, dark, system. Defaults to system. */
function ThemeToggle() {
  const { t } = useT();
  const preference = useThemePreference();
  const next = THEME_ORDER[(THEME_ORDER.indexOf(preference) + 1) % THEME_ORDER.length] ?? 'system';
  const currentLabel = t(`theme.${preference}`);
  return (
    <IconButton
      label={`${t('theme.label')}: ${currentLabel}`}
      onClick={() => {
        setTheme(next);
      }}
    >
      {preference === 'dark' ? <MoonIcon /> : preference === 'light' ? <SunIcon /> : <MonitorIcon />}
    </IconButton>
  );
}

function NavItemLink({ item, onNavigate }: { item: NavItem; onNavigate: (() => void) | undefined }) {
  const { t } = useT();
  const { to, labelKey, icon: Icon, end } = item;
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cn(
          'flex h-11 items-center gap-3 rounded-xl px-4 text-sm font-medium transition-colors [&_svg]:size-[18px]',
          isActive ? 'bg-primary text-on-primary shadow-pill' : 'text-accent hover:bg-accent-soft',
        )
      }
    >
      <Icon />
      {t(labelKey)}
    </NavLink>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useT();
  const { signOut } = useAuth();
  return (
    <div className="flex h-full flex-col px-4 py-8">
      <p className="px-3 text-xl font-bold tracking-tight text-ink">{t('app.name')}</p>
      <nav aria-label={t('nav.main')} className="mt-10 flex-1">
        <ul className="space-y-3">
          {NAV_ITEMS.map((item) => (
            <li key={item.to}>
              <NavItemLink item={item} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex items-center gap-1 px-1">
        <ThemeToggle />
        <LanguageToggle />
        <IconButton label={t('layout.signOut')} onClick={signOut} className="ms-auto">
          <LogoutIcon />
        </IconButton>
      </div>
    </div>
  );
}

/** Search, alerts and the signed-in admin, at the top end of the content (desktop and tablet). */
function TopActions() {
  const { t } = useT();
  const { state } = useAuth();
  const name = state.status === 'admin' ? state.profile.name : t('layout.admin');
  const linkClass = 'inline-flex size-9 items-center justify-center rounded-xl text-accent transition-colors hover:bg-accent-soft [&_svg]:size-5';
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsSearchOpen(true);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        aria-label={t('layout.search')}
        title={`${t('layout.search')} (Ctrl K)`}
        aria-haspopup="dialog"
        onClick={() => {
          setIsSearchOpen(true);
        }}
        className={linkClass}
      >
        <SearchIcon />
      </button>
      <GlobalSearch
        isOpen={isSearchOpen}
        onClose={() => {
          setIsSearchOpen(false);
        }}
      />
      <Link to="/proof-trail?tab=overdue&preset=today" aria-label={t('layout.alerts')} title={t('layout.alerts')} className={linkClass}>
        <BellIcon />
      </Link>
      <span className="ms-2 flex items-center gap-2.5">
        <span aria-hidden="true" className="flex size-9 items-center justify-center rounded-full bg-primary text-xs font-semibold text-on-primary ring-2 ring-white/70 dark:ring-white/10">
          {initialsOf(name)}
        </span>
        <span className="hidden max-w-40 truncate text-sm font-semibold text-ink sm:inline">{name}</span>
      </span>
    </div>
  );
}

/** A floating frosted shell: the sidebar inside it on desktop (≥ lg), a slide-in sidebar below that (DASHBOARD §1). */
export function AppLayout() {
  const { t } = useT();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    if (!isMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMenuOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isMenuOpen]);

  const current = NAV_ITEMS.find((item) => (item.end ? pathname === item.to : pathname.startsWith(item.to)));

  return (
    <div className="min-h-screen p-0 sm:p-4 lg:p-8">
      <a href="#main" className="sr-only z-50 rounded-xl bg-panel px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:start-2">
        {t('layout.skip')}
      </a>

      {isMenuOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-scrim/50 backdrop-blur-sm" aria-hidden="true" onClick={() => { setIsMenuOpen(false); }} />
          <div role="dialog" aria-modal="true" aria-label={t('layout.navigation')} className="relative h-full w-64 bg-panel shadow-overlay">
            <SidebarContent onNavigate={() => { setIsMenuOpen(false); }} />
            <IconButton label={t('layout.closeNav')} className="absolute top-7 end-3" onClick={() => { setIsMenuOpen(false); }}>
              <CloseIcon />
            </IconButton>
          </div>
        </div>
      ) : null}

      <div className="glass-shell mx-auto flex min-h-screen max-w-[1440px] sm:min-h-[calc(100vh-2rem)] sm:rounded-[24px] lg:min-h-[calc(100vh-4rem)]">
        <aside className="hidden w-64 shrink-0 border-e border-white/60 lg:block dark:border-white/10">
          <div className="sticky top-8">
            <SidebarContent />
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header className="pointer-events-none relative z-10 flex items-center gap-3 px-4 [&>*]:pointer-events-auto pt-5 sm:px-8 lg:px-10 lg:pt-8">
            <IconButton className="lg:hidden" label={t('layout.openNav')} aria-expanded={isMenuOpen} onClick={() => { setIsMenuOpen(true); }}>
              <MenuIcon />
            </IconButton>
            <span className="text-sm font-semibold text-ink lg:hidden">{current ? t(current.labelKey) : t('app.name')}</span>
            <div className="ms-auto">
              <TopActions />
            </div>
          </header>
          {/* On the dashboard the welcome line sits beside the actions, as in the design; other pages put actions under their title. */}
          <main id="main" className={cn('px-4 pt-2 pb-10 sm:px-8 lg:px-10', pathname === '/' && 'lg:-mt-11')}>
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
