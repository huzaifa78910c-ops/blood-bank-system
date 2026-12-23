/**
 * FR-11 / UC-07 steps 3 to 5: find eligible donors with a matching or
 * compatible blood group, send them email and/or SMS alerts, record every
 * delivery and the donor's accept / decline response.
 *
 * A donor alert is stored in the notifications table: one row per alerted
 * donor (type DONOR_ALERT), so it also shows in the donor's bell. Rows sent
 * together share one alert_id (the id of the first row), which is the alert
 * number shown to staff. Each row records the email and SMS delivery status,
 * the donor's response, and the hash of the donor's one-time link token.
 *
 * - Candidates are recomputed with the eligibility rules (not the saved
 *   status), so a donor who became ineligible today is never alerted.
 * - Alert rows are saved in one transaction; messages are sent after commit
 *   and each delivery is marked Sent or Failed. Failed deliveries can be
 *   retried (UC-07 5a).
 * - Only the SHA-256 hash of each link token is stored. A donor answers with
 *   the link (no sign-in) or from "My alerts" when signed in.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Request } from 'express';
import { COMPATIBLE_DONORS, type SendDonorAlertInput } from '@bbms/shared';
import { db } from '../../db/knex.js';
import { env } from '../../config/env.js';
import { AppError } from '../../lib/errors.js';
import { recordAudit } from '../../lib/audit.js';
import { escapeHtml, sendMail } from '../../lib/mailer.js';
import { notifyUsers } from '../../lib/notify.js';
import { sendSms } from '../../lib/sms.js';
import { donorQuery, toDonor, type DonorRow } from '../donors/donors.repository.js';
import { evaluateRow } from '../donors/donors.service.js';

const ALERT = 'DONOR_ALERT';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const newToken = () => randomBytes(32).toString('hex');

/** Alert rows (notifications of type DONOR_ALERT) with the donor joined. */
function alertRows() {
  return db('notifications as n')
    .join('donors as d', 'd.user_id', 'n.user_id')
    .join('users as u', 'u.id', 'n.user_id')
    .where('n.type', ALERT);
}

export async function candidates(filter: { bloodGroup: keyof typeof COMPATIBLE_DONORS; city?: string; requestId?: number }) {
  const groups = [...COMPATIBLE_DONORS[filter.bloodGroup]];
  const q = donorQuery().whereIn('d.blood_group', groups).where('u.is_active', true);
  if (filter.city) q.where('d.city', 'like', `%${filter.city}%`);
  const rows: DonorRow[] = await q.orderByRaw('d.blood_group = ? DESC', [filter.bloodGroup]).orderBy('d.city').orderBy('u.full_name').limit(500);
  const alerted = filter.requestId ? new Set(await alertRows().where('n.request_id', filter.requestId).pluck('d.id')) : new Set<number>();
  const out = [];
  for (const row of rows) {
    const e = await evaluateRow(row);
    if (!e.eligible) continue;
    out.push({ ...toDonor(row), exactMatch: row.blood_group === filter.bloodGroup, alreadyAlerted: alerted.has(row.id) });
  }
  return { bloodGroup: filter.bloodGroup, compatibleGroups: groups, data: out };
}

type Channel = 'Email' | 'SMS';
interface Delivery {
  rowId: number;
  channels: Channel[];
  token: string;
  email: string;
  phone: string;
  fullName: string;
}

