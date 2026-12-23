/**
 * /api/requests (FR-07 to FR-09, UC-05, UC-06)
 *   POST /                    Patient / Attendant, Hospital Staff: submit a request
 *   GET  /mine                the requester's own requests (FR-08)
 *   GET  /                    Blood Bank Staff / Administrator: queue, most urgent first
 *   GET  /:id                 detail with timeline and issued units (owner or staff)
 *   POST /:id/approve         staff
 *   POST /:id/reject          staff, with a reason
 *   GET  /:id/issue-preview   staff: compatible units, earliest expiry first
 *   POST /:id/issue           staff: issue N units to a recipient
 *
 * /api/availability?bloodGroup=&units=   any signed-in user (FR-10, UC-07)
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { availabilityQuerySchema, createRequestSchema, issueRequestSchema, rejectRequestSchema, requestListQuerySchema } from '@bbms/shared';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { parseBody, parseId, parseQuery } from '../../middleware/validate.js';
import * as service from './requests.service.js';
import { searchAvailability } from './availability.service.js';

export const requestsRouter = Router();
const requester = requireRole(...service.REQUESTER_ROLES);
const staff = requireRole(...service.STAFF_ROLES);

requestsRouter.post('/', ...requester, async (req: Request, res: Response) => {
  res.status(201).json({ data: await service.create(parseBody(createRequestSchema, req.body), req) });
});

requestsRouter.get('/mine', ...requester, async (req: Request, res: Response) => {
  res.json(await service.listMine(req.user!.id, parseQuery(requestListQuerySchema, req.query)));
});

requestsRouter.get('/', ...staff, async (req: Request, res: Response) => {
  res.json(await service.listAll(parseQuery(requestListQuerySchema, req.query)));
});

requestsRouter.get('/:id', requireAuth, async (req: Request, res: Response) => {
  res.json({ data: await service.get(parseId(req.params.id), req) });
});

requestsRouter.post('/:id/approve', ...staff, async (req: Request, res: Response) => {
  res.json({ data: await service.approve(parseId(req.params.id), req) });
});

requestsRouter.post('/:id/reject', ...staff, async (req: Request, res: Response) => {
  const { reason } = parseBody(rejectRequestSchema, req.body);
  res.json({ data: await service.reject(parseId(req.params.id), reason, req) });
});

requestsRouter.get('/:id/issue-preview', ...staff, async (req: Request, res: Response) => {
  const { units } = parseQuery(z.object({ units: z.coerce.number().int().min(1).max(100).optional() }), req.query);
  res.json(await service.issuePreview(parseId(req.params.id), units, req));
});

requestsRouter.post('/:id/issue', ...staff, async (req: Request, res: Response) => {
  const { units, recipientName } = parseBody(issueRequestSchema, req.body);
  res.json({ data: await service.issue(parseId(req.params.id), units, recipientName, req) });
});

export const availabilityRouter = Router();
availabilityRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  const { bloodGroup, units } = parseQuery(availabilityQuerySchema, req.query);
  res.json(await searchAvailability(bloodGroup, units));
});
