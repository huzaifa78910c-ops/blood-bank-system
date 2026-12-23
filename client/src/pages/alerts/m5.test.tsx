/** M5 client tests: alert response link (FR-11), report empty range and export retry (FR-15, UC-08 3a / 5a). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RespondPage } from './RespondPage';
import { ReportsPage } from '../reports/ReportsPage';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

function renderAt(path: string, element: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="*" element={element} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

const TOKEN = 'a'.repeat(64);

describe('RespondPage', () => {
  it('tells the donor when the link is incomplete, without calling the API', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/respond?token=abc', <RespondPage />);
    expect(screen.getByText(/link is incomplete/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the alert and records the answer', async () => {
    const info = { bloodGroup: 'O-', message: 'O- needed today.', donorFirstName: 'Ayesha', response: 'Pending', sentAt: '2026-12-11T10:00:00Z' };
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url.includes('/auth/csrf')) return json({ csrfToken: 't' });
      if (init?.method === 'POST') return json({ data: { ...info, response: 'Accepted' } });
      return json({ data: info });
    });
    vi.stubGlobal('fetch', fetchMock);
    renderAt(`/respond?token=${TOKEN}`, <RespondPage />);
    expect(await screen.findByText('Dear Ayesha,')).toBeInTheDocument();
    expect(screen.getByText('No answer yet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'I can donate' }));
    expect(await screen.findByText(/blood bank will contact you/i)).toBeInTheDocument();
    expect(screen.getByText('Accepted')).toBeInTheDocument();
    const post = fetchMock.mock.calls.find((c) => (c[1] as RequestInit | undefined)?.method === 'POST')!;
    expect(JSON.parse(String((post[1] as RequestInit).body))).toEqual({ token: TOKEN, response: 'Accepted' });
  });

  it('shows the server message for an invalid link', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ error: { code: 'INVALID_LINK', message: 'This link is not valid.' } }, 404)));
    renderAt(`/respond?token=${TOKEN}`, <RespondPage />);
    expect(await screen.findByText(/This link is not valid/)).toBeInTheDocument();
  });
});

describe('ReportsPage', () => {
  const emptyReport = {
    type: 'donations',
    title: 'Donation report',
    from: '2026-11-11',
    to: '2026-12-11',
    generatedAt: '2026-12-11T10:00:00Z',
    empty: true,
    emptyMessage: 'No donations were recorded in this date range.',
    summary: [{ label: 'Donations', value: 0 }],
    tables: [{ title: 'Donation list', columns: [{ key: 'date', label: 'Date' }], rows: [] }],
  };

  it('blocks an end date before the start date', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderAt('/app/reports', <ReportsPage />);
    fireEvent.change(screen.getByLabelText(/^From/), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText(/^To/), { target: { value: '2026-12-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Generate report' }));
    expect(await screen.findByText(/on or after the start date/)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the no-data message (3a) and offers a retry when export fails (5a)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) => (url.includes('/pdf') ? json({ error: { code: 'INTERNAL', message: 'Something went wrong.' } }, 500) : json({ data: emptyReport }))),
    );
    renderAt('/app/reports', <ReportsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Generate report' }));
    expect(await screen.findByText('No donations were recorded in this date range.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Export PDF/ }));
    expect(await screen.findByText(/Export failed: Something went wrong/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Try again/ })).toBeInTheDocument();
  });
});
