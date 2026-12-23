/**
 * /api/donors (FR-03, FR-04, UC-02)
 *
 * Donor (own profile):
 *   GET    /me                      profile with live eligibility (404 PROFILE_REQUIRED if none)
 *   POST   /me                      create profile, assigns Donor ID
 *   PUT    /me                      update profile
 *   POST   /me/eligibility-check    run and save the check
 *   GET    /me/donations            own donation history + next eligible date (FR-13)
 *
 * Blood Bank Staff and Blood Bank Administrator:
 *   GET    /                        search: name / Donor ID / phone, blood group, city, eligibility
 *   GET    /:id                     profile with live eligibility
 *   PUT    /:id                     correct profile details
 *   PUT    /:id/last-donation       confirm last donation date or "never donated" (UC-02 2a)
 *   POST   /:id/eligibility-check   run and save the check
 *
 * Blood Bank Administrator only:
 *   POST   /:id/clear-screening-flag
 */
import { Router, type Request, type Response } from 'express';
import {
  clearScreeningFlagSchema,
  confirmLastDonationSchema,
  donorListQuerySchema,
  donorProfileSchema,
} from '@bbms/shared';
import { requireRole } from '../../middleware/auth.js';
import { parseBody, parseId, parseQuery } from '../../middleware/validate.js';
import * as service from './donors.service.js';

export const donorsRouter = Router();

const donorOnly = requireRole('DONOR');
const staff = requireRole('BB_STAFF', 'BB_ADMIN');
const bbAdmin = requireRole('BB_ADMIN');

donorsRouter.get('/me', donorOnly, async (req: Request, res: Response) => {
  res.json({ data: await service.getMine(req.user!.id) });
});

donorsRouter.post('/me', donorOnly, async (req: Request, res: Response) => {
  res.status(201).json({ data: await service.createMine(req.user!.id, parseBody(donorProfileSchema, req.body), req) });
});

donorsRouter.put('/me', donorOnly, async (req: Request, res: Response) => {
  res.json({ data: await service.updateMine(req.user!.id, parseBody(donorProfileSchema, req.body), req) });
});

donorsRouter.post('/me/eligibility-check', donorOnly, async (req: Request, res: Response) => {
  res.json({ data: await service.checkMyEligibility(req.user!.id, req) });
});

donorsRouter.get('/me/donations', donorOnly, async (req: Request, res: Response) => {
  res.json(await service.myDonations(req.user!.id));
});

donorsRouter.get('/', staff, async (req: Request, res: Response) => {
  res.json(await service.list(parseQuery(donorListQuerySchema, req.query)));
});

donorsRouter.get('/:id', staff, async (req: Request, res: Response) => {
  res.json({ data: await service.get(parseId(req.params.id)) });
});

donorsRouter.put('/:id', staff, async (req: Request, res: Response) => {
  res.json({ data: await service.update(parseId(req.params.id), parseBody(donorProfileSchema, req.body), req) });
});

donorsRouter.put('/:id/last-donation', staff, async (req: Request, res: Response) => {
  const { lastDonationDate } = parseBody(confirmLastDonationSchema, req.body);
  res.json({ data: await service.confirmLastDonation(parseId(req.params.id), lastDonationDate, req) });
});

donorsRouter.post('/:id/eligibility-check', staff, async (req: Request, res: Response) => {
  res.json({ data: await service.checkEligibility(parseId(req.params.id), req) });
});

donorsRouter.post('/:id/clear-screening-flag', bbAdmin, async (req: Request, res: Response) => {
  const { reason } = parseBody(clearScreeningFlagSchema, req.body);
  res.json({ data: await service.clearScreeningFlag(parseId(req.params.id), reason, req) });
});
