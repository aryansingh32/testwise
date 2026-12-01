import {
  Banknote,
  ClipboardList,
  LifeBuoy,
  Megaphone,
  ShoppingBag,
  FileUp,
  FolderTree,
  Gauge,
  History,
  Image,
  LogOut,
  Menu,
  X,
  ScrollText,
  Settings,
  ShieldCheck,
  Swords,
  Trophy,
  Users,
  Wallet,
  ScanEye,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router';
import { can, getSession, logout } from '../lib/api';
import { cx } from './ui';
import { setAppearance, useAppearance, type AppearanceMode } from '../lib/appearance';

const NAV: { group: string; items: { to: string; label: string; icon: typeof Gauge; perm: string }[] }[] = [
  { group: 'Overview', items: [{ to: '/', label: 'Dashboard', icon: Gauge, perm: 'dashboard.view' }] },
  {
    group: 'Content',
    items: [
      { to: '/questions', label: 'Questions', icon: ScrollText, perm: 'content.read' },
      { to: '/questions/import', label: 'Bulk upload', icon: FileUp, perm: 'content.write' },
      { to: '/taxonomy', label: 'Exams & subjects', icon: FolderTree, perm: 'content.read' },
      { to: '/tests', label: 'Tests', icon: ClipboardList, perm: 'content.read' },
      { to: '/store', label: 'Test series & coupons', icon: ShoppingBag, perm: 'content.read' },
    ],
  },
  {
    group: 'Competition',
    items: [
      { to: '/tournaments', label: 'Tournaments', icon: Trophy, perm: 'tournament.read' },
      { to: '/duels', label: 'Duels & bots', icon: Swords, perm: 'tournament.read' },
      { to: '/proctoring', label: 'Proctoring', icon: ScanEye, perm: 'proctor.view' },
    ],
  },
  {
    group: 'App',
    items: [
      { to: '/cms', label: 'Home screen', icon: Image, perm: 'tournament.read' },
      { to: '/users', label: 'Students', icon: Users, perm: 'users.read' },
      { to: '/support', label: 'Support & FAQs', icon: LifeBuoy, perm: 'support.read' },
      { to: '/notifications', label: 'Notifications', icon: Megaphone, perm: 'support.read' },
      { to: '/pet-studio', label: 'Pet Studio', icon: Image, perm: 'config.read' },
      { to: '/settings', label: 'Settings', icon: Settings, perm: 'config.read' },
    ],
  },
  {
    group: 'Money',
    items: [
      { to: '/finance', label: 'Finance', icon: Banknote, perm: 'finance.read' },
      { to: '/wallet', label: 'Wallet & rewards', icon: Wallet, perm: 'wallet.read' },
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

/** The API remains authoritative; this also prevents loading forbidden pages through deep links. */
const PAGE_PERMISSIONS: [RegExp, string][] = [
  [/^\/$/, 'dashboard.view'],
  [/^\/questions\/(new|import)$/, 'content.write'],
  [/^\/tests\/new(\/|$)/, 'content.write'],
  [/^\/store\/series\/new(\/|$)/, 'store.write'],
  [/^\/tournaments\/new(\/|$)/, 'tournament.write'],
  [/^\/(questions|taxonomy|tests|store)(\/|$)/, 'content.read'],
  [/^\/(tournaments|duels|cms)(\/|$)/, 'tournament.read'],
  [/^\/proctoring(\/|$)/, 'proctor.view'],
  [/^\/(support|notifications|announcements)(\/|$)/, 'support.read'],
  [/^\/users(\/|$)/, 'users.read'],
  [/^\/pet-studio(\/|$)/, 'config.read'],
  [/^\/settings(\/|$)/, 'config.read'],
  [/^\/finance(\/|$)/, 'finance.read'],
  [/^\/wallet(\/|$)/, 'wallet.read'],
  [/^\/admins(\/|$)/, 'admins.manage'],
  [/^\/audit(\/|$)/, 'audit.read'],
];

function PageAccess() {
  const { pathname } = useLocation();
  const permission = PAGE_PERMISSIONS.find(([pattern]) => pattern.test(pathname))?.[1];
  if (permission && !can(permission)) return <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-6"><h1 className="text-xl font-bold">Access required</h1><p className="mt-2">Your role does not have permission to view this page. Choose an available page from the menu or ask your administrator.</p></div>;
  return <Outlet />;
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  const admin = getSession()?.admin;
  const appearance = useAppearance();
  return (
    <>
        <div className="flex items-center gap-2 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-500 font-extrabold text-ink">T</div>
          <div>
            <p className="text-base font-extrabold leading-none text-white">Testwise</p>
            <p className="text-[10px] font-semibold tracking-widest text-gray-400">CONTROL CENTER</p>
          </div>
        </div>
        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 pb-4">
          {NAV.map((g) => {
            const items = g.items.filter((i) => can(i.perm));
            if (!items.length) return null;
            return (
              <div key={g.group} className="mt-4">
                <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-gray-400">{g.group}</p>
                {items.map((i) => (
                  <NavLink
                    key={i.to}
                    onClick={onNavigate}
                    to={i.to}
                    end={i.to === '/' || i.to === '/questions' || i.to === '/tests'}
                    className={({ isActive }) =>
                      cx(
                        'flex min-h-12 items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-amber-400',
                        isActive && !i.to.includes('#') ? 'bg-white/10 text-white' : 'hover:bg-white/5 hover:text-white',
                      )
                    }
                  >
                    <i.icon size={16} />
                    {i.label}
                  </NavLink>
                ))}
              </div>
            );
          })}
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
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const drawerOpenRef = useRef(false);
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (open) {
      drawerOpenRef.current = true;
      closeBtnRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          setOpen(false);
        }
      };
      document.addEventListener('keydown', onKey);
      return () => document.removeEventListener('keydown', onKey);
    }
    if (drawerOpenRef.current) {
      drawerOpenRef.current = false;
      menuBtnRef.current?.focus();
    }
    return undefined;
  }, [open]);

  return (
    <div className="flex min-h-full">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-white focus:p-3 focus:font-semibold focus:text-ink focus:shadow-lg">Skip to main content</a>
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col bg-ink text-gray-300 lg:flex">
        <SidebarContent />
      </aside>
      <header className="fixed inset-x-0 top-0 z-30 flex h-14 items-center gap-3 bg-ink px-3 text-white lg:hidden">
        <button
          ref={menuBtnRef}
          type="button"
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="mobile-nav-drawer"
          onClick={() => setOpen(true)}
          className="flex h-12 w-12 items-center justify-center rounded-xl hover:bg-white/10 focus-visible:outline-amber-400"
        >
          <Menu size={20} />
        </button>
        <span className="text-sm font-extrabold">Testwise</span>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-black/50" onClick={() => setOpen(false)} />
          <aside
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
            className="tw-motion-drawer absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-ink pt-2 text-gray-300"
          >
            <button
              ref={closeBtnRef}
              type="button"
              aria-label="Close menu"
              className="absolute right-2 top-3 z-10 flex h-12 w-12 items-center justify-center rounded-xl text-gray-300 hover:bg-white/10 focus-visible:outline-amber-400"
              onClick={() => setOpen(false)}
            >
              <X size={18} />
            </button>
            <SidebarContent onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}
      <main id="main-content" tabIndex={-1} className="min-w-0 flex-1 p-4 pt-[72px] sm:p-6 sm:pt-[72px] lg:p-8">
        <div className="mx-auto max-w-7xl">
          <PageAccess />
        </div>
      </main>
    </div>
  );
}
