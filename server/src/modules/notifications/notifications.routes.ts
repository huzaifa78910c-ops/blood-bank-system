/**
 * /api/notifications: the signed-in user's own in-app notifications.
 *   GET  /            latest 30 and the unread count
 *   POST /:id/read    mark one read
 *   POST /read-all    mark all read
 */
import { Router, type Request, type Response } from 'express';
import { db } from '../../db/knex.js';
import { requireAuth } from '../../middleware/auth.js';
import { parseId } from '../../middleware/validate.js';

export const notificationsRouter = Router();
notificationsRouter.use(requireAuth);

notificationsRouter.get('/', async (req: Request, res: Response) => {
  const userId = req.user!.id;
  const rows = await db('notifications').where({ user_id: userId }).orderBy('id', 'desc').limit(30);
  const unread = await db('notifications').where({ user_id: userId }).whereNull('read_at').count({ c: '*' }).first();
  res.json({
    unread: Number(unread?.c ?? 0),
    data: rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, readAt: n.read_at, createdAt: n.created_at })),
  });
});

notificationsRouter.post('/read-all', async (req: Request, res: Response) => {
  await db('notifications').where({ user_id: req.user!.id }).whereNull('read_at').update({ read_at: db.fn.now() });
  res.json({ message: 'All read.' });
});

notificationsRouter.post('/:id/read', async (req: Request, res: Response) => {
  // Scoped to the owner: another user's id simply matches nothing.
  await db('notifications').where({ id: parseId(req.params.id), user_id: req.user!.id }).update({ read_at: db.fn.now() });
  res.json({ message: 'Read.' });
});
