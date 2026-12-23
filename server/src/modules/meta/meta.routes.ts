/**
 * Public reference endpoints.
 *   GET /api/meta/blood-groups  -> the 8 groups and who each can receive from
 */
import { Router } from 'express';
import { listBloodGroupsWithCompatibility } from './meta.repository.js';

export const metaRouter = Router();

metaRouter.get('/blood-groups', async (_req, res) => {
  res.json({ data: await listBloodGroupsWithCompatibility() });
});
