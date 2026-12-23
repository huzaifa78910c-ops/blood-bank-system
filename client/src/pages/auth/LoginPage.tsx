/**
 * UC-01 sign-in by username or email. Shows the lockout message after
 * 5 failed attempts and the number of attempts left.
 */
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { loginSchema } from '@bbms/shared';
import { useAuth } from '../../auth/AuthContext';
import { ApiError } from '../../api/client';
import { Alert, Button, TextField } from '../../components/ui';
import { validate, type FieldErrors } from '../../lib/forms';
import { AuthCard } from './AuthCard';

export function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [values, setValues] = useState({ identifier: '', password: '' });
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  const next = params.get('next') || '/app';
  if (user) return <Navigate to={next.startsWith('/') ? next : '/app'} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFailure(null);
    const { data, errors: fieldErrors } = validate(loginSchema, values);
    setErrors(fieldErrors);
    if (!data) return;
    setBusy(true);
    try {
      await login(data.identifier, data.password);
      void navigate(next.startsWith('/') ? next : '/app', { replace: true });
    } catch (err) {
      setFailure(err instanceof ApiError ? err : new ApiError(0, 'UNKNOWN', 'Sign-in failed. Please try again.'));
    } finally {
      setBusy(false);
    }
  }

  const attemptsLeft = (failure?.details as { attemptsLeft?: number } | undefined)?.attemptsLeft;

  return (
    <AuthCard title="Sign in" subtitle="Use your username or email address.">
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        {params.get('expired') && !failure && (
          <Alert tone="warning">Your session ended after 30 minutes without activity. Please sign in again.</Alert>
        )}
        {params.get('restored') && !failure && <Alert tone="success">The backup was restored. Everyone was signed out; please sign in again.</Alert>}
        {failure && (
          <Alert tone={failure.code === 'ACCOUNT_LOCKED' ? 'warning' : 'error'}>
            {failure.message}
            {attemptsLeft !== undefined && attemptsLeft > 0 && (
              <span className="block">
                {attemptsLeft} attempt{attemptsLeft === 1 ? '' : 's'} left before the account is locked for 15 minutes.
              </span>
            )}
          </Alert>
        )}
        <TextField
          label="Username or email"
          name="identifier"
          autoComplete="username"
          value={values.identifier}
          onChange={(e) => setValues({ ...values, identifier: e.target.value })}
          error={errors.identifier}
          required
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={values.password}
          onChange={(e) => setValues({ ...values, password: e.target.value })}
          error={errors.password}
          required
        />
        <Button type="submit" loading={busy} className="w-full">
          Sign in
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-600">
        New donor, patient or hospital staff?{' '}
        <Link to="/register" className="font-medium text-brand-700 hover:underline">
          Create an account
        </Link>
      </p>
    </AuthCard>
  );
}
