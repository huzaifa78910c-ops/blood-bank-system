/** FR-10 result: compatible groups with units and nearest expiry; "Not available" when there is no stock (UC-07 2a). */
import { CheckCircle2, XCircle } from 'lucide-react';
import { Badge } from '../../components/ui';
import { formatDate } from '../donors/types';
import type { Availability } from './types';

export function AvailabilityResult({ result, compact = false }: { result: Availability; compact?: boolean }) {
  const none = result.totalCompatibleUnits === 0;
  return (
    <div>
      <div
        className={`flex items-start gap-3 rounded-lg p-4 ${result.sufficient ? 'bg-ok-50 text-ok-700' : 'bg-red-50 text-red-800'}`}
        data-testid="availability-summary"
      >
        {result.sufficient ? <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" /> : <XCircle className="h-6 w-6 shrink-0" aria-hidden="true" />}
        <div className="text-sm">
          <p className="text-base font-semibold">
            {none ? 'Not available' : result.sufficient ? 'Available' : 'Not enough stock'}
          </p>
          <p>
            {result.totalCompatibleUnits} compatible unit(s) for {result.bloodGroup} ({result.exactUnits} exact match)
            {result.unitsWanted > 1 ? `, ${result.unitsWanted} needed` : ''}.
            {result.nearestExpiry && ` Nearest expiry ${formatDate(result.nearestExpiry)}.`}
          </p>
          {!result.sufficient && <p className="mt-1">Blood bank staff will be alerted and can look for matching donors.</p>}
        </div>
      </div>
      {!compact && (
        <table className="mt-4 w-full text-left text-sm">
          <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
            <tr>
              <th className="py-2 pr-3 font-medium">Donor group</th>
              <th className="py-2 pr-3 font-medium">Units available</th>
              <th className="py-2 pr-3 font-medium">Nearest expiry</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {result.groups.map((g) => (
              <tr key={g.bloodGroup}>
                <td className="py-2 pr-3">
                  <Badge tone="red">{g.bloodGroup}</Badge> {g.exactMatch && <span className="text-xs text-slate-500">exact match</span>}
                </td>
                <td className="py-2 pr-3 font-medium">{g.availableUnits}</td>
                <td className="py-2 pr-3 text-slate-600">{g.nearestExpiry ? formatDate(g.nearestExpiry) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
