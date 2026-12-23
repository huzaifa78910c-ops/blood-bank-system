/**
 * /api/users: System Administrator only (UC-09, FR-17).
 *   GET    /                 list with search, role and status filters
 *   POST   /                 create a user with any role
 *   GET    /:id              one user
 *   PATCH  /:id              edit details or role
 *   POST   /:id/activate     re-activate
 *   POST   /:id/deactivate   deactivate (signs the user out)
 *   POST   /:id/unlock       clear a login lock
 *   POST   /:id/reset-password
 *   DELETE /:id              soft delete
 */
import { Router } from 'express';
import { createUserSchema, resetPasswordSchema, updateUserSchema, userListQuerySchema } from '@bbms/shared';
import { requireRole } from '../../middleware/auth.js';
import { parseBody, parseId, parseQuery } from '../../middleware/validate.js';
import * as service from './users.service.js';

export const usersRouter = Router();
usersRouter.use(requireRole('SYS_ADMIN'));

usersRouter.get('/', async (req, res) => {
  res.json(await service.list(parseQuery(userListQuerySchema, req.query)));
});

usersRouter.post('/', async (req, res) => {
  res.status(201).json({ data: await service.create(parseBody(createUserSchema, req.body), req) });
});

usersRouter.get('/:id', async (req, res) => {
  res.json({ data: await service.get(parseId(req.params.id)) });
});

usersRouter.patch('/:id', async (req, res) => {
  res.json({ data: await service.update(parseId(req.params.id), parseBody(updateUserSchema, req.body), req) });
});

usersRouter.post('/:id/activate', async (req, res) => {
  res.json({ data: await service.setActive(parseId(req.params.id), true, req) });
});

usersRouter.post('/:id/deactivate', async (req, res) => {
  res.json({ data: await service.setActive(parseId(req.params.id), false, req) });
});

usersRouter.post('/:id/unlock', async (req, res) => {
  res.json({ data: await service.unlock(parseId(req.params.id), req) });
});

usersRouter.post('/:id/reset-password', async (req, res) => {
  const { password } = parseBody(resetPasswordSchema, req.body);
  await service.resetPassword(parseId(req.params.id), password, req);
  res.json({ message: 'Password changed.' });
});

usersRouter.delete('/:id', async (req, res) => {
  await service.softDelete(parseId(req.params.id), req);
  res.json({ message: 'User deleted.' });
});
