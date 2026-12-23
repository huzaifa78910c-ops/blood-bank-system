/**
 * /api/camps (FR-16, UC-08 step 5)
 * Blood Bank Staff and Administrator:
 *   GET    /                    camps (status, date range, text search); upcoming first
 *   GET    /:id                 camp with target groups, outcome and donations
 * Blood Bank Administrator only:
 *   GET    /suggestions?from=&to=   shortage groups and cities with eligible donors
 *   POST   /                    plan a camp
 *   PUT    /:id                 edit a planned camp
 *   POST   /:id/status          mark Completed or Cancelled
 *   DELETE /:id                 delete a planned camp with no donations (soft delete)
 */
import { Router, type Request, type Response } from 'express';
import { campListQuerySchema, campSchema, campStatusSchema, reportQuerySchema } from '@bbms/shared';
import { requireRole } from '../../middleware/auth.js';
import { parseBody, parseId, parseQuery } from '../../middleware/validate.js';
import * as service from './camps.service.js';

export const campsRouter = Router();
const staff = requireRole('BB_STAFF', 'BB_ADMIN');
const bbAdmin = requireRole('BB_ADMIN');

campsRouter.get('/suggestions', ...bbAdmin, async (req: Request, res: Response) => {
  const range = Object.keys(req.query).length ? parseQuery(reportQuerySchema, req.query) : service.defaultRange();
  res.json({ data: await service.suggestions(range.from, range.to) });
});

campsRouter.get('/', ...staff, async (req: Request, res: Response) => {
  res.json(await service.list(parseQuery(campListQuerySchema, req.query)));
});

campsRouter.get('/:id', ...staff, async (req: Request, res: Response) => {
  res.json({ data: await service.get(parseId(req.params.id)) });
});

campsRouter.post('/', ...bbAdmin, async (req: Request, res: Response) => {
  res.status(201).json({ data: await service.create(parseBody(campSchema, req.body), req) });
});

campsRouter.put('/:id', ...bbAdmin, async (req: Request, res: Response) => {
  res.json({ data: await service.update(parseId(req.params.id), parseBody(campSchema, req.body), req) });
});

campsRouter.post('/:id/status', ...bbAdmin, async (req: Request, res: Response) => {
  const { status, note } = parseBody(campStatusSchema, req.body);
  res.json({ data: await service.setStatus(parseId(req.params.id), status, note, req) });
});

campsRouter.delete('/:id', ...bbAdmin, async (req: Request, res: Response) => {
  await service.remove(parseId(req.params.id), req);
  res.status(204).end();
});
