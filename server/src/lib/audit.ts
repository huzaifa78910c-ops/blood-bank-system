/**
 * Audit log writer (FR-17, NFR-05). Every critical action records who did
 * what, to which record, with the values before and after, the IP address
 * and the time. Pass the open transaction when the action runs in one, so the
 * audit row commits or rolls back together with the change it describes.
 */
import type { Request } from 'express';
import type { Knex } from 'knex';
import { db } from '../db/knex.js';

export interface AuditEntry {
  req?: Request;
  userId?: number | null;
  action: string;
  entityType: string;
  entityId?: string | number | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
}

const SECRET_KEYS = /password|token|secret/i;

/** Removes secrets (passwords, tokens) before anything is written to the log. */
function scrub(values?: Record<string, unknown> | null) {
  if (!values) return null;
  return Object.fromEntries(Object.entries(values).filter(([k]) => !SECRET_KEYS.test(k)));
}

export async function recordAudit(entry: AuditEntry, executor: Knex | Knex.Transaction = db): Promise<void> {
  const userId = entry.userId !== undefined ? entry.userId : (entry.req?.user?.id ?? null);
  const oldValues = scrub(entry.oldValues);
  const newValues = scrub(entry.newValues);
  await executor('audit_logs').insert({
    user_id: userId,
    action: entry.action,
    entity_type: entry.entityType,
    entity_id: entry.entityId != null ? String(entry.entityId) : null,
    old_values: oldValues ? JSON.stringify(oldValues) : null,
    new_values: newValues ? JSON.stringify(newValues) : null,
    ip_address: entry.req?.ip ?? null,
    user_agent: entry.req?.get('user-agent')?.slice(0, 255) ?? null,
  });
}
