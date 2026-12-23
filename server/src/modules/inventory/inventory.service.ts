/**
 * FR-06 blood inventory and FR-12 expiry alerts (UC-04).
 *
 * Stock is never a stored counter: it is the number of blood_units rows with
 * status Available and an expiry date not in the past. Units only change
 * status inside transactions that lock the row first, so a unit can't be
 * discarded (or later issued) twice and stock can never go negative.
 */
import type { Request } from 'express';
import { addDays, BLOOD_GROUPS, localToday, type BloodGroup, type UnitStatus } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { AppError } from '../../lib/errors.js';
import { recordAudit } from '../../lib/audit.js';
import { getMinStockLevels, getNumberSetting, invalidateSettingsCache, minStockKey } from '../../lib/settings.js';
import { recordStatusChange, statusHistory } from '../../lib/history.js';
import { expireUnits } from './expiry.js';

export interface StockRow {
  bloodGroup: BloodGroup;
  availableUnits: number;
  availableVolumeMl: number;
  nearestExpiry: string | null;
  expiringSoon: number;
  minStockLevel: number;
  shortage: boolean;
}

/** UC-04 step 2: stock by blood group with units and nearest expiry. */
export async function stockSummary(): Promise<{ data: StockRow[]; alertDays: number; today: string }> {
  await expireUnits();
  const today = localToday();
  const alertDays = await getNumberSetting('expiry_alert_days');
  const soon = addDays(today, alertDays);
  const rows: any[] = await db('blood_units')
    .where('status', 'Available')
    .where('expiry_date', '>=', today)
    .groupBy('blood_group')
    .select(
      'blood_group as code',
      db.raw('COUNT(*) as available'),
      db.raw('COALESCE(SUM(volume_ml), 0) as volume'),
      db.raw('MIN(expiry_date) as nearest'),
      db.raw('SUM(CASE WHEN expiry_date <= ? THEN 1 ELSE 0 END) as soon', [soon]),
    );
  const minLevels = await getMinStockLevels();
  const byCode = new Map(rows.map((r) => [r.code, r]));
  const data = BLOOD_GROUPS.map((code) => {
    const r = byCode.get(code);
    const available = Number(r?.available ?? 0);
    const min = minLevels[code];
    return {
      bloodGroup: code,
      availableUnits: available,
      availableVolumeMl: Number(r?.volume ?? 0),
      nearestExpiry: r?.nearest ?? null,
      expiringSoon: Number(r?.soon ?? 0),
      minStockLevel: min,
      shortage: available < min,
    };
  });
  return { data, alertDays, today };
}

function unitQuery() {
  return db('blood_units as u')
    .join('donations as dn', 'dn.id', 'u.donation_id')
    .join('donors as d', 'd.id', 'dn.donor_id')
    .select(
      'u.id',
      'u.unit_code',
      'u.blood_group',
      'u.collection_date',
      'u.expiry_date',
      'u.volume_ml',
      'u.status',
      'u.discard_reason',
      'u.donation_id',
      'd.donor_code',
      'u.created_at',
    );
}

function toUnit(r: any, today: string) {
  return {
    id: r.id,
    unitCode: r.unit_code,
    bloodGroup: r.blood_group as BloodGroup,
    collectionDate: r.collection_date as string,
    expiryDate: r.expiry_date as string,
    volumeMl: r.volume_ml as number,
    status: r.status as UnitStatus,
    discardReason: r.discard_reason as string | null,
    donationId: r.donation_id as number,
    donorCode: r.donor_code as string,
    daysToExpiry: Math.round((Date.parse(r.expiry_date) - Date.parse(today)) / 86_400_000),
  };
}

export async function listUnits(filter: {
  status?: UnitStatus;
  bloodGroup?: BloodGroup;
  expiringWithinDays?: number;
  search?: string;
  collectedFrom?: string;
  collectedTo?: string;
  expiresFrom?: string;
  expiresTo?: string;
  page: number;
  pageSize: number;
}) {
  await expireUnits();
  const today = localToday();
  const q = unitQuery();
  if (filter.status) q.where('u.status', filter.status);
  if (filter.bloodGroup) q.where('u.blood_group', filter.bloodGroup);
  if (filter.expiringWithinDays !== undefined) {
    q.where('u.status', 'Available').whereBetween('u.expiry_date', [today, addDays(today, filter.expiringWithinDays)]);
  }
  if (filter.search) q.where('u.unit_code', 'like', `%${filter.search}%`);
  // FR-14: date filters
  if (filter.collectedFrom) q.where('u.collection_date', '>=', filter.collectedFrom);
  if (filter.collectedTo) q.where('u.collection_date', '<=', filter.collectedTo);
  if (filter.expiresFrom) q.where('u.expiry_date', '>=', filter.expiresFrom);
  if (filter.expiresTo) q.where('u.expiry_date', '<=', filter.expiresTo);
  const countRow = await q.clone().clearSelect().count({ total: '*' }).first();
  // Earliest expiry first, so staff use the oldest units first (UC-04 step 4).
  const rows = await q
    .orderBy('u.expiry_date', 'asc')
    .orderBy('u.id', 'asc')
    .limit(filter.pageSize)
    .offset((filter.page - 1) * filter.pageSize);
  return { data: rows.map((r) => toUnit(r, today)), total: Number(countRow?.total ?? 0), page: filter.page, pageSize: filter.pageSize };
}

/** FR-12: Available units expiring within the alert window (default 7 days). */
export async function expiryAlerts() {
  const alertDays = await getNumberSetting('expiry_alert_days');
  const result = await listUnits({ expiringWithinDays: alertDays, page: 1, pageSize: 100 });
  return { ...result, alertDays };
}

export async function getUnit(id: number) {
  await expireUnits();
  const row = await unitQuery().where('u.id', id).first();
  if (!row) throw AppError.notFound('Blood unit not found.');
  return { ...toUnit(row, localToday()), history: await statusHistory('blood_unit', id) };
}

/**
 * UC-04 5a: discard a damaged (Available) or an Expired unit with a reason.
 * The row is locked, so two people cannot discard the same unit.
 */
export async function discardUnit(id: number, reason: string, req: Request) {
  await db.transaction(async (trx) => {
    const unit = await trx('blood_units').where({ id }).forUpdate().first();
    if (!unit) throw AppError.notFound('Blood unit not found.');
    if (unit.status !== 'Available' && unit.status !== 'Expired') {
      throw AppError.conflict(`This unit is already ${unit.status} and cannot be discarded.`);
    }
    await trx('blood_units').where({ id }).update({ status: 'Discarded', discard_reason: reason });
    await recordStatusChange(
      { req, action: 'UNIT_DISCARDED', entityType: 'blood_unit', entityId: id, from: unit.status, to: 'Discarded', reason, oldExtra: { unitCode: unit.unit_code } },
      trx,
    );
  });
  return getUnit(id);
}

export async function setMinStockLevels(levels: Record<string, number>, req: Request) {
  await db.transaction(async (trx) => {
    const before = await getMinStockLevels(trx);
    for (const [code, level] of Object.entries(levels)) {
      await trx('settings')
        .insert({ setting_key: minStockKey(code), value: String(level), updated_by: req.user!.id })
        .onConflict('setting_key')
        .merge(['value', 'updated_by']);
    }
    await recordAudit(
      {
        req,
        action: 'MIN_STOCK_LEVELS_UPDATED',
        entityType: 'blood_group',
        oldValues: Object.fromEntries(Object.keys(levels).map((code) => [code, before[code as BloodGroup]])),
        newValues: levels,
      },
      trx,
    );
  });
  invalidateSettingsCache();
  return stockSummary();
}
