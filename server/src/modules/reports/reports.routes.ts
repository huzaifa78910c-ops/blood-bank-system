/**
 * /api/reports (FR-15, UC-08). Blood Bank Administrator only.
 *   GET /types                         report types and labels
 *   GET /:type?from=&to=               report as JSON (summary + tables)
 *   GET /:type/pdf?from=&to=           the same report as a PDF download
 * Unknown type -> 404. Bad range -> 400 VALIDATION_ERROR. An empty range is
 * not an error: the report comes back with empty = true and a message (3a).
 */
import { Router, type Request, type Response } from 'express';
import { REPORT_LABELS, REPORT_TYPES, reportQuerySchema, type ReportType } from '@bbms/shared';
import { AppError } from '../../lib/errors.js';
import { getOrgName } from '../../lib/settings.js';
import { recordAudit } from '../../lib/audit.js';
import { requireRole } from '../../middleware/auth.js';
import { parseQuery } from '../../middleware/validate.js';
import { buildReport } from './reports.service.js';
import { renderReportPdf } from './reports.pdf.js';

export const reportsRouter = Router();
reportsRouter.use(...requireRole('BB_ADMIN'));

function reportType(value: unknown): ReportType {
  if (typeof value !== 'string' || !(REPORT_TYPES as readonly string[]).includes(value)) throw AppError.notFound('Unknown report type.');
  return value as ReportType;
}

reportsRouter.get('/types', (_req: Request, res: Response) => {
  res.json({ data: REPORT_TYPES.map((type) => ({ type, label: REPORT_LABELS[type] })) });
});

reportsRouter.get('/:type', async (req: Request, res: Response) => {
  const type = reportType(req.params.type);
  const { from, to } = parseQuery(reportQuerySchema, req.query);
  const report = await buildReport(type, from, to);
  await recordAudit({ req, action: 'REPORT_VIEWED', entityType: 'report', entityId: type, newValues: { from, to } });
  res.json({ data: report });
});

reportsRouter.get('/:type/pdf', async (req: Request, res: Response) => {
  const type = reportType(req.params.type);
  const { from, to } = parseQuery(reportQuerySchema, req.query);
  const report = await buildReport(type, from, to);
  const pdf = await renderReportPdf(report, await getOrgName(), req.user!.fullName ?? req.user!.username);
  await recordAudit({ req, action: 'REPORT_EXPORTED', entityType: 'report', entityId: type, newValues: { from, to, format: 'PDF', bytes: pdf.length } });
  res
    .status(200)
    .set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${type}-report_${from}_to_${to}.pdf"`,
      'Content-Length': String(pdf.length),
      'Cache-Control': 'no-store',
    })
    .end(pdf);
});
