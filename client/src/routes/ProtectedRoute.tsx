/**
 * Shows its child routes only to signed-in users with an allowed role.
 * This is for navigation only; the API enforces the same rules (FR-02).
 */
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import type { RoleCode } from '@bbms/shared';
import { useAuth } from '../auth/AuthContext';
import { Spinner } from '../components/ui';

export function ProtectedRoute({ roles }: { roles?: RoleCode[] }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-lg py-16 text-center">
        <p className="text-sm font-semibold text-brand-600">403</p>
        <h1 className="mt-2 text-xl font-bold text-slate-900">You do not have access to this page</h1>
        <p className="mt-2 text-sm text-slate-600">This area is not available for the {user.roleLabel} role.</p>
      </div>
    );
  }
  return <Outlet />;
}
