import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider } from '../auth/AuthContext';
import { HomePage } from './HomePage';

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AuthProvider>
          <HomePage />
        </AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

afterEach(() => vi.unstubAllGlobals());

describe('HomePage', () => {
  it('shows API status and the compatibility chart returned by the API', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => {
        if (url === '/api/auth/me') return json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401);
        if (url === '/api/health') return json({ status: 'ok', database: 'connected', time: '' });
        if (url === '/api/site')
          return json({
            data: { orgName: 'Sunrise Blood Centre', tagline: 't', phone: '1', emergencyPhone: '1122', email: 'a@b.test', address: 'x', hours: 'y', rules: { minAge: 17, maxAge: 65, minWeightKg: 50, intervalDays: 90 } },
          });
        return json({
          data: [
            { id: 1, code: 'AB+', canReceiveFrom: ['AB+', 'O-'] },
            { id: 2, code: 'O-', canReceiveFrom: ['O-'] },
          ],
        });
      }),
    );
    renderPage();
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(await screen.findByLabelText('AB+ can receive from O-')).toBeInTheDocument();
    expect(screen.getByLabelText('O- cannot receive from AB+')).toBeInTheDocument();
    // Rules and the organisation name come from Settings, not hard-coded text
    expect(await screen.findByText('17–65')).toBeInTheDocument();
    expect(screen.getByText('Sunrise Blood Centre')).toBeInTheDocument();
  });

  it('shows a readable error when the API is down', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    renderPage();
    expect((await screen.findAllByText(/Cannot reach the server/)).length).toBeGreaterThan(0);
  });
});
