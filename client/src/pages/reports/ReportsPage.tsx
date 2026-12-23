/**
 * FR-15 / UC-08 (Blood Bank Administrator): choose a report and date range,
 * see the summary and tables, and export the same report as a PDF.
 * Empty range shows a message (3a); a failed export shows an error with a
 * retry button (5a).
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, FileDown, RotateCw } from 'lucide-react';
import { addDays, localToday, REPORT_LABELS, REPORT_TYPES, reportQuerySchema, type ReportType } from '@bbms/shared';
import { api, ApiError, qs } from '../../api/client';
import { Alert, Button, Card, EmptyState, PageHeader, SelectField, TextField } from '../../components/ui';
import { validate, type FieldErrors } from '../../lib/forms';

interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}
export interface Report {
  type: ReportType;
  title: string;
  from: string;
  to: string;
  generatedAt: string;
  empty: boolean;
  emptyMessage: string;
  summary: { label: string; value: string | number }[];
  tables: { title: string; columns: ReportColumn[]; rows: Record<string, string | number | null>[]; note?: string }[];
}

/** Downloads the PDF through fetch so an error can be shown instead of a broken file. */
async function downloadPdf(type: ReportType, from: string, to: string) {
  const res = await fetch(`/api/reports/${type}/pdf${qs({ from, to })}`, { credentials: 'same-origin' });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.error?.code ?? 'HTTP_ERROR', body?.error?.message ?? 'The PDF could not be created.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${type}-report_${from}_to_${to}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ReportsPage() {
  const today = localToday();
  const [type, setType] = useState<ReportType>('stock');
  const [from, setFrom] = useState(addDays(today, -30));
  const [to, setTo] = useState(today);
  const [query, setQuery] = useState<{ type: ReportType; from: string; to: string } | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');

  const q = useQuery({
    queryKey: ['reports', query],
    queryFn: async () => (await api.get<{ data: Report }>(`/reports/${query!.type}${qs({ from: query!.from, to: query!.to })}`)).data,
    enabled: Boolean(query),
  });

  const exportPdf = async () => {
    if (!query) return;
    setExporting(true);
    setExportError('');
    try {
      await downloadPdf(query.type, query.from, query.to);
    } catch (err) {
      setExportError((err as Error).message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <PageHeader title="Reports" description="Figures are compiled from the database when you generate the report." />
      <Card>
        <form
          noValidate
          className="grid items-end gap-3 sm:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            const { errors: fe } = validate(reportQuerySchema, { from, to });
            setErrors(fe);
            setExportError('');
            if (Object.keys(fe).length === 0) setQuery({ type, from, to });
          }}
        >
          <SelectField label="Report" value={type} onChange={(e) => setType(e.target.value as ReportType)}>
            {REPORT_TYPES.map((t) => (
              <option key={t} value={t}>
                {REPORT_LABELS[t]}
              </option>
            ))}
          </SelectField>
          <TextField label="From" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} error={errors.from} required />
          <TextField label="To" type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} error={errors.to} required />
          <div className="pb-0.5">
            <Button type="submit" className="w-full" loading={q.isFetching}>
              Generate report
            </Button>
          </div>
        </form>
      </Card>

      {q.isError && <Alert tone="error" className="mt-6">{(q.error as Error).message}</Alert>}
      {q.data && <ReportView report={q.data} exporting={exporting} onExport={exportPdf} exportError={exportError} />}
      {!q.data && !q.isFetching && !q.isError && (
        <div className="mt-6">
          <EmptyState icon={BarChart3} title="Choose a report and a date range">
            Stock, donations, requests, wastage and shortage reports are built from the live database. You can export each one as a PDF.
          </EmptyState>
        </div>
      )}
    </>
  );
}

function ReportView({ report, exporting, onExport, exportError }: { report: Report; exporting: boolean; onExport: () => void; exportError: string }) {
  return (
    <section className="mt-6" aria-label={report.title}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{report.title}</h2>
          <p className="text-sm text-slate-600">
            {report.from} to {report.to}
          </p>
        </div>
        <Button variant="secondary" loading={exporting} onClick={onExport}>
          <FileDown className="h-4 w-4" aria-hidden="true" /> Export PDF
        </Button>
      </div>
      {exportError && (
        <Alert tone="error" className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Export failed: {exportError}</span>
            <Button variant="secondary" onClick={onExport} loading={exporting}>
              <RotateCw className="h-4 w-4" aria-hidden="true" /> Try again
            </Button>
          </div>
        </Alert>
      )}
      {report.empty && <Alert tone="info" className="mb-4">{report.emptyMessage}</Alert>}
      {report.type === 'shortage' && !report.empty && (
        <Alert tone="warning" className="mb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>Use this shortage data to plan a donation camp (UC-08 step 5).</span>
            <Link
              to={`/app/camps/new?groups=${encodeURIComponent(report.tables[0]!.rows.filter((r) => r.status === 'Shortage').map((r) => r.bloodGroup).join(','))}`}
              className="rounded-xl bg-brand-600 px-3.5 py-2 text-sm font-semibold text-white shadow-md shadow-brand-600/25 transition-all hover:-translate-y-0.5 hover:shadow-lg"
            >
              Plan a camp
            </Link>
          </div>
        </Alert>
      )}
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {report.summary.map((s) => (
          <div key={s.label} className="rounded-2xl border border-slate-200 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:shadow-md p-4">
            <div className="text-xs uppercase text-slate-500">{s.label}</div>
            <div className="mt-1 text-xl font-semibold text-slate-900">{s.value}</div>
          </div>
        ))}
      </div>
      {report.tables.map((t) => (
        <Card key={t.title} title={t.title} className="mb-6">
          {t.rows.length === 0 ? (
            <EmptyState>No rows.</EmptyState>
          ) : (
            <div className="overflow-x-auto rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500" tabIndex={0} role="region" aria-label="Table (scrolls sideways on small screens)">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    {t.columns.map((c) => (
                      <th key={c.key} className={`py-2 pr-3 font-medium ${c.align === 'right' ? 'text-right' : ''}`}>
                        {c.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {t.rows.map((r, i) => (
                    <tr key={i}>
                      {t.columns.map((c) => (
                        <td key={c.key} className={`py-2 pr-3 ${c.align === 'right' ? 'text-right tabular-nums' : ''}`}>
                          {r[c.key] === null || r[c.key] === undefined || r[c.key] === '' ? '—' : String(r[c.key])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {t.note && <p className="mt-3 text-xs text-slate-500">{t.note}</p>}
        </Card>
      ))}
    </section>
  );
}