/** Sends one donor's alert on each channel and saves each channel's result on the row. */
async function deliver(alert: { message: string; blood_group: string }, d: Delivery) {
  const link = `${env.APP_URL}/respond?token=${d.token}`;
  const changes: Record<string, unknown> = { delivery_error: null };
  const errors: string[] = [];
  for (const channel of d.channels) {
    try {
      if (channel === 'Email') {
        await sendMail({
          to: d.email,
          subject: `Blood donors needed: ${alert.blood_group}`,
          text: `Dear ${d.fullName},\n\n${alert.message}\n\nPlease tell us if you can donate:\n${link}\n\nThank you.`,
          html: `<p>Dear ${escapeHtml(d.fullName)},</p><p>${escapeHtml(alert.message)}</p><p><a href="${link}">Tell us if you can donate</a></p><p>Thank you.</p>`,
        });
        changes.email_status = 'Sent';
      } else {
        await sendSms({ to: d.phone, text: `Blood Bank: ${alert.message.slice(0, 100)} Reply here: ${link}` });
        changes.sms_status = 'Sent';
      }
      changes.delivered_at = db.fn.now();
    } catch (err) {
      changes[channel === 'Email' ? 'email_status' : 'sms_status'] = 'Failed';
      errors.push(`${channel}: ${(err as Error).message}`);
    }
  }
  if (errors.length) changes.delivery_error = errors.join('; ').slice(0, 255);
  await db('notifications').where({ id: d.rowId }).update(changes);
}

export async function send(input: SendDonorAlertInput, req: Request) {
  if (input.requestId) {
    const r = await db('blood_requests').where({ id: input.requestId }).whereNull('deleted_at').first('id');
    if (!r) throw AppError.badRequest('Unknown request.', [{ field: 'requestId', message: 'Unknown request' }]);
  }
  const groups: readonly string[] = COMPATIBLE_DONORS[input.bloodGroup];
  const ids = [...new Set(input.donorIds)];
  const rows: DonorRow[] = await donorQuery().whereIn('d.id', ids);
  const problems: string[] = [];
  for (const id of ids) {
    const row = rows.find((r) => r.id === id);
    if (!row) problems.push(`Donor ${id} not found`);
    else if (!groups.includes(row.blood_group)) problems.push(`${row.donor_code} (${row.blood_group}) is not compatible with ${input.bloodGroup}`);
    else if (!row.is_active) problems.push(`${row.donor_code} account is deactivated`);
    else if (!(await evaluateRow(row)).eligible) problems.push(`${row.donor_code} is not eligible to donate now`);
  }
  if (problems.length) throw AppError.badRequest(problems.join('; '), [{ field: 'donorIds', message: problems[0] }]);

  const channels = [...new Set(input.channels)] as Channel[];
  const deliveries: Delivery[] = [];
  const alertId = await db.transaction(async (trx) => {
    let id = 0;
    for (const row of rows) {
      const token = newToken();
      const [rowId] = await trx('notifications').insert({
        user_id: row.user_id,
        type: ALERT,
        title: `Blood needed: ${input.bloodGroup}`.slice(0, 150),
        body: input.message.slice(0, 500),
        link: '/app/donor/alerts',
        alert_id: id || null,
        request_id: input.requestId ?? null,
        blood_group: input.bloodGroup,
        sent_by: req.user!.id,
        email_status: channels.includes('Email') ? 'Queued' : null,
        sms_status: channels.includes('SMS') ? 'Queued' : null,
        response: 'Pending',
        response_token_hash: hash(token),
      });
      if (!id) {
        // The first row's id becomes the alert number for every donor in this alert.
        id = rowId!;
        await trx('notifications').where({ id }).update({ alert_id: id });
      }
      deliveries.push({ rowId: rowId!, channels, token, email: row.email, phone: row.phone, fullName: row.full_name });
    }
    await recordAudit(
      {
        req,
        action: 'DONOR_ALERT_SENT',
        entityType: 'donor_alert',
        entityId: id,
        newValues: { bloodGroup: input.bloodGroup, requestId: input.requestId ?? null, channels: input.channels, donorCodes: rows.map((r) => r.donor_code) },
      },
      trx,
    );
    return id;
  });
  const alert = { message: input.message, blood_group: input.bloodGroup };
  await Promise.all(deliveries.map((d) => deliver(alert, d)));
  return get(alertId);
}

