/**
 * Messages sent from the public Contact page (System Administrator and
 * Blood Bank Administrator). Mark each one Read or Closed once handled.
 */
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Inbox, Mail, Phone } from 'lucide-react';
import { CONTACT_STATUSES, type ContactStatus } from '@bbms/shared';
import { api, type Paged } from '../../api/client';
import { Alert, Badge, Button, EmptyState, PageHeader, Pagination, Spinner } from '../../components/ui';

interface ContactMessage {
  id: number;
  name: string;
  email: string;
  phone: string | null;
  topic: string;
  message: string;
  status: ContactStatus;
  createdAt: string;
  handledAt: string | null;
  handledBy: string | null;
}

const tone: Record<ContactStatus, 'blue' | 'amber' | 'gray'> = { New: 'blue', Read: 'amber', Closed: 'gray' };

export function MessagesPage() {
  const qc = useQueryClient();
  const [status, setStatus] = useState<ContactStatus | ''>('New');
  const [page, setPage] = useState(1);
  const list = useQuery({
    queryKey: ['contact-messages', status, page],
    queryFn: () => api.get<Paged<ContactMessage> & { newCount: number }>(`/site/contact?page=${page}${status ? `&status=${status}` : ''}`),
  });
  const update = useMutation({
    mutationFn: ({ id, s }: { id: number; s: ContactStatus }) => api.patch(`/site/contact/${id}`, { status: s }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['contact-messages'] }),
  });

  return (
    <>
      <PageHeader title="Messages" description="Questions people sent from the Contact page of the website." />
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="Filter by status">
        {(['New', 'Read', 'Closed', ''] as const).map((s) => (
          <button
            key={s || 'all'}
            type="button"
            role="tab"
            aria-selected={status === s}
            onClick={() => {
              setStatus(s);
              setPage(1);
            }}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${status === s ? 'bg-ink text-white' : 'bg-white text-slate-700 ring-1 ring-black/10 hover:bg-slate-50'}`}
          >
            {s || 'All'}
            {s === 'New' && list.data ? ` (${list.data.newCount})` : ''}
          </button>
        ))}
      </div>
      {update.isError && <Alert tone="error">{(update.error as Error).message}</Alert>}
      {list.isLoading && <Spinner />}
      {list.isError && <Alert tone="error">{(list.error as Error).message}</Alert>}
      {list.data && list.data.data.length === 0 && (
        <EmptyState icon={Inbox} title={status === 'New' ? 'No new messages' : 'No messages here'}>
          Messages from the Contact page of the website appear here.
        </EmptyState>
      )}
      <ul className="space-y-3">
        {list.data?.data.map((m) => (
          <li key={m.id} className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-black/5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-ink">
                  {m.name} <span className="ml-1 text-sm font-normal text-slate-500">· {m.topic}</span>
                </p>
                <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-600">
                  <a href={`mailto:${m.email}`} className="inline-flex items-center gap-1 hover:text-brand-700"><Mail className="h-3.5 w-3.5" aria-hidden="true" />{m.email}</a>
                  {m.phone && <a href={`tel:${m.phone}`} className="inline-flex items-center gap-1 hover:text-brand-700"><Phone className="h-3.5 w-3.5" aria-hidden="true" />{m.phone}</a>}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={tone[m.status]}>{m.status}</Badge>
                <time className="text-xs text-slate-500" dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString()}</time>
              </div>
            </div>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{m.message}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {CONTACT_STATUSES.filter((s) => s !== m.status).map((s) => (
                <Button key={s} variant="secondary" disabled={update.isPending} onClick={() => update.mutate({ id: m.id, s })}>
                  Mark {s.toLowerCase()}
                </Button>
              ))}
              {m.handledBy && <span className="text-xs text-slate-500">Last handled by {m.handledBy}</span>}
            </div>
          </li>
        ))}
      </ul>
      {list.data && <Pagination page={page} pageSize={list.data.pageSize} total={list.data.total} onPage={setPage} />}
    </>
  );
}
