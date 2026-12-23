/**
 * In-app notifications (bell icon) plus an optional email copy.
 * Notifications are written in the caller's transaction so they commit with
 * the change they describe. Emails are sent after commit and never block or
 * fail the request: a mail problem is logged, not shown to the user.
 */
import type { Knex } from 'knex';
import type { RoleCode } from '@bbms/shared';
import { db } from '../db/knex.js';
import { env, isTest } from '../config/env.js';
import { sendMail } from './mailer.js';

export interface NotificationInput {
  type: string;
  title: string;
  body?: string;
  link?: string;
}

export async function notifyUsers(userIds: number[], n: NotificationInput, executor: Knex | Knex.Transaction = db) {
  const unique = [...new Set(userIds)];
  if (unique.length === 0) return;
  await executor('notifications').insert(
    unique.map((user_id) => ({ user_id, type: n.type, title: n.title.slice(0, 150), body: n.body?.slice(0, 500) ?? null, link: n.link ?? null })),
  );
}

/** Active users with any of the given roles. */
export async function activeUserIds(roles: RoleCode[], executor: Knex | Knex.Transaction = db): Promise<number[]> {
  const rows = await executor('users as u')
    .whereIn('u.role', roles)
    .where('u.is_active', true)
    .whereNull('u.deleted_at')
    .select('u.id');
  return rows.map((r: { id: number }) => r.id);
}

/** Best-effort email copy of a notification, sent after the transaction commits. */
export function emailUserLater(userId: number, n: NotificationInput) {
  void (async () => {
    const user = await db('users').where({ id: userId }).first('email');
    if (!user) return;
    const link = n.link ? `${env.APP_URL}${n.link}` : '';
    await sendMail({ to: user.email, subject: n.title, text: `${n.body ?? ''}\n\n${link}`.trim() });
  })().catch((err) => {
    if (!isTest) console.warn('[notify] email not sent:', (err as Error).message);
  });
}
