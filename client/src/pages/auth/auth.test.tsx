import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../../auth/AuthContext';
import { ProtectedRoute } from '../../routes/ProtectedRoute';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

function renderAt(path: string, element: React.ReactNode, extra?: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            {extra}
            <Route path="*" element={element} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('LoginPage', () => {
  it('shows inline errors when fields are empty', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401)));
    renderAt('/login', null);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your username or email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
  });

  it('shows the lockout message from the server', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === '/api/auth/me') return json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401);
        if (url === '/api/auth/csrf') return json({ csrfToken: 't' });
        return json({ error: { code: 'ACCOUNT_LOCKED', message: 'Too many failed attempts. Your account is locked for 15 minutes.' } }, 423);
      }),
    );
    renderAt('/login', null);
    fireEvent.change(await screen.findByLabelText(/Username or email/), { target: { value: 'ali' } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: 'whatever1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/locked for 15 minutes/)).toBeInTheDocument();
  });
});

describe('RegisterPage', () => {
  it('validates fields with the shared rules before calling the API', async () => {
    const fetchMock = vi.fn(() => json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401));
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/register', null);
    fireEvent.change(await screen.findByLabelText(/^Email/), { target: { value: 'bad' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'abcdefgh1' } });
    fireEvent.change(screen.getByLabelText(/Confirm password/), { target: { value: 'different1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
    expect(screen.getByText('Passwords do not match')).toBeInTheDocument();
    expect((fetchMock.mock.calls as unknown[][]).some((c) => String(c[0]).includes('/register'))).toBe(false);
  });

  it('signs a new donor in straight away and opens the donor profile', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === '/api/auth/me') return json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401);
        if (url === '/api/auth/csrf') return json({ csrfToken: 't' });
        if (url === '/api/auth/register')
          return json({ message: 'Welcome!', csrfToken: 't2', user: { id: 9, username: 'sara_k', role: 'DONOR', roleLabel: 'Blood Donor', fullName: 'Sara Khan' } }, 201);
        return json({ error: { code: 'NOT_FOUND', message: 'x' } }, 404);
      }),
    );
    renderAt('/register', <p>OTHER</p>, <Route path="/app/donor/profile" element={<p>Donor profile screen</p>} />);
    fireEvent.change(await screen.findByLabelText(/Full name/), { target: { value: 'Sara Khan' } });
    fireEvent.change(screen.getByLabelText(/^Username/), { target: { value: 'sara_k' } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'sara@example.test' } });
    fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: '03001234567' } });
    fireEvent.change(screen.getByLabelText(/^Password/), { target: { value: 'Secure123' } });
    fireEvent.change(screen.getByLabelText(/Confirm password/), { target: { value: 'Secure123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Donor profile screen')).toBeInTheDocument();
  });
});

describe('ProtectedRoute', () => {
  it('sends signed-out visitors to the sign-in page', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401)));
    renderAt(
      '/app',
      null,
      <Route path="/app" element={<ProtectedRoute />}>
        <Route index element={<p>secret dashboard</p>} />
      </Route>,
    );
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByText('secret dashboard')).not.toBeInTheDocument();
  });

  it('blocks a role that is not allowed', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => json({ user: { id: 1, username: 'd', email: 'd@x.test', fullName: 'D', role: 'DONOR', roleLabel: 'Blood Donor', phone: null, hospitalId: null } })),
    );
    renderAt(
      '/app/admin',
      null,
      <Route path="/app/admin" element={<ProtectedRoute roles={['SYS_ADMIN']} />}>
        <Route index element={<p>admin area</p>} />
      </Route>,
    );
    expect(await screen.findByText('You do not have access to this page')).toBeInTheDocument();
    expect(screen.queryByText('admin area')).not.toBeInTheDocument();
  });
});
