/**
 * Status history of blood units and blood requests, kept in audit_logs.
 *
 * Every status change is written as one audit row for that record with
 * old_values.status (before) and new_values.status (after), plus an optional
 * new_values.reason. The unit and request detail screens read their timeline
 * back from these rows, so no separate history tables are needed.
 */
import type { Request } from 'express';
import type { Knex } from 'knex';
import { db } from '../db/knex.js';
import { recordAudit } from './audit.js';

export type HistoryEntity = 'blood_unit' | 'blood_request';

export interface StatusChange {
  req?: Request;
  userId?: number | null;
  action: string;
  entityType: HistoryEntity;
  entityId: number;
  from: string | null;
  to: string;
  reason?: string | null;
  /** Extra details kept in the audit row (never needed for the timeline). */
  oldExtra?: Record<string, unknown>;
  newExtra?: Record<string, unknown>;
}

/** Writes one status change to the audit log (in the caller's transaction). */
export async function recordStatusChange(c: StatusChange, executor: Knex | Knex.Transaction = db): Promise<void> {
  await recordAudit(
    {
      req: c.req,
      userId: c.userId,
      action: c.action,
      entityType: c.entityType,
      entityId: c.entityId,
      oldValues: { ...(c.oldExtra ?? {}), status: c.from },
      newValues: { ...(c.newExtra ?? {}), status: c.to, ...(c.reason ? { reason: c.reason } : {}) },
    },
    executor,
  );
}

export interface HistoryRow {
  fromStatus: string | null;
  toStatus: string;
  reason: string | null;
  changedAt: Date;
  changedBy: string;
}

/** The status timeline of one unit or request, oldest first. */
export async function statusHistory(entityType: HistoryEntity, entityId: number): Promise<HistoryRow[]> {
  const rows = await db('audit_logs as a')
    .leftJoin('users as u', 'u.id', 'a.user_id')
    .where({ 'a.entity_type': entityType, 'a.entity_id': String(entityId) })
    .whereRaw("JSON_EXTRACT(a.new_values, '$.status') IS NOT NULL")
    .orderBy('a.id', 'asc')
    .select('a.old_values', 'a.new_values', 'a.created_at', 'u.full_name');
  return rows.map((r: any) => {
    const oldV = typeof r.old_values === 'string' ? JSON.parse(r.old_values) : (r.old_values ?? {});
    const newV = typeof r.new_values === 'string' ? JSON.parse(r.new_values) : (r.new_values ?? {});
    return {
      fromStatus: oldV?.status ?? null,
      toStatus: newV.status,
      reason: newV.reason ?? null,
      changedAt: r.created_at,
      changedBy: r.full_name ?? 'System',
    };
  });
}
