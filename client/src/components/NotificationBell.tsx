/**
 * In-app notifications: new donors, request updates, urgent requests and
 * shortages. Checks for new ones every 15 seconds (and when the tab regains
 * focus). A notification that arrives while the page is open pops up as a
 * small card in the corner for a few seconds and the bell rings.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, X } from 'lucide-react';
import { api } from '../api/client';
import { formatDateTime } from '../lib/forms';

interface Notification {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
}

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get<{ unread: number; data: Notification[] }>('/notifications'),
    refetchInterval: 15_000,
    refetchIntervalInBackground: true,
    refetchOnWindowFocus: true,
  });
  const [toast, setToast] = useState<Notification | null>(null);
  const [ring, setRing] = useState(false);
  // Highest notification id seen so far; null until the first load, so old
  // notifications do not pop up when a page opens.
  const lastSeenId = useRef<number | null>(null);
  const read = useMutation({
    mutationFn: (id: number | 'all') => api.post(id === 'all' ? '/notifications/read-all' : `/notifications/${id}/read`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['notifications'] }),
  });

  useEffect(() => {
    const list = q.data?.data;
    if (!list) return;
    const newest = list.reduce((max, n) => Math.max(max, n.id), 0);
    if (lastSeenId.current !== null) {
      const fresh = list.filter((n) => n.id > lastSeenId.current! && !n.readAt);
      if (fresh.length > 0) {
        setToast(fresh.reduce((a, b) => (a.id > b.id ? a : b)));
        setRing(true);
      }
    }
    lastSeenId.current = Math.max(lastSeenId.current ?? 0, newest);
  }, [q.data]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!ring) return;
    const t = setTimeout(() => setRing(false), 1200);
    return () => clearTimeout(t);
  }, [ring]);

  const openNotification = (n: Notification) => {
    if (!n.readAt) read.mutate(n.id);
    setOpen(false);
    setToast(null);
    if (n.link) void navigate(n.link);
  };

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const unread = q.data?.unread ?? 0;
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="relative rounded-lg p-2 text-slate-600 hover:bg-slate-100"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
      >
        <Bell className={`h-5 w-5 origin-top ${ring ? 'animate-bell-ring' : ''}`} aria-hidden="true" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 animate-scale-in shadow-md ring-2 ring-white items-center justify-center rounded-full bg-brand-600 px-1 text-xs font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 z-30 mt-2 w-80 max-w-[90vw] origin-top-right animate-scale-in overflow-hidden rounded-2xl border border-slate-200 bg-white/95 shadow-2xl backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
            <span className="text-sm font-semibold text-slate-900">Notifications</span>
            {unread > 0 && (
              <button type="button" className="text-xs font-medium text-brand-700 hover:underline" onClick={() => read.mutate('all')}>
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto">
            {(q.data?.data ?? []).length === 0 && <li className="px-4 py-6 text-center text-sm text-slate-500">No notifications</li>}
            {q.data?.data.map((n) => (
              <li key={n.id}>
                <button type="button" className={`block w-full px-4 py-3 text-left hover:bg-slate-50 ${n.readAt ? '' : 'bg-brand-50/40'}`} onClick={() => openNotification(n)}>
                  <span className="block text-sm font-medium text-slate-900">{n.title}</span>
                  {n.body && <span className="mt-0.5 block text-xs text-slate-600">{n.body}</span>}
                  <span className="mt-1 block text-xs text-slate-400">{formatDateTime(n.createdAt)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {toast &&
        // Rendered on <body> so the blurred header cannot clip it.
        createPortal(
          <div
            role="status"
            aria-live="polite"
            className="fixed right-5 top-20 z-50 flex w-80 max-w-[90vw] animate-fade-up items-start gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
          >
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
              <Bell className="h-4 w-4" aria-hidden="true" />
            </span>
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => openNotification(toast)}>
              <span className="block text-sm font-semibold text-slate-900">{toast.title}</span>
              {toast.body && <span className="mt-0.5 block text-xs text-slate-600">{toast.body}</span>}
            </button>
            <button type="button" className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Dismiss" onClick={() => setToast(null)}>
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
}
