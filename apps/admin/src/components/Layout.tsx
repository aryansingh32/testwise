import {
  Activity,
  AlertTriangle,
  Banknote,
  BarChart2,
  CheckCircle,
  ClipboardList,
  Clock,
  CreditCard,
  Database,
  DollarSign,
  Download,
  FileText,
  FileUp,
  FolderTree,
  Gauge,
  Globe,
  History,
  Image,
  LifeBuoy,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  Monitor,
  Network,
  PieChart,
  Search,
  ScrollText,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Swords,
  Target,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
  ScanEye,
  Wifi,
  X,
  Zap,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { can, getSession, logout } from '../lib/api';
import { ErrorBoundary } from './ErrorBoundary';
import { cx } from './ui';
import { setAppearance, useAppearance, type AppearanceMode } from '../lib/appearance';

const NAV: { group: string; items: { to: string; label: string; icon: typeof Gauge; perm: string; exact?: boolean }[] }[] = [
  { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: Gauge, perm: 'dashboard.view', exact: true }] },
  {
    group: 'Intelligence & Analytics',
    items: [
      { to: '/security', label: 'Security Dashboard', icon: Shield, perm: 'security.read' },
      { to: '/users/intelligence', label: 'User Intelligence', icon: Users, perm: 'analytics.read' },
      { to: '/monitoring', label: 'API Monitoring', icon: Monitor, perm: 'monitoring.read' },
      { to: '/business', label: 'Business Intelligence', icon: BarChart2, perm: 'analytics.read' },
    ],
  },
  {
    group: 'Incident Response',
    items: [
      { to: '/incidents', label: 'Incident Response', icon: AlertTriangle, perm: 'incidents.read' },
      { to: '/runbooks', label: 'Runbooks', icon: FileText, perm: 'incidents.read' },
      { to: '/maintenance', label: 'Maintenance Windows', icon: Clock, perm: 'incidents.read' },
      { to: '/alerts', label: 'Alert Rules', icon: Zap, perm: 'incidents.read' },
    ],
  },
  {
    group: 'Data & Compliance',
    items: [
      { to: '/exports', label: 'Data Export', icon: Download, perm: 'exports.read' },
      { to: '/gdpr', label: 'GDPR/CCPA Requests', icon: Lock, perm: 'exports.read' },
    ],
  },
  {
    group: 'Content & Question Bank',
    items: [
      { to: '/questions', label: 'Questions', icon: ScrollText, perm: 'content.read', exact: true },
      { to: '/questions/import', label: 'Bulk upload', icon: FileUp, perm: 'content.write' },
      { to: '/questions/queues', label: 'Review queues', icon: CheckCircle, perm: 'content.read' },
      { to: '/questions/enrichment', label: 'AI & Hindi enrichment', icon: Sparkles, perm: 'content.read' },
      { to: '/questions/analytics', label: 'Question analytics', icon: TrendingUp, perm: 'content.read' },
      { to: '/taxonomy', label: 'Exams & subjects', icon: FolderTree, perm: 'content.read' },
      { to: '/tests', label: 'Tests', icon: ClipboardList, perm: 'content.read' },
      { to: '/store', label: 'Test series & coupons', icon: ShoppingBag, perm: 'content.read' },
    ],
  },
  {
    group: 'Competition',
    items: [
      { to: '/compete', label: 'Compete Control Center', icon: Target, perm: 'analytics.read' },
      { to: '/tournaments', label: 'Test Wars / Tournaments', icon: Trophy, perm: 'tournament.read' },
      { to: '/duels', label: 'Duels & Bots', icon: Swords, perm: 'tournament.read' },
      { to: '/proctoring', label: 'Proctoring', icon: ScanEye, perm: 'proctor.view' },
    ],
  },
  {
    group: 'App & Growth',
    items: [
      { to: '/cms', label: 'Home screen', icon: Image, perm: 'tournament.read' },
      { to: '/users', label: 'Students', icon: Users, perm: 'users.read', exact: true },
      { to: '/support', label: 'Support & FAQs', icon: LifeBuoy, perm: 'support.read' },
      { to: '/notifications', label: 'Notifications', icon: Megaphone, perm: 'support.read' },
      { to: '/announcements', label: 'Announcements', icon: MessageSquare, perm: 'support.read' },
      { to: '/pet-studio', label: 'Pet Studio', icon: Zap, perm: 'config.read' },
      { to: '/settings', label: 'Settings', icon: Settings, perm: 'config.read' },
    ],
  },
  {
    group: 'Money & Payments',
    items: [
      { to: '/finance', label: 'Finance', icon: Banknote, perm: 'finance.read' },
      { to: '/wallet', label: 'Wallet & rewards', icon: Wallet, perm: 'wallet.read' },
      { to: '/payments', label: 'Payment Operations', icon: CreditCard, perm: 'payments.read' },
    ],
  },
  {
    group: 'Governance',
    items: [
      { to: '/admins', label: 'Admins & roles', icon: ShieldCheck, perm: 'admins.manage' },
      { to: '/audit', label: 'Audit log', icon: History, perm: 'audit.read' },
    ],
  },
];

