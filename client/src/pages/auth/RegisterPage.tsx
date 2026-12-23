/**
 * UC-01 self-registration. The user picks an account type, fills in the
 * details (validated inline with the same rules as the server) and is signed
 * in straight away. Staff and administrator accounts are created by the
 * System Administrator instead.
 */
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { HeartHandshake, Hospital as HospitalIcon, UserRound } from 'lucide-react';
import { registerSchema, type RoleCode } from '@bbms/shared';
import { api, type Hospital } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, SelectField, TextField } from '../../components/ui';
import { fromApiError, validate, type FieldErrors } from '../../lib/forms';
import { AuthCard } from './AuthCard';

const TYPES: { role: RoleCode; title: string; text: string; icon: typeof UserRound }[] = [
  { role: 'DONOR', title: 'Blood donor', text: 'Donate blood and respond to requests', icon: HeartHandshake },
  { role: 'PATIENT', title: 'Patient / attendant', text: 'Request blood and track requests', icon: UserRound },
  { role: 'HOSPITAL_STAFF', title: 'Hospital staff', text: 'Submit requests for your hospital', icon: HospitalIcon },
];

const empty = { fullName: '', username: '', email: '', phone: '', password: '', confirmPassword: '', hospitalId: '', designation: '' };

export function RegisterPage() {
  const { user, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const startType = params.get('type');
  const [role, setRole] = useState<RoleCode>(startType === 'patient' ? 'PATIENT' : startType === 'hospital' ? 'HOSPITAL_STAFF' : 'DONOR');
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const hospitals = useQuery({
    queryKey: ['hospitals', 'public'],
    queryFn: () => api.get<{ data: Hospital[] }>('/hospitals'),
    enabled: role === 'HOSPITAL_STAFF',
  });

  const set = (key: keyof typeof empty) => (e: { target: { value: string } }) => setValues({ ...values, [key]: e.target.value });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    const payload = {
      roleCode: role,
      fullName: values.fullName,
      username: values.username,
      email: values.email,
      phone: values.phone,
      password: values.password,
      hospitalId: role === 'HOSPITAL_STAFF' && values.hospitalId ? Number(values.hospitalId) : undefined,
      designation: role === 'HOSPITAL_STAFF' ? values.designation || undefined : undefined,
    };
    const { data, errors: fieldErrors } = validate(registerSchema, payload);
    if (values.password !== values.confirmPassword) fieldErrors.confirmPassword = 'Passwords do not match';
    setErrors(fieldErrors);
    if (!data || fieldErrors.confirmPassword) return;

    setBusy(true);
    try {
      const created = await register(data);
      // Stay "busy" so the signed-in redirect below does not fire first.
      // Donors go straight to their profile so eligibility can be checked.
      void navigate(created.role === 'DONOR' ? '/app/donor/profile?welcome=1' : '/app?welcome=1', { replace: true });
    } catch (err) {
      const { fields, message: msg } = fromApiError(err);
      setErrors(fields);
      setMessage(msg);
      setBusy(false);
    }
  }

  // Hooks above run on every render; a signed-in visitor is sent to the app.
  if (user && !busy) return <Navigate to="/app" replace />;

  return (
    <AuthCard title="Create your account" subtitle="Fields marked * are required." wide>
      <form onSubmit={onSubmit} noValidate className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700">Account type *</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {TYPES.map(({ role: r, title, text, icon: Icon }) => (
              <label
                key={r}
                className={`group flex cursor-pointer flex-col rounded-2xl border p-4 text-sm transition-all duration-300 focus-within:ring-4 focus-within:ring-brand-200 ${
                  role === r
                    ? 'border-brand-500 bg-gradient-to-br from-brand-50 to-white shadow-lg shadow-brand-600/10 ring-2 ring-brand-100'
                    : 'border-slate-200 bg-white hover:-translate-y-1 hover:border-brand-200 hover:shadow-md'
                }`}
              >
                <input type="radio" name="roleCode" value={r} checked={role === r} onChange={() => setRole(r)} className="sr-only" />
                <span
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition-all duration-300 ${
                    role === r ? 'scale-110 bg-brand-600 text-white shadow-md' : 'bg-slate-100 text-slate-500 group-hover:bg-brand-50 group-hover:text-brand-600'
                  }`}
                  aria-hidden="true"
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="mt-3 font-semibold text-slate-900">{title}</span>
                <span className="text-xs text-slate-600">{text}</span>
              </label>
            ))}
          </div>
        </fieldset>

        {message && <Alert tone="error">{message}</Alert>}

        <div className="grid gap-4 sm:grid-cols-2">
          <TextField label="Full name" value={values.fullName} onChange={set('fullName')} error={errors.fullName} autoComplete="name" required />
          <TextField
            label="Username"
            value={values.username}
            onChange={set('username')}
            error={errors.username}
            autoComplete="username"
            hint="Letters, numbers, dots and underscores"
            required
          />
          <TextField label="Email" type="email" value={values.email} onChange={set('email')} error={errors.email} autoComplete="email" required />
          <TextField
            label="Phone"
            type="tel"
            value={values.phone}
            onChange={set('phone')}
            error={errors.phone}
            autoComplete="tel"
            placeholder="03001234567"
            required
          />
          <TextField
            label="Password"
            type="password"
            value={values.password}
            onChange={set('password')}
            error={errors.password}
            autoComplete="new-password"
            hint="At least 8 characters with a letter and a number"
            required
          />
          <TextField
            label="Confirm password"
            type="password"
            value={values.confirmPassword}
            onChange={set('confirmPassword')}
            error={errors.confirmPassword}
            autoComplete="new-password"
            required
          />
          {role === 'HOSPITAL_STAFF' && (
            <>
              <SelectField label="Hospital" value={values.hospitalId} onChange={set('hospitalId')} error={errors.hospitalId} required>
                <option value="">{hospitals.isLoading ? 'Loading…' : 'Choose your hospital'}</option>
                {hospitals.data?.data.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} ({h.city})
                  </option>
                ))}
              </SelectField>
              <TextField label="Designation" value={values.designation} onChange={set('designation')} error={errors.designation} placeholder="e.g. Ward nurse" />
              {hospitals.data && hospitals.data.data.length === 0 && (
                <Alert tone="warning" className="sm:col-span-2">
                  No hospitals are registered yet. Ask the System Administrator to add your hospital.
                </Alert>
              )}
            </>
          )}
        </div>

        {role === 'DONOR' && (
          <p className="text-xs text-slate-500">You will add your blood group, date of birth, weight and address on your donor profile after signing in.</p>
        )}

        <Button type="submit" loading={busy} className="w-full sm:w-auto">
          Create account
        </Button>
      </form>
      <p className="mt-6 text-sm text-slate-600">
        Already registered?{' '}
        <Link to="/login" className="font-medium text-brand-700 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
