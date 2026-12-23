/** EXT-01 client tests: assistant text rendering and the chat widget. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RichText } from './RichText';

vi.mock('../../auth/AuthContext', () => ({ useAuth: () => ({ user: null, loading: false }) }));

describe('RichText', () => {
  it('renders bold, app links and lists, never raw HTML', () => {
    render(
      <MemoryRouter>
        <RichText text={'You need **18 to 60**. See [My donor profile](/app/donor/profile).\n- one\n- two\n<img src=x onerror=alert(1)>'} />
      </MemoryRouter>,
    );
    expect(screen.getByText('18 to 60').tagName).toBe('STRONG');
    expect(screen.getByRole('link', { name: 'My donor profile' })).toHaveAttribute('href', '/app/donor/profile');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(document.querySelector('img')).toBeNull();
    expect(screen.getByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
  });

  it('drops javascript: links', () => {
    const { container } = render(
      <MemoryRouter>
        <RichText text="[click](javascript:void0) and [x](http://evil.test)" />
      </MemoryRouter>,
    );
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.textContent).toBe('click and x');
  });
});

describe('ChatWidget', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens, sends a suggestion and shows the answer', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      const json = url.includes('/chat/status')
        ? { data: { ai: false } }
        : url.includes('/auth/csrf')
          ? { csrfToken: 't' }
          : { data: { reply: 'You need to be **18 to 60** years old.', source: 'faq' } };
      return new Response(JSON.stringify(json), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
    const { ChatWidget } = await import('./ChatWidget');
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <ChatWidget />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Open the Blood Bank assistant' }));
    expect(screen.getByRole('dialog', { name: 'Blood Bank assistant' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Can I donate blood?' }));
    await waitFor(() => expect(screen.getByText('18 to 60')).toBeInTheDocument());
    const call = fetchMock.mock.calls.find(([u]) => String(u) === '/api/chat')!;
    const body = JSON.parse(String((call[1] as RequestInit).body));
    expect(body.messages).toEqual([{ role: 'user', content: 'Can I donate blood?' }]);
  });
});
