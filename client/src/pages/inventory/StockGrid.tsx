/** UC-04 step 2: one card per blood group with units, nearest expiry, expiring-soon count and shortage flag. */
import { AlertTriangle } from 'lucide-react';
import { CountUp } from '../../components/motion';
import { formatDate } from '../donors/types';
import type { StockRow } from './types';

export function StockGrid({ rows, alertDays, onSelect }: { rows: StockRow[]; alertDays: number; onSelect?: (group: string) => void }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {rows.map((r, i) => (
        <button
          type="button"
          key={r.bloodGroup}
          onClick={() => onSelect?.(r.bloodGroup)}
          style={{ animationDelay: `${i * 60}ms` }}
          className={`spotlight group relative animate-fade-up overflow-hidden rounded-2xl border p-4 text-left shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg ${
            r.shortage ? 'border-red-300 bg-gradient-to-br from-red-50 to-white hover:shadow-red-600/15' : 'border-slate-200 bg-white hover:border-brand-200 hover:shadow-brand-600/10'
          }`}
        >
          {r.shortage && <span className="absolute right-3 top-3 h-2 w-2 animate-ping rounded-full bg-red-500" aria-hidden="true" />}
          <div className="flex items-center justify-between">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-600 text-sm font-extrabold text-white shadow-md shadow-brand-600/25 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-[-6deg]">
              {r.bloodGroup}
            </span>
            {r.shortage && (
              <span className="mr-4 inline-flex items-center gap-1 rounded-full bg-red-100 px-1.5 py-0.5 text-red-700" title="Shortage">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="sr-only">Shortage</span>
              </span>
            )}
          </div>
          <div className="mt-3 font-[family-name:var(--font-display)] text-3xl font-extrabold text-slate-900">
            <CountUp value={r.availableUnits} />
          </div>
          <div className="text-xs text-slate-600">units available (min {r.minStockLevel})</div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
            <div
              className={`h-full origin-left animate-grow-x rounded-full ${r.shortage ? 'bg-gradient-to-r from-red-500 to-orange-400' : 'bg-gradient-to-r from-emerald-500 to-teal-400'}`}
              style={{ width: `${Math.min(100, (r.availableUnits / Math.max(1, r.minStockLevel * 2)) * 100)}%`, animationDelay: `${200 + i * 60}ms` }}
            />
          </div>
          <div className="mt-2 text-xs text-slate-600">Nearest expiry: {r.nearestExpiry ? formatDate(r.nearestExpiry) : '—'}</div>
          {r.expiringSoon > 0 && (
            <div className="mt-1 text-xs font-medium text-warn-700">
              {r.expiringSoon} expiring within {alertDays} days
            </div>
          )}
        </button>
      ))}
    </div>
  );
}
