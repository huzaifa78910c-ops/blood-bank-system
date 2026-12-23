/**
 * /api/audit-logs: read-only audit trail viewer (System Administrator, FR-17).
 * Filters: action, entity type, user, date range. Newest first.
 */
import { Router } from 'express';
import { auditQuerySchema } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { requireRole } from '../../middleware/auth.js';
import { parseQuery } from '../../middleware/validate.js';

export const auditRouter = Router();
auditRouter.use(requireRole('SYS_ADMIN'));

const parseJson = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v ?? null);

auditRouter.get('/', async (req, res) => {
  const f = parseQuery(auditQuerySchema, req.query);
  const q = db('audit_logs as a').leftJoin('users as u', 'u.id', 'a.user_id');
  if (f.action) q.where('a.action', f.action);
  if (f.entityType) q.where('a.entity_type', f.entityType);
  if (f.userId) q.where('a.user_id', f.userId);
  if (f.from) q.where('a.created_at', '>=', `${f.from} 00:00:00`);
  if (f.to) q.where('a.created_at', '<=', `${f.to} 23:59:59`);

  const total = Number((await q.clone().count({ n: 'a.id' }).first())?.n ?? 0);
  const rows = await q
    .select('a.*', 'u.username', 'u.full_name')
    .orderBy('a.id', 'desc')
    .limit(f.pageSize)
    .offset((f.page - 1) * f.pageSize);
  const actions = await db('audit_logs').distinct('action').orderBy('action').pluck('action');

  res.json({
    data: rows.map((r: any) => ({
      id: Number(r.id),
      createdAt: r.created_at,
      userId: r.user_id,
      username: r.username,
      fullName: r.full_name,
      action: r.action,
      entityType: r.entity_type,
      entityId: r.entity_id,
      oldValues: parseJson(r.old_values),
      newValues: parseJson(r.new_values),
      ipAddress: r.ip_address,
    })),
    total,
    page: f.page,
    pageSize: f.pageSize,
    actions,
  });
});
