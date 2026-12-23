/**
 * Create a user (any role) or edit one: details, role, and account actions
 * (deactivate / activate, unlock, reset password, soft delete). Every
 * action asks for confirmation and is recorded in the audit log.
 */
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { createUserSchema, ROLE_LABELS, ROLES, resetPasswordSchema, updateUserSchema, type RoleCode } from '@bbms/shared';
import { api, type Hospital } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Button, Card, ConfirmDialog, PageHeader, SelectField, Spinner, TextField } from '../../components/ui';
import { formatDateTime, fromApiError, validate, type FieldErrors } from '../../lib/forms';
import type { AdminUser } from './types';
import { UserStatusBadge } from './UserStatusBadge';

const blank = { roleCode: 'BB_STAFF' as RoleCode, fullName: '', username: '', email: '', phone: '', password: '', hospitalId: '', designation: '' };

export function UserFormPage() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { user: me } = useAuth();
  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const hospitals = useQuery({ queryKey: ['hospitals', 'all'], queryFn: () => api.get<{ data: Hospital[] }>('/hospitals/all') });
  const userQuery = useQuery({
    queryKey: ['users', id],
    queryFn: () => api.get<{ data: AdminUser }>(`/users/${id}`),
    enabled: !isNew,
  });
  const existing = userQuery.data?.data;

  useEffect(() => {
    if (existing) {
      setValues({
        roleCode: existing.role,
        fullName: existing.fullName,
        username: existing.username,
        email: existing.email,
        phone: existing.phone ?? '',
        password: '',
        hospitalId: existing.hospitalId ? String(existing.hospitalId) : '',
        designation: existing.designation ?? '',
      });
    }
  }, [existing]);

  const set = (key: keyof typeof blank) => (e: { target: { value: string } }) => setValues({ ...values, [key]: e.target.value });

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setNotice(null);
    const hospitalId = values.roleCode === 'HOSPITAL_STAFF' && values.hospitalId ? Number(values.hospitalId) : undefined;
    const base = {
      roleCode: values.roleCode,
      fullName: values.fullName,
      email: values.email,
      phone: values.phone,
      hospitalId,
      designation: values.roleCode === 'HOSPITAL_STAFF' ? values.designation || undefined : undefined,
    };
    const { data, errors: fieldErrors } = isNew
      ? validate(createUserSchema, { ...base, username: values.username, password: values.password })
      : validate(updateUserSchema, base);
    if (!isNew && values.roleCode === 'HOSPITAL_STAFF' && !hospitalId) fieldErrors.hospitalId = 'Choose the hospital';
    setErrors(fieldErrors);
    if (!data || Object.keys(fieldErrors).length) return;

    setBusy(true);
    try {
      if (isNew) {
        const res = await api.post<{ data: AdminUser }>('/users', data);
        await queryClient.invalidateQueries({ queryKey: ['users'] });
        void navigate(`/app/admin/users/${res.data.id}`, { replace: true, state: { created: true } });
      } else {
        await api.patch(`/users/${id}`, data);
        await queryClient.invalidateQueries({ queryKey: ['users'] });
        setNotice({ tone: 'success', text: 'Changes saved.' });
      }
    } catch (err) {
      const { fields, message } = fromApiError(err);
      setErrors(fields);
      setNotice({ tone: 'error', text: message });
    } finally {
      setBusy(false);
    }
  }

  if (!isNew && userQuery.isLoading) return <Spinner />;
  if (!isNew && userQuery.isError) return <Alert tone="error">{(userQuery.error as Error).message}</Alert>;
  const deleted = Boolean(existing?.deletedAt);

  return (
    <>
      <Link to="/app/admin/users" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-600 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All users
      </Link>
      <PageHeader
        title={isNew ? 'New user' : existing!.fullName}
        description={isNew ? 'Accounts created here can sign in straight away.' : `@${existing!.username}`}
        actions={existing && <UserStatusBadge user={existing} />}
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card title="Details" className="lg:col-span-2">
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
            <div className="grid gap-4 sm:grid-cols-2">
              <SelectField label="Role" value={values.roleCode} onChange={set('roleCode')} error={errors.roleCode} disabled={deleted} required>
                {Object.values(ROLES).map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABELS[r]}
                  </option>
                ))}
              </SelectField>
              <TextField label="Full name" value={values.fullName} onChange={set('fullName')} error={errors.fullName} disabled={deleted} required />
              <TextField
                label="Username"
                value={values.username}
                onChange={set('username')}
                error={errors.username}
                disabled={!isNew}
                hint={isNew ? undefined : 'Usernames cannot be changed'}
                required
              />
              <TextField label="Email" type="email" value={values.email} onChange={set('email')} error={errors.email} disabled={deleted} required />
              <TextField label="Phone" type="tel" value={values.phone} onChange={set('phone')} error={errors.phone} disabled={deleted} />
              {isNew && (
                <TextField
                  label="Password"
                  type="password"
                  autoComplete="new-password"
                  value={values.password}
                  onChange={set('password')}
                  error={errors.password}
                  hint="At least 8 characters with a letter and a number"
                  required
                />
              )}
              {values.roleCode === 'HOSPITAL_STAFF' && (
                <>
                  <SelectField label="Hospital" value={values.hospitalId} onChange={set('hospitalId')} error={errors.hospitalId} disabled={deleted} required>
                    <option value="">Choose the hospital</option>
                    {hospitals.data?.data.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.city}){h.isActive ? '' : ' - inactive'}
                      </option>
                    ))}
                  </SelectField>
                  <TextField label="Designation" value={values.designation} onChange={set('designation')} disabled={deleted} />
                </>
              )}
            </div>
            {!deleted && (
              <Button type="submit" loading={busy}>
                {isNew ? 'Create user' : 'Save changes'}
              </Button>
            )}
          </form>
        </Card>
        {existing && <AccountActions user={existing} isSelf={existing.id === me?.id} />}
      </div>
    </>
  );
}

