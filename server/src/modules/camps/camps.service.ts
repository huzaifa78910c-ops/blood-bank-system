/**
 * FR-16 / UC-08 step 5: the Blood Bank Administrator records donation camps
 * (name, date, location, target blood groups), using the shortage report to
 * choose target groups and cities. Blood bank staff can read camps and record
 * donations against a camp (donations.camp_id), which gives each camp its
 * outcome. Everything is audited.
 *
 * Status rules: Planned -> Completed (on or after the camp date) or
 * Cancelled (only if no donation was recorded). Only Planned camps can be
 * edited or deleted (soft delete).
 */
import type { Request } from 'express';
import type { Knex } from 'knex';
import { BLOOD_GROUPS, addDays, localToday, type BloodGroup, type CampInput } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { AppError } from '../../lib/errors.js';
import { recordAudit } from '../../lib/audit.js';
import { buildReport } from '../reports/reports.service.js';

function campQuery(executor: Knex | Knex.Transaction = db) {
  return executor('donation_camps as c')
    .join('users as u', 'u.id', 'c.created_by')
    .whereNull('c.deleted_at')
    .select(
      'c.*',
      'u.full_name as created_by_name',
      executor.raw('(SELECT COUNT(*) FROM donations dn WHERE dn.camp_id = c.id) as donation_count'),
    );
}

