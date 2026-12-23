/** Public website pages: eligibility check (Donate) and the Contact form. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { addDays, addYears, localToday } from '@bbms/shared';
import { AuthProvider } from '../../auth/AuthContext';
import { DonatePage } from './DonatePage';
import { ContactPage } from './ContactPage';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));

function renderPage(page: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <AuthProvider>{page}</AuthProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('DonatePage', () => {
  it('tells a visitor when they can donate, without sending anything', async () => {
    const fetchMock = vi.fn((url: string) => (url === '/api/site' ? json({ error: { code: 'X', message: 'x' } }, 500) : json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401)));
    vi.stubGlobal('fetch', fetchMock);
    renderPage(<DonatePage />);
    const today = localToday();
    fireEvent.change(await screen.findByLabelText(/Date of birth/), { target: { value: addYears(today, -30) } });
    fireEvent.change(screen.getByLabelText(/Weight/), { target: { value: '70' } });
    fireEvent.change(screen.getByLabelText(/Last donation date/), { target: { value: addDays(today, -30) } });
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Not just yet.')).toBeInTheDocument();
    expect(screen.getByText(/30 days \(minimum 90 days\)/)).toBeInTheDocument();
    expect((fetchMock.mock.calls as unknown[][]).every((c) => !String(c[0]).includes('eligib'))).toBe(true);

    fireEvent.change(screen.getByLabelText(/Last donation date/), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Good news: you can donate.')).toBeInTheDocument();
  });

  it('asks for the missing fields', async () => {
    vi.stubGlobal('fetch', vi.fn(() => json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401)));
    renderPage(<DonatePage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Check now' }));
    expect(await screen.findByText('Enter your date of birth')).toBeInTheDocument();
    expect(screen.getByText(/Enter your weight/)).toBeInTheDocument();
  });
});

describe('ContactPage', () => {
  it('validates, then sends the message and thanks the visitor', async () => {
    const fetchMock = vi.fn((url: string, init?: RequestInit) => {
      if (url === '/api/auth/csrf') return json({ csrfToken: 't' });
      if (url === '/api/site/contact' && init?.method === 'POST') return json({ data: { id: 1 }, message: 'Thank you. Your message has been sent.' }, 201);
      return json({ error: { code: 'UNAUTHORIZED', message: 'x' } }, 401);
    });
    vi.stubGlobal('fetch', fetchMock);
    renderPage(<ContactPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Enter your name')).toBeInTheDocument();
    expect(screen.getAllByText('Choose a topic')).toHaveLength(2); // placeholder option + error

    fireEvent.change(screen.getByLabelText(/Your name/), { target: { value: 'Bilal Hussain' } });
    fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: 'bilal@example.test' } });
    fireEvent.change(screen.getByLabelText(/^Topic/), { target: { value: 'Becoming a donor' } });
    fireEvent.change(screen.getByLabelText(/^Message/), { target: { value: 'When is the next donation camp?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    expect(await screen.findByText('Message sent')).toBeInTheDocument();
    const post = (fetchMock.mock.calls as unknown as [string, RequestInit][]).find(([u, i]) => u === '/api/site/contact' && i?.method === 'POST')!;
    expect(JSON.parse(String(post[1].body))).toMatchObject({ name: 'Bilal Hussain', topic: 'Becoming a donor' });
  });
});