const QUESTION_SUBPAGES = new Set([
  '/questions/import',
  '/questions/queues',
  '/questions/enrichment',
  '/questions/analytics',
]);

function isNavItemActive(pathname: string, to: string, exact?: boolean): boolean {
  if (exact) {
    if (to === '/questions' && pathname.startsWith('/questions/') && !QUESTION_SUBPAGES.has(pathname)) {
      return true;
    }
    return pathname === to;
  }
  return pathname === to || pathname.startsWith(`${to}/`);
}

/** The API remains authoritative; this also prevents loading forbidden pages through deep links. */
const PAGE_PERMISSIONS: [RegExp, string][] = [
  [/^\/$/, 'dashboard.view'],
  [/^\/questions\/(new|import)$/, 'content.write'],
  [/^\/tests\/new(\/|$)/, 'content.write'],
  [/^\/store\/series\/new(\/|$)/, 'store.write'],
  [/^\/tournaments\/new(\/|$)/, 'tournament.write'],
  [/^\/(questions|taxonomy|tests|store)(\/|$)/, 'content.read'],
  [/^\/(tournaments|duels|cms)(\/|$)/, 'tournament.read'],
  [/^\/compete(\/|$)/, 'analytics.read'],
  [/^\/proctoring(\/|$)/, 'proctor.view'],
  [/^\/(support|notifications|announcements)(\/|$)/, 'support.read'],
  [/^\/users\/intelligence(\/|$)/, 'analytics.read'],
  [/^\/users(\/|$)/, 'users.read'],
  [/^\/pet-studio(\/|$)/, 'config.read'],
  [/^\/settings(\/|$)/, 'config.read'],
  [/^\/finance(\/|$)/, 'finance.read'],
  [/^\/wallet(\/|$)/, 'wallet.read'],
  [/^\/admins(\/|$)/, 'admins.manage'],
  [/^\/audit(\/|$)/, 'audit.read'],
  // Enterprise pages
  [/^\/security(\/|$)/, 'security.read'],
  [/^\/monitoring(\/|$)/, 'monitoring.read'],
  [/^\/business(\/|$)/, 'analytics.read'],
  [/^\/incidents(\/|$)/, 'incidents.read'],
  [/^\/runbooks(\/|$)/, 'incidents.read'],
  [/^\/maintenance(\/|$)/, 'incidents.read'],
  [/^\/alerts(\/|$)/, 'incidents.read'],
  [/^\/exports(\/|$)/, 'exports.read'],
  [/^\/gdpr(\/|$)/, 'exports.read'],
  [/^\/payments(\/|$)/, 'payments.read'],
];

