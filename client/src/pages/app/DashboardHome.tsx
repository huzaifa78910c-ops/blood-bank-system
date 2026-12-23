/**
 * Role dashboard: greeting, the role's live summary (donor eligibility or
 * blood stock), quick actions for the most common tasks, and the account.
 */
import { Link } from 'react-router-dom';
import { ArrowUpRight, Mail, ShieldCheck, User } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { Card } from '../../components/ui';
import type { RoleCode } from '@bbms/shared';
import { EcgLine } from '../../components/HeroArt';
import { QUICK_ACTIONS } from '../../lib/navigation';
import { DonorSummary } from '../donors/DonorSummary';
import { StockOverview } from '../inventory/StockOverview';
import { firstName } from '../../lib/names';

export function DashboardHome() {
  const { user } = useAuth();
  if (!user) return null;
  const actions = QUICK_ACTIONS[user.role];

  return (
    <>
      <section className="relative mb-7 overflow-hidden rounded-[1.75rem] bg-ink p-6 text-white sm:p-8">
        <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-brand-600/50 blur-3xl" aria-hidden="true" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="animate-fade-up text-xs font-semibold uppercase tracking-[0.16em] text-white/55">
              {greeting()} · {new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}
            </p>
            <h1 className="mt-2 animate-fade-up font-[family-name:var(--font-serif)] text-4xl font-semibold tracking-tight [animation-delay:80ms] sm:text-5xl">
              Welcome, <em className="text-brand-300">{firstName(user.fullName)}</em>
            </h1>
            <p className="mt-2 animate-fade-up text-sm text-white/70 [animation-delay:160ms]">{ROLE_LINE[user.role]}</p>
          </div>
          <div className="hidden w-52 md:block" aria-hidden="true">
            <EcgLine className="h-14 w-full text-brand-400" />
          </div>
        </div>
      </section>

      {user.role === 'DONOR' && <DonorSummary />}
      {(user.role === 'BB_STAFF' || user.role === 'BB_ADMIN') && <StockOverview />}

      <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Quick actions</h2>
      <div className="mb-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {actions.map((a, i) => (
          <Link
            key={a.to + a.title}
            to={a.to}
            style={{ animationDelay: `${80 + i * 60}ms` }}
            className="spotlight group relative animate-fade-up overflow-hidden rounded-2xl bg-white p-5 ring-1 ring-black/5 transition-all duration-300 hover:-translate-y-1 hover:border-brand-200 hover:shadow-[0_16px_40px_-16px_rgb(190_18_60/0.35)]"
          >
            <div className="absolute -right-10 -top-10 h-28 w-28 rounded-full bg-brand-50 opacity-0 transition-opacity duration-300 group-hover:opacity-100" aria-hidden="true" />
            <div className="relative flex items-start justify-between">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-brand-50 text-brand-600 transition-colors duration-300 group-hover:bg-brand-600 group-hover:text-white">
                <a.icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <ArrowUpRight className="h-5 w-5 text-slate-300 transition-all duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-brand-600" aria-hidden="true" />
            </div>
            <h3 className="relative mt-4 font-semibold text-slate-900">{a.title}</h3>
            <p className="relative mt-1 text-sm text-slate-600">{a.text}</p>
          </Link>
        ))}
      </div>

      <Card title="Your account">
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <User className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <dt className="text-xs text-slate-500">Username</dt>
              <dd className="font-medium text-slate-900">{user.username}</dd>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <Mail className="h-4 w-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <dt className="text-xs text-slate-500">Email</dt>
              <dd className="truncate font-medium text-slate-900">{user.email}</dd>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-500">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <dt className="text-xs text-slate-500">Role</dt>
              <dd className="font-medium text-slate-900">{user.roleLabel}</dd>
            </div>
          </div>
        </dl>
      </Card>
    </>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

const ROLE_LINE: Record<RoleCode, string> = {
  DONOR: 'Thank you for being a donor. Here is where you stand today.',
  PATIENT: 'Request blood and follow each request from here.',
  HOSPITAL_STAFF: 'Send requests for your hospital and track them here.',
  BB_STAFF: 'Today’s stock, requests and donations at a glance.',
  BB_ADMIN: 'Stock, requests, donors and reports for the whole blood bank.',
  SYS_ADMIN: 'Users, settings, backups and the audit trail.',
};
