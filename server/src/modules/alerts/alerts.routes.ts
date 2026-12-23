/**
 * /api/donor-alerts (FR-11, UC-07)
 * Blood Bank Staff and Administrator:
 *   GET  /candidates?bloodGroup=&city=&requestId=   eligible compatible donors
 *   POST /                                           send alerts by email and/or SMS
 *   GET  /                                           sent alerts (optional requestId)
 *   GET  /:id                                        deliveries and responses
 *   POST /:id/retry                                  resend failed deliveries
 * Donor (signed in):
 *   GET  /mine                     alerts sent to me
 *   POST /mine/:id/respond         accept or decline
 * Anyone with the link from the email / SMS (no sign-in):
 *   GET  /respond?token=           what the alert is about
 *   POST /respond                  { token, response }
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { alertCandidatesQuerySchema, alertResponseSchema, alertTokenResponseSchema, sendDonorAlertSchema } from '@bbms/shared';
import { requireRole } from '../../middleware/auth.js';
import { parseBody, parseId, parseQuery } from '../../middleware/validate.js';
import * as service from './alerts.service.js';

export const alertsRouter = Router();
const staff = requireRole('BB_STAFF', 'BB_ADMIN');
const donorOnly = requireRole('DONOR');

alertsRouter.get('/respond', async (req: Request, res: Response) => {
  const { token } = parseQuery(z.object({ token: z.string().trim().min(20).max(200) }), req.query);
  res.json({ data: await service.tokenInfo(token) });
});

alertsRouter.post('/respond', async (req: Request, res: Response) => {
  const { token, response } = parseBody(alertTokenResponseSchema, req.body);
  res.json({ data: await service.respondByToken(token, response, req) });
});

alertsRouter.get('/mine', ...donorOnly, async (req: Request, res: Response) => {
  res.json(await service.myAlerts(req.user!.id));
});

alertsRouter.post('/mine/:id/respond', ...donorOnly, async (req: Request, res: Response) => {
  const { response } = parseBody(alertResponseSchema, req.body);
  res.json(await service.respondAsDonor(req.user!.id, parseId(req.params.id), response, req));
});

alertsRouter.get('/candidates', ...staff, async (req: Request, res: Response) => {
  res.json(await service.candidates(parseQuery(alertCandidatesQuerySchema, req.query)));
});

alertsRouter.post('/', ...staff, async (req: Request, res: Response) => {
  res.status(201).json({ data: await service.send(parseBody(sendDonorAlertSchema, req.body), req) });
});

alertsRouter.get('/', ...staff, async (req: Request, res: Response) => {
  const q = parseQuery(
    z.object({
      requestId: z.coerce.number().int().positive().optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(100).default(20),
    }),
    req.query,
  );
  res.json(await service.list(q.page, q.pageSize, q.requestId));
});

alertsRouter.get('/:id', ...staff, async (req: Request, res: Response) => {
  res.json({ data: await service.get(parseId(req.params.id)) });
});

alertsRouter.post('/:id/retry', ...staff, async (req: Request, res: Response) => {
  res.json({ data: await service.retry(parseId(req.params.id), req) });
});