/** UC-07 5a: send failed deliveries again, each with a fresh link. */
export async function retry(alertId: number, req: Request) {
  const first = await db('notifications').where({ alert_id: alertId, type: ALERT }).orderBy('id').first('body as message', 'blood_group');
  if (!first) throw AppError.notFound('Alert not found.');
  const failed = await alertRows()
    .where('n.alert_id', alertId)
    .where((w) => void w.where('n.email_status', 'Failed').orWhere('n.sms_status', 'Failed'))
    .select('n.id', 'n.email_status', 'n.sms_status', 'u.email', 'd.phone', 'u.full_name');
  if (failed.length === 0) throw AppError.conflict('There are no failed deliveries to retry.');
  const deliveries: Delivery[] = [];
  let count = 0;
  for (const f of failed) {
    const token = newToken();
    const channels: Channel[] = [];
    if (f.email_status === 'Failed') channels.push('Email');
    if (f.sms_status === 'Failed') channels.push('SMS');
    count += channels.length;
    await db('notifications')
      .where({ id: f.id })
      .update({ response_token_hash: hash(token), ...(channels.includes('Email') ? { email_status: 'Queued' } : {}), ...(channels.includes('SMS') ? { sms_status: 'Queued' } : {}) });
    deliveries.push({ rowId: f.id, channels, token, email: f.email, phone: f.phone, fullName: f.full_name });
  }
  await Promise.all(deliveries.map((d) => deliver(first, d)));
  await recordAudit({ req, action: 'DONOR_ALERT_RETRIED', entityType: 'donor_alert', entityId: alertId, newValues: { retried: count } });
  return get(alertId);
}

export async function get(alertId: number) {
  const a = await db('notifications as n')
    .join('users as u', 'u.id', 'n.sent_by')
    .leftJoin('blood_requests as br', 'br.id', 'n.request_id')
    .where({ 'n.alert_id': alertId, 'n.type': ALERT })
    .orderBy('n.id')
    .first('n.alert_id as id', 'n.body as message', 'n.created_at', 'n.request_id', 'br.request_code', 'n.blood_group', 'u.full_name as created_by');
  if (!a) throw AppError.notFound('Alert not found.');
  const rows = await alertRows()
    .where('n.alert_id', alertId)
    .orderBy('u.full_name')
    .select('n.id', 'd.id as donor_id', 'd.donor_code', 'u.full_name', 'd.blood_group', 'd.phone', 'u.email', 'n.email_status', 'n.sms_status', 'n.delivery_error', 'n.delivered_at', 'n.response', 'n.responded_at');
  // One line per donor and channel, as staff see it.
  const recipients: any[] = [];
  for (const r of rows as any[]) {
    for (const channel of ['Email', 'SMS'] as Channel[]) {
      const status = channel === 'Email' ? r.email_status : r.sms_status;
      if (!status) continue;
      recipients.push({
        id: r.id,
        donorId: r.donor_id,
        donorCode: r.donor_code,
        donorName: r.full_name,
        bloodGroup: r.blood_group,
        contact: channel === 'Email' ? r.email : r.phone,
        channel,
        deliveryStatus: status,
        error: status === 'Failed' ? r.delivery_error : null,
        sentAt: status === 'Sent' ? r.delivered_at : null,
        response: r.response,
        respondedAt: r.responded_at,
      });
    }
  }
  return {
    id: a.id,
    message: a.message,
    bloodGroup: a.blood_group,
    requestId: a.request_id,
    requestCode: a.request_code,
    createdBy: a.created_by,
    createdAt: a.created_at,
    summary: {
      donors: rows.length,
      sent: recipients.filter((r) => r.deliveryStatus === 'Sent').length,
      failed: recipients.filter((r) => r.deliveryStatus === 'Failed').length,
      accepted: rows.filter((r: any) => r.response === 'Accepted').length,
      declined: rows.filter((r: any) => r.response === 'Declined').length,
    },
    recipients,
  };
}

