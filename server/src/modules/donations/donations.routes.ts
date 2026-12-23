/**
 * /api/donations (FR-05, UC-03). Blood Bank Staff and Administrator.
 *   POST /      record a donation with its screening result
 *   GET  /      list (donor, screening result, date range, search by unit/donor)
 *   GET  /config  volume limits, default volume and shelf life for the form
 *   GET  /:id   one donation with its unit
 */
import { Router, type Request, type Response } from 'express';
import { donationListQuerySchema, recordDonationSchema } from '@bbms/shared';
import { requireRole } from '../../middleware/auth.js';
import { parseBody, parseId, parseQuery } from '../../middleware/validate.js';
import { getNumberSetting } from '../../lib/settings.js';
import * as service from './donations.service.js';

export const donationsRouter = Router();
donationsRouter.use(requireRole('BB_STAFF', 'BB_ADMIN'));

donationsRouter.post('/', async (req: Request, res: Response) => {
  res.status(201).json({ data: await service.recordDonation(parseBody(recordDonationSchema, req.body), req) });
});

donationsRouter.get('/', async (req: Request, res: Response) => {
  res.json(await service.listDonations(parseQuery(donationListQuerySchema, req.query)));
});

donationsRouter.get('/config', async (_req: Request, res: Response) => {
  res.json({
    minVolumeMl: await getNumberSetting('min_volume_ml'),
    maxVolumeMl: await getNumberSetting('max_volume_ml'),
    defaultVolumeMl: await getNumberSetting('default_volume_ml'),
    shelfLifeDays: await getNumberSetting('unit_shelf_life_days'),
  });
});

donationsRouter.get('/:id', async (req: Request, res: Response) => {
  res.json({ data: await service.getDonation(parseId(req.params.id)) });
});