type Action = 'deactivate' | 'activate' | 'unlock' | 'delete' | 'reset';

function AccountActions({ user, isSelf }: { user: AdminUser; isSelf: boolean }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [pending, setPending] = useState<Action | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [pwError, setPwError] = useState<string>();
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const mutation = useMutation({
    mutationFn: async (action: Action) => {
      if (action === 'delete') return api.delete(`/users/${user.id}`);
      if (action === 'reset') return api.post(`/users/${user.id}/reset-password`, { password: newPassword });
      return api.post(`/users/${user.id}/${action}`);
    },
    onSuccess: async (_d, action) => {
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      setPending(null);
      setNewPassword('');
      if (action === 'delete') void navigate('/app/admin/users', { replace: true });
      else setMessage({ tone: 'success', text: action === 'reset' ? 'Password changed. The user was signed out.' : 'Done.' });
    },
    onError: (err) => {
      setPending(null);
      setMessage({ tone: 'error', text: fromApiError(err).message });
    },
  });

  const confirmText: Record<Action, { title: string; body: string; label: string }> = {
    deactivate: { title: 'Deactivate this account?', body: 'The user is signed out and cannot sign in until re-activated.', label: 'Deactivate' },
    activate: { title: 'Re-activate this account?', body: 'The user will be able to sign in again.', label: 'Activate' },
    unlock: { title: 'Unlock this account?', body: 'Clears the lock from failed sign-in attempts.', label: 'Unlock' },
    delete: { title: 'Delete this account?', body: 'The account is removed from use but kept for history. Its username and email stay reserved.', label: 'Delete' },
    reset: { title: 'Change this user’s password?', body: 'The user will be signed out of every device.', label: 'Change password' },
  };

  if (user.deletedAt) {
    return (
      <Card title="Account">
        <p className="text-sm text-slate-600">Deleted on {formatDateTime(user.deletedAt)}. Deleted accounts are kept for the audit trail and cannot be edited.</p>
      </Card>
    );
  }

  return (
    <Card title="Account">
      <dl className="mb-4 space-y-2 text-sm">
        <div className="flex justify-between gap-2">
          <dt className="text-slate-500">Created</dt>
          <dd className="text-right text-slate-800">{formatDateTime(user.createdAt)}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt className="text-slate-500">Last sign-in</dt>
          <dd className="text-right text-slate-800">{formatDateTime(user.lastLoginAt)}</dd>
        </div>
        {user.lockedUntil && (
          <div className="flex justify-between gap-2">
            <dt className="text-slate-500">Locked until</dt>
            <dd className="text-right text-warn-700">{formatDateTime(user.lockedUntil)}</dd>
          </div>
        )}
      </dl>
      {message && <Alert tone={message.tone} className="mb-3">{message.text}</Alert>}
      {isSelf && <p className="mb-3 text-xs text-slate-500">You cannot deactivate, delete or change the role of your own account.</p>}
      <div className="flex flex-col gap-2">
        {user.isActive ? (
          <Button variant="secondary" disabled={isSelf} onClick={() => setPending('deactivate')}>
            Deactivate
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => setPending('activate')}>
            Activate
          </Button>
        )}
        {user.lockedUntil && (
          <Button variant="secondary" onClick={() => setPending('unlock')}>
            Unlock
          </Button>
        )}
        <Button variant="danger" disabled={isSelf} onClick={() => setPending('delete')}>
          Delete account
        </Button>
      </div>

      <div className="mt-5 border-t border-slate-100 pt-4">
        <TextField
          label="New password"
          type="password"
          autoComplete="new-password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          error={pwError}
        />
        <Button
          variant="secondary"
          className="mt-2 w-full"
          onClick={() => {
            const { errors } = validate(resetPasswordSchema, { password: newPassword });
            setPwError(errors.password);
            if (!errors.password) setPending('reset');
          }}
        >
          Change password
        </Button>
      </div>

      {pending && (
        <ConfirmDialog
          open
          title={confirmText[pending].title}
          confirmLabel={confirmText[pending].label}
          tone={pending === 'activate' || pending === 'unlock' ? 'primary' : 'danger'}
          loading={mutation.isPending}
          onConfirm={() => mutation.mutate(pending)}
          onCancel={() => setPending(null)}
        >
          {confirmText[pending].body}
        </ConfirmDialog>
      )}
    </Card>
  );
}
