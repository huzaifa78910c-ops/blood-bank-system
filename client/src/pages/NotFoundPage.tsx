/** 404 page, used inside both the public site and the dashboard. */
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft, HelpCircle, Mail } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useAuth } from '../auth/AuthContext';

export function NotFoundPage() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const inApp = pathname.startsWith('/app');
  return (
    <div className="mx-auto max-w-xl px-4 py-20 text-center">
      <Logo className="mx-auto h-14 w-14 animate-float text-brand-600" />
      <p className="mt-6 font-[family-name:var(--font-serif)] text-7xl font-semibold text-ink">404</p>
      <h1 className="mt-2 text-2xl font-semibold text-ink">We could not find that page</h1>
      <p className="mt-2 text-slate-600">
        The address <code className="rounded bg-slate-100 px-1.5 py-0.5 text-sm">{pathname}</code> does not exist, or you do not have access to it.
      </p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link
          to={inApp && user ? '/app' : '/'}
          className="group inline-flex items-center gap-2 rounded-full bg-brand-600 px-5 py-2.5 font-semibold text-white transition-all hover:bg-brand-700"
        >
          <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-1" aria-hidden="true" /> {inApp && user ? 'Back to dashboard' : 'Go to home page'}
        </Link>
        {!inApp && (
          <>
            <Link to="/faq" className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white px-5 py-2.5 font-semibold">
              <HelpCircle className="h-4 w-4" aria-hidden="true" /> Help
            </Link>
            <Link to="/contact" className="inline-flex items-center gap-2 rounded-full border border-black/10 bg-white px-5 py-2.5 font-semibold">
              <Mail className="h-4 w-4" aria-hidden="true" /> Contact us
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
