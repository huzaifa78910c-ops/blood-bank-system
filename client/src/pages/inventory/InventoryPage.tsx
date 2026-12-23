/**
 * FR-06 / UC-04 inventory dashboard: stock per blood group, expiry alerts,
 * and every unit (earliest expiry first) with status, group and search filters.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { BLOOD_GROUPS, UNIT_STATUSES } from '@bbms/shared';
import { api, qs, type Paged } from '../../api/client';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Card, EmptyState, PageHeader, Pagination, SelectField, Spinner, TextField } from '../../components/ui';
import { formatDate } from '../donors/types';
import { ExpiryAlerts } from './ExpiryAlerts';
import { MinStockLevels } from './MinStockLevels';
import { StockGrid } from './StockGrid';
import type { BloodUnit, StockSummary } from './types';
import { expiryText, UnitStatusBadge } from './UnitStatusBadge';

export function InventoryPage() {
  const { user } = useAuth();
  const [status, setStatus] = useState('Available');
  const [bloodGroup, setBloodGroup] = useState('');
  const [search, setSearch] = useState('');
  const [collectedFrom, setCollectedFrom] = useState('');
  const [collectedTo, setCollectedTo] = useState('');
  const [expiresTo, setExpiresTo] = useState('');
  const [page, setPage] = useState(1);

  const summary = useQuery({ queryKey: ['inventory', 'summary'], queryFn: () => api.get<StockSummary>('/inventory/summary') });
  const units = useQuery({
    queryKey: ['inventory', 'units', { status, bloodGroup, search, collectedFrom, collectedTo, expiresTo, page }],
    queryFn: () => api.get<Paged<BloodUnit>>(`/inventory/units${qs({ status, bloodGroup, search, collectedFrom, collectedTo, expiresTo, page, pageSize: 25 })}`),
    placeholderData: keepPreviousData,
  });
  const reset = (setter: (v: string) => void) => (e: { target: { value: string } }) => {
    setter(e.target.value);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Blood inventory"
        description="Stock counts only Available units that have not expired. Use the earliest-expiring units first."
        actions={
          <Link
            to="/app/donations/new"
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand-600/25 transition-all hover:-translate-y-0.5 hover:shadow-lg"
          >
            <Plus className="h-4 w-4" aria-hidden="true" /> Record donation
          </Link>
        }
      />
      {summary.isError && <Alert tone="error">{(summary.error as Error).message}</Alert>}
      {summary.data && (
        <>
          {summary.data.data.some((r) => r.shortage) && (
            <Alert tone="warning" className="mb-4">
              Shortage: {summary.data.data.filter((r) => r.shortage).map((r) => r.bloodGroup).join(', ')} below minimum stock.
            </Alert>
          )}
          <StockGrid
            rows={summary.data.data}
            alertDays={summary.data.alertDays}
            onSelect={(g) => {
              setBloodGroup(g);
              setStatus('Available');
              setPage(1);
            }}
          />
        </>
      )}
      {summary.isLoading && <Spinner />}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card title="Units" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <SelectField label="Status" value={status} onChange={reset(setStatus)}>
              <option value="">All</option>
              {UNIT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </SelectField>
            <SelectField label="Blood group" value={bloodGroup} onChange={reset(setBloodGroup)}>
              <option value="">All groups</option>
              {BLOOD_GROUPS.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </SelectField>
            <TextField label="Unit ID" value={search} onChange={reset(setSearch)} placeholder="Search unit ID" />
            <TextField label="Collected from" type="date" value={collectedFrom} max={collectedTo || undefined} onChange={reset(setCollectedFrom)} />
            <TextField label="Collected to" type="date" value={collectedTo} min={collectedFrom || undefined} onChange={reset(setCollectedTo)} />
            <TextField label="Expires by" type="date" value={expiresTo} onChange={reset(setExpiresTo)} />
          </div>
          {units.isLoading && <Spinner />}
          {units.isError && <Alert tone="error" className="mt-4">{(units.error as Error).message}</Alert>}
          {units.data &&
            (units.data.data.length === 0 ? (
              <EmptyState>No units match these filters.</EmptyState>
            ) : (
              <div className="mt-4 overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Unit ID</th>
                      <th className="py-2 pr-3 font-medium">Group</th>
                      <th className="py-2 pr-3 font-medium">Collected</th>
                      <th className="py-2 pr-3 font-medium">Expires</th>
                      <th className="py-2 pr-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {units.data.data.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3">
                          <Link to={`/app/inventory/units/${u.id}`} className="font-mono font-medium text-slate-900 hover:text-brand-700 hover:underline">
                            {u.unitCode}
                          </Link>
                          <div className="text-xs text-slate-500">{u.volumeMl} mL · donor {u.donorCode}</div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <Badge tone="red">{u.bloodGroup}</Badge>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-600">{formatDate(u.collectionDate)}</td>
                        <td className="py-2.5 pr-3 text-slate-600">
                          {formatDate(u.expiryDate)}
                          {u.status === 'Available' && <div className="text-xs text-slate-500">{expiryText(u.daysToExpiry)}</div>}
                        </td>
                        <td className="py-2.5 pr-3">
                          <UnitStatusBadge status={u.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          {units.data && <Pagination page={page} pageSize={units.data.pageSize} total={units.data.total} onPage={setPage} />}
        </Card>
        <div className="space-y-6">
          <ExpiryAlerts />
          {user?.role === 'BB_ADMIN' && summary.data && <MinStockLevels rows={summary.data.data} />}
        </div>
      </div>
    </>
  );
}