function PageAccess() {
  const { pathname } = useLocation();
  const permission = PAGE_PERMISSIONS.find(([pattern]) => pattern.test(pathname))?.[1];
  if (permission && !can(permission)) return <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-6"><h1 className="text-xl font-bold">Access required</h1><p className="mt-2">Your role does not have permission to view this page. Choose an available page from the menu or ask your administrator.</p></div>;
  return (
    <ErrorBoundary resetKey={pathname}>
      <Outlet />
    </ErrorBoundary>
  );
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const admin = getSession()?.admin;
  const appearance = useAppearance();
  const { pathname } = useLocation();
  const [search, setSearch] = useState('');
  const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const visibleGroups = NAV.flatMap((group) => {
    const items = group.items.filter((item) => can(item.perm) &&
      terms.every((term) => `${item.label} ${group.group} ${item.to}`.toLowerCase().includes(term)));
    return items.length ? [{ ...group, items }] : [];
  });
  const matchingPages = visibleGroups.reduce((total, group) => total + group.items.length, 0);
  return (
    <>
      <div className="flex items-center gap-2 px-5 py-5">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500 font-extrabold text-ink">T</div>
        <div>
          <p className="text-base font-extrabold leading-none text-white">Testwise</p>
          <p className="text-[10px] font-semibold tracking-widest text-gray-400">CONTROL CENTER</p>
        </div>
      </div>
      <div className="relative mx-3">
        <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-300" />
        <input
          type="search"
          aria-label="Find a page"
          placeholder="Find a page"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && search) {
              event.preventDefault();
              event.stopPropagation();
              setSearch('');
            }
          }}
          className="min-h-12 w-full rounded-lg border border-white/25 bg-white/5 py-2 pl-9 pr-3 text-base text-white placeholder:text-slate-300 focus-visible:outline-2 focus-visible:outline-amber-400"
        />
      </div>
      <nav aria-label="Main navigation" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {terms.length > 0 && (
          <p role="status" className="px-3 pt-3 text-xs text-slate-300">
            {matchingPages
              ? `${matchingPages} matching ${matchingPages === 1 ? 'page' : 'pages'}`
              : 'No pages match. Try a page name or section.'}
          </p>
        )}
        {visibleGroups.map((g) => (
          <div key={g.group} className="mt-4">
            <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-gray-400">{g.group}</p>
            {g.items.map((i) => {
              const active = isNavItemActive(pathname, i.to, i.exact);
              return (
                <NavLink
                  key={i.to}
                  onClick={() => { setSearch(''); onNavigate?.(); }}
                  to={i.to}
                  end={i.exact}
                  aria-current={active ? 'page' : undefined}
                  className={cx(
                    'flex min-h-11 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-amber-400',
                    active
                      ? 'bg-white/15 font-semibold text-white shadow-sm'
                      : 'text-gray-300 hover:bg-white/5 hover:text-white',
                  )}
                >
                  <i.icon size={16} className="shrink-0" />
                  {i.label}
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 p-4">
        <label className="mb-3 flex items-center justify-between gap-2 text-xs text-gray-300">
          Appearance
          <select aria-label="Appearance" value={appearance} onChange={(event) => setAppearance(event.target.value as AppearanceMode)} className="min-h-12 rounded-lg border border-white/20 bg-ink px-2 text-xs text-white focus-visible:outline-amber-400">
            <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
          </select>
        </label>
        <p className="truncate text-sm font-semibold text-white">{admin?.name}</p>
        <p className="truncate text-xs text-gray-400">{admin?.role.replace('_', ' ')}</p>
        <button type="button" onClick={() => void logout()} className="mt-3 flex min-h-12 items-center gap-2 text-xs text-gray-300 hover:text-white focus-visible:outline-amber-400">
          <LogOut size={14} /> Sign out
        </button>
      </div>
    </>
  );
}

export function Layout() {
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const { pathname } = useLocation();
  const open = drawerPath === pathname;
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const drawerOpenRef = useRef(false);
  const mainRef = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  const followedLink = useRef(false);
  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    mainRef.current?.focus();
  }, [pathname]);
  useEffect(() => {
    if (open) {
      drawerOpenRef.current = true;
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const drawerEl = drawerRef.current;
      const selector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      const focusable = () => Array.from(drawerEl?.querySelectorAll<HTMLElement>(selector) ?? []).filter((item) => item.getClientRects().length > 0);
      (closeBtnRef.current ?? focusable()[0] ?? drawerEl)?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setDrawerPath(null);
          return;
        }
        if (e.key === 'Tab') {
          const items = focusable();
          const first = items[0];
          const last = items.at(-1);
          if (!first) {
            e.preventDefault();
            drawerEl?.focus();
          } else if (e.shiftKey && (document.activeElement === first || document.activeElement === drawerEl)) {
            e.preventDefault();
            last?.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };
      document.addEventListener('keydown', onKey);
      return () => {
        document.removeEventListener('keydown', onKey);
        document.body.style.overflow = prevOverflow;
      };
    }
    if (drawerOpenRef.current) {
      drawerOpenRef.current = false;
      if (followedLink.current) {
        followedLink.current = false;
        mainRef.current?.focus();
      } else {
        menuBtnRef.current?.focus();
      }
    }
    return undefined;
  }, [open]);

  return (
    <div className="flex min-h-full">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:p-3 focus:font-semibold focus:text-ink focus:shadow-lg">Skip to main content</a>
      <aside style={{ colorScheme: 'dark' }} className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-ink text-gray-300 lg:flex">
        <SidebarContent />
      </aside>
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-3 bg-ink px-3 text-white lg:hidden">
        <button
          ref={menuBtnRef}
          type="button"
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="mobile-nav-drawer"
          onClick={() => setDrawerPath(pathname)}
          className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-white/10 focus-visible:outline-amber-400"
        >
          <Menu size={20} />
        </button>
        <span className="text-sm font-extrabold">Testwise</span>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setDrawerPath(null)} />
          <aside
            ref={drawerRef}
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            tabIndex={-1}
            style={{ colorScheme: 'dark' }}
            className="tw-motion-drawer absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-ink pt-2 text-gray-300"
          >
            <button
              ref={closeBtnRef}
              type="button"
              aria-label="Close menu"
              className="absolute right-2 top-3 z-10 flex h-12 w-12 items-center justify-center rounded-xl text-gray-300 hover:bg-white/10 focus-visible:outline-amber-400"
              onClick={() => setDrawerPath(null)}
            >
              <X size={18} />
            </button>
            <SidebarContent onNavigate={() => { followedLink.current = true; setDrawerPath(null); }} />
          </aside>
        </div>
      )}
      <main ref={mainRef} id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 pt-[72px] sm:p-6 sm:pt-[72px] lg:p-8">
        <div className="mx-auto max-w-7xl">
          <PageAccess />
        </div>
      </main>
    </div>
  );
}
