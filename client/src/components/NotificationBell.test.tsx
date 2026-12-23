/** M13: a notification that arrives while the page is open pops up; old ones do not. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const get = vi.fn();
vi.mock('../api/client', () => ({ api: { get: (...a: unknown[]) => get(...a), post: vi.fn() } }));

import { NotificationBell } from './NotificationBell';

const note = (id: number, title: string) => ({ id, type: 'NEW_DONOR', title, body: null, link: null, readAt: null, createdAt: new Date().toISOString() });

afterEach(() => get.mockReset());

describe('NotificationBell', () => {
  it('pops up a new notification but not ones that were already there', async () => {
    get.mockResolvedValueOnce({ unread: 1, data: [note(1, 'Old notice')] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <NotificationBell />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Notifications, 1 unread' })).toBeInTheDocument());
    expect(screen.queryByText('Old notice')).toBeNull();

    get.mockResolvedValueOnce({ unread: 2, data: [note(2, 'New donor registered: Ali Raza (O+)'), note(1, 'Old notice')] });
    await client.invalidateQueries({ queryKey: ['notifications'] });
    expect(await screen.findByText('New donor registered: Ali Raza (O+)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Notifications, 2 unread' })).toBeInTheDocument();
  });
});
