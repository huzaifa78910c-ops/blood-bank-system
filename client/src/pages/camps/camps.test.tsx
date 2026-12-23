/** M6 client tests: plan-a-camp form (FR-16) with shortage suggestions. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { CampFormPage } from './CampFormPage';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

const suggestions = {
  from: '2026-11-11',
  to: '2026-12-11',
  groups: [{ bloodGroup: 'O-', available: 1, minStock: 5, unitsOwed: 3, unitsToCollect: 7 }],
  cities: [{ city: 'Lahore', eligibleDonors: 12 }],
};

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/app/camps/new" element={<CampFormPage />} />
          <Route path="/app/camps/:id" element={<p>camp saved page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('CampFormPage', () => {
  it('shows shortage suggestions and fills groups and city from them', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ data: suggestions })));
    renderAt('/app/camps/new');
    expect(await screen.findByText('7 needed')).toBeInTheDocument();
    expect(screen.getByLabelText('Target O-')).not.toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Use these groups' }));
    expect(screen.getByLabelText('Target O-')).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Lahore' }));
    expect(screen.getByLabelText(/^City/)).toHaveValue('Lahore');
  });

  it('pre-selects groups from the shortage report and blocks an incomplete form', async () => {
    const fetchMock = vi.fn(() => json({ data: suggestions }));
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/app/camps/new?groups=A-,B%2B,XX');
    expect(screen.getByLabelText('Target A-')).toBeChecked();
    expect(screen.getByLabelText('Target B+')).toBeChecked();
    fireEvent.click(screen.getByLabelText('Target A-'));
    fireEvent.click(screen.getByLabelText('Target B+'));
    fireEvent.click(screen.getByRole('button', { name: 'Plan camp' }));
    expect(await screen.findByText('Choose at least one target blood group')).toBeInTheDocument();
    expect(screen.getByText('Enter the venue or address')).toBeInTheDocument();
    expect((fetchMock.mock.calls as unknown[][]).every((c) => !String(c[0]).endsWith('/api/camps'))).toBe(true);
  });

  it('sends the camp and opens it', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes('/auth/csrf')) return json({ csrfToken: 't' });
      if (init?.method === 'POST') return json({ data: { id: 42 } }, 201);
      return json({ data: suggestions });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/app/camps/new?groups=O-');
    fireEvent.change(screen.getByLabelText(/^Camp name/), { target: { value: 'College drive' } });
    fireEvent.change(screen.getByLabelText(/^City/), { target: { value: 'Lahore' } });
    fireEvent.change(screen.getByLabelText(/^Venue/), { target: { value: 'Main hall' } });
    fireEvent.click(screen.getByRole('button', { name: 'Plan camp' }));
    expect(await screen.findByText('camp saved page')).toBeInTheDocument();
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'POST')!;
    expect(JSON.parse(String((post[1] as RequestInit).body))).toMatchObject({ name: 'College drive', city: 'Lahore', targetGroups: ['O-'] });
  });
});
