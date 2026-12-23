/**
 * Signed-in layout: warm dark sidebar with the role's menu grouped under
 * headings, a top bar showing where you are (section / page), the
 * notification bell and your account, a welcome note after sign-up, and a
 * small footer with help links. The sidebar slides in as a menu on phones.
 */
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useSearchParams } from 'react-router-dom';
import { ChevronRight, ExternalLink, HelpCircle, LogOut, Menu, PartyPopper, X } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { NAV_GROUPS, navFor, type NavItem } from '../lib/navigation';
import { Logo } from '../components/Logo';
import { NotificationBell } from '../components/NotificationBell';
import { RouteProgress, useSpotlight } from '../components/motion';
import { useSite } from '../lib/site';
import { firstName } from '../lib/names';

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');

function Brand() {
  const site = useSite();
  return (
    <Link to="/" className="group flex items-center gap-2.5 px-2" title="Go to the website">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 text-white shadow-lg shadow-black/30 transition-transform duration-300 group-hover:scale-105">
        <Logo className="h-6 w-6" />
      </span>
      <span className="min-w-0 leading-tight">
        <span className="block truncate font-[family-name:var(--font-serif)] text-[1.05rem] font-semibold text-white">{site.orgName}</span>
        <span className="block text-[11px] uppercase tracking-[0.14em] text-white/45">Workspace</span>
      </span>
    </Link>
  );
}