function toCamp(r: any) {
  return {
    id: r.id,
    name: r.name,
    campDate: r.camp_date,
    location: r.location,
    city: r.city,
    status: r.status,
    notes: r.notes,
    targetGroups: r.target_groups ? (String(r.target_groups).split(',') as BloodGroup[]) : [],
    donationCount: Number(r.donation_count ?? 0),
    createdBy: r.created_by_name,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function findCamp(id: number, executor: Knex | Knex.Transaction = db) {
  const row = await campQuery(executor).where('c.id', id).first();
  if (!row) throw AppError.notFound('Camp not found.');
  return row;
}

/** Target groups are stored in one SET column, e.g. 'A-,O-' (MySQL keeps them in blood group order). */
const targetsValue = (groups: BloodGroup[]) => BLOOD_GROUPS.filter((g) => groups.includes(g)).join(',') || null;

export async function list(filter: { status?: string; from?: string; to?: string; search?: string; page: number; pageSize: number }) {
  const q = campQuery();
  if (filter.status) q.where('c.status', filter.status);
  if (filter.from) q.where('c.camp_date', '>=', filter.from);
  if (filter.to) q.where('c.camp_date', '<=', filter.to);
  if (filter.search) {
    const like = `%${filter.search}%`;
    q.where((w) => void w.where('c.name', 'like', like).orWhere('c.city', 'like', like).orWhere('c.location', 'like', like));
  }
  const countRow = await q.clone().clearSelect().count({ total: '*' }).first();
  // Upcoming planned camps first, then the rest newest first.
  const rows = await q
    .orderByRaw("c.status = 'Planned' DESC")
    .orderByRaw("CASE WHEN c.status = 'Planned' THEN c.camp_date END ASC")
    .orderBy('c.camp_date', 'desc')
    .orderBy('c.id', 'desc')
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  return { data: rows.map(toCamp), total: Number(countRow?.total ?? 0), page: filter.page, pageSize: filter.pageSize };
}

/** Camp with its outcome: donations by group and donors near the camp who could come. */
export async function get(id: number) {
  const camp = toCamp(await findCamp(id));
  const byGroup = await db('donations as dn')
    .join('donors as d', 'd.id', 'dn.donor_id')
    .where('dn.camp_id', id)
    .groupBy('d.blood_group')
    .select('d.blood_group as code', db.raw('COUNT(*) as total'), db.raw("SUM(dn.screening_result = 'Passed') as passed"), db.raw('SUM(dn.volume_ml) as volume'));
  const donors = await db('donors as d')
    .join('users as u', 'u.id', 'd.user_id')
    .whereNull('d.deleted_at')
    .where('u.is_active', true)
    .where('d.city', camp.city)
    .whereIn('d.blood_group', camp.targetGroups)
    .groupBy('d.blood_group')
    .select('d.blood_group as code', db.raw('COUNT(*) as registered'), db.raw("SUM(d.eligibility_status = 'Eligible') as eligible"));
  const donations = await db('donations as dn')
    .join('donors as d', 'd.id', 'dn.donor_id')
    .join('users as u', 'u.id', 'd.user_id')
    .leftJoin('blood_units as bu', 'bu.donation_id', 'dn.id')
    .where('dn.camp_id', id)
    .orderBy('dn.id')
    .select('dn.id', 'd.donor_code', 'u.full_name', 'd.blood_group', 'dn.volume_ml', 'dn.screening_result', 'bu.unit_code');
  const dg = new Map(byGroup.map((r: any) => [r.code, r]));
  const dn = new Map(donors.map((r: any) => [r.code, r]));
  const groups = BLOOD_GROUPS.filter((g) => camp.targetGroups.includes(g) || dg.has(g)).map((g) => ({
    bloodGroup: g,
    target: camp.targetGroups.includes(g),
    donorsInCity: Number((dn.get(g) as any)?.registered ?? 0),
    eligibleInCity: Number((dn.get(g) as any)?.eligible ?? 0),
    donations: Number((dg.get(g) as any)?.total ?? 0),
    unitsCollected: Number((dg.get(g) as any)?.passed ?? 0),
    volumeMl: Number((dg.get(g) as any)?.volume ?? 0),
  }));
  return {
    ...camp,
    outcome: {
      donations: groups.reduce((s, r) => s + r.donations, 0),
      unitsCollected: groups.reduce((s, r) => s + r.unitsCollected, 0),
      volumeMl: groups.reduce((s, r) => s + r.volumeMl, 0),
    },
    groups,
    donations: donations.map((r: any) => ({
      id: r.id,
      donorCode: r.donor_code,
      donorName: r.full_name,
      bloodGroup: r.blood_group,
      volumeMl: r.volume_ml,
      screeningResult: r.screening_result,
      unitCode: r.unit_code,
    })),
  };
}

export async function create(input: CampInput, req: Request) {
  const id = await db.transaction(async (trx) => {
    const [campId] = await trx('donation_camps').insert({
      name: input.name,
      camp_date: input.campDate,
      location: input.location,
      city: input.city,
      target_groups: targetsValue(input.targetGroups),
      status: 'Planned',
      notes: input.notes ?? null,
      created_by: req.user!.id,
    });
    await recordAudit({ req, action: 'CAMP_CREATED', entityType: 'donation_camp', entityId: campId, newValues: input }, trx);
    return campId!;
  });
  return get(id);
}

export async function update(id: number, input: CampInput, req: Request) {
  await db.transaction(async (trx) => {
    await trx('donation_camps').where({ id }).whereNull('deleted_at').forUpdate().first('id');
    const before = await findCamp(id, trx);
    if (before.status !== 'Planned') throw AppError.conflict(`A ${before.status.toLowerCase()} camp cannot be changed.`);
    await trx('donation_camps').where({ id }).update({ name: input.name, camp_date: input.campDate, location: input.location, city: input.city, target_groups: targetsValue(input.targetGroups), notes: input.notes ?? null });
    const old = toCamp(before);
    await recordAudit(
      {
        req,
        action: 'CAMP_UPDATED',
        entityType: 'donation_camp',
        entityId: id,
        oldValues: { name: old.name, campDate: old.campDate, location: old.location, city: old.city, targetGroups: old.targetGroups, notes: old.notes },
        newValues: input,
      },
      trx,
    );
  });
  return get(id);
}

export async function setStatus(id: number, status: 'Completed' | 'Cancelled', note: string | undefined, req: Request) {
  await db.transaction(async (trx) => {
    await trx('donation_camps').where({ id }).whereNull('deleted_at').forUpdate().first('id');
    const camp = toCamp(await findCamp(id, trx));
    if (camp.status !== 'Planned') throw AppError.conflict(`This camp is already ${camp.status}.`);
    if (status === 'Completed' && camp.campDate > localToday()) throw AppError.conflict('A camp can be marked Completed only on or after its date.');
    if (status === 'Cancelled' && camp.donationCount > 0) throw AppError.conflict('Donations were recorded at this camp, so it cannot be cancelled. Mark it Completed.');
    const notes = note ? [camp.notes, `${status}: ${note}`].filter(Boolean).join('\n') : camp.notes;
    await trx('donation_camps').where({ id }).update({ status, notes });
    await recordAudit({ req, action: status === 'Completed' ? 'CAMP_COMPLETED' : 'CAMP_CANCELLED', entityType: 'donation_camp', entityId: id, oldValues: { status: 'Planned' }, newValues: { status, note: note ?? null } }, trx);
  });
  return get(id);
}

export async function remove(id: number, req: Request) {
  await db.transaction(async (trx) => {
    await trx('donation_camps').where({ id }).whereNull('deleted_at').forUpdate().first('id');
    const camp = toCamp(await findCamp(id, trx));
    if (camp.status !== 'Planned' || camp.donationCount > 0) throw AppError.conflict('Only a planned camp with no donations can be deleted. Cancel it instead.');
    await trx('donation_camps').where({ id }).update({ deleted_at: trx.fn.now() });
    await recordAudit({ req, action: 'CAMP_DELETED', entityType: 'donation_camp', entityId: id, oldValues: { name: camp.name, campDate: camp.campDate } }, trx);
  });
}

/**
 * UC-08 step 5: shortage data for planning. Groups in shortage (from the
 * shortage report for the range), most units needed first, and the cities
 * with the most eligible donors of those groups.
 */
export async function suggestions(from: string, to: string) {
  const report = await buildReport('shortage', from, to);
  const rows = report.tables[0]!.rows as any[];
  const short = rows.filter((r) => r.status === 'Shortage').sort((a, b) => b.needed - a.needed);
  const groups = short.map((r) => r.bloodGroup as BloodGroup);
  const cities = groups.length
    ? await db('donors as d')
        .join('users as u', 'u.id', 'd.user_id')
        .whereNull('d.deleted_at')
        .where('u.is_active', true)
        .where('d.eligibility_status', 'Eligible')
        .whereIn('d.blood_group', groups)
        .groupBy('d.city')
        .select('d.city', db.raw('COUNT(*) as eligible'))
        .orderBy('eligible', 'desc')
        .orderBy('d.city')
        .limit(10)
    : [];
  return {
    from,
    to,
    groups: short.map((r) => ({ bloodGroup: r.bloodGroup, available: r.available, minStock: r.minStock, unitsOwed: r.unmet, unitsToCollect: r.needed })),
    cities: cities.map((c: any) => ({ city: c.city, eligibleDonors: Number(c.eligible) })),
  };
}

/** Default range for suggestions: the last 30 days. */
export const defaultRange = () => ({ from: addDays(localToday(), -30), to: localToday() });
