/**
 * Layout for the public website: emergency strip, sticky header with the main
 * pages (collapses into a menu on phones), page content and a full footer with
 * the organisation's contact details (from Settings, via GET /api/site).
 */
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowRight, Clock, Mail, MapPin, Menu, Phone, PhoneCall, X } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../auth/AuthContext';
import { RouteProgress, useSpotlight } from '../components/motion';
import { telHref, useSite } from '../lib/site';

const LINKS = [
  { to: '/', label: 'Home' },
  { to: '/about', label: 'About us' },
  { to: '/donate', label: 'Donate blood' },
  { to: '/faq', label: 'FAQ' },
  { to: '/contact', label: 'Contact' },
];

export function BrandMark({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  const site = useSite();
  return (
    <Link to="/" className="group flex items-center gap-2.5" aria-label={`${site.orgName} home`}>
      <span className="relative flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 text-white shadow-md shadow-brand-700/30 transition-transform duration-300 group-hover:scale-105">
        <Logo className="h-6 w-6" />
        <span className="absolute inset-0 rounded-full ring-4 ring-brand-600/15" aria-hidden="true" />
      </span>
      <span className="leading-tight">
        <span className={`block font-[family-name:var(--font-serif)] text-lg font-semibold tracking-tight ${light ? 'text-white' : 'text-ink'}`}>
          {site.orgName}
        </span>
        {!compact && (
          <span className={`block text-[11px] font-medium uppercase tracking-[0.14em] ${light ? 'text-white/60' : 'text-slate-500'}`}>
            Donor &amp; blood bank system
          </span>
        )}
      </span>
    </Link>
  );
}

export function PublicLayout() {
  const { user } = useAuth();
  const site = useSite();
  const location = useLocation();
  useSpotlight();
  const [scrolled, setScrolled] = useState(false);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // New page: close the phone menu and start at the top.
  useEffect(() => {
    setMenu(false);
    if (!location.hash) window.scrollTo?.({ top: 0 });
  }, [location.pathname, location.hash]);

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `relative rounded-full px-3.5 py-2 text-sm font-medium transition-colors ${
      isActive ? 'bg-ink text-white' : 'text-slate-700 hover:bg-paper-2 hover:text-ink'
    }`;

  return (
    <div className="flex min-h-screen flex-col bg-paper text-ink">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:shadow-lg">
        Skip to content
      </a>

      <div className="bg-ink text-xs text-white/80">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 sm:px-6">
          <a href={telHref(site.emergencyPhone)} className="inline-flex items-center gap-1.5 font-semibold text-white hover:underline">
            <PhoneCall className="h-3.5 w-3.5 text-brand-400" aria-hidden="true" />
            Emergency blood? Call {site.emergencyPhone}
          </a>
          <span className="hidden items-center gap-1.5 md:inline-flex">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" /> {site.hours}
          </span>
        </div>
      </div>

      <header
        className={`sticky top-0 z-30 transition-all duration-300 ${
          scrolled ? 'border-b border-black/5 bg-paper/85 shadow-[0_8px_30px_-12px_rgb(31_26_29/0.18)] backdrop-blur-xl' : 'bg-paper'
        }`}
      >
        <div className="mx-auto flex h-[4.5rem] max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <BrandMark />
          <nav aria-label="Main" className="hidden items-center gap-1 lg:flex">
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.to === '/'} className={navClass}>
                {l.label}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            {user ? (
              <Link
                to="/app"
                className="group hidden items-center gap-1.5 rounded-full bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-700/25 transition-all hover:bg-brand-700 sm:inline-flex"
              >
                My dashboard <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link to="/login" className="hidden rounded-full px-4 py-2.5 text-sm font-semibold text-ink hover:bg-paper-2 sm:inline-block">
                  Sign in
                </Link>
                <Link
                  to="/register"
                  className="hidden rounded-full bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-700/25 transition-all hover:bg-brand-700 sm:inline-block"
                >
                  Join as a donor
                </Link>
              </>
            )}
            <button
              type="button"
              className="rounded-full p-2.5 text-ink hover:bg-paper-2 lg:hidden"
              onClick={() => setMenu((m) => !m)}
              aria-expanded={menu}
              aria-controls="site-menu"
              aria-label={menu ? 'Close menu' : 'Open menu'}
            >
              {menu ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>
        {menu && (
          <nav id="site-menu" aria-label="Main" className="animate-fade-in border-t border-black/5 bg-paper px-4 pb-5 pt-3 lg:hidden">
            <ul className="space-y-1">
              {LINKS.map((l) => (
                <li key={l.to}>
                  <NavLink
                    to={l.to}
                    end={l.to === '/'}
                    className={({ isActive }) => `block rounded-xl px-4 py-3 font-medium ${isActive ? 'bg-ink text-white' : 'text-ink hover:bg-paper-2'}`}
                  >
                    {l.label}
                  </NavLink>
                </li>
              ))}
            </ul>
            <div className="mt-4 grid grid-cols-2 gap-2">
              {user ? (
                <Link to="/app" className="col-span-2 rounded-xl bg-brand-600 px-4 py-3 text-center font-semibold text-white">
                  My dashboard
                </Link>
              ) : (
                <>
                  <Link to="/login" className="rounded-xl border border-black/10 px-4 py-3 text-center font-semibold">
                    Sign in
                  </Link>
                  <Link to="/register" className="rounded-xl bg-brand-600 px-4 py-3 text-center font-semibold text-white">
                    Join as a donor
                  </Link>
                </>
              )}
            </div>
          </nav>
        )}
      </header>

      <main id="main" className="flex-1">
        <RouteProgress path={location.pathname} />
          <div key={location.pathname} className="animate-page-in">
          <Outlet />
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}

function SiteFooter() {
  const site = useSite();
  const year = new Date().getFullYear();
  const col = 'text-sm font-semibold uppercase tracking-[0.14em] text-white/50';
  const link = 'text-white/80 transition-colors hover:text-white';
  return (
    <footer className="relative overflow-hidden bg-ink text-white">
      <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-brand-700/30 blur-3xl" aria-hidden="true" />
      <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1.3fr]">
        <div>
          <BrandMark light />
          <p className="mt-4 max-w-xs text-sm leading-relaxed text-white/70">{site.tagline}</p>
          <Link
            to="/donate"
            className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-sm font-semibold text-ink transition-transform hover:-translate-y-0.5"
          >
            Check if you can donate <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <div>
          <h2 className={col}>Explore</h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link className={link} to="/about">About us</Link></li>
            <li><Link className={link} to="/donate">Donate blood</Link></li>
            <li><Link className={link} to="/#compatibility">Blood compatibility</Link></li>
            <li><Link className={link} to="/faq">Questions and answers</Link></li>
            <li><Link className={link} to="/contact">Contact us</Link></li>
          </ul>
        </div>
        <div>
          <h2 className={col}>Get started</h2>
          <ul className="mt-4 space-y-2.5 text-sm">
            <li><Link className={link} to="/register">Register as a donor</Link></li>
            <li><Link className={link} to="/register?type=patient">Request blood (patients)</Link></li>
            <li><Link className={link} to="/register?type=hospital">Hospital staff sign-up</Link></li>
            <li><Link className={link} to="/login">Sign in</Link></li>
          </ul>
        </div>
        <div>
          <h2 className={col}>Reach us</h2>
          <ul className="mt-4 space-y-3 text-sm text-white/80">
            <li className="flex gap-2.5"><MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />{site.address}</li>
            <li className="flex gap-2.5"><Phone className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" /><a className={link} href={telHref(site.phone)}>{site.phone}</a></li>
            <li className="flex gap-2.5"><Mail className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" /><a className={`${link} break-all`} href={`mailto:${site.email}`}>{site.email}</a></li>
            <li className="flex gap-2.5"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-brand-400" aria-hidden="true" />{site.hours}</li>
          </ul>
        </div>
      </div>
      <div className="relative border-t border-white/10">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-5 text-xs text-white/55 sm:px-6">
          <span>© {year} {site.orgName}. Blood Donor &amp; Blood Bank Management System.</span>
          <span className="flex gap-4">
            <Link to="/privacy" className="hover:text-white">Privacy</Link>
            <Link to="/faq" className="hover:text-white">Help</Link>
            <Link to="/contact" className="hover:text-white">Contact</Link>
          </span>
        </div>
      </div>
    </footer>
  );
}
