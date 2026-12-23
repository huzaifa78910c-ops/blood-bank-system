/**
 * FR-17 audit log viewer: who did what, when, from where, with the values
 * before and after. Read-only; the database refuses edits to this table.
 */
import { useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, qs, type Paged } from '../../api/client';
import { Alert, Card, EmptyState, PageHeader, Pagination, SelectField, Spinner, TextField } from '../../components/ui';
import { formatDateTime } from '../../lib/forms';

interface AuditEntry {
  id: number;
  createdAt: string;
  userId: number | null;
  username: string | null;
  fullName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  oldValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  ipAddress: string | null;
}

function Values({ label, values }: { label: string; values: Record<string, unknown> | null }) {
  if (!values || Object.keys(values).length === 0) return null;
  return (
    <div className="text-xs">
      <span className="font-medium text-slate-500">{label}: </span>
      <span className="break-all text-slate-700">
        {Object.entries(values)
          .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
          .join(', ')}
      </span>
    </div>
  );
}

export function AuditLogPage() {
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);

  const query = useQuery({
    queryKey: ['audit', { action, from, to, page }],
    queryFn: () => api.get<Paged<AuditEntry> & { actions: string[] }>(`/audit-logs${qs({ action, from, to, page, pageSize: 25 })}`),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Audit log" description="Every critical action, newest first." />
      <Card>
        <div className="grid gap-3 sm:grid-cols-3">
          <SelectField
            label="Action"
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All actions</option>
            {query.data?.actions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </SelectField>
          <TextField label="From" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
          <TextField label="To" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
        </div>
        {query.isLoading && <Spinner />}
        {query.isError && <Alert tone="error" className="mt-4">{(query.error as Error).message}</Alert>}
        {query.data && (
          <>
            {query.data.data.length === 0 ? (
              <EmptyState>No entries for these filters.</EmptyState>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">When</th>
                      <th className="py-2 pr-3 font-medium">User</th>
                      <th className="py-2 pr-3 font-medium">Action</th>
                      <th className="py-2 pr-3 font-medium">Record</th>
                      <th className="py-2 pr-3 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 align-top">
                    {query.data.data.map((e) => (
                      <tr key={e.id}>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-slate-600">{formatDateTime(e.createdAt)}</td>
                        <td className="py-2.5 pr-3">
                          {e.username ? (
                            <>
                              <div className="font-medium text-slate-900">{e.username}</div>
                              <div className="text-xs text-slate-500">{e.ipAddress}</div>
                            </>
                          ) : (
                            <span className="text-slate-500">System / anonymous</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-xs text-slate-800">{e.action}</td>
                        <td className="py-2.5 pr-3 text-slate-700">
                          {e.entityType}
                          {e.entityId ? ` #${e.entityId}` : ''}
                        </td>
                        <td className="space-y-1 py-2.5 pr-3">
                          <Values label="Before" values={e.oldValues} />
                          <Values label="After" values={e.newValues} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <Pagination page={page} pageSize={query.data.pageSize} total={query.data.total} onPage={setPage} />
          </>
        )}
      </Card>
    </>
  );
}
