/**
 * /api/hospitals
 *   GET   /       active hospitals (public: needed on the registration form)
 *   GET   /all    all hospitals including inactive (System Admin)
 *   POST  /       add a hospital (System Admin)
 *   PATCH /:id    edit or deactivate a hospital (System Admin)
 */
import { Router } from 'express';
import { hospitalSchema } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { requireRole } from '../../middleware/auth.js';
import { parseBody, parseId } from '../../middleware/validate.js';
import { AppError } from '../../lib/errors.js';
import { recordAudit } from '../../lib/audit.js';

export const hospitalsRouter = Router();

const toDto = (h: any) => ({ id: h.id, name: h.name, city: h.city, address: h.address, phone: h.phone, isActive: Boolean(h.is_active) });

hospitalsRouter.get('/', async (_req, res) => {
  const rows = await db('hospitals').where({ is_active: true }).orderBy('name');
  res.json({ data: rows.map(toDto) });
});

hospitalsRouter.get('/all', ...requireRole('SYS_ADMIN'), async (_req, res) => {
  const rows = await db('hospitals').orderBy('name');
  res.json({ data: rows.map(toDto) });
});

async function assertNameFree(name: string, exceptId?: number) {
  const q = db('hospitals').where({ name });
  if (exceptId) q.whereNot({ id: exceptId });
  if (await q.first()) throw AppError.conflict('A hospital with this name already exists.', [{ field: 'name', message: 'Already exists' }]);
}

hospitalsRouter.post('/', ...requireRole('SYS_ADMIN'), async (req, res) => {
  const input = parseBody(hospitalSchema, req.body);
  await assertNameFree(input.name);
  const id = await db.transaction(async (trx) => {
    const [newId] = await trx('hospitals').insert({
      name: input.name,
      city: input.city,
      address: input.address ?? null,
      phone: input.phone ?? null,
      is_active: input.isActive ?? true,
    });
    await recordAudit({ req, action: 'HOSPITAL_CREATED', entityType: 'hospital', entityId: newId!, newValues: input }, trx);
    return newId!;
  });
  res.status(201).json({ data: toDto(await db('hospitals').where({ id }).first()) });
});

hospitalsRouter.patch('/:id', ...requireRole('SYS_ADMIN'), async (req, res) => {
  const id = parseId(req.params.id);
  const input = parseBody(hospitalSchema.partial(), req.body);
  const before = await db('hospitals').where({ id }).first();
  if (!before) throw AppError.notFound('Hospital not found.');
  if (input.name) await assertNameFree(input.name, id);
  await db.transaction(async (trx) => {
    const changes: Record<string, unknown> = {};
    if (input.name !== undefined) changes.name = input.name;
    if (input.city !== undefined) changes.city = input.city;
    if (input.address !== undefined) changes.address = input.address ?? null;
    if (input.phone !== undefined) changes.phone = input.phone ?? null;
    if (input.isActive !== undefined) changes.is_active = input.isActive;
    if (Object.keys(changes).length) await trx('hospitals').where({ id }).update(changes);
    await recordAudit({ req, action: 'HOSPITAL_UPDATED', entityType: 'hospital', entityId: id, oldValues: toDto(before), newValues: input }, trx);
  });
  res.json({ data: toDto(await db('hospitals').where({ id }).first()) });
});
