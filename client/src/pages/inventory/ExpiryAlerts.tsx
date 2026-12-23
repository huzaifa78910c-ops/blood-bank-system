/** FR-12 / UC-04 step 3: units expiring within the alert window, earliest first; "No alerts" when none (3a). */
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, type Paged } from '../../api/client';
import { Alert, Badge, Card, Spinner } from '../../components/ui';
import { formatDate } from '../donors/types';
import type { BloodUnit } from './types';
import { expiryText } from './UnitStatusBadge';

export function ExpiryAlerts() {
  const q = useQuery({
    queryKey: ['inventory', 'expiry-alerts'],
    queryFn: () => api.get<Paged<BloodUnit> & { alertDays: number }>('/inventory/expiry-alerts'),
  });
  return (
    <Card title={q.data ? `Expiry alerts (next ${q.data.alertDays} days)` : 'Expiry alerts'}>
      {q.isLoading && <Spinner />}
      {q.isError && <Alert tone="error">{(q.error as Error).message}</Alert>}
      {q.data &&
        (q.data.data.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">No alerts</p>
        ) : (
          <ul className="divide-y divide-slate-100 text-sm">
            {q.data.data.map((u) => (
              <li key={u.id} className="flex items-center justify-between gap-3 py-2">
                <div>
                  <Link to={`/app/inventory/units/${u.id}`} className="font-mono font-medium text-slate-900 hover:text-brand-700 hover:underline">
                    {u.unitCode}
                  </Link>
                  <div className="text-xs text-slate-500">
                    {u.volumeMl} mL · expires {formatDate(u.expiryDate)}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="red">{u.bloodGroup}</Badge>
                  <Badge tone={u.daysToExpiry <= 2 ? 'red' : 'amber'}>{expiryText(u.daysToExpiry)}</Badge>
                </div>
              </li>
            ))}
          </ul>
        ))}
    </Card>
  );
}