/** The nav item that best matches the current address (longest prefix). */
function currentItem(items: NavItem[], pathname: string) {
  return items
    .filter((i) => (i.to === '/app' ? pathname === '/app' : pathname === i.to || pathname.startsWith(`${i.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
}

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  useSpotlight();
  const [params, setParams] = useSearchParams();
  const [open, setOpen] = useState(false);

  useEffect(() => setOpen(false), [location.pathname]);

  if (!user) return null;
  const items = navFor(user.role);
  const here = currentItem(items, location.pathname);
  const welcome = params.get('welcome') === '1';

  const nav = (
    <nav aria-label="Main" className="space-y-6">
      {NAV_GROUPS.map((group) => {
        const list = items.filter((i) => i.group === group);
        if (!list.length) return null;
        return (
          <div key={group}>
            <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/35">{group}</p>
            <ul className="mt-2 space-y-0.5">
              {list.map(({ to, label, icon: Icon }) => (
                <li key={to + label}>
                  <NavLink
                    to={to}
                    end={to === '/app'}
                    className={({ isActive }) =>
                      `group flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-all duration-200 ${
                        isActive ? 'animate-scale-in bg-white text-ink shadow-lg shadow-black/20' : 'text-white/70 hover:translate-x-1 hover:bg-white/[0.06] hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-brand-600' : 'text-white/45 group-hover:text-brand-300'}`} aria-hidden="true" />
                        <span className="flex-1">{label}</span>
                        {isActive && <span className="h-1.5 w-1.5 animate-pop-in rounded-full bg-brand-600" aria-hidden="true" />}
                      </>
                    )}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );

  const sidebarFooter = (
    <div className="mt-8 space-y-1 border-t border-white/10 pt-4 text-sm">
      <Link to="/faq" className="flex items-center gap-3 rounded-xl px-3 py-2 text-white/60 hover:bg-white/[0.06] hover:text-white">
        <HelpCircle className="h-4 w-4" aria-hidden="true" /> Help and FAQ
      </Link>
      <Link to="/" className="flex items-center gap-3 rounded-xl px-3 py-2 text-white/60 hover:bg-white/[0.06] hover:text-white">
        <ExternalLink className="h-4 w-4" aria-hidden="true" /> Visit the website
      </Link>
    </div>
  );

  const sidebarSkin = 'bg-ink bg-[radial-gradient(120%_60%_at_0%_100%,rgb(159_18_57/0.35),transparent_60%)]';

  return (
    <div className="min-h-screen bg-paper lg:flex">
      <a href="#app-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>
      <aside className={`hidden w-68 shrink-0 lg:block ${sidebarSkin}`}>
        <div className="sticky top-0 flex h-screen flex-col overflow-y-auto px-4 py-5">
          <div className="mb-7">
            <Brand />
          </div>
          {nav}
          <div className="mt-auto">{sidebarFooter}</div>
        </div>
      </aside>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/50 backdrop-blur-sm" onClick={() => setOpen(false)} aria-hidden="true" />
          <div className={`absolute inset-y-0 left-0 w-72 animate-slide-in-left overflow-y-auto px-4 py-5 shadow-2xl ${sidebarSkin}`}>
            <div className="mb-7 flex items-center justify-between">
              <Brand />
              <button type="button" onClick={() => setOpen(false)} aria-label="Close menu" className="rounded-lg p-1.5 text-white/70 hover:bg-white/10">
                <X className="h-5 w-5" />
              </button>
            </div>
            {nav}
            {sidebarFooter}
          </div>
        </div>
      )}

      <div className="relative flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-black/5 bg-paper/85 px-4 backdrop-blur-xl sm:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <button type="button" className="rounded-lg p-2 hover:bg-paper-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="You are here" className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className="hidden text-slate-500 sm:inline">{here?.group ?? 'Workspace'}</span>
              <ChevronRight className="hidden h-3.5 w-3.5 text-slate-400 sm:block" aria-hidden="true" />
              <span className="truncate font-semibold text-ink">{here?.label ?? 'Page'}</span>
            </nav>
          </div>
          <div className="flex items-center gap-2 sm:gap-3">
            <NotificationBell />
            <div className="flex items-center gap-2.5">
              <span className="hidden h-9 w-9 items-center justify-center rounded-full bg-ink text-xs font-bold text-white sm:flex" aria-hidden="true">
                {initials(user.fullName)}
              </span>
              <div className="hidden text-left leading-tight sm:block">
                <div className="text-sm font-semibold text-ink">{user.fullName}</div>
                <div className="text-xs text-slate-500">{user.roleLabel}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="group inline-flex items-center gap-1.5 rounded-full border border-black/10 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 transition-all hover:border-brand-200 hover:text-brand-700"
            >
              <LogOut className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" /> Sign out
            </button>
          </div>
        </header>
        <main id="app-main" className="relative mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-7 sm:px-6">
          {welcome && (
            <div className="mb-6 flex animate-fade-up items-start gap-3 rounded-2xl bg-ink p-4 text-white sm:p-5" role="status">
              <PartyPopper className="mt-0.5 h-5 w-5 shrink-0 text-brand-300" aria-hidden="true" />
              <div className="flex-1 text-sm">
                <p className="font-semibold">Welcome, {firstName(user.fullName)}! Your account is ready.</p>
                <p className="mt-0.5 text-white/75">
                  {user.role === 'DONOR'
                    ? 'Fill in your donor profile below so we can tell you when you can donate.'
                    : user.role === 'HOSPITAL_STAFF' || user.role === 'PATIENT'
                      ? 'You can request blood and follow your requests from the menu.'
                      : 'Use the menu to get started.'}
                </p>
              </div>
              <button
                type="button"
                className="rounded-lg p-1 text-white/70 hover:bg-white/10"
                aria-label="Dismiss"
                onClick={() => {
                  params.delete('welcome');
                  setParams(params, { replace: true });
                }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )}
          <RouteProgress path={location.pathname} />
          <div key={location.pathname} className="animate-page-in">
            <Outlet />
          </div>
        </main>
        <footer className="border-t border-black/5 px-4 py-4 text-xs text-slate-500 sm:px-6">
          <div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-2">
            <span>Signed in as {user.roleLabel}. Sessions end after a period without activity.</span>
            <span className="flex gap-3">
              <Link to="/faq" className="hover:text-ink">Help</Link>
              <Link to="/contact" className="hover:text-ink">Contact</Link>
              <Link to="/privacy" className="hover:text-ink">Privacy</Link>
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