export async function list(page: number, pageSize: number, requestId?: number) {
  const q = db('notifications as n').leftJoin('blood_requests as br', 'br.id', 'n.request_id').where('n.type', ALERT);
  if (requestId) q.where('n.request_id', requestId);
  const countRow = await q.clone().countDistinct({ total: 'n.alert_id' }).first();
  const rows = await q
    .groupBy('n.alert_id', 'br.request_code')
    .select(
      'n.alert_id as id',
      db.raw('MIN(n.body) as message'),
      db.raw('MIN(n.created_at) as created_at'),
      db.raw('MIN(n.blood_group) as blood_group'),
      'br.request_code',
      db.raw('COUNT(*) as donors'),
      db.raw("SUM(n.response = 'Accepted') as accepted"),
      db.raw("SUM((n.email_status = 'Failed') + (n.sms_status = 'Failed')) as failed"),
    )
    .orderBy('n.alert_id', 'desc')
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return {
    data: rows.map((r: any) => ({
      id: r.id,
      message: r.message,
      createdAt: r.created_at,
      bloodGroup: r.blood_group,
      requestCode: r.request_code,
      donors: Number(r.donors),
      accepted: Number(r.accepted ?? 0),
      failed: Number(r.failed ?? 0),
    })),
    total: Number(countRow?.total ?? 0),
    page,
    pageSize,
  };
}

/** Records a donor's answer, and tells the sender when a donor accepts. */
async function recordResponse(rowId: number, response: 'Accepted' | 'Declined', req: Request, userId: number | null) {
  await db.transaction(async (trx) => {
    const row = await trx('notifications as n').join('donors as d', 'd.user_id', 'n.user_id').where('n.id', rowId).first('n.alert_id', 'n.sent_by', 'd.donor_code');
    await trx('notifications').where({ id: rowId }).update({ response, responded_at: trx.fn.now() });
    if (response === 'Accepted') {
      await notifyUsers(
        [row.sent_by],
        { type: 'DONOR_RESPONSE', title: `Donor ${row.donor_code} accepted`, body: 'A donor agreed to donate. Contact them to arrange the visit.', link: `/app/donor-alerts/${row.alert_id}` },
        trx,
      );
    }
    await recordAudit({ req, userId, action: 'DONOR_ALERT_RESPONSE', entityType: 'donor_alert', entityId: row.alert_id, newValues: { donorCode: row.donor_code, response } }, trx);
  });
}

async function byToken(token: string) {
  const row = await alertRows()
    .where('n.response_token_hash', hash(token))
    .first('n.id', 'n.response', 'n.body as message', 'n.created_at', 'n.blood_group', 'u.full_name');
  if (!row) throw new AppError(404, 'INVALID_LINK', 'This link is not valid. Please sign in to answer from My alerts.');
  return row;
}

export async function tokenInfo(token: string) {
  const r = await byToken(token);
  return { bloodGroup: r.blood_group, message: r.message, donorFirstName: String(r.full_name).split(' ')[0], response: r.response, sentAt: r.created_at };
}

export async function respondByToken(token: string, response: 'Accepted' | 'Declined', req: Request) {
  const r = await byToken(token);
  await recordResponse(r.id, response, req, null);
  return tokenInfo(token);
}

export async function myAlerts(userId: number) {
  const rows = await alertRows()
    .where('n.user_id', userId)
    .whereNull('d.deleted_at')
    .select('n.alert_id as id', 'n.body as message', 'n.created_at', 'n.blood_group', 'n.response', 'n.responded_at')
    .orderBy('n.alert_id', 'desc')
    .limit(50);
  return {
    data: rows.map((r: any) => ({ id: r.id, message: r.message, createdAt: r.created_at, bloodGroup: r.blood_group, response: r.response, respondedAt: r.responded_at })),
  };
}

export async function respondAsDonor(userId: number, alertId: number, response: 'Accepted' | 'Declined', req: Request) {
  const sent = await alertRows().where({ 'n.alert_id': alertId, 'n.user_id': userId }).whereNull('d.deleted_at').first('n.id');
  if (!sent) throw AppError.notFound('Alert not found.');
  await recordResponse(sent.id, response, req, userId);
  return myAlerts(userId);
}
