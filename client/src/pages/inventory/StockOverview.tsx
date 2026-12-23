/** Staff dashboard (FR-06, FR-12): stock by blood group, shortage warning and expiry alerts. */
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { Alert, Card, Spinner } from '../../components/ui';
import { ExpiryAlerts } from './ExpiryAlerts';
import { StockGrid } from './StockGrid';
import type { StockSummary } from './types';

export function StockOverview() {
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['inventory', 'summary'], queryFn: () => api.get<StockSummary>('/inventory/summary') });
  return (
    <div className="mb-6 grid gap-6 lg:grid-cols-3">
      <Card title="Stock by blood group" className="lg:col-span-2" actions={<Link to="/app/inventory" className="text-sm font-medium text-brand-700 hover:underline">Open inventory</Link>}>
        {q.isLoading && <Spinner />}
        {q.isError && <Alert tone="error">{(q.error as Error).message}</Alert>}
        {q.data && (
          <>
            {q.data.data.some((r) => r.shortage) && (
              <Alert tone="warning" className="mb-3">
                Shortage: {q.data.data.filter((r) => r.shortage).map((r) => r.bloodGroup).join(', ')}
              </Alert>
            )}
            <StockGrid rows={q.data.data} alertDays={q.data.alertDays} onSelect={() => navigate('/app/inventory')} />
          </>
        )}
      </Card>
      <ExpiryAlerts />
    </div>
  );
}
