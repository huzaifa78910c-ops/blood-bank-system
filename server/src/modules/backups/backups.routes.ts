/**
 * /api/backups (NFR-06), System Administrator only.
 *   GET    /                    status (schedule, last backup, tools) and the list of backups
 *   POST   /                    take a backup now
 *   POST   /upload?name=x.sql.gz  upload a backup file (raw body, up to 1 GB)
 *   GET    /:name/download      download a backup file
 *   POST   /:name/verify        restore drill into a temporary database, compare row counts, delete it
 *   POST   /:name/restore       replace the live database (body: { confirm: "RESTORE" })
 *   DELETE /:name               delete a backup
 * Schedule and retention are normal settings (PUT /api/settings).
 */
import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireRole } from '../../middleware/auth.js';
import { parseBody } from '../../middleware/validate.js';
import * as service from './backups.service.js';

export const backupsRouter = Router();
backupsRouter.use(requireRole('SYS_ADMIN'));

const nameParam = (req: Request) => String(req.params.name ?? '');

backupsRouter.get('/', async (_req: Request, res: Response) => {
  res.json({ data: { status: await service.status(), backups: service.list() } });
});

backupsRouter.post('/', async (req: Request, res: Response) => {
  res.status(201).json({ data: await service.runBackup('manual', req) });
});

backupsRouter.post('/upload', async (req: Request, res: Response) => {
  const name = String(req.query.name ?? '');
  res.status(201).json({ data: await service.upload(name, req, req) });
});

backupsRouter.get('/:name/download', (req: Request, res: Response) => {
  const file = service.downloadPath(nameParam(req));
  res.download(file, nameParam(req));
});

backupsRouter.post('/:name/verify', async (req: Request, res: Response) => {
  res.json({ data: await service.verify(nameParam(req), req) });
});

const restoreSchema = z.object({ confirm: z.literal('RESTORE', { error: 'Type RESTORE to confirm' }) });

backupsRouter.post('/:name/restore', async (req: Request, res: Response) => {
  parseBody(restoreSchema, req.body);
  const result = await service.restoreLive(nameParam(req), req);
  // The session store was replaced too; end this session cleanly.
  req.session?.destroy(() => undefined);
  res.json({ data: result });
});

backupsRouter.delete('/:name', async (req: Request, res: Response) => {
  await service.remove(nameParam(req), req);
  res.status(204).end();
});
