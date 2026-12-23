/**
 * /api/inventory (FR-06, FR-12, UC-04). Blood Bank Staff and Administrator.
 *   GET  /summary              stock per blood group, nearest expiry, shortage flags
 *   GET  /expiry-alerts        Available units expiring within the alert window
 *   GET  /units                units, earliest expiry first (status, group, search filters)
 *   GET  /units/:id            one unit with its status history
 *   POST /units/:id/discard    discard a damaged or expired unit with a reason
 *   PUT  /min-stock-levels     Blood Bank Administrator: shortage thresholds
 */
import { Router, type Request, type Response } from 'express';
import { discardUnitSchema, minStockLevelsSchema, unitListQuerySchema } from '@bbms/shared';
import { requireRole } from '../../middleware/auth.js';
import { parseBody, parseId, parseQuery } from '../../middleware/validate.js';
import * as service from './inventory.service.js';

export const inventoryRouter = Router();
inventoryRouter.use(requireRole('BB_STAFF', 'BB_ADMIN'));

inventoryRouter.get('/summary', async (_req: Request, res: Response) => {
  res.json(await service.stockSummary());
});

inventoryRouter.get('/expiry-alerts', async (_req: Request, res: Response) => {
  res.json(await service.expiryAlerts());
});

inventoryRouter.get('/units', async (req: Request, res: Response) => {
  res.json(await service.listUnits(parseQuery(unitListQuerySchema, req.query)));
});

inventoryRouter.get('/units/:id', async (req: Request, res: Response) => {
  res.json({ data: await service.getUnit(parseId(req.params.id)) });
});

inventoryRouter.post('/units/:id/discard', async (req: Request, res: Response) => {
  const { reason } = parseBody(discardUnitSchema, req.body);
  res.json({ data: await service.discardUnit(parseId(req.params.id), reason, req) });
});

inventoryRouter.put('/min-stock-levels', ...requireRole('BB_ADMIN'), async (req: Request, res: Response) => {
  res.json(await service.setMinStockLevels(parseBody(minStockLevelsSchema, req.body), req));
});
